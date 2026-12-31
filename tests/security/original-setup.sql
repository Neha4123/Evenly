-- Evenly database for Supabase.
-- Paste the whole file into the SQL Editor of a NEW, empty project and press Run, once.
-- Rule that everything here serves: a debt can be read only by the people involved in it.
-- The app may only read tables (filtered by the policies below). Every change goes through the
-- functions at the end, which check who is asking.

begin;

create schema if not exists app;            -- helpers; never exposed to the web
revoke all on schema app from public;
grant usage on schema app to authenticated;

-- ---------- tables ----------
create table public.private_docs (          -- one person's own profile, counters and groups not shared yet
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  doc_id text not null check (length(doc_id) between 1 and 60),
  data jsonb not null check (pg_column_size(data) < 1000000),
  updated_at timestamptz not null default now(),
  primary key (user_id, doc_id)
);

create table public.groups (
  id text primary key check (length(id) between 6 and 40),
  code text not null unique check (code ~ '^[A-Z2-9]{8}$'),
  name text not null check (length(name) between 1 and 40),
  owner uuid references auth.users(id) on delete set null,
  closed boolean not null default false,
  created_at bigint not null,
  updated_at bigint not null
);

create table public.members (
  group_id text not null references public.groups(id) on delete cascade,
  id text not null check (length(id) between 1 and 40),
  name text not null check (length(name) between 1 and 24),
  upi text not null default '' check (length(upi) <= 60),
  phone text not null default '' check (length(phone) <= 20),
  avatar jsonb,
  uid uuid references auth.users(id) on delete set null,
  joined_at bigint,
  inactive boolean not null default false,
  pos bigint generated always as identity,
  primary key (group_id, id),
  unique (group_id, uid)
);
create index on public.members (uid);

create table public.expenses (
  group_id text not null references public.groups(id) on delete cascade,
  id text not null check (length(id) between 1 and 40),
  description text not null check (length(description) between 1 and 60),
  amount bigint not null check (amount between 1 and 1000000000),   -- paise
  paid_by text not null,
  added_by text not null,
  mode text not null check (mode in ('equal','exact','percent','shares')),
  expense_date text not null default '' check (length(expense_date) <= 10),
  at bigint not null,
  edited_at bigint, edited_by text,
  cancelled boolean not null default false, cancelled_at bigint, cancelled_by text,
  history jsonb not null default '[]',       -- earlier names, amounts and payers; never anyone's part
  primary key (group_id, id),
  foreign key (group_id, paid_by) references public.members(group_id, id),
  foreign key (group_id, added_by) references public.members(group_id, id)
);

create table public.expense_shares (         -- one row per person's part, so each can be hidden on its own
  group_id text not null,
  expense_id text not null,
  member_id text not null,
  amount bigint not null check (amount > 0),
  weight numeric, pct numeric,
  primary key (group_id, expense_id, member_id),
  foreign key (group_id, expense_id) references public.expenses(group_id, id) on delete cascade,
  foreign key (group_id, member_id) references public.members(group_id, id)
);
create index on public.expense_shares (group_id, member_id);

create table public.settlements (
  group_id text not null references public.groups(id) on delete cascade,
  id text not null check (length(id) between 1 and 40),
  from_member text not null, to_member text not null,
  amount bigint not null check (amount between 1 and 1000000000),
  status text not null check (status in ('claimed','confirmed','rejected')),
  at bigint not null, confirmed_at bigint, rejected_at bigint,
  note text not null default '' check (length(note) <= 80),
  age_days int, within7 boolean,
  primary key (group_id, id),
  check (from_member <> to_member),
  foreign key (group_id, from_member) references public.members(group_id, id),
  foreign key (group_id, to_member) references public.members(group_id, id)
);

create table public.reminders (              -- seen only by the person who sent it
  group_id text not null references public.groups(id) on delete cascade,
  id text not null check (length(id) between 1 and 40),
  sender uuid not null references auth.users(id) on delete cascade,
  to_member text not null, tone text not null default '', via text not null default '',
  at bigint not null,
  primary key (group_id, id),
  foreign key (group_id, to_member) references public.members(group_id, id) on delete cascade
);

