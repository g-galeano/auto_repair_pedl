// Ticket card (used on the board) and the ticket detail / edit dialog.
(function (ARS) {
  const U = ARS.util;
  const D = ARS.data;
  const { esc, ICONS } = U;

  function techChip(row) {
    const id = D.technicianFor(row);
    const name = D.technicianName(id, { short: true });
    return name
      ? `<span class="tech" title="Assigned technician">${ICONS.user}${esc(name)}</span>`
      : `<span class="tech tech-none" title="No technician assigned">${ICONS.user}Unassigned</span>`;
  }

  function flagTags(row, { parts } = {}) {
    const tags = [];
    const p = parts || D.partsInfo(row);
    if (p.needed) {
      tags.push(`<span class="tag tag-parts" ${p.note ? `data-tip="<strong>Parts needed</strong><br>${esc(p.note)}"` : ""}>${ICONS.box}Parts needed${p.note ? `: ${esc(p.note.length > 28 ? p.note.slice(0, 28) + "…" : p.note)}` : ""}</span>`);
    }
    if (row.timeout_flag) tags.push(`<span class="tag tag-critical" title="Past the promised time">${ICONS.alert}Overdue</span>`);
    if (row.rework_flag) tags.push(`<span class="tag tag-serious" title="Came back for rework">${ICONS.redo}Rework</span>`);
    return tags.join("");
  }

  function card(row, { oldest = false, draggable = false } = {}) {
    const showSubStatus = ["received", "inspected", "approved"].includes(row.current_status);
    return `
      <article class="card ${oldest ? "card-oldest" : ""}" tabindex="0" ${draggable ? 'draggable="true"' : ""}
        data-id="${esc(row.source_order_id)}" data-status="${esc(row.current_status)}"
        aria-label="Ticket ${esc(row.source_order_id)}, ${esc(U.personName(row.customer_first_name, row.customer_last_name))}">
        <header class="card-head">
          <span class="card-id">${esc(row.source_order_id)}</span>
          ${oldest ? `<span class="tag tag-oldest" title="One of the longest-waiting cars in the shop">${ICONS.clock}Oldest</span>` : ""}
          ${showSubStatus ? `<span class="substatus">${esc(U.statusLabel(row.current_status))}</span>` : ""}
        </header>
        <div class="card-vehicle">${esc(U.vehicleLabel(row))}</div>
        <div class="card-customer">${esc(U.personName(row.customer_first_name, row.customer_last_name))}</div>
        <div class="card-fault">${esc(U.faultLabel(row))}</div>
        <div class="card-tags">${flagTags(row)}</div>
        <footer class="card-foot">
          <span class="time-chip" data-since="${esc(row.opened_at)}" data-age-color data-age="${U.ageLevel(U.hoursSince(row.opened_at))}"
            title="Time in shop since check-in ${esc(U.formatDateTime(row.opened_at))}">${ICONS.clock}<span class="since-text">${U.formatDuration(U.hoursSince(row.opened_at))}</span></span>
          ${techChip(row)}
        </footer>
      </article>`;
  }

  function statusBadge(status) {
    return `<span class="status-badge status-${esc(status)}">${esc(U.statusLabel(status))}</span>`;
  }

  // ---------- detail dialog ----------

  function detailHtml(row) {
    const s = D.session;
    const ref = D.refCache();
    const overlay = ARS.store.overlay(row.source_order_id);
    const parts = D.partsInfo(row);
    const techId = D.technicianFor(row);
    const isOpen = U.OPEN_STATUSES.includes(row.current_status);
    const closedLike = !isOpen;
    const timeInShop = closedLike
      ? U.num(row.turnaround_hours)
      : U.hoursSince(row.opened_at);

    const techOptions = (ref ? ref.technicians : [])
      .map((t) => `<option value="${t.technician_id}" ${String(t.technician_id) === String(techId) ? "selected" : ""}>${esc(`${t.first_name} ${t.last_name}`)}${t.technician_level ? ` — ${esc(t.technician_level)}` : ""}</option>`)
      .join("");

    const claim = D.claimCheck(row);
    let techControl;
    if (s.isManager) {
      techControl = `<select class="js-tech" ${closedLike ? "disabled" : ""}><option value="">Unassigned</option>${techOptions}</select>`;
    } else if (techId == null && isOpen) {
      techControl = `<span class="muted">Unassigned</span> <button class="btn btn-small js-claim">Claim this job</button>`;
    } else {
      techControl = `<span>${esc(D.technicianName(techId) || "Unassigned")}</span>`;
    }

    const transitions = (U.TRANSITIONS[row.current_status] || []).filter((st) => st !== "cancelled" || s.isManager);
    const actionButtons = transitions
      .map((st) => {
        const blocked = st === "in_progress" && !claim.ok;
        return `<button class="btn ${st === "cancelled" ? "btn-danger-ghost" : st === "closed" || st === "completed" || st === "in_progress" ? "btn-primary" : ""} js-move"
          data-status="${st}" ${blocked ? `disabled title="${esc(claim.reason)}"` : ""}>${esc(U.ACTION_LABELS[st] || U.statusLabel(st))}</button>`;
      })
      .join("");

    return `
      <div class="detail">
        <div class="detail-top">
          ${statusBadge(row.current_status)}
          ${row.status_changed_at ? `<span class="muted">for <span data-since="${esc(row.status_changed_at)}"><span class="since-text">${U.formatDuration(U.hoursSince(row.status_changed_at))}</span></span></span>` : ""}
          <span class="spacer"></span>
          ${flagTags(row, { parts })}
          ${row.peak_period ? `<span class="tag">${ICONS.bolt}Peak period</span>` : ""}
        </div>

        <div class="detail-grid">
          <section>
            <h3>Customer &amp; vehicle</h3>
            <dl>
              <dt>Customer</dt><dd>${esc(U.personName(row.customer_first_name, row.customer_last_name))}</dd>
              <dt>Vehicle</dt><dd>${esc(U.vehicleLabel(row))}${row.vehicle_age_years != null ? ` <span class="muted">(${esc(row.vehicle_age_years)} yrs old)</span>` : ""}</dd>
              <dt>Reported issue</dt><dd>${esc(U.faultLabel(row))}</dd>
            </dl>
          </section>

          <section>
            <h3>Time in shop</h3>
            <dl>
              <dt>Checked in</dt><dd>${esc(U.formatDateTime(row.opened_at))}</dd>
              <dt>${closedLike ? "Turnaround" : "In shop for"}</dt>
              <dd>${closedLike
                ? esc(U.formatDuration(timeInShop))
                : `<strong data-since="${esc(row.opened_at)}"><span class="since-text">${U.formatDuration(timeInShop)}</span></strong>`}</dd>
              <dt>Waiting on parts</dt><dd>${esc(U.formatHours(row.parts_wait_hours))}</dd>
              <dt>Est. work time</dt><dd>${esc(U.formatHours(row.process_hours))}</dd>
              ${row.completed_at ? `<dt>Completed</dt><dd>${esc(U.formatDateTime(row.completed_at))}</dd>` : ""}
              ${row.closed_at ? `<dt>Closed</dt><dd>${esc(U.formatDateTime(row.closed_at))}</dd>` : ""}
            </dl>
          </section>

          <section>
            <h3>Charges</h3>
            <dl>
              <dt>Labor fee</dt><dd>${esc(U.formatMoney(row.labor_fee))}</dd>
              <dt>Parts</dt><dd>${esc(U.formatMoney(row.parts_total))}</dd>
              <dt>Total due</dt><dd>${esc(U.formatMoney(row.total_due))}</dd>
              ${row.customer_satisfaction != null ? `<dt>Satisfaction</dt><dd>${"★".repeat(row.customer_satisfaction)}${"☆".repeat(5 - row.customer_satisfaction)} <span class="muted">${row.customer_satisfaction}/5</span></dd>` : ""}
            </dl>
          </section>
        </div>

        <section class="detail-edit">
          <h3>Edit ticket</h3>
          <div class="form-grid">
            <label class="field">
              <span>Assigned technician</span>
              <div class="inline">${techControl}</div>
            </label>
            <label class="field checkbox">
              <input type="checkbox" class="js-parts-needed" ${parts.needed ? "checked" : ""} ${closedLike ? "disabled" : ""}>
              <span>Parts need to be ordered</span>
            </label>
            <label class="field span-2 js-parts-note-wrap" ${parts.needed ? "" : "hidden"}>
              <span>Parts list</span>
              <textarea class="js-parts-note" rows="2" placeholder="e.g. front brake pads, rotor (x2)">${esc(parts.note)}</textarea>
            </label>
            <label class="field span-2">
              <span>Shop notes</span>
              <textarea class="js-notes" rows="2" placeholder="Anything the next person should know">${esc(overlay.notes || "")}</textarea>
            </label>
          </div>
          <p class="hint">Technician, parts list and notes are saved in this browser until the backend has an endpoint for editing tickets.</p>
        </section>

        ${actionButtons ? `<section class="detail-actions"><h3>Move ticket</h3><div class="btn-row">${actionButtons}</div></section>` : ""}
      </div>`;
  }

  async function openDetail(sourceOrderId, { onChange } = {}) {
    const modal = ARS.ui.openModal({ title: `Ticket ${sourceOrderId}`, body: ARS.ui.loading(), wide: true });
    let row;

    async function load() {
      try {
        await D.reference().catch(() => null);
        row = await ARS.api.workOrder(sourceOrderId);
      } catch (error) {
        modal.body.innerHTML = ARS.ui.errorBox(error);
        modal.body.querySelector(".js-retry").addEventListener("click", load);
        return;
      }
      modal.body.innerHTML = detailHtml(row);
      wire();
      modal.setActions([
        { label: "Close", onClick: (m) => m.close() },
        { label: "Save changes", variant: "primary", onClick: () => save() },
      ]);
    }

    function wire() {
      const b = modal.body;
      const partsBox = b.querySelector(".js-parts-needed");
      partsBox.addEventListener("change", () => {
        b.querySelector(".js-parts-note-wrap").hidden = !partsBox.checked;
      });
      const claimBtn = b.querySelector(".js-claim");
      if (claimBtn) {
        claimBtn.addEventListener("click", () => {
          ARS.store.setOverlay(row.source_order_id, { technicianId: D.session.technicianId });
          ARS.ui.toast(`You claimed ${row.source_order_id}`, "success");
          refreshAfterChange();
        });
      }
      b.querySelectorAll(".js-move").forEach((btn) =>
        btn.addEventListener("click", async () => {
          const target = btn.dataset.status;
          if (target === "cancelled" && !confirm(`Cancel ticket ${row.source_order_id}? This can't be undone.`)) return;
          saveLocal();
          let notes = b.querySelector(".js-notes").value.trim() || null;
          if (target === "waiting_for_parts") {
            const note = b.querySelector(".js-parts-note").value.trim();
            if (!note) {
              partsBox.checked = true;
              b.querySelector(".js-parts-note-wrap").hidden = false;
              b.querySelector(".js-parts-note").focus();
              ARS.ui.toast("List the parts needed first, then press “Waiting on parts” again.", "info");
              return;
            }
            ARS.store.setOverlay(row.source_order_id, { partsNeeded: true, partsNote: note });
            notes = `Parts needed: ${note}`;
          }
          btn.disabled = true;
          try {
            await D.changeStatus(row, target, { notes });
          } catch (_) {
            /* toast already shown */
          }
          refreshAfterChange();
        })
      );
    }

    function saveLocal() {
      const b = modal.body;
      const patch = {
        partsNeeded: b.querySelector(".js-parts-needed").checked,
        partsNote: b.querySelector(".js-parts-note").value.trim(),
        notes: b.querySelector(".js-notes").value.trim(),
      };
      const techSelect = b.querySelector(".js-tech");
      if (techSelect && !techSelect.disabled) {
        const value = techSelect.value === "" ? null : Number(techSelect.value);
        if (String(value) !== String(D.technicianFor(row))) patch.technicianId = value;
      }
      ARS.store.setOverlay(row.source_order_id, patch);
    }

    function save() {
      saveLocal();
      ARS.ui.toast(`Saved ${row.source_order_id}`, "success");
      if (onChange) onChange();
      modal.close();
    }

    function refreshAfterChange() {
      if (onChange) onChange();
      modal.body.innerHTML = ARS.ui.loading();
      load();
    }

    load();
    return modal;
  }

  ARS.views = ARS.views || {};
  ARS.views.ticket = { card, statusBadge, flagTags, techChip, openDetail };
})(window.ARS);
