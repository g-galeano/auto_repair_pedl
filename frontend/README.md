# PEDL: Auto Repair Frontend

Plain HTML/CSS/JavaScript frontend for the Auto Repair Management System. There is no build step and nothing to install.

## Running it

1. Start the backend (see `backend/README.md`). By default it listens on `http://127.0.0.1:5000`.
2. Open `frontend/index.html` in a browser, or serve the folder:

   ```powershell
   cd frontend
   python -m http.server 5500
   # then open http://localhost:5500
   ```

**No database yet?** Click **Use demo data** in the red banner, or open `index.html?mock=1`. Demo mode answers every API call in the browser (`js/mock.js`) with the same response shapes, validation messages and status rules as `backend/app.py`. The connection indicator in the top bar shows **Demo data** while it is on. Switch back from ⚙ Settings, which is also where the backend URL can be changed.

## Features (from the progress report)

| Report feature | Where it is | Backend endpoints |
|---|---|---|
| Service tickets: create, edit, close | **Check in a car** button; click any ticket to edit it or move it, including "Picked up — close ticket" | `POST /api/work-orders`, `GET /api/work-orders/<id>`, `PATCH …/status` |
| Ticket board grouped by status | **Board**: Waiting / In queue · In progress · Waiting on parts · Ready for pickup. Drag cards between columns; only moves the backend allows are accepted | `GET /api/work-orders?status=…` (paged past the 100-row limit) |
| Time-in-shop tracking | Live clock on every card and ticket; amber after 24 h, red after 72 h; the 3 longest-waiting cars are marked **Oldest**. The ticket view shows total time, time in the current status, and hours spent waiting on parts | `opened_at`, `status_changed_at`, `parts_wait_hours` |
| "Parts needed" label | Tag on cards, with the parts list. Moving a ticket to Waiting on parts asks for the list, which is sent as the status-change note | `PATCH …/status` (`notes`) |
| Next-job prioritization | **Next jobs** page, plus the **Up next** strip on the board | `GET /api/scheduling/priority-queue` |
| Employee and manager roles | **Viewing as** menu in the top bar. Technicians see their own jobs plus unassigned waiting cars, can claim and start jobs, and can't start a job assigned to someone else. Managers see everything, can reassign, and get the Dashboard and Strategies pages | `GET /api/reference-data` (technicians) |
| Manager dashboard | **Dashboard**: open tickets, average time in shop, cars waiting on parts, longest-waiting cars, workload per technician, plus all-time stats and charts | `GET /api/dashboard` |
| Search and filters | **Tickets**: search by customer, vehicle, fault, ticket # or technician; filter by status, technician and peak period; open by exact ticket #. The board has search and filters too | `GET /api/work-orders` |
| Algorithm comparison (research question) | **Strategies**: FIFO vs. weighted priority on wait, turnaround, lateness and on-time %, for all jobs and for priority jobs | `GET /api/scheduling/compare` |
| Keeping screens up to date | Screens refresh every 30 s. If two people move the same ticket, the backend's 409 response is shown as "someone may have just updated it" and the board reloads | |

## Files

```
index.html          page shell; scripts load in dependency order
css/styles.css      all styling
js/config.js        API URL, refresh interval, time thresholds
js/store.js         settings + browser-side ticket edits (localStorage)
js/util.js          status rules (mirrors the backend), formatting, icons
js/api.js           one function per backend endpoint
js/mock.js          demo-mode backend
js/ui.js            dialogs, toasts, tooltips, live clocks
js/charts.js        bar charts with a "View as table" toggle
js/data.js          shared loaders, technician assignment, claim rules
js/views/*.js       board, queue, dashboard, tickets, compare, ticket dialog, check-in form
js/app.js           navigation, roles, settings, auto-refresh
```

Note on Flask's JSON: Postgres `numeric` values arrive as strings (`"12.50"`) and timestamps as RFC 822 strings. `util.num()` and `util.parseDate()` handle both, so use them when adding new fields.
