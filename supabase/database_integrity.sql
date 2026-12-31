-- Evenly: database integrity
-- Run this in the Supabase SQL Editor after security_hardening.sql and bill_amount_rules.sql; only testing_mode.sql and live_updates.sql come later. Safe to run more than once.
-- Run it again whenever any other file in this folder has been run again, because those files put older versions back.
-- Works for both kinds of project: a new one (schema.sql) and an older one (upgrade_existing.sql).
--
-- It does not delete or change any group, expense, payment or account that is already there.
-- If anything fails, the whole script is undone.
-- To undo it on purpose: supabase/database_integrity_undo.sql

begin;
set local lock_timeout = '10s'; -- give up instead of making everybody wait

do $$ begin
  if to_regprocedure('public.evenly_open_debt(text, text, text)') is null then
    raise exception 'Run security_hardening.sql first';
  end if;
end $$;

create schema if not exists app; -- inner parts; the web API only shows "public"
revoke all on schema app from public, anon;
grant usage on schema app to authenticated;

-- ---------------------------------------------------------------------------
-- 1. Money log: who changed which amount or status, and when. Rows can only be added.
--    It holds ids, amounts and statuses. No names, descriptions, notes, UPI IDs, phone numbers or emails.
-- ---------------------------------------------------------------------------
create table if not exists app.money_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  tx bigint not null default txid_current(),
  group_id text not null,
  record text not null check (record in ('expense', 'payment', 'group')),
  record_id text not null,
  action text not null check (action in ('insert', 'update', 'delete')),
  by_member text,              -- member id inside the group; empty when changed outside the app
  from_member text,
  to_member text,
  old_amount bigint, new_amount bigint,
  old_status text, new_status text
);
create index if not exists money_log_record_idx on app.money_log (group_id, record_id);
create index if not exists money_log_at_idx on app.money_log (at);
alter table app.money_log enable row level security;
revoke all on app.money_log from public, anon, authenticated;

create or replace function app.write_money_log() returns trigger
language plpgsql security definer set search_path = '' as $$
declare o jsonb; n jsonb; r jsonb; v_kind text; v_old text; v_new text; v_me text;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  r := coalesce(n, o);
  v_kind := case tg_table_name when 'expenses' then 'expense' when 'settlements' then 'payment' else 'group' end;
  if v_kind = 'expense' then
    v_old := case when o is null then null when (o->>'cancelled')::boolean then 'cancelled' else 'active' end;
    v_new := case when n is null then null when (n->>'cancelled')::boolean then 'cancelled' else 'active' end;
  elsif v_kind = 'payment' then
    v_old := o->>'status'; v_new := n->>'status';
  end if;
  if tg_op = 'UPDATE' and o->'amount' = n->'amount' and v_old = v_new and o->'paid_by' is not distinct from n->'paid_by' then return null; end if;
  select m.id into v_me from public.members m where m.group_id = coalesce(r->>'group_id', r->>'id') and m.uid = auth.uid();
  insert into app.money_log (group_id, record, record_id, action, by_member, from_member, to_member, old_amount, new_amount, old_status, new_status)
  values (coalesce(r->>'group_id', r->>'id'), v_kind, r->>'id', lower(tg_op), v_me,
    r->>'from_member', coalesce(r->>'to_member', r->>'paid_by'), (o->>'amount')::bigint, (n->>'amount')::bigint, v_old, v_new);
  return null;
end $$;
drop trigger if exists evenly_log_money on public.expenses;
create trigger evenly_log_money after insert or update or delete on public.expenses for each row execute function app.write_money_log();
drop trigger if exists evenly_log_money on public.settlements;
create trigger evenly_log_money after insert or update or delete on public.settlements for each row execute function app.write_money_log();
drop trigger if exists evenly_log_money on public.groups;
create trigger evenly_log_money after delete on public.groups for each row execute function app.write_money_log();

