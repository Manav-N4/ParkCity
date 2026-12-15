# Park City Gate Hardware API

This document describes how gate RFID readers report vehicle entries and exits to the Park City server.

## Endpoint

```
POST https://admin.<domain>/hardware/event
```

HTTPS only. Send one request for every barrier event (one per ENTRY scan and one per EXIT scan).

### Health check

```
GET https://admin.<domain>/health
```

No authentication. Returns `200 {"ok":true}` when the server is up.

## Headers

| Header           | Value                                   |
| ---------------- | --------------------------------------- |
| `Content-Type`   | `application/json`                      |
| `X-Hardware-Key` | The API key issued to you by Park City  |

Keep the API key secret. Do not log it or print it on any display.

## Request body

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

| Field            | Type    | Required | Description |
| ---------------- | ------- | -------- | ----------- |
| `event_type`     | string  | yes      | `"ENTRY"` or `"EXIT"` (uppercase). |
| `rfid_tag`       | string  | yes      | The RFID tag ID as read. Must be identical on entry and exit for the same vehicle. Max 200 characters. |
| `parking_lot_id` | string  | yes      | The lot ID assigned by Park City, e.g. `LOT_KORAM_01`. Max 200 characters. |
| `ticket_id`      | string  | yes      | Unique ID for this event. See the rules below. Max 200 characters. |
| `timestamp`      | integer | yes      | Time of the scan as a Unix epoch in **milliseconds** (13 digits), e.g. `1764850800000`. Not a string. |
| `vehicle_number` | string  | no       | Registration number if known. Spaces and case don't matter. Use `null` or leave it out if unknown. |
| `gate_id`        | string  | no       | Which gate/barrier produced the event, e.g. `GATE_A`. |

You may include extra fields (for example a reader serial number or firmware version). They are stored as-is.

## Example

```bash
curl -X POST https://admin.<domain>/hardware/event \
  -H "Content-Type: application/json" \
  -H "X-Hardware-Key: $HARDWARE_API_KEY" \
  --max-time 60 \
  -d '{
    "event_type": "ENTRY",
    "rfid_tag": "A3F2BC91",
    "vehicle_number": "KA01AB1234",
    "parking_lot_id": "LOT_KORAM_01",
    "gate_id": "GATE_A",
    "timestamp": 1764850800000,
    "ticket_id": "TKT-20261204-00147"
  }'
```

## Responses

| Status | Body | Meaning | What the hardware should do |
| ------ | ---- | ------- | --------------------------- |
| `201`  | `{"status":"ok","session_id":"<uuid>"}` | Event recorded. | Done. |
| `200`  | `{"status":"duplicate"}` | This `ticket_id` was already recorded (usually a retry after a lost response). | Treat as success. Done. |
| `400`  | `{"error":"Invalid request: ..."}` | The body is invalid. The message lists every bad field. | Do **not** retry unchanged. Log the error and fix the payload. |
| `401`  | `{"error":"Invalid or missing X-Hardware-Key"}` | Missing or wrong API key. | Do not retry. Check the configured key. |
| `500`  | `{"error":"..."}` | Temporary server problem. | Retry (see below). |

Any other 5xx status (for example `502` or `503` during a restart) should be treated like `500`.

## Rules for the hardware side

1. **One request per barrier event.** Every physical ENTRY or EXIT scan produces exactly one event, sent as soon as possible.
2. **`ticket_id` must be unique per event.** Never reuse a `ticket_id` for a different scan, including across reboots and across gates. A safe format is `<gate>-<date>-<counter>`, with the counter stored in non-volatile memory, or a UUID.
3. **Retry with the SAME `ticket_id`.** On a timeout, network error or any 5xx response, resend the identical request (same `ticket_id`, same `timestamp`). The server ignores repeats and answers `200 duplicate`, so retries are always safe. Use backoff between attempts (for example 2s, 5s, 15s, 30s, then every 60s) and keep unsent events in a queue that survives power loss.
4. **Use a 60 second request timeout.**
5. **`timestamp` is the time of the scan, not the time of sending.** A retried or queued event keeps its original scan time.
6. **Every reader's clock must be NTP-synced.** Durations are worked out by comparing the entry reader's timestamp with the exit reader's, so clocks must agree. Timestamps more than 5 minutes in the future are rejected with `400`. Small differences between readers (up to 2 minutes) are tolerated.
7. **Send events in the order they happened where possible.** If queued events are sent after an outage, send them oldest first.
