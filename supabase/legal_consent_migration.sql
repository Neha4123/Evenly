-- Evenly: Versioned Legal Consent, Age Eligibility & Account Erasure Migration
-- Run supabase/security_hardening.sql again after this file: it replaces erase_me() with a more complete one.
-- Safe to run multiple times (idempotent). Does NOT alter existing groups, expenses, or settlements.
-- Initial versions: Terms of Use = v1.0, Privacy Policy = v1.0 (30 December 2026).

begin; -- all or nothing: if any line fails, none of this file is kept

create extension if not exists pgcrypto;

-- 1. Version-aware consent table (append-only legal audit record per user & policy version)
create table if not exists public.user_consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  terms_version text not null,
  privacy_version text not null,
  accepted_at timestamptz not null default now(),
  consent_status text not null default 'accepted'
    check (consent_status in ('accepted', 'withdrawn')),
  age_confirmed boolean not null default false
    check (age_confirmed = true),
  source text not null default 'signup'
    check (source in ('signup', 'oauth', 'policy_update', 'legacy_sync')),
  created_at timestamptz not null default now()
);

create unique index if not exists user_consents_user_versions_uidx
  on public.user_consents (user_id, terms_version, privacy_version);

create index if not exists user_consents_user_accepted_idx
  on public.user_consents (user_id, accepted_at desc);

-- 2. Strict Row Level Security (users can only view and insert their own accepted consent)
alter table public.user_consents enable row level security;

drop policy if exists "Users read own consents" on public.user_consents;
create policy "Users read own consents"
  on public.user_consents
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users insert own accepted consent" on public.user_consents;
create policy "Users insert own accepted consent"
  on public.user_consents
  for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and age_confirmed = true
    and consent_status = 'accepted'
    and length(trim(terms_version)) > 0
    and length(trim(privacy_version)) > 0
  );

-- Explicitly deny updates/deletes from client roles so consent records stay tamper-resistant.
-- Records are removed automatically via ON DELETE CASCADE when an auth.users record is deleted.
revoke update, delete on public.user_consents from anon, authenticated;
grant select, insert on public.user_consents to authenticated;

