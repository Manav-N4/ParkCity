# Park City Admin Dashboard: Build Plan

You are building a standalone admin dashboard for Park City that receives RFID gate events from hardware over HTTP, pairs them into parking sessions, calculates duration, and alerts the admin when a vehicle overstays the allowed limit.

Work phase by phase. At the end of each phase, stop, tell me what to run to verify it, and wait for my go-ahead before starting the next one.

## Ground rules

- Do NOT run `git commit` or `git push`. I commit and push myself. Do not add any Claude/AI attribution, co-author lines or watermarks in code, comments, README or commit messages.
- Write all code directly. No explanation-first back and forth.
- Supabase is the database only (Postgres). The browser never calls `supabase.from()`. All data reads/writes go through the Express server using the service role key. The only thing the browser uses Supabase for is admin login (auth).
- Service role key, hardware API key and email keys stay server-side in env vars only.
- All business logic lives server-side. Pairing ENTRY/EXIT into sessions and overstay detection happen in Postgres functions called via RPC, so they are atomic.
- Display all times in IST (Asia/Kolkata). Store everything as `timestamptz`.

## Repo layout

Create a new folder `admin/` at the root of the existing ParkCity repo (a separate Express server on port 4000 with its own package.json, deployed to the Vultr VPS; see Phase 6):

```
admin/
  server/
    index.js              # Express app: API + serves web/dist in production
    supabase.js           # service-role client
    middleware/
      hardwareKey.js      # checks X-Hardware-Key header
      adminAuth.js        # verifies Supabase JWT + ADMIN_EMAILS allowlist
    routes/
      hardware.js         # POST /hardware/event
      sessions.js         # GET live + history, CSV export
      alerts.js           # GET alerts, POST acknowledge
      settings.js         # GET/PUT lot settings
    jobs/
      overstayCheck.js    # runs every 60s
    notify/
      email.js            # Resend (optional, no-op if key missing)
  web/                    # Vite + React dashboard
  scripts/
    simulate.js           # sends fake ENTRY/EXIT events for testing
  HARDWARE_API.md         # the contract I send to the hardware developer
  .env.example
  package.json
```

Migrations go in the existing `/supabase/migrations/` folder, continuing the numbering (next is `013_`).

## Phase 1: Database (migration `013_admin_hardware.sql`)

### Tables

**hardware_events** (raw, append-only log of every request)
- `id uuid pk default gen_random_uuid()`
- `ticket_id text unique not null` (idempotency key from hardware)
- `event_type text not null check (event_type in ('ENTRY','EXIT'))`
- `rfid_tag text not null`
- `vehicle_number text` (nullable, normalise to uppercase with spaces removed)
- `parking_lot_id text not null`
- `gate_id text`
- `event_at timestamptz not null` (from hardware timestamp)
- `received_at timestamptz not null default now()`
- `raw jsonb not null` (full request body, so extra fields are never lost)
- `session_id uuid` (filled after pairing)

**lot_settings**
- `parking_lot_id text pk`
- `lot_name text`
- `max_duration_minutes int not null default 240`
- `alert_emails text[] not null default '{}'`
- `updated_at timestamptz default now()`

