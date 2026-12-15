-- Public profile identity for the Profile QR code / digital parking ticket.
--
-- Every profile gets a permanent, opaque public_id. It is what the QR code
-- encodes (parkcity://profile/<public_id>), so the auth user id is never
-- exposed and the code stays the same when the name or photo changes.
--
-- Format: 16 lowercase hex characters (64 random bits). Unguessable, so
-- profiles can't be enumerated, and short enough for a dense-free QR code.
-- Clients can't change it: profile writes are backend-only (migration 032).

alter table public.profiles
  add column if not exists public_id text;

-- Backfill existing profiles.
update public.profiles
  set public_id = substr(md5(gen_random_uuid()::text || id::text), 1, 16)
  where public_id is null;

-- New profiles (handle_new_user, complete_onboarding, backend upserts) get
-- one automatically.
alter table public.profiles
  alter column public_id set default substr(md5(gen_random_uuid()::text), 1, 16);

alter table public.profiles
  alter column public_id set not null;

alter table public.profiles
  add constraint profiles_public_id_format
    check (public_id ~ '^[0-9a-f]{16}$');

create unique index if not exists profiles_public_id_key
  on public.profiles (public_id);

comment on column public.profiles.public_id is
  'Opaque, permanent public identifier used by the profile QR code. Never the auth user id.';
