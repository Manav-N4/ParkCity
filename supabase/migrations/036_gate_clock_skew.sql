-- Gate readers' clocks can differ slightly. An EXIT now pairs with an open
-- session whose check_in_at is up to 2 minutes after the EXIT's event_at.
-- In that case check_out_at is clamped to check_in_at, so duration_seconds
-- is 0 and the check_out_at >= check_in_at rule still holds.
-- Everything else is unchanged from 035.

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
  v_check_out timestamptz;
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
    -- 4. Close the open session for this tag. Allow up to 2 minutes of clock
    --    skew between the entry and exit readers; beyond that, an open
    --    session that started after this EXIT can't be its pair.
    select id, check_in_at, limit_minutes, overstay_alerted_at
      into v_session_id, v_check_in, v_session_limit, v_alerted_at
      from public.gate_sessions
     where rfid_tag = p_rfid_tag
       and parking_lot_id = p_parking_lot_id
       and status = 'open'
       and check_in_at <= p_event_at + interval '2 minutes'
     for update;

    if v_session_id is not null then
      v_check_out := greatest(p_event_at, v_check_in);

      update public.gate_sessions
         set check_out_at = v_check_out,
             status = 'closed',
             exit_event_id = v_event_id,
             vehicle_number = coalesce(vehicle_number, v_vehicle)
       where id = v_session_id;

      -- 5. Catch overstays that left before the background check flagged them.
      v_minutes := floor(extract(epoch from (v_check_out - v_check_in)) / 60)::int;

      if v_alerted_at is null
         and v_session_limit is not null
         and v_check_out - v_check_in > make_interval(mins => v_session_limit) then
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

comment on function public.process_hardware_event(text, text, text, text, text, text, timestamptz, jsonb) is
  'Admin server only. Logs a gate event (idempotent on ticket_id) and pairs ENTRY/EXIT into gate_sessions, tolerating 2 minutes of reader clock skew.';

revoke execute on function public.process_hardware_event(text, text, text, text, text, text, timestamptz, jsonb)
  from public, anon, authenticated;
grant execute on function public.process_hardware_event(text, text, text, text, text, text, timestamptz, jsonb)
  to service_role;