**parking_sessions**
- `id uuid pk default gen_random_uuid()`
- `rfid_tag text not null`
- `vehicle_number text`
- `parking_lot_id text not null`
- `check_in_at timestamptz` (nullable: EXIT with no matching ENTRY)
- `check_out_at timestamptz`
- `duration_seconds int generated always as (extract(epoch from (check_out_at - check_in_at))::int) stored`
- `status text not null check (status in ('open','closed','missed_exit','exit_without_entry'))`
- `limit_minutes int` (snapshot of the lot limit at check-in, so changing settings later doesn't rewrite history)
- `overstay_alerted_at timestamptz`
- `entry_event_id uuid`, `exit_event_id uuid`
- `created_at timestamptz default now()`
- Partial unique index: only one `open` session per `(rfid_tag, parking_lot_id)`.
- Indexes on `(status)`, `(check_in_at desc)`, `(vehicle_number)`, `(rfid_tag)`.

**overstay_alerts**
- `id uuid pk default gen_random_uuid()`
- `session_id uuid not null references parking_sessions(id)` with `unique(session_id)` (one alert per session)
- `detected_at timestamptz not null default now()`
- `minutes_parked_at_detection int not null`
- `limit_minutes int not null`
- `acknowledged_at timestamptz`, `acknowledged_by text`

Enable RLS on all four tables with no public policies (only the service role touches them).

### Function `process_hardware_event(...)` (returns jsonb)

Takes the validated fields + raw jsonb. In one transaction:
1. Insert into `hardware_events` with `on conflict (ticket_id) do nothing`. If nothing inserted, return `{"status":"duplicate"}`.
2. Ensure a `lot_settings` row exists for the lot (insert default if missing).
3. **ENTRY:** if an `open` session already exists for this rfid + lot, mark it `missed_exit` (keep check_out null). Then insert a new `open` session with `check_in_at = event_at`, `limit_minutes` from lot_settings.
4. **EXIT:** find the `open` session for this rfid + lot. If found, set `check_out_at`, `status='closed'`, `exit_event_id`. If not found, insert a session with `status='exit_without_entry'`, `check_out_at` set, `check_in_at` null.
5. On EXIT of a matched session: if duration exceeded `limit_minutes` and `overstay_alerted_at` is null, insert into `overstay_alerts` and set `overstay_alerted_at` (catches cars that left before the background check ran).
6. Update `hardware_events.session_id`.
7. Return `{"status":"ok","session_id":...,"alert_created":true|false}`.

Remember: `CREATE OR REPLACE` cannot change a function's return type, so use `drop function if exists` first.

### Function `flag_overstays()` (returns setof rows)

Finds `open` sessions where `now() - check_in_at > limit_minutes` and `overstay_alerted_at is null`, inserts into `overstay_alerts`, sets `overstay_alerted_at`, and returns the newly flagged rows joined with vehicle_number, rfid_tag, lot name, check_in_at, minutes parked, and the lot's alert_emails. Use `for update skip locked` so overlapping runs never double-alert.

**Stop here.** Give me the verification SQL (information_schema.columns + pg_proc queries) and a few test `select process_hardware_event(...)` calls covering: normal entry/exit, duplicate ticket_id, two ENTRYs in a row, EXIT with no ENTRY.

## Phase 2: Hardware ingest endpoint

`POST /hardware/event`, protected by `hardwareKey.js` (compare `X-Hardware-Key` to `HARDWARE_API_KEY` using `crypto.timingSafeEqual`; 401 on mismatch).

Request body:
```json
{
  "event_type": "ENTRY",
  "rfid_tag": "A3F2BC91",
  "vehicle_number": "KA01AB1234",
  "parking_lot_id": "LOT_KORAM_01",
  "gate_id": "GATE_A",
  "timestamp": 1764850800000,
  "ticket_id": "TKT-20261204-00147"
}
```

Validation (return 400 with a clear `error` message listing every bad field):
- `event_type` is `ENTRY` or `EXIT`
- `rfid_tag`, `parking_lot_id`, `ticket_id` are non-empty strings
- `timestamp` is a 13-digit integer (epoch milliseconds), not more than 5 minutes in the future
- `vehicle_number` and `gate_id` optional
- Any extra fields are accepted and kept in `raw`

Responses:
- `201 {"status":"ok","session_id":"..."}`
- `200 {"status":"duplicate"}` (same ticket_id resent; hardware should treat as success)
- `400 {"error":"..."}`, `401`, `500 {"error":"..."}`

If the RPC result has `alert_created: true`, fire the notification (do not block the response on email sending).

Also add `GET /health` returning `{"ok":true}` (no auth) so the hardware dev can check the server is up.

Write `scripts/simulate.js`: sends a realistic sequence (several cars entering, one leaving early, one overstaying, one duplicate, one exit-without-entry) to a URL passed as an argument, with timestamps I can control so I can test overstays without waiting hours.

Write `HARDWARE_API.md`: endpoint, headers, body fields with types, example curl, all responses, and these rules for the hardware side: send one request per barrier event; retry on timeout or 5xx with the SAME ticket_id; ticket_id must be unique per event; timestamp is the time of the scan, not the time of sending; allow a 60s request timeout.

**Stop here.** Give me curl commands to test locally.

## Phase 3: Overstay job + notifications

`jobs/overstayCheck.js`: on server start, and every `OVERSTAY_CHECK_INTERVAL_MS` (default 60000), call `flag_overstays()` and send a notification for each returned row. Wrap in try/catch so one failure never kills the loop.

`notify/email.js`: if `RESEND_API_KEY` is set, send an email to the lot's `alert_emails` (fall back to `DEFAULT_ALERT_EMAIL`). Subject: `Overstay: KA01AB1234 at <lot name>`. Body: vehicle number, RFID, check-in time (IST), minutes parked vs limit, link to the dashboard alerts page. If no key is set, just log it. The dashboard itself is the primary notification channel; email is a bonus.

## Phase 4: Admin API (all behind `adminAuth.js`)

`adminAuth.js`: verify the Supabase access token from `Authorization: Bearer` using `jose` against the Supabase JWKS endpoint, then check the email is in `ADMIN_EMAILS` (comma-separated env var). 403 otherwise.

- `GET /api/sessions/live?lot=` : open sessions with live elapsed minutes and an `is_overstaying` flag
- `GET /api/sessions?lot=&from=&to=&q=&status=&page=` : history, `q` searches vehicle_number and rfid_tag, paginated (50 per page)
- `GET /api/sessions/export.csv` : same filters, CSV download with IST times and duration in h:mm
- `GET /api/stats?lot=` : currently parked count, today's entries, today's average duration, active overstays
- `GET /api/alerts?status=unacknowledged|all`
- `POST /api/alerts/:id/acknowledge`
- `GET /api/settings` and `PUT /api/settings/:lotId` (max_duration_minutes 1 to 10080, alert_emails validated)

## Phase 5: Dashboard UI (`web/`, Vite + React)

Login with Supabase email + password (or email OTP) using the anon key; send the access token on every API call. Clean, functional, desktop-first.

Pages:
1. **Live**: stat tiles on top (parked now, entries today, avg duration today, overstays now). Table of currently parked cars: vehicle number, RFID, lot, gate, check-in time, elapsed time ticking every second, limit. Overstaying rows highlighted red and sorted first. Auto-refresh every 10 seconds.
2. **Alerts**: unacknowledged overstays at the top with an Acknowledge button. A red badge with the unacknowledged count in the nav on every page, plus a browser notification + sound when a new alert appears (request permission once).
3. **History**: filters (lot, date range, search, status), paginated table, Export CSV button. Show `missed_exit` and `exit_without_entry` with a small warning label.
4. **Settings**: per-lot max duration (hours + minutes input) and alert emails.

## Phase 6: Deploy on the Vultr VPS

Hosting changed from Render to the Vultr VPS that also runs the app backend.

- Root `admin/package.json` scripts: `build` (installs and builds web), `start` (runs server). Express serves `web/dist` and falls back to `index.html` for client routes.
- `.env.example` with: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `HARDWARE_API_KEY`, `ADMIN_EMAILS`, `RESEND_API_KEY`, `ALERT_FROM_EMAIL`, `DEFAULT_ALERT_EMAIL`, `DASHBOARD_URL`, `OVERSTAY_CHECK_INTERVAL_MS`, `PORT`.
- Runs under pm2 as `parkcity-admin` (port 4000), alongside the existing backend process. Give me the pm2 commands (start, save, startup) or an ecosystem file.
- nginx server block for `admin.<domain>` proxying to `127.0.0.1:4000`, with Let's Encrypt (certbot) TLS and an HTTP to HTTPS redirect.
- Give me the deploy/update steps, the DNS record to add, and the command to generate a strong `HARDWARE_API_KEY`.

## Definition of done

Running `node scripts/simulate.js https://admin.<domain>` against the deployed service results in: sessions showing on the Live page, a correct duration on exit in History, an overstay appearing on the Alerts page with the badge and browser notification, and (if configured) an email arriving. Nothing mocked.
