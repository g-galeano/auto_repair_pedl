import os
import uuid
import heapq
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone

import psycopg2
from psycopg2.extras import RealDictCursor
from dotenv import load_dotenv
from flask import Flask, jsonify, request
from flask_cors import CORS

load_dotenv()

app = Flask(__name__)
CORS(app)


@contextmanager
def get_connection():
    connection = psycopg2.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=os.getenv("DB_PORT", "5432"),
        dbname=os.getenv("DB_NAME", "auto_repair_db"),
        user=os.getenv("DB_USER", "postgres"),
        password=os.getenv("DB_PASSWORD", ""),
    )
    try:
        yield connection
    finally:
        connection.close()
    
def calculate_static_priority(job):
    return (
        int(job["severity_rank"]) * 40
        + min((float(job["parts_wait_hours"]) / 24) * 25, 25)
        + (10 if job["parts_ready"] else 0)
        + (20 if job["timeout_flag"] else 0)
        + (5 if job["rework_flag"] else 0)
    )


def simulate_schedule(jobs, strategy, technician_count=80):
    if not jobs:
        return []

    jobs = sorted(
        jobs,
        key=lambda job: job["opened_at"]
    )

    pending_jobs = []
    technician_queue = []
    results = []

    first_arrival = jobs[0]["opened_at"]

    for technician_id in range(technician_count):
        heapq.heappush(
            technician_queue,
            (first_arrival, technician_id)
        )

    job_index = 0
    sequence = 0
    current_time = first_arrival

    while job_index < len(jobs) or pending_jobs:

        next_technician_time = technician_queue[0][0]

        if job_index < len(jobs):
            next_arrival = jobs[job_index]["opened_at"]
        else:
            next_arrival = None

        if not pending_jobs:
            current_time = max(
                current_time,
                next_arrival
            )
        elif (
            next_arrival is not None
            and next_arrival < next_technician_time
        ):
            current_time = next_arrival
        else:
            current_time = next_technician_time

        while (
            job_index < len(jobs)
            and jobs[job_index]["opened_at"] <= current_time
        ):
            job = jobs[job_index]

            if strategy == "fifo":
                priority_key = (
                    job["opened_at"],
                    sequence,
                    job
                )

            elif strategy == "weighted_priority":
                priority_key = (
                    -calculate_static_priority(job),
                    job["opened_at"],
                    sequence,
                    job
                )

            else:
                raise ValueError(
                    f"Unsupported strategy: {strategy}"
                )

            heapq.heappush(
                pending_jobs,
                priority_key
            )

            job_index += 1
            sequence += 1

        technician_available_time, technician_id = (
            heapq.heappop(technician_queue)
        )

        if not pending_jobs:
            heapq.heappush(
                technician_queue,
                (technician_available_time, technician_id)
            )
            continue

        selected = heapq.heappop(pending_jobs)[-1]
        
        is_priority = (
            int(selected["severity_rank"]) >= 4
            or selected["timeout_flag"]
            or selected["rework_flag"]
        )

        start_time = max(
            technician_available_time,
            selected["opened_at"]
        )

        completion_time = start_time + timedelta(
            hours=float(selected["process_hours"])
        )

        wait_hours = (
            start_time - selected["opened_at"]
        ).total_seconds() / 3600

        turnaround_hours = (
            completion_time - selected["opened_at"]
        ).total_seconds() / 3600

        has_due_date = selected["promised_at"] is not None
        tardiness_hours = 0

        if has_due_date:
            tardiness_hours = max(
                (
                    completion_time - selected["promised_at"]
                ).total_seconds() / 3600,
                0
            )

        results.append({
            
            "work_order_id": selected["work_order_id"],
            "technician_id": technician_id,
            "severity_rank": int(selected["severity_rank"]),
            "is_priority": is_priority,
            "wait_hours": wait_hours,
            "turnaround_hours": turnaround_hours,
            "tardiness_hours": tardiness_hours,
            "has_due_date": has_due_date,
            "completed_on_time": (
                has_due_date and tardiness_hours == 0
            )
        })

        heapq.heappush(
            technician_queue,
            (completion_time, technician_id)
        )

    return results

