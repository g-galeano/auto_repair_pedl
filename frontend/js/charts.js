// Dependency-free bar charts built from HTML. Each chart has a hover tooltip and a
// "View as table" toggle so values are never conveyed by bar length alone.
(function (ARS) {
  const { esc } = ARS.util;

  function tableToggle(headers, rows) {
    return `<details class="chart-table">
      <summary>View as table</summary>
      <table class="data-table compact">
        <thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
        <tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td class="${i ? "num" : ""}">${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody>
      </table>
    </details>`;
  }

  // Single-series horizontal bars, ranked. items: [{label, value, tip?}]
  function bars(container, { items, format = (v) => String(v), valueHeader = "Value", labelHeader = "Category", ariaLabel = "" }) {
    if (!items.length) {
      container.innerHTML = ARS.ui.empty("No data yet.");
      return;
    }
    const max = Math.max(...items.map((d) => d.value), 0) || 1;
    container.innerHTML = `
      <div class="hbars" role="img" aria-label="${esc(ariaLabel)}">
        ${items
          .map(
            (d) => `
          <div class="hbar-row" data-tip="<strong>${esc(d.label)}</strong><br>${esc(d.tip || format(d.value))}">
            <div class="hbar-label" title="${esc(d.label)}">${esc(d.label)}</div>
            <div class="hbar-track"><div class="hbar" style="width:${Math.max((d.value / max) * 100, d.value > 0 ? 1.5 : 0)}%"></div></div>
            <div class="hbar-value">${esc(format(d.value))}</div>
          </div>`
          )
          .join("")}
      </div>
      ${tableToggle([labelHeader, valueHeader], items.map((d) => [d.label, format(d.value)]))}`;
  }

  // Two-series grouped bars on one shared scale per group.
  // groups: [{label, values:[a, b], format?}], series: [{name}]
  function groupedBars(container, { groups, series, ariaLabel = "" }) {
    const legend = `<div class="legend">${series
      .map((s, i) => `<span class="legend-item"><span class="swatch swatch-${i + 1}"></span>${esc(s.name)}</span>`)
      .join("")}</div>`;
    container.innerHTML = `
      ${legend}
      <div class="gbars" role="img" aria-label="${esc(ariaLabel)}">
        ${groups
          .map((g) => {
            const fmt = g.format || ((v) => String(v));
            const max = Math.max(...g.values.map((v) => v || 0)) || 1;
            return `
            <div class="gbar-group">
              <div class="gbar-title">${esc(g.label)}</div>
              ${g.values
                .map(
                  (v, i) => `
                <div class="gbar-row" data-tip="<strong>${esc(series[i].name)}</strong><br>${esc(g.label)}: ${esc(fmt(v))}">
                  <div class="hbar-track"><div class="hbar series-${i + 1}" style="width:${Math.max(((v || 0) / max) * 100, v > 0 ? 1.5 : 0)}%"></div></div>
                  <div class="hbar-value">${esc(fmt(v))}</div>
                </div>`
                )
                .join("")}
            </div>`;
          })
          .join("")}
      </div>
      ${tableToggle(["Metric", ...series.map((s) => s.name)], groups.map((g) => [g.label, ...g.values.map((v) => (g.format || String)(v))]))}`;
  }

  ARS.charts = { bars, groupedBars };
})(window.ARS);
