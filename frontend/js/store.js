// Browser-side persistence:
//  - settings: API URL, demo mode, current role
//  - overlay: per-ticket details the backend has no endpoint for yet
//    (technician reassignment, parts-needed note, shop notes). Keyed by source_order_id.
(function (ARS) {
  const SETTINGS_KEY = "ars.settings.v1";
  const OVERLAY_KEY = "ars.overlay.v1";

  function read(key, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return value == null ? fallback : value;
    } catch (_) {
      return fallback;
    }
  }

  function write(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {
      /* storage full or disabled: the app still works, edits just don't persist */
    }
  }

  const settings = Object.assign(
    {
      apiBase: ARS.config.DEFAULT_API_BASE,
      mock: false,
      role: "manager",
      technicianId: null,
      autoRefresh: true,
    },
    read(SETTINGS_KEY, {})
  );

  // ?mock=1 / ?mock=0 in the URL overrides demo mode for this page load only.
  const mockParam = new URLSearchParams(location.search).get("mock");
  if (mockParam === "1") settings.mock = true;
  if (mockParam === "0") settings.mock = false;

  // Demo-mode edits are kept apart from edits made against the real backend.
  const overlayKey = () => OVERLAY_KEY + (settings.mock ? ".demo" : "");

  ARS.store = {
    settings,

    saveSettings(patch) {
      Object.assign(settings, patch);
      write(SETTINGS_KEY, settings);
    },

    overlay(sourceOrderId) {
      return read(overlayKey(), {})[sourceOrderId] || {};
    },

    setOverlay(sourceOrderId, patch) {
      const all = read(overlayKey(), {});
      all[sourceOrderId] = Object.assign({}, all[sourceOrderId], patch, {
        updatedAt: new Date().toISOString(),
      });
      write(overlayKey(), all);
      return all[sourceOrderId];
    },

    clearOverlay() {
      localStorage.removeItem(overlayKey());
    },
  };
})(window.ARS);
