// Ticket board: open tickets grouped into the four columns from the progress report.
// Drag a card to another column (or open it) to change its status.
(function (ARS) {
  const U = ARS.util;
  const D = ARS.data;
  const T = () => ARS.views.ticket;
  const { esc, ICONS } = U;

  const state = {
    rows: [],
    truncated: [],
    nextUp: [],
    filters: { text: "", tech: "", partsOnly: false, mineOnly: true },
    dragging: null,
    root: null,
  };

  function matches(row) {
    const f = state.filters;
    const techId = D.technicianFor(row);
    if (!D.session.isManager && f.mineOnly && String(techId) !== String(D.session.technicianId)) {
      // Technicians see their own jobs, plus unassigned cars waiting in line so they can pick one up.
      const unassignedWaiting = techId == null && ["received", "inspected", "approved"].includes(row.current_status);
      if (!unassignedWaiting) return false;
    }
    if (D.session.isManager && f.tech) {
      if (f.tech === "none" ? techId != null : String(techId) !== f.tech) return false;
    }
    if (f.partsOnly && !D.partsInfo(row).needed) return false;
    if (f.text) {
      const haystack = [
        row.source_order_id,
        U.personName(row.customer_first_name, row.customer_last_name),
        row.brand_name,
        row.model_name,
        row.fault_types,
        D.technicianName(techId),
      ]
        .join(" ")
        .toLowerCase();
      if (!f.text.toLowerCase().split(/\s+/).every((word) => haystack.includes(word))) return false;
    }
    return true;
  }

  function toolbarHtml() {
    const f = state.filters;
    const ref = D.refCache();
    const techOptions = ref
      ? ref.technicians.map((t) => `<option value="${t.technician_id}" ${f.tech === String(t.technician_id) ? "selected" : ""}>${esc(`${t.first_name} ${t.last_name}`)}</option>`).join("")
      : "";
    return `
      <div class="toolbar">
        <label class="search">
          ${ICONS.search}
          <input type="search" class="js-search" placeholder="Search customer, vehicle, ticket #, technician…" value="${esc(f.text)}" aria-label="Search tickets">
        </label>
        ${D.session.isManager
          ? `<select class="js-tech-filter" aria-label="Filter by technician">
              <option value="">All technicians</option>
              <option value="none" ${f.tech === "none" ? "selected" : ""}>Unassigned</option>
              ${techOptions}
            </select>`
          : `<label class="toggle"><input type="checkbox" class="js-mine" ${f.mineOnly ? "checked" : ""}> My jobs + open queue</label>`}
        <label class="toggle"><input type="checkbox" class="js-parts" ${f.partsOnly ? "checked" : ""}> Parts needed only</label>
        <span class="spacer"></span>
        <span class="updated muted js-updated"></span>
        <button class="btn btn-ghost js-refresh" title="Refresh now">${ICONS.refresh}Refresh</button>
      </div>`;
  }

  function nextUpHtml() {
    const items = state.nextUp.filter(matches).slice(0, 3);
    if (!items.length) return "";
    return `
      <section class="next-up" aria-label="Next jobs to service">
        <div class="next-up-title">${ICONS.bolt}<strong>Up next</strong><span class="muted">from the weighted priority queue</span><a href="#/queue" class="link">Full queue →</a></div>
        <ol class="next-up-list">
          ${items
            .map((r, i) => {
              const claim = D.claimCheck(r);
              const canStart = U.canTransition(r.current_status, "in_progress") && claim.ok;
              return `
              <li class="next-up-item" data-id="${esc(r.source_order_id)}">
                <span class="rank">${i + 1}</span>
                <div class="next-up-main">
                  <div><strong>${esc(U.vehicleLabel(r))}</strong> <span class="muted">${esc(r.source_order_id)}</span></div>
                  <div class="muted small">${esc(U.faultLabel(r))} · waiting <span data-since="${esc(r.opened_at)}"><span class="since-text">${U.formatDuration(U.hoursSince(r.opened_at))}</span></span></div>
                </div>
                ${canStart
                  ? `<button class="btn btn-small btn-primary js-start" data-id="${esc(r.source_order_id)}">${D.session.isManager ? "Start" : "Claim &amp; start"}</button>`
                  : `<span class="muted small">${esc(claim.ok ? U.statusLabel(r.current_status) : claim.reason)}</span>`}
              </li>`;
            })
            .join("")}
        </ol>
      </section>`;
  }

  function columnsHtml() {
    const visible = state.rows.filter(matches);
    const oldest = D.oldestIds(state.rows);
    return `
      <div class="board">
        ${U.BOARD_COLUMNS.map((col) => {
          const rows = visible
            .filter((r) => col.statuses.includes(r.current_status))
            .sort((a, b) => new Date(a.opened_at) - new Date(b.opened_at)); // oldest first so nothing is forgotten
          const truncated = col.statuses.some((s) => state.truncated.includes(s));
          return `
            <section class="column column-${col.key}" data-col="${col.key}" aria-label="${esc(col.title)}">
              <header class="column-head">
                <span class="column-dot"></span>
                <h2>${esc(col.title)}</h2>
                <span class="count">${rows.length}${truncated ? "+" : ""}</span>
              </header>
              <div class="column-body">
                ${rows.length ? rows.map((r) => T().card(r, { oldest: oldest.has(r.source_order_id), draggable: true })).join("") : `<div class="column-empty">No tickets</div>`}
              </div>
            </section>`;
        }).join("")}
      </div>`;
  }

  function render() {
    const root = state.root;
    if (!root) return;
    const focused = document.activeElement && document.activeElement.classList.contains("js-search");
    const caret = focused ? document.activeElement.selectionStart : null;
    root.innerHTML = `
      <div class="page-head">
        <div>
          <h1>Ticket board</h1>
          <p class="muted">${state.rows.length} car${state.rows.length === 1 ? "" : "s"} in the shop${(() => {
            const shown = state.rows.filter(matches).length;
            return shown !== state.rows.length ? ` (${shown} shown)` : "";
          })()} · drag a card to move it, or click it for details</p>
        </div>
        <button class="btn btn-primary js-new">${ICONS.plus}Check in a car</button>
      </div>
      ${toolbarHtml()}
      ${nextUpHtml()}
      ${columnsHtml()}`;
    wire();
    updateStamp();
    if (focused) {
      const input = root.querySelector(".js-search");
      input.focus();
      input.setSelectionRange(caret, caret);
    }
  }

  function updateStamp() {
    const el = state.root && state.root.querySelector(".js-updated");
    if (el && state.loadedAt) el.textContent = `Updated ${state.loadedAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  }

  function findRow(id) {
    return state.rows.find((r) => r.source_order_id === id) || state.nextUp.find((r) => r.source_order_id === id);
  }

  async function move(row, target) {
    let notes = null;
    if (target === "in_progress") {
      const claim = D.claimCheck(row);
      if (!claim.ok) {
        ARS.ui.toast(`${row.source_order_id}: ${claim.reason}`, "error");
        return;
      }
    }
    if (target === "waiting_for_parts") {
      const current = D.partsInfo(row).note;
      const note = await ARS.ui.prompt({
        title: `Parts needed for ${row.source_order_id}`,
        label: "Which parts need to be ordered?",
        placeholder: "e.g. alternator, serpentine belt",
        initial: current,
        confirmLabel: "Mark waiting on parts",
      });
      if (note === null) return;
      ARS.store.setOverlay(row.source_order_id, { partsNeeded: true, partsNote: note });
      notes = note ? `Parts needed: ${note}` : null;
    }
    try {
      await D.changeStatus(row, target, { notes });
    } catch (_) {
      /* toast already shown */
    }
    load();
  }

  function wire() {
    const root = state.root;
    const f = state.filters;
    const rerender = U.debounce(render, 150);

    root.querySelector(".js-new").addEventListener("click", () => ARS.views.newTicket.open({ onCreated: load }));
    root.querySelector(".js-refresh").addEventListener("click", load);
    root.querySelector(".js-search").addEventListener("input", (e) => {
      f.text = e.target.value.trim();
      rerender();
    });
    const techFilter = root.querySelector(".js-tech-filter");
    if (techFilter) techFilter.addEventListener("change", (e) => { f.tech = e.target.value; render(); });
    const mine = root.querySelector(".js-mine");
    if (mine) mine.addEventListener("change", (e) => { f.mineOnly = e.target.checked; render(); });
    root.querySelector(".js-parts").addEventListener("change", (e) => { f.partsOnly = e.target.checked; render(); });

    root.querySelectorAll(".js-start").forEach((btn) =>
      btn.addEventListener("click", () => {
        btn.disabled = true;
        move(findRow(btn.dataset.id), "in_progress");
      })
    );
    root.querySelectorAll(".next-up-item").forEach((li) =>
      li.addEventListener("click", (e) => {
        if (!e.target.closest("button")) T().openDetail(li.dataset.id, { onChange: load });
      })
    );

    // Cards: click / Enter opens the detail dialog.
    root.querySelectorAll(".card").forEach((cardEl) => {
      cardEl.addEventListener("click", () => T().openDetail(cardEl.dataset.id, { onChange: load }));
      cardEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          T().openDetail(cardEl.dataset.id, { onChange: load });
        }
      });
      cardEl.addEventListener("dragstart", (e) => {
        state.dragging = findRow(cardEl.dataset.id);
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", cardEl.dataset.id);
        cardEl.classList.add("dragging");
        root.querySelectorAll(".column").forEach((colEl) => {
          const col = U.BOARD_COLUMNS.find((c) => c.key === colEl.dataset.col);
          const allowed = col.dropStatus && U.canTransition(state.dragging.current_status, col.dropStatus);
          colEl.classList.add(allowed ? "drop-ok" : "drop-no");
        });
      });
      cardEl.addEventListener("dragend", () => {
        state.dragging = null;
        cardEl.classList.remove("dragging");
        root.querySelectorAll(".column").forEach((c) => c.classList.remove("drop-ok", "drop-no", "drop-hover"));
      });
    });

    root.querySelectorAll(".column").forEach((colEl) => {
      const col = U.BOARD_COLUMNS.find((c) => c.key === colEl.dataset.col);
      colEl.addEventListener("dragover", (e) => {
        if (state.dragging && col.dropStatus && U.canTransition(state.dragging.current_status, col.dropStatus)) {
          e.preventDefault();
          colEl.classList.add("drop-hover");
        }
      });
      colEl.addEventListener("dragleave", (e) => {
        if (!colEl.contains(e.relatedTarget)) colEl.classList.remove("drop-hover");
      });
      colEl.addEventListener("drop", (e) => {
        e.preventDefault();
        const row = state.dragging;
        if (row && col.dropStatus && U.canTransition(row.current_status, col.dropStatus)) move(row, col.dropStatus);
      });
    });
  }

  async function load() {
    if (!state.root) return;
    if (!state.rows.length) state.root.innerHTML = ARS.ui.loading("Loading the board…");
    try {
      await D.reference().catch(() => null);
      const [open, queue] = await Promise.all([
        D.openTickets(),
        ARS.api.priorityQueue(10).catch(() => ({ data: [] })),
      ]);
      state.rows = open.rows;
      state.truncated = open.truncated;
      state.nextUp = queue.data;
      state.loadedAt = new Date();
      if (state.dragging || !state.root) return;
      render();
    } catch (error) {
      if (!state.root) return;
      state.root.innerHTML = ARS.ui.errorBox(error);
      state.root.querySelector(".js-retry").addEventListener("click", load);
    }
  }

  ARS.views.board = {
    title: "Board",
    mount(root) {
      state.root = root;
      state.filters.mineOnly = true;
      load();
    },
    unmount() {
      state.root = null;
    },
    refresh() {
      if (!state.dragging) load();
    },
  };
})(window.ARS);