create or replace function app.keep_money_log() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'The money log cannot be changed'; end $$;
drop trigger if exists evenly_keep on app.money_log;
create trigger evenly_keep before update or delete or truncate on app.money_log for each statement execute function app.keep_money_log();

-- ---------------------------------------------------------------------------
-- 2. Rules the tables keep by themselves, also for SQL typed by hand
-- ---------------------------------------------------------------------------

-- Checked when the change is saved, because the total and the parts are written one after the other.
create or replace function app.check_expense_total() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r jsonb := to_jsonb(coalesce(new, old)); v_id text := coalesce(r->>'expense_id', r->>'id'); v_amount bigint; v_sum bigint;
begin
  select e.amount into v_amount from public.expenses e where e.group_id = r->>'group_id' and e.id = v_id;
  if not found then return null; end if;
  select coalesce(sum(s.amount), 0) into v_sum from public.expense_shares s where s.group_id = r->>'group_id' and s.expense_id = v_id;
  if v_sum <> v_amount then raise exception 'Shares must add up exactly to the expense total'; end if;
  return null;
end $$;
drop trigger if exists evenly_total on public.expenses;
create constraint trigger evenly_total after insert or update of amount on public.expenses
  deferrable initially deferred for each row execute function app.check_expense_total();
drop trigger if exists evenly_total on public.expense_shares;
create constraint trigger evenly_total after insert or update or delete on public.expense_shares
  deferrable initially deferred for each row execute function app.check_expense_total();

create or replace function app.guard_payment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.group_id, new.id, new.from_member, new.to_member, new.amount) is distinct from (old.group_id, old.id, old.from_member, old.to_member, old.amount) then
    raise exception 'A recorded payment cannot be changed. Undo it and record a new one';
  end if;
  if new.note is distinct from old.note and auth.uid() is not null and not exists (select 1 from public.members m
      where m.group_id = new.group_id and m.uid = auth.uid() and m.id in (new.from_member, new.to_member)) then
    raise exception 'Only the payer or recipient can update this payment note';
  end if;
  return new;
end $$;
drop trigger if exists evenly_guard_payment on public.settlements;
create trigger evenly_guard_payment before update on public.settlements for each row execute function app.guard_payment();

create or replace function app.tidy_cancelled() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.cancelled then new.cancelled_at := coalesce(new.cancelled_at, (extract(epoch from now()) * 1000)::bigint);
  else new.cancelled_at := null; new.cancelled_by := null; end if;
  return new;
end $$;
drop trigger if exists evenly_tidy_cancelled on public.expenses;
create trigger evenly_tidy_cancelled before insert or update of cancelled, cancelled_at, cancelled_by on public.expenses for each row execute function app.tidy_cancelled();

-- New rows are always checked. Old rows are checked too, but one that does not fit is only reported, never changed.
do $$ declare c record; begin
  for c in select * from (values
      ('public.settlements', 'settlements_status_time_chk', $c$check ((status = 'confirmed') = (confirmed_at is not null) and (status <> 'rejected' or rejected_at is not null))$c$),
      ('public.expenses', 'expenses_added_by_member_fkey', 'foreign key (group_id, added_by) references public.members(group_id, id)')
    ) as x(tbl, name, def) loop
    if exists (select 1 from pg_constraint k where k.conrelid = c.tbl::regclass and k.conname = c.name) then continue; end if;
    if c.name = 'expenses_added_by_member_fkey' and exists (select 1 from pg_constraint k where k.conrelid = c.tbl::regclass and k.contype = 'f'
        and k.conkey @> array[(select a.attnum from pg_attribute a where a.attrelid = k.conrelid and a.attname = 'added_by')]) then continue; end if;
    execute format('alter table %s add constraint %I %s not valid', c.tbl, c.name, c.def);
    begin execute format('alter table %s validate constraint %I', c.tbl, c.name);
    exception when others then raise warning 'Some old rows in % do not fit %: %', c.tbl, c.name, sqlerrm; end;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. People and groups