-- 3. Authenticated RPC to record versioned consent idempotently (backend validation)
create or replace function public.record_user_consent(
  p_terms_version text,
  p_privacy_version text,
  p_age_confirmed boolean,
  p_source text default 'signup'
)
returns table (
  terms_version text,
  privacy_version text,
  accepted_at timestamptz,
  consent_status text,
  age_confirmed boolean,
  source text
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_terms text := trim(coalesce(p_terms_version, ''));
  v_privacy text := trim(coalesce(p_privacy_version, ''));
  v_source text := trim(coalesce(p_source, 'signup'));
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if v_terms = '' or length(v_terms) > 32 or v_privacy = '' or length(v_privacy) > 32 then
    raise exception 'Valid Terms of Use and Privacy Policy versions are required';
  end if;
  if p_age_confirmed is not true then
    raise exception 'Age confirmation (18+) and policy acceptance are required';
  end if;
  if v_source not in ('signup', 'oauth', 'policy_update', 'legacy_sync') then
    v_source := 'signup';
  end if;

  insert into public.user_consents (
    user_id,
    terms_version,
    privacy_version,
    accepted_at,
    consent_status,
    age_confirmed,
    source
  )
  values (
    v_uid,
    v_terms,
    v_privacy,
    now(),
    'accepted',
    true,
    v_source
  )
  on conflict (user_id, terms_version, privacy_version) do nothing;

  return query
    select
      uc.terms_version,
      uc.privacy_version,
      uc.accepted_at,
      uc.consent_status,
      uc.age_confirmed,
      uc.source
    from public.user_consents uc
    where uc.user_id = v_uid
      and uc.terms_version = v_terms
      and uc.privacy_version = v_privacy
    limit 1;
end;
$$;

revoke all on function public.record_user_consent(text, text, boolean, text) from public, anon;
grant execute on function public.record_user_consent(text, text, boolean, text) to authenticated;

-- 4. Helper RPC to fetch the authenticated user's latest accepted consent record
create or replace function public.get_my_latest_consent()
returns table (
  terms_version text,
  privacy_version text,
  accepted_at timestamptz,
  consent_status text,
  age_confirmed boolean,
  source text
)
language sql
security definer
set search_path = public, pg_temp
as $$
  select
    uc.terms_version,
    uc.privacy_version,
    uc.accepted_at,
    uc.consent_status,
    uc.age_confirmed,
    uc.source
  from public.user_consents uc
  where uc.user_id = auth.uid()
    and uc.consent_status = 'accepted'
  order by uc.accepted_at desc
  limit 1;
$$;

revoke all on function public.get_my_latest_consent() from public, anon;
grant execute on function public.get_my_latest_consent() to authenticated;

-- 5. Persist signup consent automatically once an auth.users record is actually created
-- (never fires on failed signups; safe for email-verification & OTP signup flows)
create or replace function public.init_consent_from_signup()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_terms text := trim(coalesce(new.raw_user_meta_data ->> 'terms_version', ''));
  v_privacy text := trim(coalesce(new.raw_user_meta_data ->> 'privacy_version', ''));
  v_age boolean := coalesce((new.raw_user_meta_data ->> 'age_confirmed')::boolean, false);
  v_source text := trim(coalesce(new.raw_user_meta_data ->> 'consent_source', 'signup'));
begin
  if v_age is true and v_terms <> '' and v_privacy <> '' then
    if v_source not in ('signup', 'oauth', 'policy_update', 'legacy_sync') then
      v_source := 'signup';
    end if;

    insert into public.user_consents (
      user_id,
      terms_version,
      privacy_version,
      accepted_at,
      consent_status,
      age_confirmed,
      source
    )
    values (
      new.id,
      left(v_terms, 32),
      left(v_privacy, 32),
      now(),
      'accepted',
      true,
      v_source
    )
    on conflict (user_id, terms_version, privacy_version) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_init_consent_from_signup on auth.users;
create trigger trg_init_consent_from_signup
  after insert on auth.users
  for each row
  execute function public.init_consent_from_signup();

-- 6. Extend erase_me() so personal preferences/consents are removed while shared group
-- expense records remain intact and anonymised for other group members.
create or replace function public.erase_me()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if to_regclass('public.private_docs') is not null then
    delete from public.private_docs where user_id = v_uid;
  end if;

  if to_regclass('public.plus_answers') is not null then
    delete from public.plus_answers where user_id = v_uid;
  end if;

  if to_regclass('public.join_requests') is not null then
    delete from public.join_requests where user_id = v_uid;
  end if;

  if to_regclass('public.notification_preferences') is not null then
    delete from public.notification_preferences where user_id = v_uid;
  end if;

  if to_regclass('public.notification_events') is not null then
    delete from public.notification_events where user_id = v_uid;
  end if;

  if to_regclass('public.user_consents') is not null then
    delete from public.user_consents where user_id = v_uid;
  end if;

  if to_regclass('public.member_contacts') is not null then
    update public.member_contacts mc
       set upi = '', phone = '', typed_by = null
      from public.members m
     where mc.group_id = m.group_id and mc.member_id = m.id and m.uid = v_uid;
  end if;

  if to_regclass('public.members') is not null then
    -- Only older projects keep UPI ID and phone in this table
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'members' and column_name = 'upi') then
      execute 'update public.members set upi = '''', phone = '''' where uid = $1' using v_uid;
    end if;
    update public.members
       set name = 'Former member', erased = true, inactive = true, uid = null
     where uid = v_uid;
  end if;
end;
$$;

revoke all on function public.erase_me() from public, anon;
grant execute on function public.erase_me() to authenticated;

commit;