def summarize_schedule(results):
    if not results:
        return {
            "work_orders": 0,
            "average_wait_hours": 0,
            "average_turnaround_hours": 0,
            "average_tardiness_hours": 0,
            "on_time_percentage": None
        }

    due_orders = [
        result for result in results
        if result["has_due_date"]
    ]

    on_time_count = sum(
        1 for result in due_orders
        if result["completed_on_time"]
    )

    priority_orders = [
        result for result in results
        if result["is_priority"]
    ]

    return {
        "work_orders": len(results),
        "average_wait_hours": round(
            sum(r["wait_hours"] for r in results) / len(results),
            2
        ),
        "average_turnaround_hours": round(
            sum(r["turnaround_hours"] for r in results) / len(results),
            2
        ),
        "average_tardiness_hours": round(
            sum(r["tardiness_hours"] for r in due_orders)
            / len(due_orders),
            2
        ) if due_orders else 0,
        "on_time_percentage": round(
            (on_time_count / len(due_orders)) * 100,
            2
        ) if due_orders else None,
        "priority_work_orders": len(priority_orders),
        "priority_average_wait_hours": round(
            sum(r["wait_hours"] for r in priority_orders)
            / len(priority_orders),
            2
        ) if priority_orders else 0,
        "priority_average_turnaround_hours": round(
            sum(r["turnaround_hours"] for r in priority_orders)
            / len(priority_orders),
            2
        ) if priority_orders else 0
    }

@app.get("/api/health")
def health_check():
    try:
        with get_connection() as connection:
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1;")
                cursor.fetchone()
        return jsonify({"status": "ok", "database": "connected"})
    except Exception as error:
        return jsonify({"status": "error", "database": "unavailable", "message": str(error)}), 503


@app.get("/api/dashboard")
def dashboard():
    summary_sql = """
        SELECT
            COUNT(*) AS total_work_orders,
            COUNT(*) FILTER (WHERE current_status = 'closed') AS closed_work_orders,
            COUNT(*) FILTER (WHERE current_status = 'in_progress') AS active_work_orders,
            COUNT(*) FILTER (WHERE timeout_flag = true) AS timeout_work_orders,
            ROUND(AVG(turnaround_hours)::numeric, 2) AS average_turnaround_hours,
            ROUND(AVG(customer_satisfaction)::numeric, 2) AS average_satisfaction,
            COALESCE(ROUND(SUM(total_due)::numeric, 2), 0) AS total_revenue
        FROM auto_repair.repair_order_summary;
    """

    status_sql = """
        SELECT current_status AS status, COUNT(*) AS order_count
        FROM auto_repair.repair_order_summary
        GROUP BY current_status
        ORDER BY order_count DESC;
    """

    fault_sql = """
        SELECT fault_types, COUNT(*) AS order_count
        FROM auto_repair.repair_order_summary
        GROUP BY fault_types
        ORDER BY order_count DESC
        LIMIT 10;
    """

    try:
        with get_connection() as connection:
            with connection.cursor(cursor_factory=RealDictCursor) as cursor:
                cursor.execute(summary_sql)
                summary = cursor.fetchone()

                cursor.execute(status_sql)
                status_breakdown = cursor.fetchall()

                cursor.execute(fault_sql)
                fault_breakdown = cursor.fetchall()

        return jsonify({
            "summary": summary,
            "status_breakdown": status_breakdown,
            "fault_breakdown": fault_breakdown,
        })
    except Exception as error:
        return jsonify({"error": "Unable to load dashboard", "message": str(error)}), 500

