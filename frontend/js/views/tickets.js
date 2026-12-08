// All tickets: search and filter by customer, vehicle, technician or status.
// Status and peak-period filters run on the backend; text and technician filters
// run on the rows loaded so far ("Load more" fetches the next page).
(function (ARS) {
  const U = ARS.util;
  const D = ARS.data;
  const { esc, ICONS } = U;

  const PAGE = 100;
  const state = {
    root: null,
    rows: [],
    offset: 0,
    exhausted: false,
    loading: false,
    filters: { status: "open", peakOnly: false, text: "", tech: "" },
  };

  function filtered() {
    const f = state.filters;
    return state.rows.filter((r) => {
      const techId = D.technicianFor(r);
      if (f.tech && (f.tech === "none" ? techId != null : String(techId) !== f.tech)) return false;
      if (f.text) {
        const hay = [
          r.source_order_id,
          U.personName(r.customer_first_name, r.customer_last_name),
          r.brand_name,
          r.model_name,
          r.fault_types,
          D.technicianName(techId),
        ]
          .join(" ")
          .toLowerCase();
        if (!f.text.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
      }
      return true;
    });
  }

  function shell() {
    const f = state.filters;
    const ref = D.refCache();
    if (!D.session.isManager && f.tech === "" && state.firstMount) {
      f.tech = String(D.session.technicianId);
    }
    state.firstMount = false;
    state.root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>Tickets</h1>
          <p class="muted">Search every work order by customer, vehicle, ticket number or technician.</p>
        </div>
        <form class="lookup js-lookup">
          <input type="text" class="js-lookup-id" placeholder="Ticket # (exact)" aria-label="Open ticket by number">
          <button class="btn">Open</button>
        </form>
      </div>
      <div class="toolbar">
        <label class="search">
          ${ICONS.search}
          <input type="search" class="js-search" placeholder="Customer, vehicle, fault, ticket #, technician…" value="${esc(f.text)}" aria-label="Search tickets">
        </label>
        <select class="js-status" aria-label="Status">
          <option value="open" ${f.status === "open" ? "selected" : ""}>All open</option>
          <option value="" ${f.status === "" ? "selected" : ""}>Any status</option>
          ${Object.keys(U.STATUS_LABELS).map((s) => `<option value="${s}" ${f.status === s ? "selected" : ""}>${esc(U.statusLabel(s))}</option>`).join("")}
        </select>
        <select class="js-tech" aria-label="Technician">
          <option value="">All technicians</option>
          <option value="none" ${f.tech === "none" ? "selected" : ""}>Unassigned</option>
          ${(ref ? ref.technicians : []).map((t) => `<option value="${t.technician_id}" ${f.tech === String(t.technician_id) ? "selected" : ""}>${esc(`${t.first_name} ${t.last_name}`)}</option>`).join("")}
        </select>
        <label class="toggle"><input type="checkbox" class="js-peak" ${f.peakOnly ? "checked" : ""}> Peak period only</label>
      </div>
      <div class="js-results"></div>`;

    const root = state.root;
    root.querySelector(".js-search").addEventListener("input", U.debounce((e) => {
      f.text = e.target.value.trim();
      renderResults();
    }, 150));
    root.querySelector(".js-status").addEventListener("change", (e) => {
      f.status = e.target.value;
      reload();
    });
    root.querySelector(".js-tech").addEventListener("change", (e) => {
      f.tech = e.target.value;
      renderResults();
    });
    root.querySelector(".js-peak").addEventListener("change", (e) => {
      f.peakOnly = e.target.checked;
      reload();
    });
    root.querySelector(".js-lookup").addEventListener("submit", (e) => {
      e.preventDefault();
      const id = root.querySelector(".js-lookup-id").value.trim();
      if (id) ARS.views.ticket.openDetail(id, { onChange: reload });
    });
  }

  function renderResults() {
    const box = state.root && state.root.querySelector(".js-results");
    if (!box) return;
    const rows = filtered();
    const closedView = !["open", "received", "inspected", "approved", "in_progress", "waiting_for_parts", "completed"].includes(state.filters.status);
    box.innerHTML = `
      <p class="muted small result-count">${rows.length} shown${rows.length !== state.rows.length ? ` (of ${state.rows.length} loaded)` : ""}${state.exhausted ? "" : " · more available"}</p>
      ${rows.length
        ? `<div class="table-wrap"><table class="data-table">
            <thead><tr>
              <th>Ticket</th><th>Customer</th><th>Vehicle</th><th>Issue</th><th>Status</th><th>Technician</th>
              <th>Checked in</th><th class="num">${closedView ? "Time in shop / turnaround" : "Time in shop"}</th><th class="num">Total</th><th>Flags</th>
            </tr></thead>
            <tbody>
              ${rows
                .map((r) => {
                  const open = U.OPEN_STATUSES.includes(r.current_status);
                  const techId = D.technicianFor(r);
                  return `<tr class="clickable" data-id="${esc(r.source_order_id)}" tabindex="0">
                    <td class="mono">${esc(r.source_order_id)}</td>
                    <td>${esc(U.personName(r.customer_first_name, r.customer_last_name))}</td>
                    <td>${esc([r.brand_name, r.model_name].filter(Boolean).join(" "))}</td>
                    <td>${esc(U.faultLabel(r))}</td>
                    <td>${ARS.views.ticket.statusBadge(r.current_status)}</td>
                    <td>${techId != null ? esc(D.technicianName(techId)) : '<span class="muted">—</span>'}</td>
                    <td class="nowrap">${esc(U.formatDateTime(r.opened_at))}</td>
                    <td class="num nowrap">${open
                      ? `<span class="time-chip" data-since="${esc(r.opened_at)}" data-age-color data-age="${U.ageLevel(U.hoursSince(r.opened_at))}"><span class="since-text">${U.formatDuration(U.hoursSince(r.opened_at))}</span></span>`
                      : esc(U.formatDuration(U.num(r.turnaround_hours)))}</td>
                    <td class="num">${esc(U.formatMoney(r.total_due))}</td>
                    <td><div class="flags-wrap">${ARS.views.ticket.flagTags(r)}</div></td>
                  </tr>`;
                })
                .join("")}
            </tbody>
          </table></div>`
        : ARS.ui.empty(state.loading ? "Loading…" : "No tickets match these filters.")}
      ${state.exhausted ? "" : `<div class="center"><button class="btn js-more" ${state.loading ? "disabled" : ""}>${state.loading ? "Loading…" : "Load more"}</button></div>`}`;

    box.querySelectorAll("tr[data-id]").forEach((tr) => {
      const open = () => ARS.views.ticket.openDetail(tr.dataset.id, { onChange: reload });
      tr.addEventListener("click", open);
      tr.addEventListener("keydown", (e) => {
        if (e.key === "Enter") open();
      });
    });
    const more = box.querySelector(".js-more");
    if (more) more.addEventListener("click", loadMore);
  }

  async function loadMore() {
    if (state.loading || state.exhausted) return;
    state.loading = true;
    renderResults();
    const f = state.filters;
    try {
      if (f.status === "open") {
        // "All open" = every open status (the backend filters one status at a time).
        const open = await D.openTickets({ peakOnly: f.peakOnly });
        state.rows = open.rows.sort((a, b) => new Date(b.opened_at) - new Date(a.opened_at));
        state.exhausted = true;
      } else {
        const res = await ARS.api.workOrders({ status: f.status || undefined, peakOnly: f.peakOnly, limit: PAGE, offset: state.offset });
        state.rows.push(...res.data);
        state.offset += res.data.length;
        state.exhausted = res.data.length < PAGE;
      }
    } catch (error) {
      state.loading = false;
      const box = state.root && state.root.querySelector(".js-results");
      if (box) {
        box.innerHTML = ARS.ui.errorBox(error);
        box.querySelector(".js-retry").addEventListener("click", reload);
      }
      return;
    }
    state.loading = false;
    renderResults();
  }

  function reload() {
    state.rows = [];
    state.offset = 0;
    state.exhausted = false;
    state.loading = false;
    loadMore();
  }

  ARS.views.tickets = {
    title: "Tickets",
    async mount(root) {
      state.root = root;
      state.firstMount = true;
      root.innerHTML = ARS.ui.loading();
      await D.reference().catch(() => null);
      if (state.root !== root) return;
      shell();
      reload();
    },
    unmount() {
      state.root = null;
    },
    refresh() {
      /* manual reload only, so a long search result isn't reset under the user */
    },
  };
})(window.ARS);
