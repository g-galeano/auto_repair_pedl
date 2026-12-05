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
- `GET /api/work-orders/WO2023000001`
- `POST /api/work-orders`
- `PATCH /api/work-orders/<source_order_id>/status`

## Scheduling Endpoints

### Get Weighted Priority Queue

- `GET /api/scheduling/priority-queue`
- `GET /api/scheduling/priority-queue?limit=10`

## Compare Scheduling Strategies

- `GET /api/scheduling/compare`