create table public.plus_answers (           -- the "would you pay" test
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  seen bigint not null default 0, choice text not null default '' check (choice in ('','yearly','pass','no')),
  at bigint not null default 0, organiser boolean not null default false
);

create table app.admins (user_id uuid primary key references auth.users(id) on delete cascade);

-- ---------- who may read what ----------
create function app.me(p_group text) returns text language sql stable security definer set search_path = '' as
$$ select id from public.members where group_id = p_group and uid = auth.uid() $$;

create function app.sees_expense(p_group text, p_expense text) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.expenses e join public.members m on m.group_id = e.group_id and m.uid = auth.uid()
     where e.group_id = p_group and e.id = p_expense and (e.paid_by = m.id or e.added_by = m.id
       or exists (select 1 from public.expense_shares s where s.group_id = e.group_id and s.expense_id = e.id and s.member_id = m.id))) $$;

create function app.runs_expense(p_group text, p_expense text) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.expenses e join public.members m on m.group_id = e.group_id and m.uid = auth.uid()
     where e.group_id = p_group and e.id = p_expense and (e.paid_by = m.id or e.added_by = m.id)) $$;

do $$ declare t text; begin
  foreach t in array array['private_docs','groups','members','expenses','expense_shares','settlements','reminders','plus_answers'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;
alter table app.admins enable row level security;
revoke all on app.admins from anon, authenticated;

grant insert, update, delete on public.private_docs to authenticated;
create policy "own documents" on public.private_docs for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant insert, update on public.plus_answers to authenticated;
create policy "own answer" on public.plus_answers for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "members see their group" on public.groups for select to authenticated using (app.me(id) is not null);
create policy "members see who is in the group" on public.members for select to authenticated using (app.me(group_id) is not null);
create policy "only people in an expense see it" on public.expenses for select to authenticated using (app.sees_expense(group_id, id));
create policy "a part is seen by its owner, the payer and whoever added it" on public.expense_shares for select to authenticated
  using (member_id = app.me(group_id) or app.runs_expense(group_id, expense_id));
create policy "a payment is seen by its two people" on public.settlements for select to authenticated
  using (app.me(group_id) in (from_member, to_member));
create policy "a reminder is seen by its sender" on public.reminders for select to authenticated
  using (sender = (select auth.uid()) and app.me(group_id) is not null);

-- ---------- changes ----------
create function app.now_ms() returns bigint language sql volatile set search_path = '' as
$$ select (extract(epoch from clock_timestamp()) * 1000)::bigint $$;

create function app.deny(p_text text) returns void language plpgsql set search_path = '' as
$$ begin raise exception '%', p_text using errcode = 'P0001'; end $$;

create function app.put_shares(p_group text, p_expense text, p_amount bigint, o jsonb) returns void language plpgsql set search_path = '' as $$
declare total numeric;
begin
  if jsonb_typeof(o->'shares') is distinct from 'object' then perform app.deny('The parts are missing.'); end if;
  delete from public.expense_shares where group_id = p_group and expense_id = p_expense;
  insert into public.expense_shares (group_id, expense_id, member_id, amount, weight, pct)
    select p_group, p_expense, k, v::bigint, nullif(o->'weights'->>k,'')::numeric, nullif(o->'pcts'->>k,'')::numeric from jsonb_each_text(o->'shares') as s(k, v);
  select coalesce(sum(amount), 0) into total from public.expense_shares where group_id = p_group and expense_id = p_expense;
  if total <> p_amount then perform app.deny('The parts do not add up to the total.'); end if;
end $$;

-- Turns a private group into a shared one. Runs once per group; the caller becomes its owner.
create function public.create_group(p_group jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); gid text := p_group->>'id'; mine text := p_group->>'me'; x jsonb; t bigint := app.now_ms();
begin
  if u is null then perform app.deny('Sign in first.'); end if;
  if exists (select 1 from public.groups where id = gid) then
    if exists (select 1 from public.groups where id = gid and owner = u and code = p_group->>'code') then return; end if; -- a retry
    perform app.deny('This group already exists.');
  end if;
  if jsonb_array_length(p_group->'members') > 100 or jsonb_array_length(p_group->'expenses') > 2000 then perform app.deny('This group is too large.'); end if;
  if (select count(*) from public.groups where owner = u) >= 50 then perform app.deny('You have reached the limit of 50 groups.'); end if;
  insert into public.groups (id, code, name, owner, created_at, updated_at)
    values (gid, p_group->>'code', left(p_group->>'name', 40), u, least(coalesce((p_group->>'createdAt')::bigint, t), t), t);
  for x in select * from jsonb_array_elements(p_group->'members') loop
    insert into public.members (group_id, id, name, upi, phone, avatar, uid, joined_at, inactive)
      values (gid, x->>'id', left(x->>'name', 24), left(coalesce(x->>'upi',''), 60), left(coalesce(x->>'phone',''), 20), x->'avatar',
        case when x->>'id' = mine then u end, case when x->>'id' = mine then t end, coalesce((x->>'inactive')::boolean, false));
  end loop;
  if app.me(gid) is null then perform app.deny('You must be in the group.'); end if;
  for x in select * from jsonb_array_elements(p_group->'expenses') loop
    insert into public.expenses (group_id, id, description, amount, paid_by, added_by, mode, expense_date, at, edited_at, edited_by, cancelled, cancelled_at, cancelled_by)
      values (gid, x->>'id', left(x->>'desc', 60), (x->>'amount')::bigint, x->>'paidBy', mine, x->>'mode', left(coalesce(x->>'date',''), 10), least((x->>'at')::bigint, t),
        (x->>'editedAt')::bigint, case when x ? 'editedAt' then mine end, coalesce((x->>'cancelled')::boolean, false), (x->>'cancelledAt')::bigint, case when x ? 'cancelledAt' then mine end);
    perform app.put_shares(gid, x->>'id', (x->>'amount')::bigint, x);
  end loop;
  for x in select * from jsonb_array_elements(p_group->'settlements') loop
    if mine in (x->>'from', x->>'to') then
      insert into public.settlements (group_id, id, from_member, to_member, amount, status, at, confirmed_at, rejected_at, note, age_days, within7)
        values (gid, x->>'id', x->>'from', x->>'to', (x->>'amount')::bigint, x->>'status', least((x->>'at')::bigint, t), least((x->>'confirmedAt')::bigint, t), least((x->>'rejectedAt')::bigint, t),
          left(coalesce(x->>'note',''), 80), (x->>'ageDays')::int, (x->>'within7')::boolean);
    end if;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(p_group->'reminders', '[]')) loop
    insert into public.reminders values (gid, x->>'id', u, x->>'to', left(coalesce(x->>'tone',''), 20), left(coalesce(x->>'via',''), 20), least((x->>'at')::bigint, t));
  end loop;