@app.get("/api/scheduling/priority-queue")
def priority_queue():
    limit = min(max(request.args.get("limit", 100, type=int), 1), 500)
    
    sql = """
        SELECT 
            pq.work_order_id,
            pq.source_order_id,
            pq.current_status,
            pq.opened_at,
            pq.process_hours,
            pq.parts_wait_hours,
            pq.parts_ready,
            pq.timeout_flag,
            pq.rework_flag,
            pq.severity_rank,
            pq.priority_score,
            
            ros.customer_first_name,
            ros.customer_last_name,
            ros.brand_name,
            ros.model_name,
            ros.model_year,
            ros.fault_types,
            ros.fault_levels
        FROM auto_repair.priority_work_order_queue pq
        LEFT JOIN auto_repair.repair_order_summary ros
            ON ros.work_order_id = pq.work_order_id
        ORDER BY pq.priority_score DESC, pq.opened_at ASC
        LIMIT %s;
    """
    
    try:
        with get_connection() as connection:
            with connection.cursor(cursor_factory=RealDictCursor) as cursor:
                cursor.execute(sql, (limit,))
                queue = cursor.fetchall()
                
        return jsonify({
            "algorithm": "weighted_priority_queue",
            "count": len(queue),
            "data": queue
        })
        
    except Exception as error:
        return jsonify({
            "error": "Unable to calculate priority queue",
            "message": str(error)
        }), 500
        
@app.get("/api/scheduling/compare")
def compare_scheduling_strategies():
    sql = """
        SELECT
            wo.work_order_id,
            wo.opened_at,
            wo.promised_at,
            wo.process_hours,
            wo.parts_wait_hours,
            wo.parts_ready,
            wo.timeout_flag,
            wo.rework_flag,
            COALESCE(MAX(fl.severity_rank), 1) AS severity_rank
        FROM auto_repair.work_order wo
        LEFT JOIN auto_repair.work_order_fault wof
            ON wof.work_order_id = wo.work_order_id
        LEFT JOIN auto_repair.fault_level fl
            ON fl.fault_level_id = wof.fault_level_id
        WHERE wo.completed_at IS NOT NULL
          AND wo.process_hours IS NOT NULL
          AND wo.process_hours > 0
        GROUP BY
            wo.work_order_id,
            wo.opened_at,
            wo.promised_at,
            wo.process_hours,
            wo.parts_wait_hours,
            wo.parts_ready,
            wo.timeout_flag,
            wo.rework_flag
        ORDER BY wo.opened_at
    """

    try:
        with get_connection() as connection:
            with connection.cursor(cursor_factory=RealDictCursor) as cursor:
                cursor.execute(sql)
                jobs = cursor.fetchall()
                
        strategies = {
            "fifo": "First In, First Out",
            "weighted_priority": "Weighted Priority Queue"
        }

        comparison = {}

        for strategy_key, strategy_name in strategies.items():
            results = simulate_schedule(jobs, 
                strategy_key,
                technician_count=80
            )
            comparison[strategy_key] = {
                "name": strategy_name,
                "metrics": summarize_schedule(results)
            }

        return jsonify({
            "dataset_size": len(jobs),
            "comparison": comparison
        })

    except Exception as error:
        return jsonify({
            "error": "Unable to compare scheduling strategies",
            "message": str(error)
        }), 500

@app.get("/api/vehicles")
def list_vehicles():
    limit = min(max(request.args.get("limit", 25, type=int), 1), 100)
    offset = max(request.args.get("offset", 0, type=int), 0)
    
    sql = """
        SELECT
            v.vehicle_id,
            v.customer_id,
            p.first_name AS customer_first_name,
            p.last_name AS customer_last_name,
            cb.brand_name,
            cm.model_name,
            v.model_year,
            v.vin,
            v.mileage,
            v.color
        FROM auto_repair.vehicle v
        JOIN auto_repair.customer c
            ON c.person_id = v.customer_id
        JOIN auto_repair.person p
            ON p.person_id = c.person_id
        JOIN auto_repair.car_model cm
            ON cm.model_id = v.model_id
        JOIN auto_repair.car_brand cb
            ON cb.brand_id = cm.brand_id
        ORDER BY v.vehicle_id
        LIMIT %s OFFSET %s;
    """
    
    try:
        with get_connection() as connection:
            with connection.cursor(cursor_factory=RealDictCursor) as cursor:
                cursor.execute(sql, (limit, offset))
                vehicles = cursor.fetchall()
                
        return jsonify({
            "data": vehicles,
            "limit": limit,
            "offset": offset
        })
        
    except Exception as error:
        return jsonify({
            "error": "Unable to load vehicles",
            "message": str(error)
        }), 500

