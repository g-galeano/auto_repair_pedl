# Auto Repair Backend

Flask API for the Auto Repair Management System.

## Setup

From this `backend` folder:

```bash
python -m venv .venv
```

Windows PowerShell:

```powershell
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `.env` with the PostgreSQL database name, username, and password.

Start the API:

```powershell
python app.py
```

## Initial endpoints

- `GET /api/health`
- `GET /api/dashboard`
- `GET /api/work-orders?limit=25&offset=0`
- `GET /api/work-orders?status=closed`
- `GET /api/work-orders?peak_only=true`
- `GET /api/work-orders/<source_order_id>`
- `POST /api/work-orders`
- `PATCH /api/work-orders/<source_order_id>/status`

## Vehicle and Reference Data Endpoints

- `GET /api/vehicles`
- `GET /api/reference-data`

## Scheduling Endpoints

### Get Weighted Priority Queue

- `GET /api/scheduling/priority-queue`
- `GET /api/scheduling/priority-queue?limit=10`

## Compare Scheduling Strategies

- `GET /api/scheduling/compare`

## Create a Work Order

- `POST /api/work-orders`
Content-Type: application/json
Example request body:
{
  "vehicle_id": 1,
  "fault_type_id": 2,
  "fault_level_id": 3,
  "service_id": 4,
  "assigned_technician_id": 15,
  "opened_at": "2026-12-08T09:00:00-08:00",
  "promised_at": "2026-12-08T17:00:00-08:00",
  "process_hours": 4.5,
  "parts_ready": true,
  "parts_wait_hours": 0,
  "peak_period": false,
  "agreed_fee": 350.00,
  "notes": "Brake inspection and replacement"
}