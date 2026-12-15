-- Admin dashboard: RFID gate events from hardware, paired into gate sessions,
-- with overstay detection.
--
-- Named gate_sessions (not parking_sessions) because parking_sessions already
-- holds the consumer app's user check-ins.
--
-- Only the service role touches these tables and functions. RLS is enabled
-- with no policies, and execute is revoked from public, anon and authenticated.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.hardware_events (
  id uuid primary key default gen_random_uuid(),
  ticket_id text not null unique,
  event_type text not null check (event_type in ('ENTRY', 'EXIT')),
  rfid_tag text not null,
  vehicle_number text,
  parking_lot_id text not null,
  gate_id text,
  event_at timestamptz not null,
  received_at timestamptz not null default now(),
  raw jsonb not null,
  session_id uuid
);

create table public.lot_settings (
  parking_lot_id text primary key,
  lot_name text,
  max_duration_minutes int not null default 240
    check (max_duration_minutes between 1 and 10080),
  alert_emails text[] not null default '{}',
  updated_at timestamptz default now()
);

create table public.gate_sessions (
  id uuid primary key default gen_random_uuid(),
  rfid_tag text not null,
  vehicle_number text,
  parking_lot_id text not null,
  check_in_at timestamptz,
  check_out_at timestamptz,
  duration_seconds int generated always as
    (extract(epoch from (check_out_at - check_in_at))::int) stored,
  status text not null
    check (status in ('open', 'closed', 'missed_exit', 'exit_without_entry')),
  limit_minutes int,
  overstay_alerted_at timestamptz,
  entry_event_id uuid references public.hardware_events(id),
  exit_event_id uuid references public.hardware_events(id),
  created_at timestamptz default now(),
  constraint gate_sessions_checkout_after_checkin
    check (check_out_at is null or check_in_at is null or check_out_at >= check_in_at)
);

alter table public.hardware_events
  add constraint hardware_events_session_id_fkey
  foreign key (session_id) references public.gate_sessions(id);

create unique index gate_sessions_one_open_per_tag_lot
  on public.gate_sessions (rfid_tag, parking_lot_id)
  where status = 'open';
create index gate_sessions_status_idx on public.gate_sessions (status);
create index gate_sessions_check_in_at_idx on public.gate_sessions (check_in_at desc);
create index gate_sessions_vehicle_number_idx on public.gate_sessions (vehicle_number);
create index gate_sessions_rfid_tag_idx on public.gate_sessions (rfid_tag);
create index hardware_events_session_id_idx on public.hardware_events (session_id);

create table public.overstay_alerts (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.gate_sessions(id),
  detected_at timestamptz not null default now(),
  minutes_parked_at_detection int not null,
  limit_minutes int not null,
  acknowledged_at timestamptz,
  acknowledged_by text
);

create index overstay_alerts_unacknowledged_idx
  on public.overstay_alerts (detected_at desc)
  where acknowledged_at is null;

alter table public.hardware_events enable row level security;
alter table public.lot_settings enable row level security;
alter table public.gate_sessions enable row level security;
alter table public.overstay_alerts enable row level security;

-- ---------------------------------------------------------------------------
-- process_hardware_event: log one gate event and pair it into a session.
-- ---------------------------------------------------------------------------

drop function if exists public.process_hardware_event(
  text, text, text, text, text, text, timestamptz, jsonb
);