@app.get("/api/reference-data")
def reference_data():
    try:
        with get_connection() as connection:
            with connection.cursor(cursor_factory=RealDictCursor) as cursor:
                cursor.execute("""
                    SELECT fault_type_id, fault_name, description
                    FROM auto_repair.fault_type
                    ORDER BY fault_name;
                """)
                fault_types = cursor.fetchall()

                cursor.execute("""
                    SELECT fault_level_id, level_name, severity_rank
                    FROM auto_repair.fault_level
                    ORDER BY severity_rank;
                """)
                fault_levels = cursor.fetchall()

                cursor.execute("""
                    SELECT
                        service_id,
                        service_name,
                        description,
                        standard_labor_hours,
                        standard_fee
                    FROM auto_repair.service
                    WHERE is_active = true
                    ORDER BY service_name;
                """)
                services = cursor.fetchall()

                cursor.execute("""
                    SELECT
                        e.person_id AS technician_id,
                        e.employee_number,
                        p.first_name,
                        p.last_name,
                        tl.level_name AS technician_level
                    FROM auto_repair.employee e
                    JOIN auto_repair.person p
                        ON p.person_id = e.person_id
                    LEFT JOIN auto_repair.technician_level tl
                        ON tl.technician_level_id = e.technician_level_id
                    WHERE e.is_active = true
                    ORDER BY p.last_name, p.first_name;
                """)
                technicians = cursor.fetchall()

        return jsonify({
            "fault_types": fault_types,
            "fault_levels": fault_levels,
            "services": services,
            "technicians": technicians
        })

    except Exception as error:
        return jsonify({
            "error": "Unable to load reference data",
            "message": str(error)
        }), 500

@app.get("/api/work-orders")
def list_work_orders():
    status = request.args.get("status")
    peak_only = request.args.get("peak_only", "false").lower() == "true"
    limit = min(max(request.args.get("limit", 25, type=int), 1), 100)
    offset = max(request.args.get("offset", 0, type=int), 0)

    conditions = []
    parameters = []

    if status:
        conditions.append("current_status = %s")
        parameters.append(status)

    if peak_only:
        conditions.append("peak_period = true")

    where_clause = "WHERE " + " AND ".join(conditions) if conditions else ""

    sql = f"""
        SELECT
            work_order_id,
            source_order_id,
            customer_first_name,
            customer_last_name,
            brand_name,
            model_name,
            fault_types,
            fault_levels,
            current_status,
            opened_at,
            completed_at,
            turnaround_hours,
            timeout_flag,
            rework_flag,
            customer_satisfaction,
            total_due
        FROM auto_repair.repair_order_summary
        {where_clause}
        ORDER BY opened_at DESC
        LIMIT %s OFFSET %s;
    """
    parameters.extend([limit, offset])

    try:
        with get_connection() as connection:
            with connection.cursor(cursor_factory=RealDictCursor) as cursor:
                cursor.execute(sql, parameters)
                rows = cursor.fetchall()
        return jsonify({"data": rows, "limit": limit, "offset": offset})
    except Exception as error:
        return jsonify({"error": "Unable to load work orders", "message": str(error)}), 500

