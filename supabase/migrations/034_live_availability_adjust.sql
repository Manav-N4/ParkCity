-- Keeps live_availability in step with real parking sessions.
--
-- Each session records whether its check-in actually took a slot
-- (availability_reserved). Check-out gives a slot back only when that flag
-- is set, and clears it in the same transaction, so:
--   * a check-in at a full lot takes nothing, and its check-out returns nothing;
--   * a slot is returned at most once, even for repeated or concurrent calls;
--   * the count stays within 0..total_count.
-- Spots without a live_availability row are never touched.
-- Sessions that already exist default to false: the previous code never
-- decremented availability, so their check-out correctly returns nothing.

alter table public.parking_sessions
  add column if not exists availability_reserved boolean not null default false;

-- Earlier draft of this migration, in case it was applied.
drop function if exists public.adjust_live_availability(uuid, integer);

-- Check-in: take a slot only if one is free, and remember it on the session.
create or replace function public.reserve_session_slot(p_session_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_spot uuid;
begin
  -- Lock the session so two calls for it can't both reserve.
  select spot_id into v_spot
    from public.parking_sessions
   where id = p_session_id
     and checked_out_at is null
     and not availability_reserved
   for update;

  if not found then
    return false;
  end if;

  -- The condition is re-checked after the row lock, so the count never
  -- goes below zero under concurrency.
  update public.live_availability
     set available_count = available_count - 1,
         last_updated_at = now()
   where spot_id = v_spot
     and available_count > 0;

  if not found then
    return false; -- full lot, or the spot has no availability row
  end if;

  update public.parking_sessions
     set availability_reserved = true
   where id = p_session_id;

  return true;
end
$$;

-- Check-out: give back a slot only if this session holds one, at most once.
create or replace function public.release_session_slot(p_session_id uuid)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_spot uuid;
begin
  -- Flipping the flag is the guard: only one call can flip it.
  update public.parking_sessions
     set availability_reserved = false
   where id = p_session_id
     and availability_reserved
  returning spot_id into v_spot;

  if not found then
    return false;
  end if;

  update public.live_availability
     set available_count = least(total_count, available_count + 1),
         last_updated_at = now()
   where spot_id = v_spot;

  return true;
end
$$;

comment on column public.parking_sessions.availability_reserved is
  'True while this session holds a slot taken from live_availability at check-in.';
comment on function public.reserve_session_slot(uuid) is
  'Backend only. At check-in, takes one slot if available and marks the session as holding it.';
comment on function public.release_session_slot(uuid) is
  'Backend only. At check-out, returns the slot only if this session holds one (at most once).';

revoke execute on function public.reserve_session_slot(uuid) from public, anon, authenticated;
revoke execute on function public.release_session_slot(uuid) from public, anon, authenticated;
grant execute on function public.reserve_session_slot(uuid) to service_role;
grant execute on function public.release_session_slot(uuid) to service_role;
