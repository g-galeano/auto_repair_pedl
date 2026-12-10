// Next-job prioritization: /api/scheduling/priority-queue, highest score first.
(function (ARS) {
  const U = ARS.util;
  const D = ARS.data;
  const { esc, ICONS } = U;

  const state = { root: null, limit: 25, data: null };

  function factors(r) {
    const out = [];
    const sev = U.num(r.severity_rank);
    if (sev != null) out.push(`<span class="factor" title="Highest fault severity on the ticket">Severity ${sev}</span>`);
    out.push(r.parts_ready
      ? `<span class="factor factor-good" title="All parts on hand">Parts ready</span>`
      : `<span class="factor factor-warn" title="Waiting on parts">${ICONS.box}Parts pending</span>`);
    if (U.num(r.parts_wait_hours) > 0) out.push(`<span class="factor" title="Hours spent waiting on parts">${esc(U.formatHours(r.parts_wait_hours))} parts wait</span>`);
    if (r.timeout_flag) out.push(`<span class="factor factor-critical">${ICONS.alert}Overdue</span>`);
    if (r.rework_flag) out.push(`<span class="factor factor-serious">${ICONS.redo}Rework</span>`);
    return out.join("");
  }

  function render() {
    const rows = state.data ? state.data.data : [];
    const maxScore = Math.max(...rows.map((r) => U.num(r.priority_score) || 0), 1);
    state.root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>Next-job queue</h1>
          <p class="muted">Cars ranked by the backend's weighted priority score: fault severity, parts status, overdue and rework flags, and how long the car has waited. The top row is the next car to service.</p>
        </div>
        <label class="field-inline">Show
          <select class="js-limit">${[10, 25, 50, 100].map((n) => `<option ${n === state.limit ? "selected" : ""}>${n}</option>`).join("")}</select>
        </label>
      </div>
      ${rows.length
        ? `<ol class="queue">
            ${rows
              .map((r, i) => {
                const score = U.num(r.priority_score) || 0;
                const claim = D.claimCheck(r);
                const canStart = U.canTransition(r.current_status, "in_progress") && claim.ok;
                const techId = D.technicianFor(r);
                return `
                <li class="queue-item ${i === 0 ? "queue-first" : ""}" data-id="${esc(r.source_order_id)}">
                  <span class="rank">${i + 1}</span>
                  <div class="queue-main">
                    <div class="queue-line">
                      <strong>${esc(U.vehicleLabel(r))}</strong>
                      <span class="muted">${esc(r.source_order_id)} · ${esc(U.personName(r.customer_first_name, r.customer_last_name))}</span>
                      ${ARS.views.ticket.statusBadge(r.current_status)}
                    </div>
                    <div class="queue-line small">${esc(U.faultLabel(r))}</div>
                    <div class="factors">${factors(r)}</div>
                  </div>
                  <div class="queue-side">
                    <div class="score" data-tip="<strong>Priority score</strong><br>${esc(score.toFixed(2))}">
                      <div class="score-num">${esc(score.toFixed(1))}</div>
                      <div class="score-track"><div class="score-bar" style="width:${(score / maxScore) * 100}%"></div></div>
                    </div>
                    <div class="small muted">waiting <span data-since="${esc(r.opened_at)}"><span class="since-text">${U.formatDuration(U.hoursSince(r.opened_at))}</span></span></div>
                    <div class="small">${techId != null ? `${ICONS.user}${esc(D.technicianName(techId, { short: true }))}` : '<span class="muted">Unassigned</span>'}</div>
                    ${canStart
                      ? `<button class="btn btn-small btn-primary js-start" data-id="${esc(r.source_order_id)}">${D.session.isManager ? "Start" : "Claim &amp; start"}</button>`
                      : !claim.ok ? `<span class="small muted">${esc(claim.reason)}</span>` : ""}
                  </div>
                </li>`;
              })
              .join("")}
          </ol>`
        : ARS.ui.empty("The queue is empty: no cars are waiting.")}`;

    state.root.querySelector(".js-limit").addEventListener("change", (e) => {
      state.limit = Number(e.target.value);
      load();
    });
    state.root.querySelectorAll(".js-start").forEach((btn) =>
      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        btn.disabled = true;
        const row = rows.find((r) => r.source_order_id === btn.dataset.id);
        try {
          await D.changeStatus(row, "in_progress");
        } catch (_) {
          /* toast shown */
        }
        load();
      })
    );
    state.root.querySelectorAll(".queue-item").forEach((li) =>
      li.addEventListener("click", () => ARS.views.ticket.openDetail(li.dataset.id, { onChange: load }))
    );
  }

  async function load() {
    if (!state.root) return;
    if (!state.data) state.root.innerHTML = ARS.ui.loading("Ranking the queue…");
    try {
      await D.reference().catch(() => null);
      state.data = await ARS.api.priorityQueue(state.limit);
      if (state.root) render();
    } catch (error) {
      if (!state.root) return;
      state.root.innerHTML = ARS.ui.errorBox(error);
      state.root.querySelector(".js-retry").addEventListener("click", load);
    }
  }

  ARS.views.queue = {
    title: "Queue",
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
