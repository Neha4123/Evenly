-- Evenly: security hardening
-- Run this LAST in the Supabase SQL Editor, after the other files in this folder. Safe to run more than once.
-- Works for both kinds of project: a new one (schema.sql) and an older one (upgrade_existing.sql).
--
-- It does not delete or change any group, expense, payment or account that is already there.
-- It adds checks to new changes, repairs functions that stopped with an error, and removes rights nobody needs.
-- If anything fails, the whole script is undone.
--
-- To undo: drop the triggers named evenly_guard_* and run the earlier files again (this brings the old gaps back).

begin;

do $$ begin
  if to_regclass('public.members') is null or to_regclass('public.member_contacts') is null then
    raise exception 'Run schema.sql (new project) or upgrade_existing.sql (older project) first';
  end if;
  if to_regclass('public.user_consents') is null then
    raise exception 'Run legal_consent_migration.sql first';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Repairs
-- ---------------------------------------------------------------------------

-- Supabase keeps gen_random_bytes() in the "extensions" schema, where these functions did not look.
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('public', 'app') and p.prosrc like '%gen_random_bytes%' loop
    execute format('alter function %s set search_path = public, app, extensions, pg_temp', f.sig);
  end loop;
end $$;

-- Column names in the result clashed with the table's own, so saving consent always stopped with an error.
create or replace function public.record_user_consent(
  p_terms_version text, p_privacy_version text, p_age_confirmed boolean, p_source text default 'signup'
)
returns table (terms_version text, privacy_version text, accepted_at timestamptz, consent_status text, age_confirmed boolean, source text)
language plpgsql security definer set search_path = public, pg_temp
as $$
#variable_conflict use_column
declare
  v_uid uuid := auth.uid();
  v_terms text := trim(coalesce(p_terms_version, ''));
  v_privacy text := trim(coalesce(p_privacy_version, ''));
  v_source text := trim(coalesce(p_source, 'signup'));
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  if v_terms !~ '^v\d{1,3}\.\d{1,3}$' or v_privacy !~ '^v\d{1,3}\.\d{1,3}$' then
    raise exception 'Valid Terms of Use and Privacy Policy versions are required';
  end if;
  if p_age_confirmed is not true then
    raise exception 'Age confirmation (18+) and policy acceptance are required';
  end if;
  if v_source not in ('signup', 'oauth', 'policy_update', 'legacy_sync') then v_source := 'signup'; end if;
  insert into public.user_consents (user_id, terms_version, privacy_version, accepted_at, consent_status, age_confirmed, source)
  values (v_uid, v_terms, v_privacy, now(), 'accepted', true, v_source)
  on conflict (user_id, terms_version, privacy_version) do nothing;
  return query
    select uc.terms_version, uc.privacy_version, uc.accepted_at, uc.consent_status, uc.age_confirmed, uc.source
      from public.user_consents uc
     where uc.user_id = v_uid and uc.terms_version = v_terms and uc.privacy_version = v_privacy;
end;
$$;