end $$;

-- Applies a list of small changes as one step: all of them succeed or none do.
create function public.change_group(p_code text, p_ops jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); g public.groups; mine text; o jsonb; t bigint := app.now_ms(); k text; i text;
  m public.members; e public.expenses; s public.settlements;
begin
  select * into g from public.groups where code = p_code for update;      -- one change to a group at a time
  mine := app.me(g.id);
  if u is null or mine is null then perform app.deny('You are not in this group.'); end if;
  if jsonb_array_length(p_ops) > 500 then perform app.deny('Too many changes at once.'); end if;
  for o in select * from jsonb_array_elements(p_ops) loop
    k := o->>'op'; i := o->>'id';
    if k = 'group' then
      if (o->>'closed')::boolean is distinct from g.closed and g.owner is distinct from u then perform app.deny('Only the person who created the group can pause its invite.'); end if;
      update public.groups set name = left(o->>'name', 40), closed = (o->>'closed')::boolean where id = g.id;

    elsif k = 'member' then
      select * into m from public.members where group_id = g.id and id = i;
      if not found then
        if (select count(*) from public.members where group_id = g.id) >= 100 then perform app.deny('This group is full.'); end if;
        insert into public.members (group_id, id, name, upi, phone, avatar) values (g.id, i, left(o->>'name', 24), left(coalesce(o->>'upi',''), 60), left(coalesce(o->>'phone',''), 20), o->'avatar');
      elsif m.uid is not null and m.uid <> u then perform app.deny(m.name || ' has joined, so only they can change their own details.');
      else
        update public.members set name = left(o->>'name', 24), upi = left(coalesce(o->>'upi',''), 60), phone = left(coalesce(o->>'phone',''), 20), avatar = o->'avatar',
          inactive = coalesce((o->>'inactive')::boolean, false) where group_id = g.id and id = i;
      end if;
    elsif k = 'member_del' then
      select * into m from public.members where group_id = g.id and id = i;
      if found then
        if m.uid is not null then perform app.deny(m.name || ' has joined and cannot be removed.'); end if;
        if exists (select 1 from public.expenses where group_id = g.id and i in (paid_by, added_by))
          or exists (select 1 from public.expense_shares where group_id = g.id and member_id = i)
          or exists (select 1 from public.settlements where group_id = g.id and i in (from_member, to_member))
          then perform app.deny(m.name || ' is part of an expense or payment, so they cannot be removed.'); end if;
        delete from public.members where group_id = g.id and id = i;
      end if;

    elsif k = 'expense' then
      select * into e from public.expenses where group_id = g.id and id = i;
      if not found then
        insert into public.expenses (group_id, id, description, amount, paid_by, added_by, mode, expense_date, at)
          values (g.id, i, left(o->>'desc', 60), (o->>'amount')::bigint, o->>'paidBy', mine, o->>'mode', left(coalesce(o->>'date',''), 10), least((o->>'at')::bigint, t));
        perform app.put_shares(g.id, i, (o->>'amount')::bigint, o);
      elsif mine not in (e.paid_by, e.added_by) then perform app.deny('Only the person who added an expense or the person who paid can change it.');
      elsif e.cancelled then null;
      elsif coalesce((o->>'cancelled')::boolean, false) then
        update public.expenses set cancelled = true, cancelled_at = t, cancelled_by = mine where group_id = g.id and id = i;
      else
        update public.expenses set description = left(o->>'desc', 60), amount = (o->>'amount')::bigint, paid_by = o->>'paidBy', mode = o->>'mode',
          expense_date = left(coalesce(o->>'date',''), 10), edited_at = t, edited_by = mine,
          history = (case when jsonb_array_length(e.history) >= 10 then e.history - 0 else e.history end)
            || jsonb_build_object('at', t, 'by', mine, 'was', jsonb_build_object('desc', e.description, 'amount', e.amount, 'paidBy', e.paid_by))
          where group_id = g.id and id = i;
        perform app.put_shares(g.id, i, (o->>'amount')::bigint, o);
      end if;
    elsif k = 'expense_del' then
      select * into e from public.expenses where group_id = g.id and id = i;
      if found then
        if mine not in (e.paid_by, e.added_by) then perform app.deny('Only the person who added an expense or the person who paid can remove it.'); end if;
        if exists (select 1 from public.settlements p join public.expense_shares h on h.group_id = g.id and h.expense_id = i
            where p.group_id = g.id and p.status <> 'rejected' and ((p.to_member = e.paid_by and p.from_member = h.member_id) or (p.from_member = e.paid_by and p.to_member = h.member_id)))
        then update public.expenses set cancelled = true, cancelled_at = t, cancelled_by = mine where group_id = g.id and id = i and not cancelled; -- payments exist: keep the record
        else delete from public.expenses where group_id = g.id and id = i; end if;
      end if;

    elsif k = 'settlement' then
      select * into s from public.settlements where group_id = g.id and id = i;
      if not found then
        if o->>'status' = 'claimed' and o->>'from' = mine then
          insert into public.settlements (group_id, id, from_member, to_member, amount, status, at) values (g.id, i, mine, o->>'to', (o->>'amount')::bigint, 'claimed', t);
        elsif o->>'status' = 'confirmed' and o->>'to' = mine then
          insert into public.settlements (group_id, id, from_member, to_member, amount, status, at, confirmed_at, age_days, within7)
            values (g.id, i, o->>'from', mine, (o->>'amount')::bigint, 'confirmed', t, t, (o->>'ageDays')::int, (o->>'within7')::boolean);
        else perform app.deny('Only the person who paid can mark a payment, and only the person who receives it can confirm it.'); end if;
      elsif s.status = o->>'status' then null;                              -- already recorded
      elsif s.status = 'claimed' and s.to_member = mine and o->>'status' = 'confirmed' then
        update public.settlements set status = 'confirmed', confirmed_at = t, age_days = (o->>'ageDays')::int, within7 = (o->>'within7')::boolean where group_id = g.id and id = i;
      elsif s.status = 'claimed' and s.to_member = mine and o->>'status' = 'rejected' then
        update public.settlements set status = 'rejected', rejected_at = t, note = left(coalesce(o->>'note',''), 80) where group_id = g.id and id = i;
      else perform app.deny('Only the person who receives a payment can confirm it.'); end if;
    elsif k = 'settlement_del' then
      select * into s from public.settlements where group_id = g.id and id = i;
      if found then
        if s.status <> 'claimed' or s.from_member <> mine then perform app.deny('This payment can no longer be withdrawn.'); end if;
        delete from public.settlements where group_id = g.id and id = i;
      end if;

    elsif k = 'reminder' then
      insert into public.reminders values (g.id, i, u, o->>'to', left(coalesce(o->>'tone',''), 20), left(coalesce(o->>'via',''), 20), least((o->>'at')::bigint, t)) on conflict do nothing;
    else perform app.deny('Unknown change.');
    end if;
  end loop;
  update public.groups set updated_at = t where id = g.id;
