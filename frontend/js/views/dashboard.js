// Manager dashboard: open tickets, average time in shop, cars waiting on parts,
// plus shop-wide history from /api/dashboard.
(function (ARS) {
  const U = ARS.util;
  const D = ARS.data;
  const { esc, ICONS } = U;

  const state = { root: null };

  function tile(label, value, sub = "", { tone = "", href = "" } = {}) {
    const tag = href ? "a" : "div";
    return `<${tag} class="tile ${tone ? `tile-${tone}` : ""}" ${href ? `href="${href}"` : ""}>
      <div class="tile-label">${esc(label)}</div>
      <div class="tile-value">${value}</div>
      ${sub ? `<div class="tile-sub">${sub}</div>` : ""}
    </${tag}>`;
  }

  function render(dash, open) {
    const counts = {};
    dash.status_breakdown.forEach((s) => {
      counts[s.status] = Number(s.order_count);
    });
    // Counts come from /api/dashboard (whole database); ages come from the loaded open tickets.
    const openCount = U.OPEN_STATUSES.reduce((sum, s) => sum + (counts[s] || 0), 0);
    const ages = open.rows.map((r) => U.hoursSince(r.opened_at)).filter((h) => h !== null);
    const avgAge = ages.length ? ages.reduce((a, b) => a + b, 0) / ages.length : null;
    const waitingParts = counts.waiting_for_parts || 0;
    const flaggedParts = open.rows.filter((r) => r.current_status !== "waiting_for_parts" && D.partsInfo(r).needed).length;
    const s = dash.summary || {};

    const longest = open.rows
      .slice()
      .sort((a, b) => new Date(a.opened_at) - new Date(b.opened_at))
      .slice(0, 6);

    const techLoad = {};
    open.rows.forEach((r) => {
      const id = D.technicianFor(r);
      const key = id == null ? "none" : String(id);
      techLoad[key] = (techLoad[key] || 0) + 1;
    });

    state.root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>Shop dashboard</h1>
          <p class="muted">Live view of the shop floor, then history across all work orders.</p>
        </div>
        <button class="btn btn-primary js-new">${ICONS.plus}Check in a car</button>
      </div>

      <h2 class="section-title">Right now</h2>
      <div class="tiles">
        ${tile("Open tickets", U.formatNumber(openCount), `${counts.in_progress || 0} being worked on`, { href: "#/board" })}
        ${tile("Avg. time in shop", `<span>${U.formatDuration(avgAge)}</span>`, `across ${ages.length} open ticket${ages.length === 1 ? "" : "s"}`, { tone: avgAge != null && avgAge >= ARS.config.OLD_HOURS ? "critical" : avgAge != null && avgAge >= ARS.config.AGING_HOURS ? "warning" : "" })}
        ${tile("Waiting on parts", U.formatNumber(waitingParts), flaggedParts ? `+${flaggedParts} more flagged as needing parts` : "status: waiting on parts", { tone: waitingParts ? "warning" : "" })}
        ${tile("Ready for pickup", U.formatNumber(counts.completed || 0), "call the customer")}
      </div>

      <div class="panels">
        <section class="panel">
          <header class="panel-head"><h2>Longest in the shop</h2><a class="link" href="#/board">Board →</a></header>
          ${longest.length
            ? `<ul class="mini-list">
                ${longest
                  .map(
                    (r) => `<li class="mini-item" data-id="${esc(r.source_order_id)}">
                      <span class="time-chip" data-since="${esc(r.opened_at)}" data-age-color data-age="${U.ageLevel(U.hoursSince(r.opened_at))}">${ICONS.clock}<span class="since-text">${U.formatDuration(U.hoursSince(r.opened_at))}</span></span>
                      <div class="mini-main"><strong>${esc(U.vehicleLabel(r))}</strong><span class="muted small">${esc(r.source_order_id)} · ${esc(U.personName(r.customer_first_name, r.customer_last_name))}</span></div>
                      ${ARS.views.ticket.statusBadge(r.current_status)}
                    </li>`
                  )
                  .join("")}
              </ul>`
            : ARS.ui.empty("No open tickets.")}
        </section>
        <section class="panel">
          <header class="panel-head"><h2>Open tickets per technician</h2></header>
          <div class="js-tech-chart"></div>
        </section>
      </div>

      <h2 class="section-title">All work orders</h2>
      <div class="tiles tiles-6">
        ${tile("Total work orders", U.formatNumber(s.total_work_orders))}
        ${tile("Closed", U.formatNumber(s.closed_work_orders))}
        ${tile("Avg. turnaround", U.formatDuration(U.num(s.average_turnaround_hours)), "check-in to close")}
        ${tile("Avg. satisfaction", s.average_satisfaction != null ? `${U.formatNumber(s.average_satisfaction, 2)}<span class="tile-unit">/ 5</span>` : "—")}
        ${tile("Overdue orders", U.formatNumber(s.timeout_work_orders), "past promised time", { tone: U.num(s.timeout_work_orders) ? "serious" : "" })}
        ${tile("Total revenue", U.formatMoney(s.total_revenue), "sum of invoice totals")}
      </div>

      <div class="panels">
        <section class="panel">
          <header class="panel-head"><h2>Work orders by status</h2></header>
          <div class="js-status-chart"></div>
        </section>
        <section class="panel">
          <header class="panel-head"><h2>Most common faults</h2></header>
          <div class="js-fault-chart"></div>
        </section>
      </div>`;

    ARS.charts.bars(state.root.querySelector(".js-status-chart"), {
      items: dash.status_breakdown.map((x) => ({ label: U.statusLabel(x.status), value: Number(x.order_count) })),
      format: (v) => U.formatNumber(v),
      labelHeader: "Status",
      valueHeader: "Work orders",
      ariaLabel: "Work orders by status",
    });
    ARS.charts.bars(state.root.querySelector(".js-fault-chart"), {
      items: dash.fault_breakdown.map((x) => ({ label: x.fault_types || "No fault recorded", value: Number(x.order_count) })),
      format: (v) => U.formatNumber(v),
      labelHeader: "Fault",
      valueHeader: "Work orders",
      ariaLabel: "Most common fault types",
    });
    ARS.charts.bars(state.root.querySelector(".js-tech-chart"), {
      items: Object.entries(techLoad)
        .map(([id, n]) => ({ label: id === "none" ? "Unassigned" : D.technicianName(id), value: n }))
        .sort((a, b) => b.value - a.value),
      format: (v) => `${v} open`,
      labelHeader: "Technician",
      valueHeader: "Open tickets",
      ariaLabel: "Open tickets per technician",
    });

    state.root.querySelector(".js-new").addEventListener("click", () => ARS.views.newTicket.open({ onCreated: load }));
    state.root.querySelectorAll(".mini-item").forEach((li) =>
      li.addEventListener("click", () => ARS.views.ticket.openDetail(li.dataset.id, { onChange: load }))
    );
  }

  async function load() {
    if (!state.root) return;
    if (!state.root.querySelector(".tiles")) state.root.innerHTML = ARS.ui.loading("Loading dashboard…");
    try {
      await D.reference().catch(() => null);
      const [dash, open] = await Promise.all([ARS.api.dashboard(), D.openTickets()]);
      if (state.root) render(dash, open);
    } catch (error) {
      if (!state.root) return;
      state.root.innerHTML = ARS.ui.errorBox(error);
      state.root.querySelector(".js-retry").addEventListener("click", load);
    }
  }

  ARS.views.dashboard = {
    title: "Dashboard",
    managerOnly: true,
    mount(root) {
      state.root = root;
      load();
    },
    unmount() {
      state.root = null;
    },
    refresh: load,
  };
})(window.ARS);
