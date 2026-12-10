// App shell: navigation, role switching, connection status, settings, auto-refresh.
(function (ARS) {
  const U = ARS.util;
  const D = ARS.data;
  const S = ARS.store;
  const { esc, ICONS } = U;

  const ROUTES = {
    dashboard: () => ARS.views.dashboard,
    board: () => ARS.views.board,
    queue: () => ARS.views.queue,
    tickets: () => ARS.views.tickets,
    compare: () => ARS.views.compare,
  };
  const NAV = [
    { key: "dashboard", label: "Dashboard" },
    { key: "board", label: "Board" },
    { key: "queue", label: "Next jobs" },
    { key: "tickets", label: "Tickets" },
    { key: "compare", label: "Strategies" },
  ];

  let current = null;
  let currentKey = null;
  const $ = (sel) => document.querySelector(sel);

  function defaultRoute() {
    return D.session.isManager ? "dashboard" : "board";
  }

  function allowed(key) {
    const view = ROUTES[key] && ROUTES[key]();
    return view && (!view.managerOnly || D.session.isManager);
  }

  function renderNav() {
    $("#nav").innerHTML = NAV.filter((n) => allowed(n.key))
      .map((n) => `<a href="#/${n.key}" class="${n.key === currentKey ? "active" : ""}" ${n.key === currentKey ? 'aria-current="page"' : ""}>${esc(n.label)}</a>`)
      .join("");
  }

  function route() {
    let key = (location.hash.replace(/^#\/?/, "").split("?")[0] || "").trim();
    if (!allowed(key)) {
      key = defaultRoute();
      if (location.hash !== `#/${key}`) {
        location.replace(`#/${key}`);
        return;
      }
    }
    if (current && current.unmount) current.unmount();
    ARS.ui.closeAllModals();
    currentKey = key;
    current = ROUTES[key]();
    renderNav();
    const root = $("#view");
    root.innerHTML = "";
    document.title = `${current.title} · PEDL`;
    current.mount(root);
  }

  function rerender() {
    if (current && current.unmount) current.unmount();
    current = null;
    route();
  }

  // ---------- role switcher ----------
  function renderRole() {
    const ref = D.refCache();
    const sel = $("#role");
    const value = D.session.isManager ? "manager" : `tech:${S.settings.technicianId}`;
    sel.innerHTML = `
      <option value="manager">Manager</option>
      ${ref && ref.technicians.length
        ? `<optgroup label="Technician">${ref.technicians
            .map((t) => `<option value="tech:${t.technician_id}">${esc(`${t.first_name} ${t.last_name}`)}${t.technician_level ? ` (${esc(t.technician_level)})` : ""}</option>`)
            .join("")}</optgroup>`
        : ""}`;
    sel.value = value;
    if (sel.value !== value) {
      // Saved technician no longer exists (or reference data failed): fall back to manager.
      S.saveSettings({ role: "manager", technicianId: null });
      sel.value = "manager";
    }
    document.body.dataset.role = D.session.isManager ? "manager" : "technician";
  }

  function onRoleChange(e) {
    const v = e.target.value;
    if (v === "manager") S.saveSettings({ role: "manager", technicianId: null });
    else S.saveSettings({ role: "technician", technicianId: Number(v.split(":")[1]) });
    document.body.dataset.role = D.session.isManager ? "manager" : "technician";
    ARS.ui.toast(D.session.isManager ? "Manager view: every ticket, reassign work" : `Technician view: ${D.technicianName(D.session.technicianId)}`);
    if (!allowed(currentKey)) location.hash = `#/${defaultRoute()}`;
    else rerender();
  }

  // ---------- connection status ----------
  async function checkHealth() {
    const dot = $("#conn");
    const banner = $("#banner");
    if (S.settings.mock) {
      dot.dataset.state = "demo";
      dot.innerHTML = `<span class="dot"></span>Demo data`;
      dot.title = "Using built-in demo data. Open Settings to connect to the backend.";
      banner.hidden = true;
      return true;
    }
    try {
      await ARS.api.health();
      dot.dataset.state = "ok";
      dot.innerHTML = `<span class="dot"></span>Connected`;
      dot.title = `Backend: ${S.settings.apiBase}`;
      banner.hidden = true;
      return true;
    } catch (error) {
      dot.dataset.state = "down";
      dot.innerHTML = `<span class="dot"></span>Offline`;
      dot.title = error.message;
      banner.hidden = false;
      banner.innerHTML = `
        <span><strong>Backend unavailable.</strong> ${esc(error.message)}</span>
        <span class="spacer"></span>
        <button class="btn btn-small js-demo">Use demo data</button>
        <button class="btn btn-small btn-ghost js-settings">Settings</button>`;
      banner.querySelector(".js-demo").addEventListener("click", () => switchMode(true));
      banner.querySelector(".js-settings").addEventListener("click", openSettings);
      return false;
    }
  }

  async function switchMode(mock, apiBase) {
    S.saveSettings(apiBase ? { mock, apiBase } : { mock });
    D.resetReference();
    await checkHealth();
    await D.reference().catch(() => null);
    renderRole();
    rerender();
  }

  // ---------- settings ----------
  function openSettings() {
    ARS.ui.openModal({
      title: "Settings",
      body: `
        <div class="form-grid">
          <label class="field span-2"><span>Backend URL</span>
            <input class="js-api" type="url" value="${esc(S.settings.apiBase)}" placeholder="${esc(ARS.config.DEFAULT_API_BASE)}">
          </label>
          <label class="field checkbox span-2"><input class="js-mock" type="checkbox" ${S.settings.mock ? "checked" : ""}>
            <span>Use built-in demo data (no backend or database needed)</span></label>
          <label class="field checkbox span-2"><input class="js-auto" type="checkbox" ${S.settings.autoRefresh ? "checked" : ""}>
            <span>Auto-refresh every ${ARS.config.REFRESH_MS / 1000}s so screens stay in sync</span></label>
        </div>
        <div class="settings-danger">
          <p class="hint">Technician assignments, parts lists and shop notes are stored in this browser until the backend supports editing tickets.</p>
          <button class="btn btn-small btn-danger-ghost js-clear">Clear locally saved ticket edits</button>
        </div>`,
      actions: [
        { label: "Cancel", onClick: (m) => m.close() },
        {
          label: "Save",
          variant: "primary",
          onClick: (m) => {
            const apiBase = m.body.querySelector(".js-api").value.trim() || ARS.config.DEFAULT_API_BASE;
            const mock = m.body.querySelector(".js-mock").checked;
            S.saveSettings({ autoRefresh: m.body.querySelector(".js-auto").checked });
            m.close();
            switchMode(mock, apiBase);
          },
        },
      ],
    }).body.querySelector(".js-clear").addEventListener("click", (e) => {
      if (confirm("Remove all locally saved technician assignments, parts lists and notes?")) {
        S.clearOverlay();
        e.target.textContent = "Cleared";
        e.target.disabled = true;
        rerender();
      }
    });
  }

  // ---------- boot ----------
  async function boot() {
    $("#settings-btn").innerHTML = ICONS.gear;
    $("#settings-btn").addEventListener("click", openSettings);
    $("#role").addEventListener("change", onRoleChange);

    await checkHealth();
    await D.reference().catch(() => null);
    renderRole();
    window.addEventListener("hashchange", route);
    route();

    setInterval(() => {
      if (!S.settings.autoRefresh || document.hidden || ARS.ui.isModalOpen() || !current) return;
      if (current.refresh) current.refresh();
    }, ARS.config.REFRESH_MS);

    // Re-check the connection now and then, so the banner clears once the backend comes up.
    setInterval(() => {
      if (!document.hidden && !S.settings.mock && $("#conn").dataset.state === "down") {
        checkHealth().then((up) => {
          if (up) switchMode(false);
        });
      }
    }, 15000);
  }

  document.addEventListener("DOMContentLoaded", boot);
})(window.ARS);
