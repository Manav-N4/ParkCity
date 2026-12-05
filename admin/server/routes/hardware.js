const express = require('express');
const supabase = require('../supabase');
const hardwareKey = require('../middleware/hardwareKey');
const { notifyOverstayForSession } = require('../notify/email');

const router = express.Router();

const MAX_FUTURE_MS = 5 * 60 * 1000;
const MAX_STRING_LENGTH = 200;
const EVENT_TYPES = ['ENTRY', 'EXIT'];

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

// Returns a list of problems, one per bad field. Empty means valid.
function validate(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return ['body must be a JSON object'];
  }

  const errors = [];

  if (!EVENT_TYPES.includes(body.event_type)) {
    errors.push('event_type must be "ENTRY" or "EXIT"');
  }

  for (const field of ['rfid_tag', 'parking_lot_id', 'ticket_id']) {
    if (!isNonEmptyString(body[field])) {
      errors.push(`${field} must be a non-empty string`);
    } else if (body[field].trim().length > MAX_STRING_LENGTH) {
      errors.push(`${field} must be at most ${MAX_STRING_LENGTH} characters`);
    }
  }

  for (const field of ['vehicle_number', 'gate_id']) {
    const value = body[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'string') {
      errors.push(`${field} must be a string if provided`);
    } else if (value.trim().length > MAX_STRING_LENGTH) {
      errors.push(`${field} must be at most ${MAX_STRING_LENGTH} characters`);
    }
  }

  const ts = body.timestamp;
  if (!Number.isInteger(ts) || ts < 1e12 || ts > 9999999999999) {
    errors.push('timestamp must be a 13-digit integer (Unix epoch in milliseconds)');
  } else if (ts > Date.now() + MAX_FUTURE_MS) {
    errors.push('timestamp must not be more than 5 minutes in the future (check the reader clock is NTP-synced)');
  }

  return errors;
}

function optionalString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

router.post('/event', hardwareKey, async (req, res) => {
  const body = req.body;
  const errors = validate(body);
  if (errors.length) {
    return res.status(400).json({ error: `Invalid request: ${errors.join('; ')}` });
  }

  const { data, error } = await supabase.rpc('process_hardware_event', {
    p_ticket_id: body.ticket_id.trim(),
    p_event_type: body.event_type,
    p_rfid_tag: body.rfid_tag.trim(),
    p_vehicle_number: optionalString(body.vehicle_number),
    p_parking_lot_id: body.parking_lot_id.trim(),
    p_gate_id: optionalString(body.gate_id),
    p_event_at: new Date(body.timestamp).toISOString(),
    p_raw: body,
  });

  if (error) {
    console.error(`[hardware] ticket ${body.ticket_id}: process_hardware_event failed:`, error.message);
    return res.status(500).json({ error: 'Could not record event, please retry with the same ticket_id' });
  }

  if (data?.status === 'duplicate') {
    console.log(`[hardware] ${body.event_type} ticket ${body.ticket_id}: duplicate`);
    return res.status(200).json({ status: 'duplicate' });
  }

  console.log(
    `[hardware] ${body.event_type} ticket ${body.ticket_id} tag ${body.rfid_tag} lot ${body.parking_lot_id}: session ${data.session_id}` +
      (data.alert_created ? ' (overstay alert)' : '')
  );

  if (data.alert_created) {
    // Never hold up the gate's response on notifications.
    notifyOverstayForSession(data.session_id).catch((err) =>
      console.error(`[notify] session ${data.session_id}:`, err.message)
    );
  }

  return res.status(201).json({ status: 'ok', session_id: data.session_id });
});

module.exports = router;