-- In new projects a creator could not delete a group with expenses: the people were removed before the expenses.
create or replace function public.delete_group(p_group_id text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform 1 from public.groups where id = p_group_id and owner = auth.uid() for update;
  if not found then raise exception 'Only the group owner can delete this group'; end if;
  delete from public.expenses where group_id = p_group_id;
  delete from public.settlements where group_id = p_group_id;
  delete from public.groups where id = p_group_id;
end $$;

-- In new projects the login of anyone who ever created a group could not be deleted.
alter table public.groups alter column owner drop not null;
do $$ declare c record; begin
  for c in select conname from pg_constraint where contype = 'f' and confdeltype <> 'n' and conrelid = 'public.groups'::regclass
            and confrelid = 'auth.users'::regclass loop
    execute format('alter table public.groups drop constraint %I', c.conname);
    execute format('alter table public.groups add constraint %I foreign key (owner) references auth.users(id) on delete set null', c.conname);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 2. Close old ways around the rules
-- ---------------------------------------------------------------------------

-- From the first version: these let anyone with a code into a group without the creator's yes.
drop function if exists public.join_group(text, text, text, text, text, jsonb);
drop function if exists public.release_member(text, text);

-- Older projects: someone marked as having left could still read their expenses.
do $$ begin
  if to_regprocedure('app.sees_expense(text, text)') is not null then
    create or replace function app.sees_expense(p_group text, p_expense text) returns boolean
    language sql stable security definer set search_path = '' as $f$
      select exists (select 1 from public.expenses e
        join public.members m on m.group_id = e.group_id and m.uid = auth.uid() and not m.inactive and not m.erased
       where e.group_id = p_group and e.id = p_expense and (e.paid_by = m.id or e.added_by = m.id
         or exists (select 1 from public.expense_shares s where s.group_id = e.group_id and s.expense_id = e.id and s.member_id = m.id)))
    $f$;
    create or replace function app.runs_expense(p_group text, p_expense text) returns boolean
    language sql stable security definer set search_path = '' as $f$
      select exists (select 1 from public.expenses e
        join public.members m on m.group_id = e.group_id and m.uid = auth.uid() and not m.inactive and not m.erased
       where e.group_id = p_group and e.id = p_expense and (e.paid_by = m.id or e.added_by = m.id))
    $f$;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Checks on every new change. auth.uid() is empty for the database owner and for Supabase itself.
-- ---------------------------------------------------------------------------

create or replace function public.evenly_has_consent(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.user_consents c where c.user_id = p_uid and c.consent_status = 'accepted' and c.age_confirmed)
      or exists (select 1 from auth.users u where u.id = p_uid and u.raw_user_meta_data ->> 'age_confirmed' = 'true'
                   and coalesce(u.raw_user_meta_data ->> 'terms_version', '') <> '')
      or exists (select 1 from public.private_docs d where d.user_id = p_uid and d.doc_id = 'profile'
                   and jsonb_typeof(d.data -> 'agreed') = 'object');
$$;

-- What p_from still owes p_to in paise: the same sum as src/utils/ledger.ts.
create or replace function public.evenly_open_debt(p_group text, p_from text, p_to text) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(case when e.paid_by = p_to then s.amount else -s.amount end)
      from public.expenses e join public.expense_shares s on s.group_id = e.group_id and s.expense_id = e.id
     where e.group_id = p_group and not e.cancelled
       and ((e.paid_by = p_to and s.member_id = p_from) or (e.paid_by = p_from and s.member_id = p_to))), 0)::bigint
    - coalesce((select sum(case when t.from_member = p_from then t.amount else -t.amount end)
      from public.settlements t
     where t.group_id = p_group and t.status = 'confirmed'
       and ((t.from_member = p_from and t.to_member = p_to) or (t.from_member = p_to and t.to_member = p_from))), 0)::bigint;
$$;

create or replace function public.evenly_guard_group() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;
  if not public.evenly_has_consent(auth.uid()) then
    raise exception 'Please accept the Terms of Use and Privacy Policy and confirm you are 18 or older first';
  end if;
  if tg_table_name = 'groups' then
    if char_length(new.id) not between 1 and 40 then raise exception 'Invalid group id'; end if;
    if (select count(*) from public.groups g where g.owner = auth.uid()) >= 100 then
      raise exception 'You have reached the limit of 100 groups';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists evenly_guard_group on public.groups;
create trigger evenly_guard_group before insert on public.groups for each row execute function public.evenly_guard_group();
drop trigger if exists evenly_guard_join on public.join_requests;
create trigger evenly_guard_join before insert on public.join_requests for each row execute function public.evenly_guard_group();

create or replace function public.evenly_guard_member() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.members m where m.group_id = new.group_id) >= 50 then
      raise exception 'Maximum group size reached';
    end if;
    return new;
  end if;
  if auth.uid() is not null and (new.name is distinct from old.name
       or coalesce(new.avatar, 'null'::jsonb) is distinct from coalesce(old.avatar, 'null'::jsonb)) then
    if old.erased then raise exception 'This account was deleted and can no longer be changed'; end if;
    if old.uid is not null and old.uid <> auth.uid() then
      raise exception 'Only % can change their own details', old.name;
    end if;
  end if;
  if old.uid is not null and new.uid is null then
    -- Leaving or deleting an account: their UPI ID and phone number go with them.
    update public.member_contacts c set upi = '', phone = '', typed_by = null where c.group_id = old.group_id and c.member_id = old.id;
    update public.group_log l set was = '', became = '' where l.group_id = old.group_id and l.member_id = old.id and l.what = 'upi';
    new := jsonb_populate_record(new, '{"upi":"","phone":""}'::jsonb); -- only older projects have these columns here
  end if;
  return new;
end $$;
drop trigger if exists evenly_guard_member on public.members;
create trigger evenly_guard_member before insert or update on public.members for each row execute function public.evenly_guard_member();

