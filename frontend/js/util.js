// Shared helpers: status vocabulary, parsing of Flask's JSON, formatting.
(function (ARS) {
  // Status values and allowed transitions mirror update_work_order_status() in backend/app.py.
  const STATUS_LABELS = {
    received: "Received",
    inspected: "Inspected",
    approved: "Approved",
    in_progress: "In progress",
    waiting_for_parts: "Waiting on parts",
    completed: "Ready for pickup",
    closed: "Closed",
    cancelled: "Cancelled",
  };

  const TRANSITIONS = {
    received: ["inspected", "approved", "in_progress", "cancelled"],
    inspected: ["approved", "in_progress", "cancelled"],
    approved: ["in_progress", "cancelled"],
    in_progress: ["waiting_for_parts", "completed", "cancelled"],
    waiting_for_parts: ["in_progress", "completed", "cancelled"],
    completed: ["closed"],
    closed: [],
    cancelled: [],
  };

  // Button wording when moving a ticket to a status.
  const ACTION_LABELS = {
    inspected: "Mark inspected",
    approved: "Mark approved",
    in_progress: "Start work",
    waiting_for_parts: "Waiting on parts",
    completed: "Ready for pickup",
    closed: "Picked up — close ticket",
    cancelled: "Cancel ticket",
  };

  // The four board columns from the progress report.
  const BOARD_COLUMNS = [
    { key: "waiting", title: "Waiting / In queue", statuses: ["received", "inspected", "approved"], dropStatus: null },
    { key: "in_progress", title: "In progress", statuses: ["in_progress"], dropStatus: "in_progress" },
    { key: "parts", title: "Waiting on parts", statuses: ["waiting_for_parts"], dropStatus: "waiting_for_parts" },
    { key: "ready", title: "Ready for pickup", statuses: ["completed"], dropStatus: "completed" },
  ];

  const OPEN_STATUSES = ["received", "inspected", "approved", "in_progress", "waiting_for_parts", "completed"];

  // Flask serializes Postgres numeric (Decimal) as a string, e.g. "12.50".
  function num(value) {
    if (value === null || value === undefined || value === "") return null;
    const n = typeof value === "number" ? value : parseFloat(value);
    return Number.isFinite(n) ? n : null;
  }

  // Flask serializes datetimes as RFC 822 ("Mon, 08 Dec 2026 17:00:00 GMT"); Date parses that.
  function parseDate(value) {
    if (!value) return null;
    const d = value instanceof Date ? value : new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function hoursSince(value, now = Date.now()) {
    const d = parseDate(value);
    return d ? Math.max(0, (now - d.getTime()) / 3600000) : null;
  }

  function formatDuration(hours) {
    if (hours === null || hours === undefined || !Number.isFinite(hours)) return "—";
    const totalMinutes = Math.round(hours * 60);
    const days = Math.floor(totalMinutes / 1440);
    const h = Math.floor((totalMinutes % 1440) / 60);
    const m = totalMinutes % 60;
    if (days > 0) return `${days}d ${h}h`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
  }

  function formatHours(value, digits = 1) {
    const n = num(value);
    return n === null ? "—" : `${n.toFixed(digits)} h`;
  }

  function formatDateTime(value) {
    const d = parseDate(value);
    if (!d) return "—";
    return d.toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  }

  function formatMoney(value) {
    const n = num(value);
    return n === null ? "—" : n.toLocaleString(undefined, { style: "currency", currency: "USD" });
  }

  function formatNumber(value, digits = 0) {
    const n = num(value);
    return n === null ? "—" : n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function personName(first, last) {
    return [first, last].filter(Boolean).join(" ") || "Unknown customer";
  }

  function vehicleLabel(row) {
    return [row.model_year, row.brand_name, row.model_name].filter(Boolean).join(" ") || "Unknown vehicle";
  }

  // fault_types / fault_levels are parallel comma-separated lists from STRING_AGG.
  function faultLabel(row) {
    if (!row.fault_types) return "No fault recorded";
    const types = String(row.fault_types).split(", ");
    const levels = String(row.fault_levels || "").split(", ");
    return types.map((t, i) => (levels[i] ? `${t} · ${levels[i]}` : t)).join(", ");
  }

  function ageLevel(hours) {
    if (hours === null) return "fresh";
    if (hours >= ARS.config.OLD_HOURS) return "old";
    if (hours >= ARS.config.AGING_HOURS) return "aging";
    return "fresh";
  }

  function debounce(fn, ms) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }

  // Small inline icons (stroke = currentColor).
  const ICONS = {
    clock: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.25"/><path d="M8 4.5V8l2.5 1.5"/></svg>',
    user: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="5.5" r="2.75"/><path d="M2.75 14c.6-2.6 2.6-4 5.25-4s4.65 1.4 5.25 4"/></svg>',
    wrench: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.5 2.2a3.5 3.5 0 0 0-3.9 4.6L2.3 11.1a1.2 1.2 0 0 0 1.7 1.7l4.3-4.3a3.5 3.5 0 0 0 4.6-3.9l-2 2-1.6-.4-.4-1.6z"/></svg>',
    box: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 5 8 2.25 13.5 5v6L8 13.75 2.5 11z"/><path d="M2.5 5 8 7.75 13.5 5M8 7.75v6"/></svg>',
    alert: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.25 14.25 13.5H1.75z"/><path d="M8 6.5v3M8 11.5v.25"/></svg>',
    redo: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M12.5 4.5v3h-3"/><path d="M12.3 7.3A4.75 4.75 0 1 0 12.75 10"/></svg>',
    search: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.25"/><path d="m10.25 10.25 3.5 3.5"/></svg>',
    refresh: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M13.25 3.5v3h-3"/><path d="M13 6.25A5.25 5.25 0 1 0 13.25 9.5"/></svg>',
    plus: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>',
    gear: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.25"/><path d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.6 3.6l1.05 1.05M11.35 11.35l1.05 1.05M3.6 12.4l1.05-1.05M11.35 4.65l1.05-1.05"/></svg>',
    bolt: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9 1.75 3.5 9h4L7 14.25 12.5 7h-4z"/></svg>',
  };

  ARS.util = {
    STATUS_LABELS,
    TRANSITIONS,
    ACTION_LABELS,
    BOARD_COLUMNS,
    OPEN_STATUSES,
    ICONS,
    num,
    parseDate,
    hoursSince,
    formatDuration,
    formatHours,
    formatDateTime,
    formatMoney,
    formatNumber,
    esc,
    personName,
    vehicleLabel,
    faultLabel,
    ageLevel,
    debounce,
    canTransition: (from, to) => (TRANSITIONS[from] || []).includes(to),
    statusLabel: (s) => STATUS_LABELS[s] || s || "Unknown",
  };
})(window.ARS);