end $$;

-- What someone holding an invite may see before joining: names only, never an amount.
create function public.find_group(p_code text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare g public.groups;
begin
  if auth.uid() is null then perform app.deny('Sign in first.'); end if;
  select * into g from public.groups where code = p_code;
  if g.id is null then return null; end if;
  if g.closed then return jsonb_build_object('closed', true); end if;
  return jsonb_build_object('name', g.name, 'count', (select count(*) from public.members where group_id = g.id),
    'free', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'avatar', avatar) order by pos) from public.members where group_id = g.id and uid is null and not inactive), '[]'));
end $$;

create function public.join_group(p_code text, p_member text, p_name text, p_upi text, p_phone text, p_avatar jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); g public.groups; t bigint := app.now_ms(); nm text := left(btrim(coalesce(p_name,'')), 24); id0 text := p_member;
begin
  if u is null then perform app.deny('Sign in first.'); end if;
  select * into g from public.groups where code = p_code for update;
  if g.id is null then perform app.deny('No group has this code. Check it with your friend.'); end if;
  if app.me(g.id) is not null then return; end if;                          -- already in
  if g.closed then perform app.deny('This invite is no longer active. Ask your friend to turn it back on.'); end if;
  if id0 is null then
    if (select count(*) from public.members where group_id = g.id) >= 100 then perform app.deny('This group is full.'); end if;
    if nm = '' then perform app.deny('Add your name first.'); end if;
    if exists (select 1 from public.members where group_id = g.id and lower(name) = lower(nm)) then nm := left(nm, 22) || ' 2'; end if;
    id0 := replace(gen_random_uuid()::text, '-', '');
    insert into public.members (group_id, id, name) values (g.id, id0, nm);
  else
    perform 1 from public.members where group_id = g.id and id = id0 and uid is null and not inactive;
    if not found then perform app.deny('Someone has already joined with that name. If that is you, sign in with your email instead.'); end if;
    if nm = '' or exists (select 1 from public.members where group_id = g.id and id <> id0 and lower(name) = lower(nm)) then nm := null; end if;
  end if;
  update public.members set uid = u, joined_at = t, name = coalesce(nm, name), upi = coalesce(nullif(left(btrim(p_upi), 60), ''), upi),
    phone = coalesce(nullif(left(btrim(p_phone), 20), ''), phone), avatar = coalesce(p_avatar, avatar) where group_id = g.id and id = id0;
  update public.groups set updated_at = t where id = g.id;
