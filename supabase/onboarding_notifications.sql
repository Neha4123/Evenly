-- Evenly — First-Time Onboarding & Notification Tracking Migration
-- Apply this migration in Supabase SQL Editor AFTER schema.sql / upgrade_existing.sql.
-- Safe and idempotent: uses IF NOT EXISTS and DROP/CREATE only on triggers/policies/functions.
--
-- Security guarantees:
--   1. RLS is enabled on all new tables; anonymous (anon) access is denied everywhere.
--   2. Users can read/update only their own notification_preferences row.
--   3. Notification delivery records (notification_events) are READ-ONLY for ordinary users
--      and writable exclusively by trusted server-side Edge Functions (service_role).
--   4. Unique idempotency_key prevents duplicate welcome emails or WhatsApp welcomes.
--   5. Admin overview RPC (admin_notification_overview) verifies public.is_admin() and
--      never exposes raw user email addresses, phone numbers, or OTP tokens.
--   6. No OTP codes are ever stored in plain text.

begin; -- all or nothing: if any line fails, none of this file is kept

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Notification preferences (user-editable for own row only)
-- ---------------------------------------------------------------------------

create table if not exists public.notification_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email_enabled boolean not null default true,
  whatsapp_enabled boolean not null default false,
  whatsapp_consent_at timestamptz,
  whatsapp_withdrawn_at timestamptz,
  phone_e164 text not null default '' check (phone_e164 = '' or phone_e164 ~ '^\+\d{11,15}$'),
  group_invites boolean not null default true,
  expense_updates boolean not null default true,
  settlement_reminders boolean not null default true,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2. Notification delivery log (immutable to ordinary users)
-- ---------------------------------------------------------------------------

create table if not exists public.notification_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  channel text not null check (channel in ('email', 'whatsapp')),
  notification_type text not null check (
    notification_type in (
      'welcome_email',
      'welcome_whatsapp',
      'group_invite',
      'expense_update',
      'settlement_reminder'
    )
  ),
  idempotency_key text not null unique,
  status text not null check (status in ('pending', 'submitted', 'delivered', 'failed', 'skipped')),
  provider text not null default '',
  provider_message_id text not null default '',
  error_message text not null default '' check (char_length(error_message) <= 300),
  retry_count integer not null default 0 check (retry_count >= 0 and retry_count <= 20),
  submitted_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists notification_events_user_idx
  on public.notification_events (user_id, created_at desc);

create index if not exists notification_events_status_idx
  on public.notification_events (status, created_at desc);

-- ---------------------------------------------------------------------------
-- 3. Automatic preference row creation on signup
-- ---------------------------------------------------------------------------

create or replace function public.init_notification_preferences()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_raw_phone text := coalesce(new.raw_user_meta_data ->> 'phone_e164', '');
  v_phone text := '';
  v_consent boolean := coalesce((new.raw_user_meta_data ->> 'whatsapp_consent')::boolean, false);
begin
  if v_raw_phone ~ '^\+\d{11,15}$' then
    v_phone := v_raw_phone;
  end if;

  insert into public.notification_preferences (
    user_id,
    email_enabled,
    whatsapp_enabled,
    whatsapp_consent_at,
    phone_e164,
    group_invites,
    expense_updates,
    settlement_reminders
  )
  values (
    new.id,
    true,
    (v_consent and v_phone <> ''),
    case when (v_consent and v_phone <> '') then now() else null end,
    v_phone,
    true,
    true,
    true
  )
  on conflict (user_id) do nothing;

  return new;
exception
  when others then
    -- Notification preference initialization must never block account creation.
    return new;
end;
$$;

drop trigger if exists on_auth_user_init_notif_prefs on auth.users;
create trigger on_auth_user_init_notif_prefs
  after insert on auth.users
  for each row execute function public.init_notification_preferences();

-- ---------------------------------------------------------------------------
-- 4. Row Level Security
-- ---------------------------------------------------------------------------

alter table public.notification_preferences enable row level security;
alter table public.notification_events enable row level security;

drop policy if exists notif_prefs_select_own on public.notification_preferences;
create policy notif_prefs_select_own
  on public.notification_preferences
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists notif_prefs_insert_own on public.notification_preferences;
create policy notif_prefs_insert_own
  on public.notification_preferences
  for insert to authenticated
  with check (user_id = auth.uid());

drop policy if exists notif_prefs_update_own on public.notification_preferences;
create policy notif_prefs_update_own
  on public.notification_preferences
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists notif_events_select_own_or_admin on public.notification_events;
create policy notif_events_select_own_or_admin
  on public.notification_events
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- Explicit defense-in-depth: revoke direct write privileges from public/anon/authenticated
-- on notification_events so only trusted Edge Functions (service_role) write delivery logs.
revoke all on public.notification_events from public, anon;
revoke insert, update, delete on public.notification_events from authenticated;
grant select on public.notification_events to authenticated;

revoke all on public.notification_preferences from public, anon;
grant select, insert, update on public.notification_preferences to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Safe user RPC to update preferences (tracks WhatsApp consent timestamps)
-- ---------------------------------------------------------------------------