@app.post("/api/work-orders")
def create_work_order():
    payload = request.get_json(silent=True) or {}

    vehicle_id = payload.get("vehicle_id")
    fault_type_id = payload.get("fault_type_id")
    fault_level_id = payload.get("fault_level_id")
    service_id = payload.get("service_id")
    assigned_technician_id = payload.get("assigned_technician_id")
    agreed_fee = payload.get("agreed_fee")
    source_order_id = payload.get("source_order_id")
    opened_at = payload.get("opened_at")
    promised_at = payload.get("promised_at")
    process_hours = payload.get("process_hours")
    parts_wait_hours = payload.get("parts_wait_hours", 0)
    parts_ready = payload.get("parts_ready", True)
    peak_period = payload.get("peak_period", False)
    notes = payload.get("notes")

    if vehicle_id is None:
        return jsonify({"error": "vehicle_id is required"}), 400

    if (
        (fault_type_id is None and fault_level_id is not None)
        or (fault_type_id is not None and fault_level_id is None)
    ):
        return jsonify({
            "error": "fault_type_id and fault_level_id must be provided together"
        }), 400

    if service_id is not None and agreed_fee is None:
        return jsonify({
            "error": "agreed_fee is required when service_id is provided"
        }), 400

    try:
        vehicle_id = int(vehicle_id)

        if fault_type_id is not None:
            fault_type_id = int(fault_type_id)
            fault_level_id = int(fault_level_id)

        if service_id is not None:
            service_id = int(service_id)

        if assigned_technician_id is not None:
            assigned_technician_id = int(assigned_technician_id)

    except (TypeError, ValueError):
        return jsonify({
            "error": "IDs must be valid integers"
        }), 400

    source_order_id = (
        source_order_id
        or f"API-{uuid.uuid4().hex[:10].upper()}"
    )

    try:
        with get_connection() as connection:
            with connection.cursor(cursor_factory=RealDictCursor) as cursor:

                cursor.execute(
                    """
                    SELECT vehicle_id
                    FROM auto_repair.vehicle
                    WHERE vehicle_id = %s;
                    """,
                    (vehicle_id,)
                )

                if cursor.fetchone() is None:
                    return jsonify({
                        "error": "Vehicle not found"
                    }), 404

                cursor.execute(
                    """
                    INSERT INTO auto_repair.work_order (
                        source_order_id,
                        vehicle_id,
                        opened_at,
                        promised_at,
                        process_hours,
                        parts_ready,
                        parts_wait_hours,
                        peak_period,
                        notes
                    )
                    VALUES (
                        %s,
                        %s,
                        COALESCE(%s::timestamptz, CURRENT_TIMESTAMP),
                        %s::timestamptz,
                        %s,
                        %s,
                        %s,
                        %s,
                        %s
                    )
                    RETURNING
                        work_order_id,
                        source_order_id,
                        opened_at,
                        promised_at;
                    """,
                    (
                        source_order_id,
                        vehicle_id,
                        opened_at,
                        promised_at,
                        process_hours,
                        parts_ready,
                        parts_wait_hours,
                        peak_period,
                        notes,
                    )
                )

                work_order = cursor.fetchone()
                work_order_id = work_order["work_order_id"]

                cursor.execute(
                    """
                    INSERT INTO auto_repair.work_order_status_history (
                        work_order_id,
                        status,
                        notes
                    )
                    VALUES (
                        %s,
                        'received',
                        'Work order created through API'
                    );
                    """,
                    (work_order_id,)
                )

                if fault_type_id is not None:
                    cursor.execute(
                        """
                        INSERT INTO auto_repair.work_order_fault (
                            work_order_id,
                            fault_type_id,
                            fault_level_id
                        )
                        VALUES (%s, %s, %s);
                        """,
                        (
                            work_order_id,
                            fault_type_id,
                            fault_level_id,
                        )
                    )

                if service_id is not None:
                    cursor.execute(
                        """
                        INSERT INTO auto_repair.work_order_service (
                            work_order_id,
                            service_id,
                            assigned_technician_id,
                            actual_labor_hours,
                            agreed_fee
                        )
                        VALUES (%s, %s, %s, %s, %s);
                        """,
                        (
                            work_order_id,
                            service_id,
                            assigned_technician_id,
                            None,
                            agreed_fee,
                        )
                    )

            connection.commit()

        return jsonify({
            "message": "Work order created successfully",
            "work_order": work_order,
            "status": "received"
        }), 201

    except Exception as error:
        return jsonify({
            "error": "Unable to create work order",
            "message": str(error)
        }), 500