create function public.process_hardware_event(
  p_ticket_id text,
  p_event_type text,
  p_rfid_tag text,
  p_vehicle_number text,
  p_parking_lot_id text,
  p_gate_id text,
  p_event_at timestamptz,
  p_raw jsonb
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_vehicle text := nullif(upper(regexp_replace(coalesce(p_vehicle_number, ''), '\s', '', 'g')), '');
  v_event_id uuid;
  v_limit int;
  v_session_id uuid;
  v_check_in timestamptz;
  v_session_limit int;
  v_alerted_at timestamptz;
  v_minutes int;
  v_alert_created boolean := false;
begin
  -- 1. Idempotency: a resent ticket_id changes nothing.
  insert into public.hardware_events
    (ticket_id, event_type, rfid_tag, vehicle_number, parking_lot_id, gate_id, event_at, raw)
  values
    (p_ticket_id, p_event_type, p_rfid_tag, v_vehicle, p_parking_lot_id, p_gate_id, p_event_at, p_raw)
  on conflict (ticket_id) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    return jsonb_build_object('status', 'duplicate');
  end if;

  -- Serialise all pairing for this tag at this lot, so concurrent events
  -- for the same car can't both open (or both close) a session.
  perform pg_advisory_xact_lock(hashtextextended(p_rfid_tag || '|' || p_parking_lot_id, 0));

  -- 2. Make sure the lot has settings.
  insert into public.lot_settings (parking_lot_id)
  values (p_parking_lot_id)
  on conflict (parking_lot_id) do nothing;

  select max_duration_minutes into v_limit
    from public.lot_settings
   where parking_lot_id = p_parking_lot_id;

  if p_event_type = 'ENTRY' then
    -- 3. A still-open session means its EXIT was never seen.
    update public.gate_sessions
       set status = 'missed_exit'
     where rfid_tag = p_rfid_tag
       and parking_lot_id = p_parking_lot_id
       and status = 'open';

    insert into public.gate_sessions
      (rfid_tag, vehicle_number, parking_lot_id, check_in_at, status, limit_minutes, entry_event_id)
    values
      (p_rfid_tag, v_vehicle, p_parking_lot_id, p_event_at, 'open', v_limit, v_event_id)
    returning id into v_session_id;

  elsif p_event_type = 'EXIT' then
    -- 4. Close the open session for this tag. An open session that started
    --    after this EXIT's scan time can't be its pair, so it stays open.
    select id, check_in_at, limit_minutes, overstay_alerted_at
      into v_session_id, v_check_in, v_session_limit, v_alerted_at
      from public.gate_sessions
     where rfid_tag = p_rfid_tag
       and parking_lot_id = p_parking_lot_id
       and status = 'open'
       and check_in_at <= p_event_at
     for update;

    if v_session_id is not null then
      update public.gate_sessions
         set check_out_at = p_event_at,
             status = 'closed',
             exit_event_id = v_event_id,
             vehicle_number = coalesce(vehicle_number, v_vehicle)
       where id = v_session_id;

      -- 5. Catch overstays that left before the background check flagged them.
      v_minutes := floor(extract(epoch from (p_event_at - v_check_in)) / 60)::int;

      if v_alerted_at is null
         and v_session_limit is not null
         and p_event_at - v_check_in > make_interval(mins => v_session_limit) then
        insert into public.overstay_alerts (session_id, minutes_parked_at_detection, limit_minutes)
        values (v_session_id, v_minutes, v_session_limit)
        on conflict (session_id) do nothing;

        v_alert_created := found;

        update public.gate_sessions
           set overstay_alerted_at = now()
         where id = v_session_id;
      end if;
    else
      insert into public.gate_sessions
        (rfid_tag, vehicle_number, parking_lot_id, check_out_at, status, limit_minutes, exit_event_id)
      values
        (p_rfid_tag, v_vehicle, p_parking_lot_id, p_event_at, 'exit_without_entry', v_limit, v_event_id)
      returning id into v_session_id;
    end if;

  else
    raise exception 'invalid event_type: %', p_event_type;
  end if;

  -- 6. Link the raw event to its session.
  update public.hardware_events
     set session_id = v_session_id
   where id = v_event_id;

  -- 7.
  return jsonb_build_object(
    'status', 'ok',
    'session_id', v_session_id,
    'alert_created', v_alert_created
  );
end
$$;

-- ---------------------------------------------------------------------------
-- flag_overstays: alert once for every open session past its limit.
-- ---------------------------------------------------------------------------

drop function if exists public.flag_overstays();

create function public.flag_overstays()
returns table (
  alert_id uuid,
  session_id uuid,
  vehicle_number text,
  rfid_tag text,
  parking_lot_id text,
  lot_name text,
  check_in_at timestamptz,
  minutes_parked int,
  limit_minutes int,
  alert_emails text[]
)
language sql
set search_path = ''
as $$
  with candidates as (
    -- skip locked: an overlapping run (or an EXIT being processed) owns
    -- those rows, so they are never alerted twice.
    select s.id
      from public.gate_sessions s
     where s.status = 'open'
       and s.overstay_alerted_at is null
       and s.check_in_at is not null
       and s.limit_minutes is not null
       and now() - s.check_in_at > make_interval(mins => s.limit_minutes)
     for update skip locked
  ),
  flagged as (
    update public.gate_sessions s
       set overstay_alerted_at = now()
      from candidates c
     where s.id = c.id
    returning s.id, s.vehicle_number, s.rfid_tag, s.parking_lot_id, s.check_in_at, s.limit_minutes
  ),
  inserted as (
    insert into public.overstay_alerts (session_id, minutes_parked_at_detection, limit_minutes)
    select f.id,
           floor(extract(epoch from (now() - f.check_in_at)) / 60)::int,
           f.limit_minutes
      from flagged f
    on conflict (session_id) do nothing
    returning id, session_id, minutes_parked_at_detection
  )
  select i.id,
         f.id,
         f.vehicle_number,
         f.rfid_tag,
         f.parking_lot_id,
         l.lot_name,
         f.check_in_at,
         i.minutes_parked_at_detection,
         f.limit_minutes,
         coalesce(l.alert_emails, '{}')
    from inserted i
    join flagged f on f.id = i.session_id
    left join public.lot_settings l on l.parking_lot_id = f.parking_lot_id
   order by f.check_in_at;
$$;

comment on function public.process_hardware_event(text, text, text, text, text, text, timestamptz, jsonb) is
  'Admin server only. Logs a gate event (idempotent on ticket_id) and pairs ENTRY/EXIT into gate_sessions.';
comment on function public.flag_overstays() is
  'Admin server only. Creates one overstay alert per open session past its limit and returns the new alerts.';

revoke execute on function public.process_hardware_event(text, text, text, text, text, text, timestamptz, jsonb)
  from public, anon, authenticated;
revoke execute on function public.flag_overstays() from public, anon, authenticated;
grant execute on function public.process_hardware_event(text, text, text, text, text, text, timestamptz, jsonb)
  to service_role;
grant execute on function public.flag_overstays() to service_role;