end $$;

-- If the wrong person picked a name, the group's creator can free it again. That person loses access at once.
create function public.release_member(p_code text, p_member text) returns void language plpgsql security definer set search_path = '' as $$
declare g public.groups;
begin
  select * into g from public.groups where code = p_code and owner = auth.uid();
  if g.id is null then perform app.deny('Only the person who created the group can do this.'); end if;
  update public.members set uid = null, joined_at = null, upi = '', phone = '' where group_id = g.id and id = p_member and uid <> auth.uid();
end $$;

create function public.delete_group(p_code text) returns void language plpgsql security definer set search_path = '' as $$
declare gid text;
begin
  select id into gid from public.groups where code = p_code and owner = auth.uid();
  if gid is null then perform app.deny('Only the person who created this group can delete it.'); end if;
  delete from public.settlements where group_id = gid; delete from public.expenses where group_id = gid; delete from public.groups where id = gid;
end $$;

-- Erases the caller's account, private data and groups. In other people's groups their name stays, so the others' records still add up.
create function public.erase_me() returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); c text;
begin
  if u is null then perform app.deny('Sign in first.'); end if;
  for c in select code from public.groups where owner = u loop perform public.delete_group(c); end loop;
  update public.members set uid = null, joined_at = null, upi = '', phone = '', inactive = true where uid = u;
  delete from auth.users where id = u;
