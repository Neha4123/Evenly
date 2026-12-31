-- Evenly — Enforce Single Authorized Administrator (Neha R)
-- Apply this migration in Supabase SQL Editor AFTER schema.sql / upgrade_existing.sql.
--
-- Sole authorized administrator:
--   Name : Neha R
--   Email: neha.r.connect@gmail.com
--
-- Guarantees:
--   1. Removes any other rows from admin_allowlist and app_admins.
--   2. Adds CHECK constraints preventing any additional administrator account from being inserted.
--   3. Revokes all direct write access from public, anon, and authenticated roles.
--   4. Hardens public.is_admin() so it returns TRUE only for the verified account
--      neha.r.connect@gmail.com (never from user_metadata, frontend flags, or new signups).
--   5. Adds public.sync_admin_on_auth() trigger guard so newly registered users are never
--      granted admin privileges.
--   6. Preserves all existing application data, groups, expenses, settlements, and RLS policies.

-- 0. Projects that came through upgrade_existing.sql do not have this table yet
begin; -- all or nothing: if any line fails, none of this file is kept

create table if not exists public.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  granted_at bigint not null default (extract(epoch from now()) * 1000)::bigint
);
alter table public.app_admins enable row level security;

-- 1. Remove any non-authorized admin records before adding strict constraints
delete from public.app_admins
where lower(email) <> 'neha.r.connect@gmail.com';

delete from public.admin_allowlist
where lower(email) <> 'neha.r.connect@gmail.com';

insert into public.admin_allowlist (email, note)
values ('neha.r.connect@gmail.com', 'Sole authorized administrator — Neha R')
on conflict (email) do update
  set note = excluded.note;

-- 2. Enforce single-admin CHECK constraints at the database level
alter table public.admin_allowlist
  drop constraint if exists admin_allowlist_single_admin_check;

alter table public.admin_allowlist
  add constraint admin_allowlist_single_admin_check
  check (lower(email) = 'neha.r.connect@gmail.com');

alter table public.app_admins
  drop constraint if exists app_admins_single_admin_check;

alter table public.app_admins
  add constraint app_admins_single_admin_check
  check (lower(email) = 'neha.r.connect@gmail.com');

-- 3. Bind Neha's verified auth account automatically if already confirmed
insert into public.app_admins (user_id, email)
select u.id, 'neha.r.connect@gmail.com'
from auth.users u
where lower(u.email) = 'neha.r.connect@gmail.com'
  and u.email_confirmed_at is not null
on conflict (user_id) do nothing;

-- 4. Lock down direct table access
revoke all on public.admin_allowlist from public, anon, authenticated;
revoke all on public.app_admins from public, anon;
revoke insert, update, delete on public.app_admins from authenticated;
grant select on public.app_admins to authenticated;

drop policy if exists admin_allowlist_no_direct_access on public.admin_allowlist;
drop policy if exists app_admins_select_admin on public.app_admins;
create policy app_admins_select_admin
  on public.app_admins
  for select to authenticated
  using (public.is_admin());

-- 5. Harden public.is_admin() — ignores client flags and user_metadata
create or replace function public.is_admin()
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_verified boolean := false;
begin
  if v_uid is null then
    return false;
  end if;

  select lower(u.email), (u.email_confirmed_at is not null)
    into v_email, v_verified
  from auth.users u
  where u.id = v_uid;

  if not coalesce(v_verified, false) then
    return false;
  end if;

  if v_email <> 'neha.r.connect@gmail.com' then
    return false;
  end if;

  return exists (
    select 1
    from public.admin_allowlist l
    where lower(l.email) = 'neha.r.connect@gmail.com'
  ) or exists (
    select 1
    from public.app_admins a
    where a.user_id = v_uid
      and lower(a.email) = 'neha.r.connect@gmail.com'
  );
end;
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- 6. Harden signup/confirmation trigger — never promotes any other user
create or replace function public.sync_admin_on_auth()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.email_confirmed_at is not null
     and lower(coalesce(new.email, '')) = 'neha.r.connect@gmail.com' then
    insert into public.app_admins (user_id, email)
    values (new.id, 'neha.r.connect@gmail.com')
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_admin_sync on auth.users;
create trigger on_auth_user_admin_sync
  after insert or update of email_confirmed_at on auth.users
  for each row execute function public.sync_admin_on_auth();

-- 7. Ensure admin-only analytics RPC rejects every non-admin user
-- (Existing scoreboard_totals and admin_notification_overview already call public.is_admin().)

commit;
