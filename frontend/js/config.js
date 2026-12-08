// Global namespace for the app. Plain <script> files (no build step) attach to it,
// so index.html works both from a static server and when opened directly.
window.ARS = window.ARS || {};

ARS.config = {
  // Where the Flask backend runs (matches FLASK_HOST / FLASK_PORT in backend/.env.example).
  // Can be changed at runtime from the Settings dialog.
  DEFAULT_API_BASE: "http://127.0.0.1:5000",

  // How often open screens re-fetch so several people's screens stay in sync.
  REFRESH_MS: 30000,

  // /api/work-orders caps `limit` at 100, so the board pages through each status.
  PAGE_SIZE: 100,
  MAX_PAGES_PER_STATUS: 10,

  // Time-in-shop thresholds (hours) for the colored age chip on each ticket.
  AGING_HOURS: 24,
  OLD_HOURS: 72,

  // How many of the longest-waiting open tickets get the "Oldest" highlight.
  OLDEST_HIGHLIGHT_COUNT: 3,
};