end $$;

-- ---------- numbers for the person who runs the app: no names, descriptions, phones or UPI IDs ----------
create function public.is_admin() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from app.admins where user_id = auth.uid()) $$;

create function public.scoreboard() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then perform app.deny('Not allowed.'); end if;
  return jsonb_build_object(
    'groups', coalesce((select jsonb_agg(jsonb_build_object('code', 'x',
      'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'uid', case when m.uid = auth.uid() then 'me' else md5(m.uid::text) end)), '[]') from public.members m where m.group_id = g.id),
      'expenses', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'amount', e.amount, 'paidBy', e.paid_by, 'at', e.at, 'cancelled', e.cancelled,
          'shares', (select jsonb_object_agg(s.member_id, s.amount) from public.expense_shares s where s.group_id = e.group_id and s.expense_id = e.id))), '[]') from public.expenses e where e.group_id = g.id),
      'settlements', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'from', p.from_member, 'to', p.to_member, 'amount', p.amount, 'status', p.status, 'at', p.at, 'confirmedAt', p.confirmed_at)), '[]') from public.settlements p where p.group_id = g.id)
    )) from public.groups g), '[]'),
    'plus', coalesce((select jsonb_agg(jsonb_build_object('choice', choice)) from public.plus_answers where user_id <> auth.uid()), '[]'));
end $$;

-- ---------- lock the doors: signed-in people may call only what is listed ----------
revoke execute on all functions in schema app from public, anon, authenticated;
grant execute on function app.me(text), app.sees_expense(text, text), app.runs_expense(text, text) to authenticated;
revoke execute on function public.create_group(jsonb), public.change_group(text, jsonb), public.find_group(text), public.join_group(text, text, text, text, text, jsonb),
  public.release_member(text, text), public.delete_group(text), public.erase_me(), public.is_admin(), public.scoreboard() from public, anon;
grant execute on function public.create_group(jsonb), public.change_group(text, jsonb), public.find_group(text), public.join_group(text, text, text, text, text, jsonb),
  public.release_member(text, text), public.delete_group(text), public.erase_me(), public.is_admin(), public.scoreboard() to authenticated;

commit;
notify pgrst, 'reload schema';
