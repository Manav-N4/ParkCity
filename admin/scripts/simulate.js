#!/usr/bin/env node
// Sends a realistic sequence of gate events to the admin server.
//
// Usage:
//   node scripts/simulate.js <base-url> <hardware-api-key> [--lot=LOT_SIM_01] [--overstay-minutes=300]
//
// Timestamps are backdated relative to now, so overstays show up without
// waiting. Each run uses fresh ticket_ids and RFID tags, so runs never collide.

const args = process.argv.slice(2);
const positional = args.filter((a) => !a.startsWith('--'));
const flags = Object.fromEntries(
  args.filter((a) => a.startsWith('--')).map((a) => {
    const [k, v] = a.slice(2).split('=');
    return [k, v];
  })
);

const [baseUrlArg, apiKey] = positional;
if (!baseUrlArg || !apiKey) {
  console.error('Usage: node scripts/simulate.js <base-url> <hardware-api-key> [--lot=LOT_SIM_01] [--overstay-minutes=300]');
  process.exit(1);
}

const baseUrl = baseUrlArg.replace(/\/+$/, '');
const lot = flags.lot || 'LOT_SIM_01';
const overstayMinutes = Number(flags['overstay-minutes'] || 300);

const run = Date.now().toString(36).toUpperCase();
const MIN = 60 * 1000;
const now = Date.now();
const ago = (minutes) => now - Math.round(minutes * MIN);

let seq = 0;
const ticket = () => `SIM-${run}-${String(++seq).padStart(3, '0')}`;
const tag = (n) => `SIM${run}${n}`;

const cars = {
  early: { rfid_tag: tag('A'), vehicle_number: 'KA01AB1234' },
  normal: { rfid_tag: tag('B'), vehicle_number: 'KA03MN4567' },
  parked: { rfid_tag: tag('C'), vehicle_number: 'MH12XY9999' },
  overstayParked: { rfid_tag: tag('D'), vehicle_number: 'KA05ZZ0001' },
  overstayExit: { rfid_tag: tag('E'), vehicle_number: 'KA09QQ7777' },
  noEntry: { rfid_tag: tag('F'), vehicle_number: 'DL3C0001' },
  skew: { rfid_tag: tag('G'), vehicle_number: 'TN07CD2468' },
};

function event(car, eventType, timestamp, gate) {
  return {
    event_type: eventType,
    rfid_tag: car.rfid_tag,
    vehicle_number: car.vehicle_number,
    parking_lot_id: lot,
    gate_id: gate || (eventType === 'ENTRY' ? 'GATE_A' : 'GATE_B'),
    timestamp,
    ticket_id: ticket(),
  };
}

const firstEntry = event(cars.early, 'ENTRY', ago(25));

const steps = [
  ['Early leaver enters', 'expect 201', firstEntry],
  ['Early leaver exits after 15 min', 'expect 201, closed', event(cars.early, 'EXIT', ago(10))],
  ['Normal car enters', 'expect 201', event(cars.normal, 'ENTRY', ago(95))],
  ['Normal car exits after 90 min', 'expect 201, closed', event(cars.normal, 'EXIT', ago(5))],
  ['Car enters and stays parked', 'expect 201, open', event(cars.parked, 'ENTRY', ago(40))],
  [
    `Overstay: entered ${overstayMinutes} min ago, still parked`,
    'expect 201, open (the background job will flag it)',
    event(cars.overstayParked, 'ENTRY', ago(overstayMinutes)),
  ],
  [
    `Overstay: entered ${overstayMinutes + 20} min ago`,
    'expect 201',
    event(cars.overstayExit, 'ENTRY', ago(overstayMinutes + 20)),
  ],
  ['Overstay: exits now', 'expect 201, alert created at exit (see server log)', event(cars.overstayExit, 'EXIT', ago(0))],
  ['Duplicate: resend the first ENTRY unchanged', 'expect 200 duplicate', { ...firstEntry }],
  ['EXIT with no ENTRY', 'expect 201, exit_without_entry', event(cars.noEntry, 'EXIT', ago(1))],
  ['Clock skew: entry reader 90s fast', 'expect 201', event(cars.skew, 'ENTRY', ago(0), 'GATE_A')],
  [
    'Clock skew: exit stamped 60s before the entry',
    'expect 201, closed with duration 0',
    event(cars.skew, 'EXIT', ago(1), 'GATE_B'),
  ],
];

async function send(body) {
  const res = await fetch(`${baseUrl}/hardware/event`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Hardware-Key': apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed };
}

async function main() {
  console.log(`Simulating against ${baseUrl}/hardware/event, lot ${lot}, run ${run}\n`);
  let failures = 0;

  for (const [i, [label, expectation, body]] of steps.entries()) {
    try {
      const { status, body: resBody } = await send(body);
      if (status >= 400) failures++;
      console.log(`${String(i + 1).padStart(2)}. ${label}`);
      console.log(`    ${body.event_type} ${body.rfid_tag} ${body.ticket_id} @ ${new Date(body.timestamp).toISOString()}`);
      console.log(`    ${expectation}`);
      console.log(`    -> ${status} ${JSON.stringify(resBody)}\n`);
    } catch (err) {
      failures++;
      console.log(`${String(i + 1).padStart(2)}. ${label}\n    -> request failed: ${err.message}\n`);
    }
  }

  console.log(failures ? `${failures} request(s) failed.` : 'All requests accepted.');
  console.log(`Tags used in this run start with SIM${run}.`);
  process.exitCode = failures ? 1 : 0;
}

main();
