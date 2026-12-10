// Scheduling strategy comparison: /api/scheduling/compare replays completed work
// orders under FIFO and under the weighted priority queue.
(function (ARS) {
  const U = ARS.util;
  const { esc } = U;

  const state = { root: null, data: null };

  const hours = (v) => (v == null ? "—" : `${U.formatNumber(v, 1)} h`);
  const pct = (v) => (v == null ? "—" : `${U.formatNumber(v, 1)}%`);

  // Percentage change from FIFO to weighted; negative = weighted is lower.
  function change(fifo, weighted) {
    if (fifo == null || weighted == null || fifo === 0) return null;
    return ((weighted - fifo) / fifo) * 100;
  }

  function deltaTile(label, fifo, weighted, { lowerIsBetter = true, format = hours } = {}) {
    const c = change(fifo, weighted);
    let verdict = "No difference";
    let tone = "";
    if (c !== null && Math.abs(c) >= 0.5) {
      const better = lowerIsBetter ? c < 0 : c > 0;
      tone = better ? "good" : "critical";
      verdict = `${c < 0 ? "▼" : "▲"} ${Math.abs(c).toFixed(1)}% ${c < 0 ? "lower" : "higher"} with weighted priority (${better ? "better" : "worse"})`;
    }
    return `<div class="tile">
      <div class="tile-label">${esc(label)}</div>
      <div class="tile-pair">
        <div><span class="pair-label"><span class="swatch swatch-1"></span>FIFO</span><strong>${esc(format(fifo))}</strong></div>
        <div><span class="pair-label"><span class="swatch swatch-2"></span>Weighted</span><strong>${esc(format(weighted))}</strong></div>
      </div>
      <div class="tile-sub delta ${tone ? `delta-${tone}` : ""}">${esc(verdict)}</div>
    </div>`;
  }

  function render() {
    const d = state.data;
    const fifo = d.comparison.fifo;
    const weighted = d.comparison.weighted_priority;
    const a = fifo.metrics;
    const b = weighted.metrics;

    state.root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>Scheduling strategies</h1>
          <p class="muted">Our research question: which scheduling algorithm returns cars fastest? The backend replays
          <strong>${U.formatNumber(d.dataset_size)}</strong> completed work orders twice, once handing jobs to technicians in arrival order (FIFO), and once by weighted priority score.</p>
        </div>
        <button class="btn btn-ghost js-rerun">Re-run</button>
      </div>

      <div class="strategy-cards">
        <div class="strategy"><span class="swatch swatch-1"></span><div><strong>${esc(fifo.name)}</strong><p class="muted small">The next free technician takes whichever car arrived first.</p></div></div>
        <div class="strategy"><span class="swatch swatch-2"></span><div><strong>${esc(weighted.name)}</strong><p class="muted small">The next free technician takes the waiting car with the highest score: severity ×40, parts wait (up to +25), parts ready +10, overdue +20, rework +5.</p></div></div>
      </div>

      <div class="tiles">
        ${deltaTile("Avg. wait before work starts", a.average_wait_hours, b.average_wait_hours)}
        ${deltaTile("Avg. turnaround", a.average_turnaround_hours, b.average_turnaround_hours)}
        ${deltaTile("Avg. lateness vs. promised time", a.average_tardiness_hours, b.average_tardiness_hours)}
        ${deltaTile("Finished on time", a.on_time_percentage, b.on_time_percentage, { lowerIsBetter: false, format: pct })}
      </div>

      <div class="panels">
        <section class="panel">
          <header class="panel-head"><h2>All work orders</h2><span class="muted small">${U.formatNumber(a.work_orders)} jobs · hours, lower is better</span></header>
          <div class="js-all"></div>
        </section>
        <section class="panel">
          <header class="panel-head"><h2>Priority jobs</h2><span class="muted small">${U.formatNumber(a.priority_work_orders || 0)} jobs that are severe, overdue or rework</span></header>
          <div class="js-priority"></div>
        </section>
      </div>`;

    const series = [{ name: fifo.name }, { name: weighted.name }];
    ARS.charts.groupedBars(state.root.querySelector(".js-all"), {
      series,
      ariaLabel: "FIFO versus weighted priority, all work orders",
      groups: [
        { label: "Avg. wait", values: [a.average_wait_hours, b.average_wait_hours], format: hours },
        { label: "Avg. turnaround", values: [a.average_turnaround_hours, b.average_turnaround_hours], format: hours },
        { label: "Avg. lateness", values: [a.average_tardiness_hours, b.average_tardiness_hours], format: hours },
      ],
    });
    const priorityBox = state.root.querySelector(".js-priority");
    if (a.priority_work_orders) {
      ARS.charts.groupedBars(priorityBox, {
        series,
        ariaLabel: "FIFO versus weighted priority, priority jobs",
        groups: [
          { label: "Avg. wait", values: [a.priority_average_wait_hours, b.priority_average_wait_hours], format: hours },
          { label: "Avg. turnaround", values: [a.priority_average_turnaround_hours, b.priority_average_turnaround_hours], format: hours },
        ],
      });
    } else {
      priorityBox.innerHTML = ARS.ui.empty("No priority jobs in this dataset.");
    }
    state.root.querySelector(".js-rerun").addEventListener("click", () => {
      state.data = null;
      load();
    });
  }

  async function load() {
    if (!state.root) return;
    if (!state.data) state.root.innerHTML = ARS.ui.loading("Simulating both strategies over the dataset… this can take a moment.");
    try {
      state.data = await ARS.api.compare();
      if (state.root) render();
    } catch (error) {
      if (!state.root) return;
      state.root.innerHTML = ARS.ui.errorBox(error);
      state.root.querySelector(".js-retry").addEventListener("click", load);
    }
  }

  ARS.views.compare = {
    title: "Strategies",
    managerOnly: true,
    mount(root) {
      state.root = root;
      if (state.data) render();
      else load();
    },
    unmount() {
      state.root = null;
    },
    refresh() {
      /* the simulation is expensive; re-run on demand only */
    },
  };
})(window.ARS);