create or replace function public.upsert_notification_preferences(
  p_email_enabled boolean,
  p_whatsapp_enabled boolean,
  p_phone_e164 text,
  p_group_invites boolean,
  p_expense_updates boolean,
  p_settlement_reminders boolean
)
returns public.notification_preferences
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_phone text := trim(coalesce(p_phone_e164, ''));
  v_prev public.notification_preferences;
  v_result public.notification_preferences;
  v_wa_on boolean := coalesce(p_whatsapp_enabled, false);
begin
  if v_uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if v_phone <> '' and v_phone !~ '^\+\d{11,15}$' then
    raise exception 'Invalid phone number format' using errcode = '22023';
  end if;

  if v_wa_on and v_phone = '' then
    raise exception 'Phone number required for WhatsApp notifications' using errcode = '22023';
  end if;

  select * into v_prev
  from public.notification_preferences
  where user_id = v_uid;

  insert into public.notification_preferences (
    user_id,
    email_enabled,
    whatsapp_enabled,
    whatsapp_consent_at,
    whatsapp_withdrawn_at,
    phone_e164,
    group_invites,
    expense_updates,
    settlement_reminders,
    updated_at
  )
  values (
    v_uid,
    coalesce(p_email_enabled, true),
    v_wa_on,
    case when v_wa_on then now() else null end,
    case when not v_wa_on then now() else null end,
    v_phone,
    coalesce(p_group_invites, true),
    coalesce(p_expense_updates, true),
    coalesce(p_settlement_reminders, true),
    now()
  )
  on conflict (user_id) do update set
    email_enabled = excluded.email_enabled,
    whatsapp_enabled = excluded.whatsapp_enabled,
    whatsapp_consent_at = case
      when excluded.whatsapp_enabled and not coalesce(v_prev.whatsapp_enabled, false) then now()
      else v_prev.whatsapp_consent_at
    end,
    whatsapp_withdrawn_at = case
      when not excluded.whatsapp_enabled and coalesce(v_prev.whatsapp_enabled, false) then now()
      else v_prev.whatsapp_withdrawn_at
    end,
    phone_e164 = excluded.phone_e164,
    group_invites = excluded.group_invites,
    expense_updates = excluded.expense_updates,
    settlement_reminders = excluded.settlement_reminders,
    updated_at = now()
  returning * into v_result;

  return v_result;
end;
$$;

revoke all on function public.upsert_notification_preferences(boolean, boolean, text, boolean, boolean, boolean) from public, anon;
grant execute on function public.upsert_notification_preferences(boolean, boolean, text, boolean, boolean, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 6. Admin-only Notification Overview RPC (aggregate metrics + masked activity)
-- ---------------------------------------------------------------------------

create or replace function public.admin_notification_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_total_users bigint := 0;
  v_verified_users bigint := 0;
  v_pending_verifications bigint := 0;
  v_wa_opt_in bigint := 0;
  v_email_submitted bigint := 0;
  v_email_delivered bigint := 0;
  v_email_failed bigint := 0;
  v_wa_submitted bigint := 0;
  v_wa_delivered bigint := 0;
  v_wa_failed bigint := 0;
  v_recent jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  select
    count(*),
    count(*) filter (where email_confirmed_at is not null),
    count(*) filter (where email_confirmed_at is null)
  into v_total_users, v_verified_users, v_pending_verifications
  from auth.users;

  select count(*)
  into v_wa_opt_in
  from public.notification_preferences
  where whatsapp_enabled = true and phone_e164 <> '';

  select
    count(*) filter (where notification_type = 'welcome_email' and status in ('submitted', 'delivered')),
    count(*) filter (where notification_type = 'welcome_email' and status = 'delivered'),
    count(*) filter (where notification_type = 'welcome_email' and status = 'failed'),
    count(*) filter (where notification_type = 'welcome_whatsapp' and status in ('submitted', 'delivered')),
    count(*) filter (where notification_type = 'welcome_whatsapp' and status = 'delivered'),
    count(*) filter (where notification_type = 'welcome_whatsapp' and status = 'failed')
  into
    v_email_submitted,
    v_email_delivered,
    v_email_failed,
    v_wa_submitted,
    v_wa_delivered,
    v_wa_failed
  from public.notification_events;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  into v_recent
  from (
    select
      e.id,
      ('user_' || left(e.user_id::text, 8)) as user_ref,
      e.channel,
      e.notification_type,
      e.status,
      e.provider,
      e.retry_count,
      e.error_message,
      e.submitted_at,
      e.delivered_at,
      e.updated_at
    from public.notification_events e
    order by e.updated_at desc
    limit 25
  ) t;

  return jsonb_build_object(
    'total_users', v_total_users,
    'verified_users', v_verified_users,
    'pending_verifications', v_pending_verifications,
    'welcome_emails_submitted', v_email_submitted,
    'welcome_emails_delivered', v_email_delivered,
    'welcome_emails_failed', v_email_failed,
    'whatsapp_opt_in_users', v_wa_opt_in,
    'whatsapp_submitted', v_wa_submitted,
    'whatsapp_delivered', v_wa_delivered,
    'whatsapp_failed', v_wa_failed,
    'recent_activity', v_recent
  );
end;
$$;

revoke all on function public.admin_notification_overview() from public, anon;
grant execute on function public.admin_notification_overview() to authenticated;

commit;