@app.get("/api/work-orders/<source_order_id>")
def get_work_order(source_order_id):
    sql = """
        SELECT *
        FROM auto_repair.repair_order_summary
        WHERE source_order_id = %s;
    """

    try:
        with get_connection() as connection:
            with connection.cursor(cursor_factory=RealDictCursor) as cursor:
                cursor.execute(sql, (source_order_id,))
                row = cursor.fetchone()

        if row is None:
            return jsonify({"error": "Work order not found"}), 404
        return jsonify(row)
    except Exception as error:
        return jsonify({"error": "Unable to load work order", "message": str(error)}), 500


@app.patch("/api/work-orders/<source_order_id>/status")
def update_work_order_status(source_order_id):
    payload = request.get_json(silent=True) or {}
    new_status = str(payload.get("status", "")).strip().lower()
    notes = payload.get("notes")
    changed_by = payload.get("changed_by")

    valid_statuses = {
        "received",
        "inspected",
        "approved",
        "in_progress",
        "waiting_for_parts",
        "completed",
        "closed",
        "cancelled",
    }

    allowed_transitions = {
        "received": {"inspected", "approved", "in_progress", "cancelled"},
        "inspected": {"approved", "in_progress", "cancelled"},
        "approved": {"in_progress", "cancelled"},
        "in_progress": {"waiting_for_parts", "completed", "cancelled"},
        "waiting_for_parts": {"in_progress", "completed", "cancelled"},
        "completed": {"closed"},
        "closed": set(),
        "cancelled": set(),
    }

    if new_status not in valid_statuses:
        return jsonify({"error": "Invalid status"}), 400

    try:
        with get_connection() as connection:
            with connection.cursor(cursor_factory=RealDictCursor) as cursor:
                cursor.execute(
                    """
                    SELECT work_order_id
                    FROM auto_repair.work_order
                    WHERE source_order_id = %s
                    FOR UPDATE;
                    """,
                    (source_order_id,),
                )
                work_order = cursor.fetchone()

                if work_order is None:
                    return jsonify({"error": "Work order not found"}), 404

                cursor.execute(
                    """
                    SELECT status
                    FROM auto_repair.work_order_status_history
                    WHERE work_order_id = %s
                    ORDER BY changed_at DESC, status_history_id DESC
                    LIMIT 1;
                    """,
                    (work_order["work_order_id"],),
                )
                current_status_row = cursor.fetchone()
                current_status = current_status_row["status"] if current_status_row else "received"

                if new_status not in allowed_transitions.get(current_status, set()):
                    return jsonify({
                        "error": "Invalid status transition",
                        "current_status": current_status,
                        "requested_status": new_status,
                    }), 409

                cursor.execute(
                    """
                    UPDATE auto_repair.work_order
                    SET
                        completed_at = CASE
                            WHEN %s = 'completed' THEN COALESCE(completed_at, CURRENT_TIMESTAMP)
                            ELSE completed_at
                        END,
                        closed_at = CASE
                            WHEN %s = 'closed' THEN COALESCE(closed_at, CURRENT_TIMESTAMP)
                            ELSE closed_at
                        END
                    WHERE work_order_id = %s;
                    """,
                    (new_status, new_status, work_order["work_order_id"]),
                )

                cursor.execute(
                    """
                    INSERT INTO auto_repair.work_order_status_history (
                        work_order_id,
                        changed_by,
                        status,
                        notes
                    )
                    VALUES (%s, %s, %s, %s)
                    RETURNING status_history_id, changed_at;
                    """,
                    (work_order["work_order_id"], changed_by, new_status, notes),
                )
                history_row = cursor.fetchone()

            connection.commit()

        return jsonify({
            "source_order_id": source_order_id,
            "previous_status": current_status,
            "new_status": new_status,
            "status_history_id": history_row["status_history_id"],
            "changed_at": history_row["changed_at"],
        })
    except Exception as error:
        return jsonify({"error": "Unable to update work-order status", "message": str(error)}), 500


if __name__ == "__main__":
    app.run(
        host=os.getenv("FLASK_HOST", "127.0.0.1"),
        port=int(os.getenv("FLASK_PORT", "5000")),
        debug=os.getenv("FLASK_DEBUG", "true").lower() == "true",
    )