-- ---------------------------------------------------------------------------
create or replace function app.guard_leaving() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.uid is not null and new.uid is not null and new.inactive and not old.inactive and auth.uid() is not null then
    if exists (select 1 from public.groups g where g.id = new.group_id and g.owner = new.uid) then
      raise exception 'The group owner must delete the group instead of leaving';
    end if;
    if new.uid = auth.uid() then raise exception 'Use leave_group to leave this group'; end if;
  end if;
  -- The login was deleted outside the app (leaving and "Delete my account" mark the person as inactive themselves).
  if old.uid is not null and new.uid is null and not new.inactive then
    new.inactive := true; new.erased := true; new.name := 'Former member'; new.avatar := null;
  end if;
  return new;
end $$;
drop trigger if exists evenly_guard_leaving on public.members;
create trigger evenly_guard_leaving before update on public.members for each row execute function app.guard_leaving();

-- Deleting a login empties groups.owner, and a group without an owner refuses every change. Pass it on instead.
create or replace function app.pass_on_group() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select m.uid into new.owner from public.members m
   where m.group_id = new.id and m.uid is not null and m.uid <> old.owner and not m.inactive and not m.erased
   order by m.joined_at nulls last, m.pos limit 1;
  return new;
end $$;
drop trigger if exists evenly_pass_on on public.groups;
create trigger evenly_pass_on before update of owner on public.groups for each row
  when (old.owner is not null and new.owner is null) execute function app.pass_on_group();

-- ---------------------------------------------------------------------------
-- 4. Safe entry points. The existing functions move to "app" unchanged; a small one in front of each adds
--    the lock, the second membership check and the handling of repeated requests.
-- ---------------------------------------------------------------------------
do $$ declare f record; begin
  for f in select * from (values ('change_group', 'text, jsonb'), ('create_group', 'text, text, jsonb'), ('erase_me', '')) as x(name, args) loop
    if position('app.' || f.name || '_inner' in (select p.prosrc from pg_proc p where p.oid = format('public.%I(%s)', f.name, f.args)::regprocedure)) > 0 then continue; end if;
    execute format('drop function if exists app.%I(%s)', f.name || '_inner', f.args);
    execute format('alter function public.%I(%s) rename to %I', f.name, f.args, f.name || '_inner');
    execute format('alter function public.%I(%s) set schema app', f.name || '_inner', f.args);
  end loop;
end $$;