create or replace function public.evenly_guard_contact() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m record; v_me text; v_old_upi text := ''; v_old_phone text := ''; v_old_by text;
begin
  if tg_op = 'INSERT' then
    -- "insert ... on conflict do update" comes here first; the update is checked on its own.
    if exists (select 1 from public.member_contacts c where c.group_id = new.group_id and c.member_id = new.member_id) then return new; end if;
  else
    v_old_upi := old.upi; v_old_phone := old.phone; v_old_by := old.typed_by;
    if new.upi = old.upi and new.phone = old.phone then
      if new.typed_by is not null then new.typed_by := old.typed_by; end if;
      return new;
    end if;
  end if;
  if auth.uid() is null or (new.upi = v_old_upi and new.phone = v_old_phone) then return new; end if;
  select x.uid, x.name, x.erased, g.owner into m
    from public.members x join public.groups g on g.id = x.group_id where x.group_id = new.group_id and x.id = new.member_id;
  if m.uid = auth.uid() then return new; end if;
  if m.erased then raise exception 'This account was deleted and can no longer be changed'; end if;
  -- The creator may add a missing phone number (to remind on WhatsApp) but never replace one.
  if m.uid is not null and m.owner = auth.uid() and new.upi = v_old_upi and v_old_phone = '' then return new; end if;
  if m.uid is not null then raise exception 'Only % can change their own UPI ID and phone number', m.name; end if;
  if (v_old_upi <> '' and new.upi <> v_old_upi) or (v_old_phone <> '' and new.phone <> v_old_phone) then
    select x.id into v_me from public.members x where x.group_id = new.group_id and x.uid = auth.uid();
    if m.owner is distinct from auth.uid() and v_old_by is distinct from v_me then
      raise exception 'Only the group creator or the person who added these details can change them';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists evenly_guard_contact on public.member_contacts;
create trigger evenly_guard_contact before insert or update on public.member_contacts for each row execute function public.evenly_guard_contact();

create or replace function public.evenly_guard_expense() returns trigger
language plpgsql security definer set search_path = '' as $$
declare d date;
begin
  if auth.uid() is null then return new; end if;
  if new.expense_date <> '' and (tg_op = 'INSERT' or new.expense_date <> old.expense_date) then
    begin d := new.expense_date::date; exception when others then raise exception 'Invalid expense date'; end;
    if d not between date '2000-01-01' and date '2100-01-01' then raise exception 'Invalid expense date'; end if;
  end if;
  if (tg_op = 'INSERT' or new.paid_by <> old.paid_by)
     and exists (select 1 from public.members m where m.group_id = new.group_id and m.id = new.paid_by and (m.inactive or m.erased)) then
    raise exception 'The person who paid has left this group';
  end if;
  return new;
end $$;
drop trigger if exists evenly_guard_expense on public.expenses;
create trigger evenly_guard_expense before insert or update on public.expenses for each row execute function public.evenly_guard_expense();

create or replace function public.evenly_guard_share() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null
     and exists (select 1 from public.members m where m.group_id = new.group_id and m.id = new.member_id and (m.inactive or m.erased))
     and not exists (select 1 from public.expense_shares s where s.group_id = new.group_id and s.expense_id = new.expense_id and s.member_id = new.member_id) then
    raise exception 'Someone on this expense has left the group';
  end if;
  return new;
end $$;
drop trigger if exists evenly_guard_share on public.expense_shares;
create trigger evenly_guard_share before insert on public.expense_shares for each row execute function public.evenly_guard_share();

-- change_group locks the group row first, so two payments sent at the same moment are checked one after the other.
create or replace function public.evenly_guard_settlement() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_open bigint; v_waiting bigint;
begin
  if auth.uid() is null then return new; end if;
  v_open := public.evenly_open_debt(new.group_id, new.from_member, new.to_member);
  select coalesce(sum(s.amount), 0) into v_waiting from public.settlements s
   where s.group_id = new.group_id and s.from_member = new.from_member and s.to_member = new.to_member and s.status = 'claimed';
  if new.amount > v_open - v_waiting then
    if v_waiting > 0 then raise exception 'A payment for this balance is already waiting for confirmation'; end if;
    raise exception 'This is more than the amount still owed';
  end if;
  return new;
end $$;
drop trigger if exists evenly_guard_settlement on public.settlements;
create trigger evenly_guard_settlement before insert on public.settlements for each row execute function public.evenly_guard_settlement();

alter table public.reminders add column if not exists sender uuid default auth.uid() references auth.users(id) on delete cascade;
create or replace function public.evenly_guard_reminder() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_me text; v_now bigint := (extract(epoch from now()) * 1000)::bigint; v_last bigint; v_week int;
begin
  if auth.uid() is null then return new; end if;
  new.sender := auth.uid();
  select m.id into v_me from public.members m where m.group_id = new.group_id and m.uid = auth.uid();
  if v_me is null or public.evenly_open_debt(new.group_id, new.to_member, v_me) <= 0 then
    raise exception 'You can only remind someone who owes you money';
  end if;
  select max(r.at), count(*) into v_last, v_week from public.reminders r
   where r.group_id = new.group_id and r.to_member = new.to_member and r.sender = auth.uid() and r.at > v_now - 604800000;
  if v_last > v_now - 600000 then return null; end if; -- Copy and then WhatsApp is one reminder
  if v_last > v_now - 86400000 then raise exception 'You already sent a reminder today'; end if;
  if v_week >= 3 then raise exception 'You have already sent 3 reminders this week'; end if;
  return new;
