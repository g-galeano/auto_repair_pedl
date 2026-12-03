import os
import uuid
from contextlib import contextmanager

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

    if vehicle_id is None:
        return jsonify({"error": "vehicle_id is required"}), 400

    try:
        vehicle_id = int(vehicle_id)
    except (TypeError, ValueError):
        return jsonify({"error": "vehicle_id must be an integer"}), 400

    source_order_id = payload.get("source_order_id") or f"API-{uuid.uuid4().hex[:10].upper()}"
    opened_at = payload.get("opened_at")
    process_hours = payload.get("process_hours")
    parts_wait_hours = payload.get("parts_wait_hours", 0)
    parts_ready = payload.get("parts_ready", True)
    peak_period = payload.get("peak_period", False)
    notes = payload.get("notes")

    try:
        with get_connection() as connection:
            with connection.cursor(cursor_factory=RealDictCursor) as cursor:
                cursor.execute(
                    """
                    SELECT vehicle_id
                    FROM auto_repair.vehicle
                    WHERE vehicle_id = %s;
                    """,
                    (vehicle_id,),
                )
                if cursor.fetchone() is None:
                    return jsonify({"error": "Vehicle not found"}), 404

                cursor.execute(
                    """
                    INSERT INTO auto_repair.work_order (
                        source_order_id,
                        vehicle_id,
                        opened_at,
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
                        %s,
                        %s,
                        %s,
                        %s,
                        %s
                    )
                    RETURNING work_order_id, source_order_id, opened_at;
                    """,
                    (
                        source_order_id,
                        vehicle_id,
                        opened_at,
                        process_hours,
                        parts_ready,
                        parts_wait_hours,
                        peak_period,
                        notes,
                    ),
                )
                work_order = cursor.fetchone()

                cursor.execute(
                    """
                    INSERT INTO auto_repair.work_order_status_history (
                        work_order_id,
                        status,
                        notes
                    )
                    VALUES (%s, 'received', 'Work order created through API');
                    """,
                    (work_order["work_order_id"],),
                )

            connection.commit()

        return jsonify(work_order), 201
    except Exception as error:
        return jsonify({"error": "Unable to create work order", "message": str(error)}), 500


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