create or replace function public.change_group(p_group text, p_ops jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_me text; v_owner uuid; v_op jsonb; v_id text; v_ids text[] := '{}';
  e public.expenses; v_shares jsonb; v_weights jsonb; v_pcts jsonb; v_mine boolean;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  -- First look, so that outsiders cannot hold up somebody else's group. Then wait for the group, and look again:
  -- the person may have been removed while waiting.
  if not public.is_group_member(p_group) then raise exception 'Not an active member of this group'; end if;
  select g.owner into v_owner from public.groups g where g.id = p_group for update;
  select m.id into v_me from public.members m where m.group_id = p_group and m.uid = v_uid and not m.inactive and not m.erased;
  if v_me is null then raise exception 'Not an active member of this group'; end if;
  if jsonb_typeof(p_ops) is distinct from 'array' then raise exception 'Invalid operations payload'; end if;
  if jsonb_array_length(p_ops) > 200 then raise exception 'Too many operations in a single request'; end if;

  for v_op in select value from jsonb_array_elements(p_ops) loop
    if v_op->>'op' in ('expense', 'expense_del') then
      v_id := trim(coalesce(v_op->>'id', ''));
      select * into e from public.expenses x where x.group_id = p_group and x.id = v_id;
      if found then
        v_ids := v_ids || v_id;
        v_mine := v_me in (e.paid_by, e.added_by) or v_owner = v_uid;
        select jsonb_object_agg(s.member_id, s.amount), coalesce(jsonb_object_agg(s.member_id, s.weight) filter (where s.weight is not null), '{}'),
               coalesce(jsonb_object_agg(s.member_id, s.pct) filter (where s.pct is not null), '{}')
          into v_shares, v_weights, v_pcts from public.expense_shares s where s.group_id = p_group and s.expense_id = v_id;

        if v_op->>'op' = 'expense_del' then
          -- Money has already moved because of this expense: cancel it, so that the payment can still be explained.
          if v_mine and exists (select 1 from public.settlements p join public.expense_shares s on s.group_id = p.group_id and s.expense_id = v_id
              where p.group_id = p_group and p.status <> 'rejected'
                and ((p.to_member = e.paid_by and p.from_member = s.member_id) or (p.from_member = e.paid_by and p.to_member = s.member_id))) then
            if e.cancelled then continue; end if;
            v_op := jsonb_build_object('op', 'expense', 'id', v_id, 'desc', e.description, 'amount', e.amount, 'paidBy', e.paid_by, 'mode', e.mode,
              'date', e.expense_date, 'at', e.at, 'shares', v_shares, 'weights', v_weights, 'pcts', v_pcts, 'cancelled', true);
          end if;
        elsif v_mine then
          -- The same request again after a lost answer: already done.
          if trim(coalesce(v_op->>'desc', '')) = e.description and v_op->'amount' = to_jsonb(e.amount) and v_op->>'paidBy' = e.paid_by and v_op->>'mode' = e.mode
             and coalesce(v_op->>'date', '') = e.expense_date and coalesce((v_op->>'cancelled')::boolean, false) = e.cancelled and v_op->'shares' = v_shares
             and coalesce(nullif(v_op->'weights', 'null'), '{}') = v_weights and coalesce(nullif(v_op->'pcts', 'null'), '{}') = v_pcts then
            continue;
          end if;
          -- No version means "I believe this is new". If it was changed since, the newer version stays,
          -- except when somebody undoes their own removal within ten minutes.
          if not (v_op ? 'ver') and e.edited_at is not null
             and not (e.cancelled and e.cancelled_by = v_me and e.cancelled_at > (extract(epoch from now()) * 1000)::bigint - 600000) then
            raise exception 'Conflict: expense was updated by someone else';
          end if;
        end if;
      end if;
    end if;
    perform app.change_group_inner(p_group, jsonb_build_array(v_op));
  end loop;
  return jsonb_build_object('versions', coalesce((select jsonb_object_agg(x.id, coalesce(x.edited_at, 0)) from public.expenses x where x.group_id = p_group and x.id = any (v_ids)), '{}'));
end $$;

create or replace function public.create_group(p_id text, p_name text, p_members jsonb default '[]'::jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_code text;
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  -- The same request again after a lost answer gets the same reply.
  select g.code into v_code from public.groups g where g.id = p_id and g.owner = v_uid;
  if found then return v_code; end if;
  if jsonb_typeof(p_members) is distinct from 'array' or jsonb_array_length(p_members) < 1 then raise exception 'A group needs at least one person'; end if;
  -- Checked here, because a refusal by the table itself writes the whole row, with UPI ID and phone, into the server log.
  if exists (select 1 from jsonb_array_elements(p_members) m where char_length(trim(coalesce(m->>'name', 'Friend'))) < 1 or char_length(coalesce(m->>'id', '')) not between 1 and 40) then
    raise exception 'Every person needs a name';
  end if;
  select jsonb_agg(case when trim(coalesce(m->>'upi', '')) ~* '^[a-z0-9._-]{2,49}@[a-z][a-z0-9]{1,30}$' then m else m || '{"upi": ""}' end order by n)
    into p_members from jsonb_array_elements(p_members) with ordinality as x(m, n);
  begin
    v_code := app.create_group_inner(p_id, p_name, p_members);
  exception when unique_violation then
    select g.code into v_code from public.groups g where g.id = p_id and g.owner = v_uid;
    if not found then raise exception 'This group could not be created'; end if;
  end;
  return v_code;
end $$;

create or replace function public.erase_me() returns void
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Authentication required'; end if;
  -- Same order as answer_request (request, then group) and always by id, so that two of these cannot block each other.
  perform 1 from public.join_requests r where r.user_id = v_uid order by r.id for update;
  perform 1 from public.groups g where g.owner = v_uid or g.id in (select m.group_id from public.members m where m.uid = v_uid) order by g.id for update;
  perform app.erase_me_inner();
end $$;

-- ---------------------------------------------------------------------------
-- 5. Speed: look up "my groups" once per request instead of once per row. Who may see what stays the same.
-- ---------------------------------------------------------------------------
create or replace function app.my_members() returns table (group_id text, member_id text)
language sql stable security definer set search_path = '' as $$
  select m.group_id, m.id from public.members m where m.uid = auth.uid() and not m.inactive and not m.erased $$;
create or replace function app.my_groups() returns setof text
language sql stable security definer set search_path = '' as $$
  select m.group_id from public.members m where m.uid = auth.uid() and not m.inactive and not m.erased $$;
create or replace function app.my_run_expenses() returns table (group_id text, expense_id text)
language sql stable security definer set search_path = '' as $$
  select e.group_id, e.id from public.members m join public.expenses e on e.group_id = m.group_id and m.id in (e.paid_by, e.added_by)
   where m.uid = auth.uid() and not m.inactive and not m.erased $$;
create or replace function app.my_expenses() returns table (group_id text, expense_id text)
language sql stable security definer set search_path = '' as $$
  select * from app.my_run_expenses()
  union
  select s.group_id, s.expense_id from public.members m join public.expense_shares s on s.group_id = m.group_id and s.member_id = m.id
   where m.uid = auth.uid() and not m.inactive and not m.erased $$;

do $$ declare p record; v_private boolean; begin
  v_private := exists (select 1 from pg_policies x where x.schemaname = 'public' and x.tablename = 'expenses' and (x.qual like '%sees_expense%' or x.qual like '%my_expenses%'));
  for p in select x.tablename, x.policyname from pg_policies x where x.schemaname = 'public' and x.cmd = 'SELECT'
      and x.tablename in ('groups', 'members', 'member_contacts', 'expenses', 'expense_shares', 'share_changes', 'settlements', 'notices', 'group_log') loop
    execute format('alter policy %I on public.%I using (%s = any (array(select app.my_groups()))%s)', p.policyname, p.tablename,
      case p.tablename when 'groups' then 'id' else 'group_id' end,
      case when not v_private then ''
        when p.tablename = 'expenses' then ' and (group_id, id) in (select * from app.my_expenses())'
        when p.tablename in ('expense_shares', 'share_changes') then ' and ((group_id, member_id) in (select * from app.my_members()) or (group_id, expense_id) in (select * from app.my_run_expenses()))'
        when p.tablename = 'settlements' then ' and ((group_id, from_member) in (select * from app.my_members()) or (group_id, to_member) in (select * from app.my_members()))'
        else '' end);
  end loop;
end $$;

create index if not exists groups_owner_idx on public.groups (owner);
create index if not exists reminders_sender_idx on public.reminders (sender);
create index if not exists join_requests_user_idx on public.join_requests (user_id);
create index if not exists error_reports_user_idx on public.error_reports (user_id, at);
create index if not exists expense_shares_group_id_member_id_idx on public.expense_shares (group_id, member_id);
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'app_admins' and column_name = 'granted_by') then
    create index if not exists app_admins_granted_by_idx on public.app_admins (granted_by);
  end if;
  -- Older projects have the same uniqueness rule twice.
  if exists (select 1 from pg_constraint where conrelid = 'public.members'::regclass and conname = 'members_group_id_uid_key') then
    drop index if exists public.members_group_uid_unique;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Health check for the owner of the app. Changes nothing. In the SQL Editor:  select * from app.health_check();
--    Every row should say 0. Balances are worked out again from the records, not with the functions the app uses.
-- ---------------------------------------------------------------------------
create or replace function app.health_check() returns table (check_name text, problems bigint, example text)
language sql stable security definer set search_path = '' as $$
  with moves as (
    select e.group_id, s.member_id as debtor, e.paid_by as creditor, s.amount::numeric as amt
      from public.expenses e join public.expense_shares s on s.group_id = e.group_id and s.expense_id = e.id
     where not e.cancelled and s.member_id <> e.paid_by
    union all
    select group_id, to_member, from_member, amount from public.settlements where status = 'confirmed'),
  sides as (select group_id, debtor as member_id, -amt as v from moves union all select group_id, creditor, amt from moves),
  found as (
    select 'expense_total_differs_from_shares' as c, e.group_id || '/' || e.id as x from public.expenses e
      left join (select group_id, expense_id, sum(amount) as t from public.expense_shares group by 1, 2) s on s.group_id = e.group_id and s.expense_id = e.id
     where e.amount is distinct from s.t
    union all select 'group_does_not_net_to_zero', group_id from sides group by group_id having sum(v) <> 0
    union all select 'balance_of_unknown_person', x.group_id || '/' || x.member_id from (select distinct group_id, member_id from sides) x
      left join public.members m on m.group_id = x.group_id and m.id = x.member_id where m.id is null
    union all select 'payment_without_person_orphan', s.group_id || '/' || s.id from public.settlements s
     where not exists (select 1 from public.members m where m.group_id = s.group_id and m.id = s.from_member) or not exists (select 1 from public.members m where m.group_id = s.group_id and m.id = s.to_member)
    union all select 'share_without_expense_orphan', s.group_id || '/' || s.expense_id from public.expense_shares s
      left join public.expenses e on e.group_id = s.group_id and e.id = s.expense_id where e.id is null
    union all select 'expense_added_by_unknown_person', e.group_id || '/' || e.id from public.expenses e
      left join public.members m on m.group_id = e.group_id and m.id = e.added_by where m.id is null
    union all select 'payment_status_and_time_differ', group_id || '/' || id from public.settlements where (status = 'confirmed') <> (confirmed_at is not null)
    union all select 'time_in_the_future', group_id || '/' || id from public.expenses where at > (extract(epoch from now()) * 1000)::bigint + 86400000
    union all select 'open_group_without_owner', g.id from public.groups g where g.owner is null and exists (select 1 from public.members m where m.group_id = g.id and m.uid is not null)
    union all select 'payment_waiting_over_30_days', group_id || '/' || id from public.settlements where status = 'claimed' and at < (extract(epoch from now()) * 1000)::bigint - 2592000000::bigint
  )
  select n.c, count(f.x), min(f.x) from (values ('expense_total_differs_from_shares'), ('group_does_not_net_to_zero'), ('balance_of_unknown_person'),
      ('payment_without_person_orphan'), ('share_without_expense_orphan'), ('expense_added_by_unknown_person'), ('payment_status_and_time_differ'),
      ('time_in_the_future'), ('open_group_without_owner'), ('payment_waiting_over_30_days')) as n(c)
    left join found f on f.c = n.c group by n.c order by n.c;
$$;

-- ---------------------------------------------------------------------------
-- 7. Rights
-- ---------------------------------------------------------------------------
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'app'::regnamespace loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
  end loop;
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'app'::regnamespace
      and p.proname in ('me', 'sees_expense', 'runs_expense', 'my_members', 'my_groups', 'my_run_expenses', 'my_expenses') loop
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
revoke all on function public.change_group(text, jsonb), public.create_group(text, text, jsonb), public.erase_me() from public, anon;
grant execute on function public.change_group(text, jsonb), public.create_group(text, text, jsonb), public.erase_me() to authenticated;

commit;
notify pgrst, 'reload schema';