end $$;
drop trigger if exists evenly_guard_reminder on public.reminders;
create trigger evenly_guard_reminder before insert on public.reminders for each row execute function public.evenly_guard_reminder();

-- New projects showed every reminder to the whole group. A reminder is between two people.
do $$ begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'reminders' and policyname = 'reminders_select_member') then
    drop policy reminders_select_member on public.reminders;
    drop policy if exists reminders_select_sender on public.reminders;
    create policy reminders_select_sender on public.reminders for select to authenticated
      using (sender = (select auth.uid()) and public.is_group_member(group_id));
  end if;
end $$;

create or replace function public.evenly_guard_storage() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_table_name = 'error_reports' then
    new.at := (extract(epoch from now()) * 1000)::bigint;
    if (select count(*) from public.error_reports e where e.user_id = auth.uid() and e.at > new.at - 86400000) >= 50 then
      raise exception 'Too many error reports today';
    end if;
  else
    if octet_length(new.data::text) > 1000000 or char_length(new.doc_id) > 60 then raise exception 'This document is too large'; end if;
    if tg_op = 'INSERT' and (select count(*) from public.private_docs d where d.user_id = auth.uid() and d.doc_id <> new.doc_id) >= 20 then
      raise exception 'Too many documents';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists evenly_guard_storage on public.error_reports;
create trigger evenly_guard_storage before insert on public.error_reports for each row execute function public.evenly_guard_storage();
drop trigger if exists evenly_guard_storage on public.private_docs;
create trigger evenly_guard_storage before insert or update on public.private_docs for each row execute function public.evenly_guard_storage();

-- ---------------------------------------------------------------------------
-- 4. Deleting an account
-- ---------------------------------------------------------------------------
create or replace function public.erase_me() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); g record; v_next uuid;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  delete from public.private_docs where user_id = v_uid;
  delete from public.plus_answers where user_id = v_uid;
  delete from public.join_requests where user_id = v_uid;
  delete from public.reminders where sender = v_uid;
  delete from public.error_reports where user_id = v_uid;
  delete from public.user_consents where user_id = v_uid;
  if to_regclass('public.notification_preferences') is not null then delete from public.notification_preferences where user_id = v_uid; end if;
  if to_regclass('public.notification_events') is not null then delete from public.notification_events where user_id = v_uid; end if;

  -- A group they created goes to whoever has been in it longest. If nobody else can open it, it is deleted.
  for g in select id from public.groups where owner = v_uid for update loop
    select m.uid into v_next from public.members m
     where m.group_id = g.id and m.uid is not null and m.uid <> v_uid and not m.inactive and not m.erased
     order by m.joined_at nulls last, m.pos limit 1;
    if v_next is null then perform public.delete_group(g.id);
    else update public.groups set owner = v_next where id = g.id; end if;
  end loop;

  update public.group_log l
     set was = case when l.was = '' then '' else 'Former member' end, became = case when l.became = '' then '' else 'Former member' end
    from public.members m
   where m.uid = v_uid and l.group_id = m.group_id and l.member_id = m.id and l.what in ('name', 'joined');
  update public.members set name = 'Former member', avatar = null, erased = true, inactive = true, uid = null where uid = v_uid;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Rights: visitors get none, signed-in users only what the app uses
-- ---------------------------------------------------------------------------
drop policy if exists "Users insert own accepted consent" on public.user_consents; -- only through record_user_consent()
do $$ declare t record; begin
  for t in select c.oid::regclass as tbl, c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' loop
    execute format('alter table %s enable row level security', t.tbl);
    execute format('revoke all on %s from public, anon', t.tbl);
    execute format('revoke truncate, trigger, references on %s from authenticated', t.tbl);
    if t.relname not in ('private_docs', 'plus_answers', 'notification_preferences', 'error_reports') then
      execute format('revoke insert, update, delete on %s from authenticated', t.tbl);
    end if;
  end loop;
end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, p.prorettype = 'trigger'::regtype or p.proname in ('evenly_has_consent', 'evenly_open_debt') as inside
             from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.inside then execute format('revoke all on function %s from authenticated', f.sig); end if;
  end loop;
end $$;
grant execute on function public.record_user_consent(text, text, boolean, text), public.erase_me() to authenticated;

commit;
notify pgrst, 'reload schema';
