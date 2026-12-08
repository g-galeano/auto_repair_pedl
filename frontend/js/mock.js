// Demo mode: an in-memory stand-in for backend/app.py so the UI can be developed
// and demonstrated without PostgreSQL. It reproduces the real endpoints' response
// shapes, validation messages and status-transition rules, including Flask's habit
// of sending numeric columns as strings and dates as RFC 822 strings.
//
// One deliberate extra: summary rows include `assigned_technician_id`, which the
// real repair_order_summary view does not expose yet (see frontend/README.md).
(function (ARS) {
  const H = 3600000;
  let db = null;

  // Deterministic pseudo-random numbers so the demo data is the same every load.
  function makeRandom(seed) {
    return () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
  }

  const dec = (n, digits = 2) => (n === null || n === undefined ? null : Number(n).toFixed(digits));
  const flaskDate = (d) => (d ? new Date(d).toUTCString() : null);

  function build() {
    const r = makeRandom(20261207);
    const pick = (list) => list[Math.floor(r() * list.length)];
    const between = (a, b) => a + r() * (b - a);
    const now = Date.now();

    const technicianLevels = ["Junior", "Intermediate", "Senior", "Expert"];

    const faultTypes = [
      ["Air Conditioning System", "Cooling, compressor and climate control faults"],
      ["Bodywork and Painting", "Panel repair, dents and paint"],
      ["Brake System", "Pads, rotors, calipers and brake lines"],
      ["Electrical System", "Battery, alternator, wiring and sensors"],
      ["Engine", "Engine performance, leaks and mechanical faults"],
      ["Routine Maintenance", "Oil, filters, fluids and inspections"],
      ["Suspension and Steering", "Shocks, struts, alignment and steering"],
      ["Transmission", "Gearbox, clutch and driveline"],
    ].map(([fault_name, description], i) => ({ fault_type_id: i + 1, fault_name, description }));

    const faultLevels = [
      { fault_level_id: 1, level_name: "Minor", severity_rank: 1 },
      { fault_level_id: 2, level_name: "Moderate", severity_rank: 2 },
      { fault_level_id: 3, level_name: "Severe", severity_rank: 3 },
    ];

    const services = faultTypes.map((ft, i) => {
      const hours = [2.5, 6, 2, 3, 8, 1, 3.5, 7][i];
      return {
        service_id: i + 1,
        service_name: ft.fault_name,
        description: ft.description,
        standard_labor_hours: hours,
        standard_fee: Math.round(hours * 95),
      };
    });

    const techNames = [
      ["Marcus", "Reyes"], ["Priya", "Shah"], ["Daniel", "Okafor"], ["Elena", "Morales"],
      ["Tom", "Becker"], ["Aiko", "Tanaka"], ["Luis", "Herrera"], ["Grace", "Kim"],
    ];
    const technicians = techNames.map(([first_name, last_name], i) => ({
      technician_id: i + 1,
      employee_number: `T-${String(i + 1).padStart(3, "0")}`,
      first_name,
      last_name,
      technician_level: technicianLevels[i % 4],
    }));

    const firstNames = ["Ana", "Brian", "Carmen", "David", "Emily", "Felix", "Gabriela", "Hector", "Isabel", "James",
      "Karla", "Leo", "Maria", "Noah", "Olivia", "Pedro", "Rosa", "Sam", "Tina", "Victor"];
    const lastNames = ["Lopez", "Nguyen", "Garcia", "Smith", "Martinez", "Johnson", "Rivera", "Chen", "Flores", "Brown",
      "Ramirez", "Davis", "Torres", "Wilson", "Castillo", "Patel"];
    const customers = Array.from({ length: 40 }, (_, i) => ({
      person_id: 101 + i,
      first_name: firstNames[i % firstNames.length],
      last_name: lastNames[(i * 7) % lastNames.length],
    }));

    const catalog = {
      Toyota: ["Camry", "Corolla", "Vios"],
      Honda: ["Civic", "Accord", "Fit"],
      Nissan: ["Altima", "X-Trail", "Sylphy", "Qashqai"],
      Volkswagen: ["Passat", "Lavida", "Tiguan", "Sagitar"],
      BMW: ["3 Series", "5 Series"],
      BYD: ["Atto 3", "Song Plus", "Han", "Qin Plus"],
      Geely: ["Boyue", "Emgrand", "Xingyue", "Binyue"],
      Changan: ["Eado", "Ruicheng"],
    };
    const brands = Object.keys(catalog);
    const colors = ["White", "Black", "Silver", "Gray", "Blue", "Red", "Green"];
    const vinChars = "ABCDEFGHJKLMNPRSTUVWXYZ0123456789";

    const vehicles = customers.map((c, i) => {
      const brand_name = pick(brands);
      const year = 2008 + Math.floor(r() * 18);
      return {
        vehicle_id: i + 1,
        customer_id: c.person_id,
        customer_first_name: c.first_name,
        customer_last_name: c.last_name,
        brand_name,
        model_name: pick(catalog[brand_name]),
        model_year: year,
        vin: Array.from({ length: 17 }, () => pick(vinChars)).join(""),
        mileage: Math.round(between(8000, 190000)),
        color: pick(colors),
      };
    });

    const workOrders = [];
    let nextId = 1;

    function makeOrder({ openedAt, path }) {
      const vehicle = pick(vehicles);
      const ft = pick(faultTypes);
      const fl = faultLevels[r() < 0.45 ? 0 : r() < 0.65 ? 1 : 2];
      const service = services[ft.fault_type_id - 1];
      const tech = pick(technicians);
      const processHours = +(service.standard_labor_hours * between(0.7, 1.5)).toFixed(2);
      const partsReady = r() > 0.3;
      const partsWait = partsReady ? 0 : +between(4, 60).toFixed(2);
      const opened = new Date(openedAt);
      const promised = new Date(openedAt + between(4, 30) * H);

      // Status history: walk the path with increasing timestamps.
      const history = [];
      let t = openedAt;
      path.forEach((status, i) => {
        if (i > 0) t += between(0.5, 10) * H;
        history.push({ status, changed_at: new Date(Math.min(t, now - 60000)), changed_by: i > 0 ? tech.technician_id : null });
      });
      const last = history[history.length - 1];
      const done = ["completed", "closed"].includes(last.status);
      const completedEntry = history.find((h) => h.status === "completed");
      const closedEntry = history.find((h) => h.status === "closed");
      const fee = service.standard_fee;
      const partsTotal = done ? Math.round(between(0, 420)) : null;

      const wo = {
        work_order_id: nextId,
        source_order_id: `RO-${String(10000 + nextId)}`,
        vehicle_id: vehicle.vehicle_id,
        opened_at: opened,
        promised_at: promised,
        completed_at: completedEntry ? completedEntry.changed_at : null,
        closed_at: closedEntry ? closedEntry.changed_at : null,
        process_hours: processHours,
        parts_wait_hours: partsWait,
        parts_ready: partsReady,
        peak_period: r() < 0.3,
        timeout_flag: r() < 0.12,
        rework_flag: r() < 0.08,
        customer_satisfaction: closedEntry ? Math.max(1, Math.min(5, Math.round(between(2.5, 5.4)))) : null,
        notes: null,
        faults: [{ fault_type_id: ft.fault_type_id, fault_level_id: fl.fault_level_id }],
        services: [{
          service_id: service.service_id,
          assigned_technician_id: tech.technician_id,
          actual_labor_hours: done ? processHours : null,
          agreed_fee: fee,
        }],
        history,
        parts_total: partsTotal,
        total_due: done ? +(fee + partsTotal) * 1.0825 : null,
      };
      nextId += 1;
      workOrders.push(wo);
      return wo;
    }

    // Finished history from a busy week (feeds dashboard averages and the strategy comparison).
    for (let i = 0; i < 70; i++) {
      makeOrder({
        openedAt: now - between(3, 9) * 24 * H,
        path: r() < 0.06
          ? ["received", "cancelled"]
          : ["received", "inspected", "in_progress", ...(r() < 0.3 ? ["waiting_for_parts", "in_progress"] : []), "completed", "closed"],
      });
    }

    // Cars currently in the shop.
    const openPaths = [
      ["received"], ["received"], ["received"], ["received"], ["received"],
      ["received", "inspected"], ["received", "inspected"], ["received", "inspected", "approved"],
      ["received", "in_progress"], ["received", "inspected", "in_progress"], ["received", "approved", "in_progress"],
      ["received", "in_progress"], ["received", "inspected", "in_progress"],
      ["received", "in_progress", "waiting_for_parts"], ["received", "inspected", "in_progress", "waiting_for_parts"],
      ["received", "in_progress", "waiting_for_parts"],
      ["received", "in_progress", "completed"], ["received", "inspected", "in_progress", "completed"],
      ["received", "in_progress", "completed"],
    ];
    openPaths.forEach((path, i) => {
      const hoursAgo = i < 3 ? between(80, 130) : between(0.4, 60);
      const wo = makeOrder({ openedAt: now - hoursAgo * H, path });
      if (path[path.length - 1] === "waiting_for_parts") wo.parts_ready = false;
      // A few cars waiting in line have nobody assigned yet.
      if (path.length === 1 && i % 2 === 0) wo.services[0].assigned_technician_id = null;
    });

    workOrders.sort((a, b) => a.opened_at - b.opened_at);
    return { faultTypes, faultLevels, services, technicians, vehicles, workOrders };
  }

  // ---------- helpers that mirror the SQL view repair_order_summary ----------

  function currentStatus(wo) {
    return wo.history.length ? wo.history[wo.history.length - 1] : null;
  }

  function summaryRow(wo) {
    const v = db.vehicles.find((x) => x.vehicle_id === wo.vehicle_id);
    const latest = currentStatus(wo);
    const faultTypes = wo.faults.map((f) => db.faultTypes.find((t) => t.fault_type_id === f.fault_type_id).fault_name);
    const faultLevels = wo.faults.map((f) => db.faultLevels.find((l) => l.fault_level_id === f.fault_level_id).level_name);
    const labor = wo.services.reduce((s, x) => s + (x.actual_labor_hours || 0), 0);
    const fees = wo.services.reduce((s, x) => s + (x.agreed_fee || 0), 0);
    return {
      work_order_id: wo.work_order_id,
      source_order_id: wo.source_order_id,
      customer_id: v.customer_id,
      customer_first_name: v.customer_first_name,
      customer_last_name: v.customer_last_name,
      brand_name: v.brand_name,
      model_name: v.model_name,
      model_year: v.model_year,
      vehicle_age_years: new Date().getFullYear() - v.model_year,
      fault_types: faultTypes.length ? faultTypes.join(", ") : null,
      fault_levels: faultLevels.length ? faultLevels.join(", ") : null,
      current_status: latest ? latest.status : null,
      status_changed_at: flaskDate(latest && latest.changed_at),
      opened_at: flaskDate(wo.opened_at),
      completed_at: flaskDate(wo.completed_at),
      closed_at: flaskDate(wo.closed_at),
      turnaround_hours: wo.closed_at ? dec((wo.closed_at - wo.opened_at) / H) : null,
      process_hours: dec(wo.process_hours),
      parts_wait_hours: dec(wo.parts_wait_hours),
      parts_ready: wo.parts_ready,
      peak_period: wo.peak_period,
      timeout_flag: wo.timeout_flag,
      rework_flag: wo.rework_flag,
      customer_satisfaction: wo.customer_satisfaction,
      total_labor_hours: wo.services.length ? dec(labor) : null,
      labor_fee: wo.services.length ? dec(fees) : null,
      parts_total: dec(wo.parts_total),
      total_due: dec(wo.total_due),
      // Extra field the real backend doesn't return yet:
      assigned_technician_id: wo.services.length ? wo.services[0].assigned_technician_id : null,
    };
  }

  const severity = (wo) =>
    Math.max(1, ...wo.faults.map((f) => db.faultLevels.find((l) => l.fault_level_id === f.fault_level_id).severity_rank));

  // Same formula as calculate_static_priority() in backend/app.py.
  function staticPriority(job) {
    return (
      job.severity_rank * 40 +
      Math.min((job.parts_wait_hours / 24) * 25, 25) +
      (job.parts_ready ? 10 : 0) +
      (job.timeout_flag ? 20 : 0) +
      (job.rework_flag ? 5 : 0)
    );
  }

  // JavaScript port of simulate_schedule() / summarize_schedule() in backend/app.py
  // (with one fix, marked below).
  function simulate(jobs, strategy, technicianCount) {
    if (!jobs.length) return [];
    jobs = jobs.slice().sort((a, b) => a.opened_at - b.opened_at);
    const techs = Array.from({ length: technicianCount }, (_, id) => ({ time: jobs[0].opened_at, id }));
    const pending = [];
    const results = [];
    let index = 0;
    let sequence = 0;
    let current = jobs[0].opened_at;
    const compareKeys = (a, b) => {
      for (let i = 0; i < a.key.length; i++) if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i];
      return 0;
    };

    while (index < jobs.length || pending.length) {
      techs.sort((a, b) => a.time - b.time || a.id - b.id);
      const nextTech = techs[0].time;
      const nextArrival = index < jobs.length ? jobs[index].opened_at : null;
      if (!pending.length) current = Math.max(current, nextArrival);
      else if (nextArrival !== null && nextArrival < nextTech) current = nextArrival;
      else current = nextTech;

      while (index < jobs.length && jobs[index].opened_at <= current) {
        const job = jobs[index];
        const key = strategy === "fifo" ? [job.opened_at, sequence] : [-staticPriority(job), job.opened_at, sequence];
        pending.push({ key, job });
        index += 1;
        sequence += 1;
      }

      const tech = techs[0];
      // Deliberate difference from backend/app.py: only hand out a job once a technician
      // is actually free. Without this check every job is assigned the moment it arrives,
      // the waiting list never holds more than one job, and FIFO and weighted priority
      // produce identical results. See "Known backend issues" in frontend/README.md.
      if (tech.time > current) continue;
      if (!pending.length) continue;
      pending.sort(compareKeys);
      const selected = pending.shift().job;

      const start = Math.max(tech.time, selected.opened_at);
      const completion = start + selected.process_hours * H;
      const hasDue = selected.promised_at !== null;
      const tardiness = hasDue ? Math.max((completion - selected.promised_at) / H, 0) : 0;
      results.push({
        is_priority: selected.severity_rank >= 4 || selected.timeout_flag || selected.rework_flag,
        wait_hours: (start - selected.opened_at) / H,
        turnaround_hours: (completion - selected.opened_at) / H,
        tardiness_hours: tardiness,
        has_due_date: hasDue,
        completed_on_time: hasDue && tardiness === 0,
      });
      tech.time = completion;
    }
    return results;
  }

  function summarize(results) {
    const round = (n) => Math.round(n * 100) / 100;
    const avg = (list, key) => (list.length ? round(list.reduce((s, x) => s + x[key], 0) / list.length) : 0);
    if (!results.length) {
      return { work_orders: 0, average_wait_hours: 0, average_turnaround_hours: 0, average_tardiness_hours: 0, on_time_percentage: null };
    }
    const due = results.filter((x) => x.has_due_date);
    const priority = results.filter((x) => x.is_priority);
    return {
      work_orders: results.length,
      average_wait_hours: avg(results, "wait_hours"),
      average_turnaround_hours: avg(results, "turnaround_hours"),
      average_tardiness_hours: avg(due, "tardiness_hours"),
      on_time_percentage: due.length ? round((due.filter((x) => x.completed_on_time).length / due.length) * 100) : null,
      priority_work_orders: priority.length,
      priority_average_wait_hours: avg(priority, "wait_hours"),
      priority_average_turnaround_hours: avg(priority, "turnaround_hours"),
    };
  }

  // ---------- endpoints ----------

  const ok = (data, status = 200) => ({ status, data: JSON.parse(JSON.stringify(data)) });
  const fail = (status, data) => ({ status, data });

  const routes = [
    ["GET", /^\/api\/health$/, () => ok({ status: "ok", database: "connected" })],

    ["GET", /^\/api\/dashboard$/, () => {
      const rows = db.workOrders.map(summaryRow);
      const turnaround = rows.map((x) => +x.turnaround_hours).filter((x) => x > 0);
      const sat = rows.map((x) => x.customer_satisfaction).filter((x) => x != null);
      const countBy = (key) => {
        const counts = {};
        rows.forEach((x) => { counts[x[key]] = (counts[x[key]] || 0) + 1; });
        return Object.entries(counts).sort((a, b) => b[1] - a[1]);
      };
      return ok({
        summary: {
          total_work_orders: rows.length,
          closed_work_orders: rows.filter((x) => x.current_status === "closed").length,
          active_work_orders: rows.filter((x) => x.current_status === "in_progress").length,
          timeout_work_orders: rows.filter((x) => x.timeout_flag).length,
          average_turnaround_hours: dec(turnaround.reduce((s, x) => s + x, 0) / (turnaround.length || 1)),
          average_satisfaction: sat.length ? dec(sat.reduce((s, x) => s + x, 0) / sat.length) : null,
          total_revenue: dec(rows.reduce((s, x) => s + (+x.total_due || 0), 0)),
        },
        status_breakdown: countBy("current_status").map(([status, order_count]) => ({ status, order_count })),
        fault_breakdown: countBy("fault_types").slice(0, 10).map(([fault_types, order_count]) => ({ fault_types, order_count })),
      });
    }],

    ["GET", /^\/api\/scheduling\/priority-queue$/, (m, q) => {
      const limit = Math.min(Math.max(parseInt(q.limit || 100, 10) || 100, 1), 500);
      const now = Date.now();
      const queue = db.workOrders
        .filter((wo) => ["received", "inspected", "approved", "waiting_for_parts"].includes(currentStatus(wo).status))
        .map((wo) => {
          const row = summaryRow(wo);
          const job = { ...wo, severity_rank: severity(wo) };
          const waited = Math.min((now - wo.opened_at) / H, 72) / 72 * 20;
          return {
            work_order_id: wo.work_order_id,
            source_order_id: wo.source_order_id,
            current_status: row.current_status,
            opened_at: row.opened_at,
            process_hours: row.process_hours,
            parts_wait_hours: row.parts_wait_hours,
            parts_ready: wo.parts_ready,
            timeout_flag: wo.timeout_flag,
            rework_flag: wo.rework_flag,
            severity_rank: job.severity_rank,
            priority_score: dec(staticPriority(job) + waited),
            customer_first_name: row.customer_first_name,
            customer_last_name: row.customer_last_name,
            brand_name: row.brand_name,
            model_name: row.model_name,
            model_year: row.model_year,
            fault_types: row.fault_types,
            fault_levels: row.fault_levels,
            assigned_technician_id: row.assigned_technician_id,
          };
        })
        .sort((a, b) => b.priority_score - a.priority_score || new Date(a.opened_at) - new Date(b.opened_at))
        .slice(0, limit);
      return ok({ algorithm: "weighted_priority_queue", count: queue.length, data: queue });
    }],

    ["GET", /^\/api\/scheduling\/compare$/, () => {
      const jobs = db.workOrders
        .filter((wo) => wo.completed_at && wo.process_hours > 0)
        .map((wo) => ({
          opened_at: wo.opened_at.getTime(),
          promised_at: wo.promised_at ? wo.promised_at.getTime() : null,
          process_hours: wo.process_hours,
          parts_wait_hours: wo.parts_wait_hours,
          parts_ready: wo.parts_ready,
          timeout_flag: wo.timeout_flag,
          rework_flag: wo.rework_flag,
          severity_rank: severity(wo),
        }));
      // The real backend simulates 80 technicians over the full dataset; the small demo
      // dataset uses 2 so the two strategies actually diverge.
      const comparison = {};
      [["fifo", "First In, First Out"], ["weighted_priority", "Weighted Priority Queue"]].forEach(([key, name]) => {
        comparison[key] = { name, metrics: summarize(simulate(jobs, key, 2)) };
      });
      return ok({ dataset_size: jobs.length, comparison });
    }],

    ["GET", /^\/api\/vehicles$/, (m, q) => {
      const limit = Math.min(Math.max(parseInt(q.limit || 25, 10) || 25, 1), 100);
      const offset = Math.max(parseInt(q.offset || 0, 10) || 0, 0);
      return ok({ data: db.vehicles.slice(offset, offset + limit), limit, offset });
    }],

    ["GET", /^\/api\/reference-data$/, () => ok({
      fault_types: db.faultTypes,
      fault_levels: db.faultLevels,
      services: db.services.map((s) => ({ ...s, standard_labor_hours: dec(s.standard_labor_hours), standard_fee: dec(s.standard_fee) })),
      technicians: db.technicians.slice().sort((a, b) => a.last_name.localeCompare(b.last_name)),
    })],

    ["GET", /^\/api\/work-orders$/, (m, q) => {
      const limit = Math.min(Math.max(parseInt(q.limit || 25, 10) || 25, 1), 100);
      const offset = Math.max(parseInt(q.offset || 0, 10) || 0, 0);
      const fields = ["work_order_id", "source_order_id", "customer_first_name", "customer_last_name", "brand_name",
        "model_name", "fault_types", "fault_levels", "current_status", "opened_at", "completed_at", "turnaround_hours",
        "timeout_flag", "rework_flag", "customer_satisfaction", "total_due", "assigned_technician_id"];
      const rows = db.workOrders
        .map(summaryRow)
        .filter((x) => !q.status || x.current_status === q.status)
        .filter((x) => String(q.peak_only).toLowerCase() !== "true" || x.peak_period)
        .sort((a, b) => new Date(b.opened_at) - new Date(a.opened_at))
        .slice(offset, offset + limit)
        .map((x) => Object.fromEntries(fields.map((f) => [f, x[f]])));
      return ok({ data: rows, limit, offset });
    }],

    ["POST", /^\/api\/work-orders$/, (m, q, body) => {
      body = body || {};
      if (body.vehicle_id == null) return fail(400, { error: "vehicle_id is required" });
      if ((body.fault_type_id == null) !== (body.fault_level_id == null)) {
        return fail(400, { error: "fault_type_id and fault_level_id must be provided together" });
      }
      if (body.service_id != null && body.agreed_fee == null) {
        return fail(400, { error: "agreed_fee is required when service_id is provided" });
      }
      const vehicle = db.vehicles.find((v) => v.vehicle_id === Number(body.vehicle_id));
      if (!vehicle) return fail(404, { error: "Vehicle not found" });

      const opened = body.opened_at ? new Date(body.opened_at) : new Date();
      const wo = {
        work_order_id: Math.max(...db.workOrders.map((x) => x.work_order_id)) + 1,
        source_order_id: body.source_order_id || `API-${Math.random().toString(16).slice(2, 12).toUpperCase()}`,
        vehicle_id: vehicle.vehicle_id,
        opened_at: opened,
        promised_at: body.promised_at ? new Date(body.promised_at) : null,
        completed_at: null,
        closed_at: null,
        process_hours: body.process_hours == null ? null : Number(body.process_hours),
        parts_wait_hours: Number(body.parts_wait_hours || 0),
        parts_ready: body.parts_ready !== false,
        peak_period: !!body.peak_period,
        timeout_flag: false,
        rework_flag: false,
        customer_satisfaction: null,
        notes: body.notes || null,
        faults: body.fault_type_id != null
          ? [{ fault_type_id: Number(body.fault_type_id), fault_level_id: Number(body.fault_level_id) }]
          : [],
        services: body.service_id != null
          ? [{ service_id: Number(body.service_id), assigned_technician_id: body.assigned_technician_id == null ? null : Number(body.assigned_technician_id), actual_labor_hours: null, agreed_fee: Number(body.agreed_fee) }]
          : [],
        history: [{ status: "received", changed_at: new Date(), changed_by: null }],
        parts_total: null,
        total_due: null,
      };
      db.workOrders.push(wo);
      return ok({
        message: "Work order created successfully",
        work_order: {
          work_order_id: wo.work_order_id,
          source_order_id: wo.source_order_id,
          opened_at: flaskDate(wo.opened_at),
          promised_at: flaskDate(wo.promised_at),
        },
        status: "received",
      }, 201);
    }],

    ["GET", /^\/api\/work-orders\/([^/]+)$/, (m) => {
      const wo = db.workOrders.find((x) => x.source_order_id === decodeURIComponent(m[1]));
      return wo ? ok(summaryRow(wo)) : fail(404, { error: "Work order not found" });
    }],

    ["PATCH", /^\/api\/work-orders\/([^/]+)\/status$/, (m, q, body) => {
      body = body || {};
      const newStatus = String(body.status || "").trim().toLowerCase();
      if (!ARS.util.STATUS_LABELS[newStatus]) return fail(400, { error: "Invalid status" });
      const sourceId = decodeURIComponent(m[1]);
      const wo = db.workOrders.find((x) => x.source_order_id === sourceId);
      if (!wo) return fail(404, { error: "Work order not found" });
      const current = currentStatus(wo) ? currentStatus(wo).status : "received";
      if (!ARS.util.canTransition(current, newStatus)) {
        return fail(409, { error: "Invalid status transition", current_status: current, requested_status: newStatus });
      }
      const changedAt = new Date();
      if (newStatus === "completed" && !wo.completed_at) wo.completed_at = changedAt;
      if (newStatus === "closed" && !wo.closed_at) wo.closed_at = changedAt;
      if (newStatus === "waiting_for_parts") wo.parts_ready = false;
      wo.history.push({ status: newStatus, changed_at: changedAt, changed_by: body.changed_by || null, notes: body.notes || null });
      return ok({
        source_order_id: sourceId,
        previous_status: current,
        new_status: newStatus,
        status_history_id: wo.history.length,
        changed_at: flaskDate(changedAt),
      });
    }],
  ];

  ARS.mock = {
    async handle(method, path, query, body) {
      if (!db) db = build();
      await new Promise((resolve) => setTimeout(resolve, 120 + Math.random() * 180));
      for (const [routeMethod, pattern, handler] of routes) {
        const match = method === routeMethod && path.match(pattern);
        if (match) return handler(match, query, body);
      }
      return fail(404, { error: "Not found" });
    },
    reset() {
      db = null;
    },
  };
})(window.ARS);
