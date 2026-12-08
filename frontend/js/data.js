// Data shared across screens: reference data, open tickets, technician assignment, roles.
(function (ARS) {
  const { OPEN_STATUSES } = ARS.util;
  let refPromise = null;

  const session = {
    get isManager() {
      return ARS.store.settings.role !== "technician";
    },
    get technicianId() {
      return ARS.store.settings.role === "technician" ? ARS.store.settings.technicianId : null;
    },
  };

  function reference() {
    if (!refPromise) {
      refPromise = ARS.api.referenceData().catch((error) => {
        refPromise = null;
        throw error;
      });
    }
    return refPromise;
  }

  // Cached result of reference(), or null before it has loaded.
  let refCache = null;
  async function loadReference() {
    refCache = await reference();
    return refCache;
  }

  function technicianById(id) {
    if (id == null || !refCache) return null;
    return refCache.technicians.find((t) => String(t.technician_id) === String(id)) || null;
  }

  function technicianName(id, { short = false } = {}) {
    const t = technicianById(id);
    if (!t) return id == null ? null : `Technician #${id}`;
    return short ? `${t.first_name} ${String(t.last_name || "").charAt(0)}.` : `${t.first_name} ${t.last_name}`;
  }

  // The backend's summary rows don't include the assigned technician yet, so a
  // locally-saved assignment (from check-in, claim, or reassignment) takes priority,
  // then `assigned_technician_id` if the backend starts returning it.
  function technicianFor(row) {
    const overlay = ARS.store.overlay(row.source_order_id);
    if (Object.prototype.hasOwnProperty.call(overlay, "technicianId")) return overlay.technicianId;
    return row.assigned_technician_id == null ? null : row.assigned_technician_id;
  }

  function partsInfo(row) {
    const overlay = ARS.store.overlay(row.source_order_id);
    const flagged = !!overlay.partsNeeded || row.current_status === "waiting_for_parts" || row.parts_ready === false;
    return { needed: flagged, note: overlay.partsNote || "" };
  }

  // Every open ticket, paging past the 100-row limit so the oldest cars aren't cut off.
  async function openTickets({ peakOnly = false } = {}) {
    const { PAGE_SIZE, MAX_PAGES_PER_STATUS } = ARS.config;
    const truncated = [];
    const lists = await Promise.all(
      OPEN_STATUSES.map(async (status) => {
        const rows = [];
        for (let page = 0; page < MAX_PAGES_PER_STATUS; page++) {
          const res = await ARS.api.workOrders({ status, peakOnly, limit: PAGE_SIZE, offset: page * PAGE_SIZE });
          rows.push(...res.data);
          if (res.data.length < PAGE_SIZE) return rows;
        }
        truncated.push(status);
        return rows;
      })
    );
    return { rows: lists.flat(), truncated };
  }

  // Source ids of the N open tickets that have been in the shop the longest.
  function oldestIds(rows, count = ARS.config.OLDEST_HIGHLIGHT_COUNT) {
    return new Set(
      rows
        .filter((r) => r.opened_at)
        .slice()
        .sort((a, b) => new Date(a.opened_at) - new Date(b.opened_at))
        .slice(0, count)
        .map((r) => r.source_order_id)
    );
  }

  // Whether the current user may start/claim a ticket.
  function claimCheck(row) {
    const assigned = technicianFor(row);
    if (session.isManager) return { ok: true };
    if (assigned == null || String(assigned) === String(session.technicianId)) return { ok: true };
    return { ok: false, reason: `Already assigned to ${technicianName(assigned)}` };
  }

  // Change status through the API. Handles the 409 that means someone else got there first.
  async function changeStatus(row, newStatus, { notes } = {}) {
    try {
      const result = await ARS.api.updateStatus(row.source_order_id, newStatus, {
        notes,
        changedBy: session.technicianId,
      });
      if (newStatus === "in_progress" && session.technicianId != null && technicianFor(row) == null) {
        ARS.store.setOverlay(row.source_order_id, { technicianId: session.technicianId });
      }
      if (newStatus === "completed" || newStatus === "closed" || newStatus === "cancelled") {
        ARS.store.setOverlay(row.source_order_id, { partsNeeded: false });
      }
      ARS.ui.toast(`${row.source_order_id}: ${ARS.util.statusLabel(result.previous_status)} → ${ARS.util.statusLabel(result.new_status)}`, "success");
      return result;
    } catch (error) {
      if (error.status === 409 && error.data && error.data.current_status) {
        ARS.ui.toast(
          `${row.source_order_id} is already "${ARS.util.statusLabel(error.data.current_status)}" — someone may have just updated it. Refreshing.`,
          "error"
        );
      } else {
        ARS.ui.toast(error.message, "error");
      }
      throw error;
    }
  }

  ARS.data = {
    session,
    reference: loadReference,
    refCache: () => refCache,
    resetReference() {
      refPromise = null;
      refCache = null;
    },
    technicianById,
    technicianName,
    technicianFor,
    partsInfo,
    openTickets,
    oldestIds,
    claimCheck,
    changeStatus,
  };
})(window.ARS);
