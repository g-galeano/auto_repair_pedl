// Generic UI pieces: modal dialog, toasts, hover tooltip, live "time since" ticker.
(function (ARS) {
  const { esc } = ARS.util;

  // ---------- modal ----------
  let modalStack = [];

  function openModal({ title, body, actions = [], wide = false, onClose }) {
    const backdrop = document.createElement("div");
    backdrop.className = "modal-backdrop";
    backdrop.innerHTML = `
      <div class="modal ${wide ? "modal-wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <header class="modal-head">
          <h2>${esc(title)}</h2>
          <button class="icon-btn modal-x" aria-label="Close">×</button>
        </header>
        <div class="modal-body"></div>
        <footer class="modal-foot"></footer>
      </div>`;
    const bodyEl = backdrop.querySelector(".modal-body");
    if (typeof body === "string") bodyEl.innerHTML = body;
    else if (body) bodyEl.appendChild(body);

    const foot = backdrop.querySelector(".modal-foot");
    const handle = {
      el: backdrop,
      body: bodyEl,
      close() {
        if (!backdrop.isConnected) return;
        backdrop.remove();
        modalStack = modalStack.filter((m) => m !== handle);
        document.removeEventListener("keydown", onKey);
        if (onClose) onClose();
      },
      setActions(list) {
        foot.innerHTML = "";
        foot.hidden = !list.length;
        list.forEach((a) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = `btn ${a.variant ? `btn-${a.variant}` : ""}`;
          btn.textContent = a.label;
          btn.addEventListener("click", () => a.onClick(handle, btn));
          foot.appendChild(btn);
        });
      },
    };
    function onKey(e) {
      if (e.key === "Escape" && modalStack[modalStack.length - 1] === handle) handle.close();
    }
    handle.setActions(actions);
    backdrop.querySelector(".modal-x").addEventListener("click", () => handle.close());
    backdrop.addEventListener("mousedown", (e) => {
      if (e.target === backdrop) handle.close();
    });
    document.addEventListener("keydown", onKey);
    document.body.appendChild(backdrop);
    modalStack.push(handle);
    const focusable = backdrop.querySelector("input, select, textarea, .modal-foot .btn");
    (focusable || backdrop.querySelector(".modal-x")).focus();
    return handle;
  }

  // Resolves with the text entered, or null if cancelled.
  function prompt({ title, label, placeholder = "", initial = "", confirmLabel = "Save", multiline = true }) {
    return new Promise((resolve) => {
      let done = false;
      const id = `prompt-${Date.now()}`;
      const field = multiline
        ? `<textarea id="${id}" rows="3" placeholder="${esc(placeholder)}">${esc(initial)}</textarea>`
        : `<input id="${id}" type="text" placeholder="${esc(placeholder)}" value="${esc(initial)}">`;
      const modal = openModal({
        title,
        body: `<label class="field"><span>${esc(label)}</span>${field}</label>`,
        actions: [
          { label: "Cancel", onClick: (m) => m.close() },
          {
            label: confirmLabel,
            variant: "primary",
            onClick: (m) => {
              done = true;
              resolve(m.body.querySelector(`#${id}`).value.trim());
              m.close();
            },
          },
        ],
        onClose: () => {
          if (!done) resolve(null);
        },
      });
      return modal;
    });
  }

  // ---------- toasts ----------
  function toast(message, kind = "info") {
    let host = document.getElementById("toasts");
    if (!host) {
      host = document.createElement("div");
      host.id = "toasts";
      host.setAttribute("aria-live", "polite");
      document.body.appendChild(host);
    }
    const el = document.createElement("div");
    el.className = `toast toast-${kind}`;
    el.textContent = message;
    host.appendChild(el);
    setTimeout(() => el.classList.add("toast-out"), kind === "error" ? 6000 : 3200);
    setTimeout(() => el.remove(), kind === "error" ? 6400 : 3600);
  }

  // ---------- tooltip: any element with data-tip="..." ----------
  const tip = document.createElement("div");
  tip.className = "tooltip";
  tip.hidden = true;
  document.addEventListener("DOMContentLoaded", () => document.body.appendChild(tip));
  document.addEventListener("mouseover", (e) => {
    const target = e.target.closest("[data-tip]");
    if (!target) return;
    tip.innerHTML = target.getAttribute("data-tip");
    tip.hidden = false;
  });
  document.addEventListener("mousemove", (e) => {
    if (tip.hidden) return;
    if (!e.target.closest("[data-tip]")) {
      tip.hidden = true;
      return;
    }
    const pad = 14;
    const rect = tip.getBoundingClientRect();
    let x = e.clientX + pad;
    let y = e.clientY + pad;
    if (x + rect.width > window.innerWidth - 8) x = e.clientX - rect.width - pad;
    if (y + rect.height > window.innerHeight - 8) y = e.clientY - rect.height - pad;
    tip.style.transform = `translate(${x}px, ${y}px)`;
  });
  document.addEventListener("mouseout", (e) => {
    if (e.target.closest("[data-tip]") && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest("[data-tip]"))) {
      tip.hidden = true;
    }
  });

  // ---------- live time-in-shop: <span data-since="ISO/RFC date"> ----------
  function tickTimes(root = document) {
    const now = Date.now();
    root.querySelectorAll("[data-since]").forEach((el) => {
      const hours = ARS.util.hoursSince(el.getAttribute("data-since"), now);
      const text = el.querySelector(".since-text") || el;
      text.textContent = ARS.util.formatDuration(hours);
      if (el.hasAttribute("data-age-color")) {
        el.dataset.age = ARS.util.ageLevel(hours);
      }
    });
  }
  setInterval(() => tickTimes(), 15000);

  function loading(text = "Loading…") {
    return `<div class="loading"><span class="spinner" aria-hidden="true"></span>${esc(text)}</div>`;
  }

  function errorBox(error, retryLabel = "Try again") {
    return `<div class="error-box" role="alert">
      <strong>Something went wrong.</strong>
      <p>${esc(error && error.message ? error.message : String(error))}</p>
      <button class="btn js-retry">${esc(retryLabel)}</button>
    </div>`;
  }

  function empty(text) {
    return `<div class="empty">${esc(text)}</div>`;
  }

  ARS.ui = {
    openModal,
    prompt,
    toast,
    tickTimes,
    loading,
    errorBox,
    empty,
    isModalOpen: () => modalStack.length > 0,
    closeAllModals: () => modalStack.slice().forEach((m) => m.close()),
  };
})(window.ARS);
