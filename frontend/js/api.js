// One function per backend endpoint (see backend/README.md).
// In demo mode the same calls are answered by js/mock.js instead of the network.
(function (ARS) {
  class ApiError extends Error {
    constructor(message, status, data) {
      super(message);
      this.status = status;
      this.data = data;
    }
  }

  function queryString(query) {
    const params = new URLSearchParams();
    Object.entries(query || {}).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") params.set(key, String(value));
    });
    const s = params.toString();
    return s ? `?${s}` : "";
  }

  async function request(method, path, { query, body } = {}) {
    let status;
    let data;

    if (ARS.store.settings.mock) {
      ({ status, data } = await ARS.mock.handle(method, path, query || {}, body));
    } else {
      const base = ARS.store.settings.apiBase.replace(/\/+$/, "");
      let response;
      try {
        response = await fetch(base + path + queryString(query), {
          method,
          headers: body ? { "Content-Type": "application/json" } : undefined,
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch (_) {
        throw new ApiError(`Can't reach the backend at ${base}. Is the Flask server running?`, 0, null);
      }
      status = response.status;
      data = await response.json().catch(() => null);
    }

    if (status < 200 || status >= 300) {
      const message =
        (data && [data.error, data.message].filter(Boolean).join(": ")) || `Request failed (HTTP ${status})`;
      throw new ApiError(message, status, data);
    }
    return data;
  }

  ARS.ApiError = ApiError;

  ARS.api = {
    health: () => request("GET", "/api/health"),

    dashboard: () => request("GET", "/api/dashboard"),

    workOrders: ({ status, peakOnly, limit = 25, offset = 0 } = {}) =>
      request("GET", "/api/work-orders", {
        query: { status, peak_only: peakOnly ? "true" : undefined, limit, offset },
      }),

    workOrder: (sourceOrderId) => request("GET", `/api/work-orders/${encodeURIComponent(sourceOrderId)}`),

    createWorkOrder: (payload) => request("POST", "/api/work-orders", { body: payload }),

    updateStatus: (sourceOrderId, status, { notes, changedBy } = {}) =>
      request("PATCH", `/api/work-orders/${encodeURIComponent(sourceOrderId)}/status`, {
        body: { status, notes: notes || null, changed_by: changedBy == null ? null : changedBy },
      }),

    vehicles: ({ limit = 100, offset = 0 } = {}) => request("GET", "/api/vehicles", { query: { limit, offset } }),

    referenceData: () => request("GET", "/api/reference-data"),

    priorityQueue: (limit = 25) => request("GET", "/api/scheduling/priority-queue", { query: { limit } }),

    compare: () => request("GET", "/api/scheduling/compare"),
  };
})(window.ARS);
