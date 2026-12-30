-- Evenly Plus — Waitlist & Willingness-to-Pay Analytics Migration
-- Safe, idempotent, non-destructive migration for existing Supabase project (pdpzgqzfddvusalffdzs).
-- Stores user_id, selected_plan ('monthly' | 'yearly'), and timestamps with zero payment collection.
-- Enforces unique user_id on plus_waitlist (prevents duplicate registrations at the database level).
-- Admin analytics excludes admin accounts and test_accounts and returns aggregated counts only.

begin;

-- 1. Tables
create table if not exists public.plus_waitlist (
  user_id uuid primary key references auth.users(id) on delete cascade,
  selected_plan text not null check (selected_plan in ('monthly', 'yearly')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists plus_waitlist_plan_created_idx
  on public.plus_waitlist (selected_plan, created_at desc);

create table if not exists public.plus_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  event_type text not null check (event_type in ('page_visit', 'plan_select_monthly', 'plan_select_yearly')),
  created_at timestamptz not null default now()
);

create index if not exists plus_events_type_created_idx
  on public.plus_events (event_type, created_at desc);

create index if not exists plus_events_user_type_created_idx
  on public.plus_events (user_id, event_type, created_at desc);

-- 2. Row Level Security (ZERO anon access; NO cross-user reads; writes via RPCs only)
alter table public.plus_waitlist enable row level security;
revoke all on public.plus_waitlist from anon, authenticated;
grant select on public.plus_waitlist to authenticated;

drop policy if exists plus_waitlist_select_own on public.plus_waitlist;
create policy plus_waitlist_select_own on public.plus_waitlist
  for select to authenticated
  using (user_id = auth.uid());

alter table public.plus_events enable row level security;
revoke all on public.plus_events from anon, authenticated;

-- 3. Secure RPCs
create or replace function public.join_plus_waitlist(p_plan text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_plan text := lower(trim(coalesce(p_plan, '')));
  v_existing public.plus_waitlist%rowtype;
  v_row public.plus_waitlist%rowtype;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if v_plan not in ('monthly', 'yearly') then
    raise exception 'Invalid plan selection';
  end if;

  select * into v_existing from public.plus_waitlist where user_id = v_uid;
  if found then
    return jsonb_build_object(
      'status', 'already_joined',
      'selected_plan', v_existing.selected_plan,
      'created_at', v_existing.created_at
    );
  end if;

  insert into public.plus_waitlist (user_id, selected_plan, created_at, updated_at)
  values (v_uid, v_plan, now(), now())
  on conflict (user_id) do nothing
  returning * into v_row;

  if not found then
    select * into v_existing from public.plus_waitlist where user_id = v_uid;
    return jsonb_build_object(
      'status', 'already_joined',
      'selected_plan', v_existing.selected_plan,
      'created_at', v_existing.created_at
    );
  end if;

  return jsonb_build_object(
    'status', 'joined',
    'selected_plan', v_row.selected_plan,
    'created_at', v_row.created_at
  );
end;
$$;

create or replace function public.record_plus_event(p_event text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_event text := lower(trim(coalesce(p_event, '')));
  v_window interval;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if v_event not in ('page_visit', 'plan_select_monthly', 'plan_select_yearly') then
    raise exception 'Invalid event type';
  end if;

  -- Throttle duplicate refreshes/taps so capstone funnel metrics stay genuine
  v_window := case
    when v_event = 'page_visit' then interval '5 minutes'
    else interval '10 seconds'
  end;

  if exists (
    select 1
    from public.plus_events e
    where e.user_id = v_uid
      and e.event_type = v_event
      and e.created_at >= now() - v_window
  ) then
    return;
  end if;

  insert into public.plus_events (user_id, event_type, created_at)
  values (v_uid, v_event, now());
end;
$$;

create or replace function public.plus_waitlist_analytics()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, app, pg_temp
as $$
declare
  v_visits bigint := 0;
  v_unique_visitors bigint := 0;
  v_monthly_sel bigint := 0;
  v_yearly_sel bigint := 0;
  v_wl_total bigint := 0;
  v_wl_monthly bigint := 0;
  v_wl_yearly bigint := 0;
  v_conv numeric := null;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required';
  end if;

  select
    count(*) filter (where e.event_type = 'page_visit'),
    count(distinct e.user_id) filter (where e.event_type = 'page_visit'),
    count(*) filter (where e.event_type = 'plan_select_monthly'),
    count(*) filter (where e.event_type = 'plan_select_yearly')
  into v_visits, v_unique_visitors, v_monthly_sel, v_yearly_sel
  from public.plus_events e
  where e.user_id not in (select user_id from app.admins)
    and (
      to_regclass('public.test_accounts') is null
      or not exists (select 1 from public.test_accounts ta where ta.user_id = e.user_id)
    );

  select
    count(*),
    count(*) filter (where w.selected_plan = 'monthly'),
    count(*) filter (where w.selected_plan = 'yearly')
  into v_wl_total, v_wl_monthly, v_wl_yearly
  from public.plus_waitlist w
  where w.user_id not in (select user_id from app.admins)
    and (
      to_regclass('public.test_accounts') is null
      or not exists (select 1 from public.test_accounts ta where ta.user_id = w.user_id)
    );

  if v_unique_visitors > 0 then
    v_conv := least(100, round((v_wl_total::numeric / v_unique_visitors::numeric) * 100, 1));
  end if;

  return jsonb_build_object(
    'page_visits', v_visits,
    'unique_page_visitors', v_unique_visitors,
    'monthly_selections', v_monthly_sel,
    'yearly_selections', v_yearly_sel,
    'waitlist_total', v_wl_total,
    'waitlist_monthly', v_wl_monthly,
    'waitlist_yearly', v_wl_yearly,
    'conversion_pct', v_conv
  );
end;
$$;

-- 4. Lock down permissions
revoke all on function public.join_plus_waitlist(text) from public, anon;
revoke all on function public.record_plus_event(text) from public, anon;
revoke all on function public.plus_waitlist_analytics() from public, anon;

grant execute on function public.join_plus_waitlist(text) to authenticated;
grant execute on function public.record_plus_event(text) to authenticated;
grant execute on function public.plus_waitlist_analytics() to authenticated;

commit;
notify pgrst, 'reload schema';
