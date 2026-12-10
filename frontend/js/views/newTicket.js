// "Check in a car": creates a work order through POST /api/work-orders.
(function (ARS) {
  const U = ARS.util;
  const D = ARS.data;
  const { esc } = U;

  function toLocalInputValue(date) {
    const pad = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  async function open({ onCreated } = {}) {
    const modal = ARS.ui.openModal({ title: "Check in a car", body: ARS.ui.loading(), wide: true });
    let ref;
    try {
      ref = await D.reference();
    } catch (error) {
      modal.body.innerHTML = ARS.ui.errorBox(error);
      modal.body.querySelector(".js-retry").addEventListener("click", () => {
        modal.close();
        open({ onCreated });
      });
      return;
    }

    const vehicles = { rows: [], offset: 0, exhausted: false, selected: null, query: "" };
    const defaultPromise = new Date(Date.now() + 8 * 3600000);
    defaultPromise.setMinutes(0, 0, 0);

    modal.body.innerHTML = `
      <form class="new-ticket" novalidate>
        <section>
          <h3>1. Vehicle &amp; customer</h3>
          <div class="vehicle-picker">
            <input type="search" class="js-vsearch" placeholder="Search by customer, make, model, VIN or color…" aria-label="Search vehicles">
            <div class="vehicle-list js-vlist" role="listbox" aria-label="Vehicles">${ARS.ui.loading("Loading vehicles…")}</div>
            <div class="vehicle-selected js-vselected muted">No vehicle selected.</div>
          </div>
        </section>

        <section>
          <h3>2. Reported issue &amp; service</h3>
          <div class="form-grid">
            <label class="field"><span>Fault type</span>
              <select name="fault_type_id"><option value="">Not diagnosed yet</option>
                ${ref.fault_types.map((f) => `<option value="${f.fault_type_id}">${esc(f.fault_name)}</option>`).join("")}
              </select>
            </label>
            <label class="field"><span>Severity</span>
              <select name="fault_level_id" disabled><option value="">—</option>
                ${ref.fault_levels.map((l) => `<option value="${l.fault_level_id}">${esc(l.level_name)}</option>`).join("")}
              </select>
            </label>
            <label class="field"><span>Service</span>
              <select name="service_id"><option value="">Decide later</option>
                ${ref.services.map((s) => `<option value="${s.service_id}">${esc(s.service_name)}</option>`).join("")}
              </select>
            </label>
            <label class="field"><span>Agreed fee ($)</span>
              <input name="agreed_fee" type="number" min="0" step="0.01" disabled placeholder="—">
            </label>
            <label class="field"><span>Estimated work (hours)</span>
              <input name="process_hours" type="number" min="0" step="0.25" placeholder="e.g. 2.5">
            </label>
            <label class="field"><span>Assigned technician</span>
              <select name="assigned_technician_id"><option value="">Assign later</option>
                ${ref.technicians.map((t) => `<option value="${t.technician_id}">${esc(`${t.first_name} ${t.last_name}`)}${t.technician_level ? ` — ${esc(t.technician_level)}` : ""}</option>`).join("")}
              </select>
            </label>
          </div>
        </section>

        <section>
          <h3>3. Timing &amp; parts</h3>
          <div class="form-grid">
            <label class="field"><span>Promised by</span>
              <input name="promised_at" type="datetime-local" value="${toLocalInputValue(defaultPromise)}">
            </label>
            <label class="field checkbox"><input name="peak_period" type="checkbox"><span>Peak period (busy day)</span></label>
            <label class="field checkbox span-2"><input name="parts_ready" type="checkbox" checked><span>All parts are on hand</span></label>
            <label class="field span-2 js-parts-wrap" hidden><span>Parts to order</span>
              <textarea name="parts_note" rows="2" placeholder="e.g. front brake pads, 2 rotors"></textarea>
            </label>
            <label class="field span-2"><span>Notes</span>
              <textarea name="notes" rows="2" placeholder="Customer's description of the problem, drop-off details…"></textarea>
            </label>
          </div>
        </section>
        <p class="form-error js-error" role="alert" hidden></p>
      </form>`;

    const form = modal.body.querySelector("form");
    const $ = (sel) => form.querySelector(sel);

    // ----- vehicle picker -----
    function vehicleText(v) {
      return [v.customer_first_name, v.customer_last_name, v.model_year, v.brand_name, v.model_name, v.vin, v.color].join(" ").toLowerCase();
    }

    function renderVehicles() {
      const words = vehicles.query.toLowerCase().split(/\s+/).filter(Boolean);
      const list = vehicles.rows.filter((v) => words.every((w) => vehicleText(v).includes(w))).slice(0, 60);
      $(".js-vlist").innerHTML = `
        ${list
          .map(
            (v) => `<button type="button" role="option" class="vehicle-opt ${vehicles.selected && vehicles.selected.vehicle_id === v.vehicle_id ? "selected" : ""}" data-id="${v.vehicle_id}" aria-selected="${vehicles.selected && vehicles.selected.vehicle_id === v.vehicle_id}">
              <strong>${esc(U.vehicleLabel(v))}</strong>
              <span class="muted small">${esc(U.personName(v.customer_first_name, v.customer_last_name))}${v.color ? ` · ${esc(v.color)}` : ""}${v.vin ? ` · VIN …${esc(String(v.vin).slice(-6))}` : ""}</span>
            </button>`
          )
          .join("") || `<div class="empty small">No vehicles match “${esc(vehicles.query)}”${vehicles.exhausted ? "" : " in the loaded list"}.</div>`}
        ${vehicles.exhausted ? "" : `<button type="button" class="btn btn-small btn-ghost js-vmore">Load more vehicles</button>`}`;
      $(".js-vlist").querySelectorAll(".vehicle-opt").forEach((btn) =>
        btn.addEventListener("click", () => {
          vehicles.selected = vehicles.rows.find((v) => String(v.vehicle_id) === btn.dataset.id);
          $(".js-vselected").classList.remove("muted");
          $(".js-vselected").innerHTML = `Selected: <strong>${esc(U.vehicleLabel(vehicles.selected))}</strong> for ${esc(U.personName(vehicles.selected.customer_first_name, vehicles.selected.customer_last_name))}`;
          renderVehicles();
        })
      );
      const more = $(".js-vmore");
      if (more) more.addEventListener("click", loadVehicles);
    }

    async function loadVehicles() {
      try {
        const res = await ARS.api.vehicles({ limit: 100, offset: vehicles.offset });
        vehicles.rows.push(...res.data);
        vehicles.offset += res.data.length;
        vehicles.exhausted = res.data.length < 100;
        renderVehicles();
      } catch (error) {
        $(".js-vlist").innerHTML = ARS.ui.errorBox(error);
        $(".js-vlist .js-retry").addEventListener("click", loadVehicles);
      }
    }

    $(".js-vsearch").addEventListener("input", U.debounce((e) => {
      vehicles.query = e.target.value.trim();
      renderVehicles();
    }, 120));

    // ----- dependent fields -----
    $('[name="fault_type_id"]').addEventListener("change", (e) => {
      const lvl = $('[name="fault_level_id"]');
      lvl.disabled = !e.target.value;
      if (!e.target.value) lvl.value = "";
      else if (!lvl.value) lvl.value = String(ref.fault_levels[0].fault_level_id);
    });
    $('[name="service_id"]').addEventListener("change", (e) => {
      const fee = $('[name="agreed_fee"]');
      const service = ref.services.find((s) => String(s.service_id) === e.target.value);
      fee.disabled = !service;
      fee.value = service ? U.num(service.standard_fee) : "";
      if (service && !$('[name="process_hours"]').value) $('[name="process_hours"]').value = U.num(service.standard_labor_hours);
    });
    $('[name="parts_ready"]').addEventListener("change", (e) => {
      $(".js-parts-wrap").hidden = e.target.checked;
    });

    function showError(message) {
      const el = $(".js-error");
      el.textContent = message;
      el.hidden = !message;
    }

    async function submit(m, btn) {
      showError("");
      const val = (name) => $(`[name="${name}"]`).value.trim();
      if (!vehicles.selected) return showError("Pick the vehicle being checked in.");
      if (val("fault_type_id") && !val("fault_level_id")) return showError("Choose a severity for the fault.");
      if (val("service_id") && val("agreed_fee") === "") return showError("Enter the agreed fee for the service.");
      const partsReady = $('[name="parts_ready"]').checked;
      const partsNote = val("parts_note");
      if (!partsReady && !partsNote) return showError("List the parts that need to be ordered.");

      let promisedAt = null;
      if (val("promised_at")) {
        const d = new Date(val("promised_at"));
        if (Number.isNaN(d.getTime())) return showError("The promised time isn't a valid date.");
        if (d.getTime() < Date.now() - 60000) return showError("The promised time can't be in the past.");
        promisedAt = d.toISOString();
      }

      const notes = [val("notes"), !partsReady && partsNote ? `Parts needed: ${partsNote}` : ""].filter(Boolean).join("\n") || null;
      const payload = {
        vehicle_id: vehicles.selected.vehicle_id,
        fault_type_id: val("fault_type_id") ? Number(val("fault_type_id")) : null,
        fault_level_id: val("fault_type_id") ? Number(val("fault_level_id")) : null,
        service_id: val("service_id") ? Number(val("service_id")) : null,
        agreed_fee: val("service_id") ? Number(val("agreed_fee")) : null,
        assigned_technician_id: val("assigned_technician_id") ? Number(val("assigned_technician_id")) : null,
        promised_at: promisedAt,
        process_hours: val("process_hours") ? Number(val("process_hours")) : null,
        parts_ready: partsReady,
        parts_wait_hours: 0,
        peak_period: $('[name="peak_period"]').checked,
        notes,
      };
      // The backend treats a missing key as "not provided"; drop nulls so it gets exactly that.
      Object.keys(payload).forEach((k) => payload[k] === null && delete payload[k]);

      btn.disabled = true;
      btn.textContent = "Checking in…";
      try {
        const result = await ARS.api.createWorkOrder(payload);
        const id = result.work_order.source_order_id;
        const overlay = { notes: val("notes") };
        // The backend stores the technician only when a service is chosen, and summary
        // rows don't return it, so remember it here for the board.
        if (payload.assigned_technician_id != null) overlay.technicianId = payload.assigned_technician_id;
        if (!partsReady) Object.assign(overlay, { partsNeeded: true, partsNote });
        ARS.store.setOverlay(id, overlay);
        ARS.ui.toast(`Checked in ${U.vehicleLabel(vehicles.selected)} as ${id}`, "success");
        m.close();
        if (onCreated) onCreated(result);
      } catch (error) {
        showError(error.message);
        btn.disabled = false;
        btn.textContent = "Check in";
      }
    }

    form.addEventListener("submit", (e) => e.preventDefault());
    modal.setActions([
      { label: "Cancel", onClick: (m) => m.close() },
      { label: "Check in", variant: "primary", onClick: submit },
    ]);
    $(".js-vsearch").focus();
    loadVehicles();
  }

  ARS.views.newTicket = { open };
})(window.ARS);
