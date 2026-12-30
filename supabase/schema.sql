-- Evenly — Production-Hardened Supabase PostgreSQL Schema & Row Level Security
-- Apply this migration in your Supabase SQL Editor (Project -> SQL Editor -> New query).
-- Designated administrator email: neha.r.connect@gmail.com (enforced exclusively on the backend).
--
-- Security guarantees:
--   1. RLS is enabled on EVERY table; anonymous (anon) access is denied everywhere.
--   2. Admin privileges are verified server-side via app_admins + SECURITY DEFINER RPCs.
--      Normal users can never grant themselves admin privileges.
--   3. Expense, settlement, and contact PII (UPI ID, phone) visibility is strictly scoped
--      to authenticated members of the same group.
--   4. Invite codes use CSPRNG bytes (gen_random_bytes), expire, and can be paused/revoked.
--   5. Financial amounts are constrained to positive integer paise (1..1,000,000,000).
--   6. Product analytics (scoreboard_totals) exclude admin accounts and flagged test/demo records.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- 1. Core tables
-- ---------------------------------------------------------------------------

create table if not exists public.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  granted_at bigint not null default (extract(epoch from now()) * 1000)::bigint,
  granted_by uuid references auth.users(id) on delete set null
);

-- Pre-registered designated administrator email (binds automatically on first verified sign-in)
create table if not exists public.admin_allowlist (
  email text primary key,
  note text not null default '',
  created_at timestamptz not null default now()
);

insert into public.admin_allowlist (email, note)
values ('neha.r.connect@gmail.com', 'Designated Evenly administrator')
on conflict (email) do nothing;

create table if not exists public.test_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at bigint not null default (extract(epoch from now()) * 1000)::bigint
);

create table if not exists public.private_docs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  profile jsonb not null default '{}'::jsonb,
  updated_at bigint not null default (extract(epoch from now()) * 1000)::bigint
);

create table if not exists public.groups (
  id text primary key,
  name text not null check (char_length(trim(name)) between 1 and 80),
  owner uuid not null references auth.users(id) on delete restrict,
  code text unique check (code is null or code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  invite boolean not null default true,
  invite_until bigint,
  closed boolean not null default false,
  is_test boolean not null default false,
  created_at bigint not null default (extract(epoch from now()) * 1000)::bigint,
  updated_at bigint not null default (extract(epoch from now()) * 1000)::bigint
);

create table if not exists public.members (
  group_id text not null references public.groups(id) on delete cascade,
  id text not null,
  name text not null check (char_length(trim(name)) between 1 and 80),
  uid uuid references auth.users(id) on delete set null,
  avatar jsonb,
  joined_at bigint,
  inactive boolean not null default false,
  erased boolean not null default false,
  pos integer not null default 0,
  primary key (group_id, id)
);

-- Prevent duplicate account membership inside the same group
create unique index if not exists members_group_uid_unique
  on public.members (group_id, uid)
  where uid is not null;

create index if not exists members_uid_idx on public.members (uid) where uid is not null;

-- Sensitive contact fields separated from public group rows
create table if not exists public.member_contacts (
  group_id text not null,
  member_id text not null,
  upi text not null default '' check (upi = '' or upi ~* '^[a-z0-9._-]{2,49}@[a-z][a-z0-9]{1,30}$'),
  phone text not null default '' check (char_length(phone) <= 24),
  typed_by text,
  updated_at bigint not null default (extract(epoch from now()) * 1000)::bigint,
  primary key (group_id, member_id),
  foreign key (group_id, member_id) references public.members(group_id, id) on delete cascade
);

create table if not exists public.expenses (
  group_id text not null references public.groups(id) on delete cascade,
  id text not null,
  description text not null check (char_length(trim(description)) between 1 and 140),
  amount integer not null check (amount > 0 and amount <= 1000000000),
  paid_by text not null,
  added_by text not null,
  mode text not null check (mode in ('equal', 'exact', 'percent', 'shares', 'items')),
  expense_date text not null check (expense_date ~ '^\d{4}-\d{2}-\d{2}$'),
  at bigint not null,
  edited_at bigint,
  edited_by text,
  cancelled boolean not null default false,
  cancelled_at bigint,
  cancelled_by text,
  history jsonb not null default '[]'::jsonb,
  primary key (group_id, id),
  foreign key (group_id, paid_by) references public.members(group_id, id) on delete restrict
);

create index if not exists expenses_group_at_idx on public.expenses (group_id, at desc);

create table if not exists public.expense_shares (
  group_id text not null,
  expense_id text not null,
  member_id text not null,
  amount integer not null check (amount > 0 and amount <= 1000000000),
  weight numeric,
  pct numeric,
  disputed_at bigint,
  primary key (group_id, expense_id, member_id),
  foreign key (group_id, expense_id) references public.expenses(group_id, id) on delete cascade,
  foreign key (group_id, member_id) references public.members(group_id, id) on delete restrict
);

create table if not exists public.share_changes (
  group_id text not null,
  expense_id text not null,
  member_id text not null,
  at bigint not null,
  by_member text not null,
  was integer not null check (was >= 0),
  became integer not null check (became >= 0),
  primary key (group_id, expense_id, member_id, at),
  foreign key (group_id, expense_id) references public.expenses(group_id, id) on delete cascade
);

create table if not exists public.settlements (
  group_id text not null references public.groups(id) on delete cascade,
  id text not null,
  from_member text not null,
  to_member text not null,
  amount integer not null check (amount > 0 and amount <= 1000000000),
  status text not null check (status in ('claimed', 'confirmed', 'rejected')),
  at bigint not null,
  confirmed_at bigint,
  rejected_at bigint,
  undone_at bigint,
  note text not null default '' check (char_length(note) <= 240),
  age_days integer,
  within7 boolean,
  check (from_member <> to_member),
  primary key (group_id, id),
  foreign key (group_id, from_member) references public.members(group_id, id) on delete restrict,
  foreign key (group_id, to_member) references public.members(group_id, id) on delete restrict
);

create index if not exists settlements_group_status_idx on public.settlements (group_id, status);

create table if not exists public.reminders (
  group_id text not null references public.groups(id) on delete cascade,
  id text not null,
  to_member text not null,
  tone text not null check (tone in ('', 'friendly', 'casual', 'firm')),
  via text not null check (via in ('', 'copy', 'wa', 'in_app')),
  at bigint not null,
  primary key (group_id, id),
  foreign key (group_id, to_member) references public.members(group_id, id) on delete cascade
);

create table if not exists public.notices (
  group_id text not null references public.groups(id) on delete cascade,
  pos bigserial,
  at bigint not null,
  by_member text not null,
  what text not null,
  description text not null default '',
  was integer not null default 0,
  primary key (group_id, pos)
);

create table if not exists public.group_log (
  group_id text not null references public.groups(id) on delete cascade,
  pos bigserial,
  at bigint not null,
  by_member text not null,
  what text not null,
  member_id text not null,
  was text not null default '',
  became text not null default '',
  primary key (group_id, pos)
);

create table if not exists public.join_requests (
  id text primary key,
  group_id text not null references public.groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 80),
  note text not null default '' check (char_length(note) <= 200),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'blocked')),
  at bigint not null default (extract(epoch from now()) * 1000)::bigint,
  unique (group_id, user_id)
);

create table if not exists public.plus_answers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  choice text not null check (char_length(choice) between 1 and 60),
  at bigint not null default (extract(epoch from now()) * 1000)::bigint
);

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

create table if not exists public.error_reports (
  id bigserial primary key,
  user_id uuid references auth.users(id) on delete set null,
  context text not null check (char_length(context) <= 120),
  message text not null check (char_length(message) <= 500),
  at bigint not null default (extract(epoch from now()) * 1000)::bigint
);

-- ---------------------------------------------------------------------------
-- 2. Helper functions (SECURITY DEFINER, locked search_path)
-- ---------------------------------------------------------------------------

create or replace function public.gen_invite_code()
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea;
  out_code text := '';
  idx int;
begin
  loop
    bytes := gen_random_bytes(8);
    out_code := '';
    for i in 0..7 loop
      idx := (get_byte(bytes, i) % length(alphabet)) + 1;
      out_code := out_code || substr(alphabet, idx, 1);
    end loop;
    exit when not exists (select 1 from public.groups where code = out_code);
  end loop;
  return out_code;
end;
$$;

create or replace function public.is_group_member(p_group_id text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.members m
    where m.group_id = p_group_id
      and m.uid = auth.uid()
      and not m.inactive
      and not m.erased
  );
$$;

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
  if exists (select 1 from public.app_admins a where a.user_id = v_uid) then
    return true;
  end if;
  select lower(email), (email_confirmed_at is not null)
    into v_email, v_verified
  from auth.users
  where id = v_uid;
  if v_verified and exists (select 1 from public.admin_allowlist l where lower(l.email) = v_email) then
    return true;
  end if;
  return false;
end;
$$;

-- Promote allowlisted verified emails automatically on confirmed sign-in
create or replace function public.sync_admin_on_auth()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.email_confirmed_at is not null and exists (
    select 1 from public.admin_allowlist where lower(email) = lower(new.email)
  ) then
    insert into public.app_admins (user_id, email)
    values (new.id, lower(new.email))
    on conflict (user_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_admin_sync on auth.users;
create trigger on_auth_user_admin_sync
  after insert or update of email_confirmed_at on auth.users
  for each row execute function public.sync_admin_on_auth();

-- ---------------------------------------------------------------------------
-- 3. Row Level Security — DENY anonymous access, STRICT tenant isolation
-- ---------------------------------------------------------------------------

alter table public.app_admins enable row level security;
alter table public.admin_allowlist enable row level security;
alter table public.test_accounts enable row level security;
alter table public.private_docs enable row level security;
alter table public.groups enable row level security;
alter table public.members enable row level security;
alter table public.member_contacts enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_shares enable row level security;
alter table public.share_changes enable row level security;
alter table public.settlements enable row level security;
alter table public.reminders enable row level security;
alter table public.notices enable row level security;
alter table public.group_log enable row level security;
alter table public.join_requests enable row level security;
alter table public.plus_answers enable row level security;
alter table public.plus_waitlist enable row level security;
alter table public.plus_events enable row level security;
alter table public.error_reports enable row level security;

-- Lock down direct mutations on admin/allowlist tables
create policy app_admins_select_admin on public.app_admins
  for select to authenticated using (public.is_admin());

create policy test_accounts_select_admin on public.test_accounts
  for select to authenticated using (public.is_admin());

create policy private_docs_owner_all on public.private_docs
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy groups_select_member on public.groups
  for select to authenticated using (public.is_group_member(id));

create policy members_select_member on public.members
  for select to authenticated using (public.is_group_member(group_id));

create policy member_contacts_select_member on public.member_contacts
  for select to authenticated using (public.is_group_member(group_id));

create policy expenses_select_member on public.expenses
  for select to authenticated using (public.is_group_member(group_id));

create policy expense_shares_select_member on public.expense_shares
  for select to authenticated using (public.is_group_member(group_id));

create policy share_changes_select_member on public.share_changes
  for select to authenticated using (public.is_group_member(group_id));

create policy settlements_select_member on public.settlements
  for select to authenticated using (public.is_group_member(group_id));

create policy reminders_select_member on public.reminders
  for select to authenticated using (public.is_group_member(group_id));

create policy notices_select_member on public.notices
  for select to authenticated using (public.is_group_member(group_id));

create policy group_log_select_member on public.group_log
  for select to authenticated using (public.is_group_member(group_id));

create policy join_requests_select_owner_or_self on public.join_requests
  for select to authenticated
  using (
    user_id = auth.uid()
    or exists (select 1 from public.groups g where g.id = group_id and g.owner = auth.uid())
  );

create policy plus_answers_own on public.plus_answers
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

create policy plus_waitlist_select_own on public.plus_waitlist
  for select to authenticated
  using (user_id = auth.uid());

create policy error_reports_insert_auth on public.error_reports
  for insert to authenticated
  with check (user_id = auth.uid());

create policy error_reports_select_admin on public.error_reports
  for select to authenticated using (public.is_admin());

-- Note: Direct INSERT/UPDATE/DELETE on groups, members, expenses, settlements, reminders
-- are intentionally omitted so ALL writes pass through validated SECURITY DEFINER RPCs below.

-- ---------------------------------------------------------------------------
-- 4. RPCs for Groups, Invites, Expenses, Settlements & Account Erasure
-- ---------------------------------------------------------------------------

create or replace function public.find_group(p_code text)
returns table(group_id text, group_name text, member_count integer)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_now bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if length(v_code) <> 8 then
    return;
  end if;
  return query
  select g.id, g.name, (select count(*)::int from public.members m where m.group_id = g.id and not m.erased)
  from public.groups g
  where g.code = v_code
    and g.invite = true
    and not g.closed
    and (g.invite_until is null or g.invite_until > v_now);
end;
$$;

create or replace function public.request_join_group(p_code text, p_name text, p_note text default '')
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_now bigint := (extract(epoch from now()) * 1000)::bigint;
  v_gid text;
  v_existing text;
  v_req_id text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  select g.id into v_gid
  from public.groups g
  where g.code = v_code
    and g.invite = true
    and not g.closed
    and (g.invite_until is null or g.invite_until > v_now);
  if v_gid is null then
    raise exception 'Invite link is invalid or expired';
  end if;
  if exists (select 1 from public.members where group_id = v_gid and uid = v_uid and not inactive) then
    raise exception 'Already a member of this group';
  end if;
  select status into v_existing from public.join_requests where group_id = v_gid and user_id = v_uid;
  if v_existing = 'blocked' then
    raise exception 'Unable to join this group';
  end if;
  v_req_id := encode(gen_random_bytes(12), 'hex');
  insert into public.join_requests (id, group_id, user_id, name, note, status, at)
  values (v_req_id, v_gid, v_uid, left(trim(p_name), 80), left(trim(coalesce(p_note, '')), 200), 'pending', v_now)
  on conflict (group_id, user_id) do update
    set status = 'pending', name = excluded.name, note = excluded.note, at = v_now
    where public.join_requests.status <> 'blocked';
  return v_gid;
end;
$$;

create or replace function public.create_group(
  p_id text,
  p_name text,
  p_members jsonb default '[]'::jsonb
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_now bigint := (extract(epoch from now()) * 1000)::bigint;
  v_code text := public.gen_invite_code();
  v_m jsonb;
  v_pos int := 0;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if char_length(trim(coalesce(p_name, ''))) not between 1 and 80 then
    raise exception 'Invalid group name';
  end if;
  insert into public.groups (id, name, owner, code, invite, invite_until, created_at, updated_at)
  values (p_id, trim(p_name), v_uid, v_code, true, v_now + 2592000000, v_now, v_now);

  for v_m in select * from jsonb_array_elements(coalesce(p_members, '[]'::jsonb)) loop
    insert into public.members (group_id, id, name, uid, avatar, joined_at, inactive, pos)
    values (
      p_id,
      v_m->>'id',
      left(trim(coalesce(v_m->>'name', 'Friend')), 80),
      case when v_pos = 0 then v_uid else null end,
      v_m->'avatar',
      case when v_pos = 0 then v_now else null end,
      false,
      v_pos
    );
    insert into public.member_contacts (group_id, member_id, upi, phone, typed_by, updated_at)
    values (
      p_id,
      v_m->>'id',
      left(trim(coalesce(v_m->>'upi', '')), 80),
      left(trim(coalesce(v_m->>'phone', '')), 24),
      case when v_pos = 0 then v_m->>'id' else null end,
      v_now
    );
    v_pos := v_pos + 1;
  end loop;
  return v_code;
end;
$$;

create or replace function public.delete_group(p_group_id text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from public.groups where id = p_group_id and owner = auth.uid()) then
    raise exception 'Only the group owner can delete this group';
  end if;
  delete from public.groups where id = p_group_id;
end;
$$;

-- Admin-only analytics RPC excluding admin accounts and test/demo groups
create or replace function public.scoreboard_totals()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access required';
  end if;
  return jsonb_build_object(
    'users_onboarded', (
      select count(distinct m.uid)
      from public.members m
      join public.groups g on g.id = m.group_id
      where m.uid is not null
        and not g.is_test
        and m.uid not in (select user_id from public.app_admins)
        and m.uid not in (select user_id from public.test_accounts)
    ),
    'real_groups', (
      select count(*) from public.groups where not is_test
    ),
    'real_expenses', (
      select count(*)
      from public.expenses e
      join public.groups g on g.id = e.group_id
      where not g.is_test and not e.cancelled
    ),
    'confirmed_paid_paise', (
      select coalesce(sum(s.amount), 0)
      from public.settlements s
      join public.groups g on g.id = s.group_id
      where not g.is_test and s.status = 'confirmed'
    ),
    'within7_confirmed_paid_paise', (
      select coalesce(sum(s.amount), 0)
      from public.settlements s
      join public.groups g on g.id = s.group_id
      where not g.is_test and s.status = 'confirmed' and s.within7 = true
    ),
    'plus_answers', (
      select coalesce(jsonb_object_agg(choice, cnt), '{}'::jsonb)
      from (
        select pa.choice, count(*) as cnt
        from public.plus_answers pa
        where pa.user_id not in (select user_id from public.app_admins)
          and pa.user_id not in (select user_id from public.test_accounts)
        group by pa.choice
      ) t
    )
  );
end;
$$;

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
  delete from public.private_docs where user_id = v_uid;
  delete from public.plus_answers where user_id = v_uid;
  delete from public.plus_waitlist where user_id = v_uid;
  delete from public.plus_events where user_id = v_uid;
  delete from public.join_requests where user_id = v_uid;
  update public.member_contacts mc
     set upi = '', phone = '', typed_by = null
    from public.members m
   where mc.group_id = m.group_id and mc.member_id = m.id and m.uid = v_uid;
  update public.members
     set name = 'Former member', erased = true, inactive = true, uid = null
   where uid = v_uid;
end;
$$;

-- Apply validated group mutations emitted by client diffGroup()
create or replace function public.change_group(p_group text, p_ops jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_now bigint := (extract(epoch from now()) * 1000)::bigint;
  v_owner uuid;
  v_me text;
  v_op jsonb;
  v_type text;
  v_id text;
  v_target_uid uuid;
  v_target_inactive boolean;
  v_old_name text;
  v_old_upi text;
  v_old_phone text;
  v_new_name text;
  v_new_upi text;
  v_new_phone text;
  v_new_closed boolean;
  v_old_closed boolean;
  v_amount integer;
  v_paid_by text;
  v_mode text;
  v_date text;
  v_desc text;
  v_shares jsonb;
  v_weights jsonb;
  v_pcts jsonb;
  v_cancelled boolean;
  v_share_sum bigint;
  v_part_key text;
  v_part_val numeric;
  v_existing_exp record;
  v_old_shares jsonb;
  v_old_amt integer;
  v_new_amt integer;
  v_from text;
  v_to text;
  v_status text;
  v_note text;
  v_existing_st record;
  v_oldest_exp_at bigint;
  v_age_days integer;
  v_within7 boolean;
  v_tone text;
  v_via text;
  v_recent_rem_count integer;
  v_next_pos integer;
  v_has_refs boolean;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_group_member(p_group) then
    raise exception 'Not an active member of this group';
  end if;

  select owner, name, closed into v_owner, v_old_name, v_old_closed
    from public.groups
   where id = p_group
   for update;

  if v_owner is null then
    raise exception 'Group not found';
  end if;

  select id into v_me
    from public.members
   where group_id = p_group and uid = v_uid and not inactive and not erased
   limit 1;

  if v_me is null then
    raise exception 'Member record not found';
  end if;

  if jsonb_typeof(p_ops) <> 'array' then
    raise exception 'Invalid operations payload';
  end if;

  if jsonb_array_length(p_ops) > 200 then
    raise exception 'Too many operations in a single request';
  end if;

  for v_op in select * from jsonb_array_elements(p_ops) loop
    v_type := coalesce(v_op->>'op', '');

    if v_type = 'group' then
      if v_owner <> v_uid then
        raise exception 'Only the group owner can rename or close this group';
      end if;
      v_new_name := left(trim(coalesce(v_op->>'name', v_old_name)), 80);
      if char_length(v_new_name) not between 1 and 80 then
        raise exception 'Invalid group name';
      end if;
      v_new_closed := coalesce((v_op->>'closed')::boolean, v_old_closed);
      update public.groups
         set name = v_new_name, closed = v_new_closed, updated_at = v_now
       where id = p_group;
      if v_new_name <> v_old_name then
        insert into public.group_log (group_id, at, by_member, what, member_id, was, became)
        values (p_group, v_now, v_me, 'group_name', v_me, v_old_name, v_new_name);
        v_old_name := v_new_name;
      end if;
      if v_new_closed <> v_old_closed then
        insert into public.group_log (group_id, at, by_member, what, member_id, was, became)
        values (p_group, v_now, v_me, 'group_closed', v_me, v_old_closed::text, v_new_closed::text);
        v_old_closed := v_new_closed;
      end if;

    elsif v_type = 'member' then
      v_id := trim(coalesce(v_op->>'id', ''));
      if char_length(v_id) not between 1 and 80 then
        raise exception 'Invalid member id';
      end if;
      v_new_name := left(trim(coalesce(v_op->>'name', '')), 80);
      if char_length(v_new_name) not between 1 and 80 then
        raise exception 'Invalid member name';
      end if;

      select uid, name, inactive into v_target_uid, v_old_name, v_target_inactive
        from public.members
       where group_id = p_group and id = v_id;

      if found then
        if v_target_uid is not null and v_target_uid <> v_uid and v_owner <> v_uid then
          raise exception 'You cannot edit another member''s account details';
        end if;
        update public.members
           set name = v_new_name,
               avatar = case when v_op ? 'avatar' then v_op->'avatar' else avatar end,
               inactive = case when v_op ? 'inactive' then coalesce((v_op->>'inactive')::boolean, inactive) else inactive end
         where group_id = p_group and id = v_id;
        if v_old_name <> v_new_name then
          insert into public.group_log (group_id, at, by_member, what, member_id, was, became)
          values (p_group, v_now, v_me, 'name', v_id, v_old_name, v_new_name);
        end if;
      else
        select coalesce(max(pos), -1) + 1 into v_next_pos from public.members where group_id = p_group;
        if v_next_pos >= 50 then
          raise exception 'Maximum group size reached';
        end if;
        insert into public.members (group_id, id, name, uid, avatar, joined_at, inactive, erased, pos)
        values (p_group, v_id, v_new_name, null, v_op->'avatar', null, coalesce((v_op->>'inactive')::boolean, false), false, v_next_pos);
        insert into public.member_contacts (group_id, member_id, upi, phone, typed_by, updated_at)
        values (p_group, v_id, '', '', v_me, v_now)
        on conflict (group_id, member_id) do nothing;
      end if;

      select upi, phone into v_old_upi, v_old_phone
        from public.member_contacts
       where group_id = p_group and member_id = v_id;

      v_new_upi := coalesce(v_old_upi, '');
      v_new_phone := coalesce(v_old_phone, '');

      if v_op ? 'upi' then
        v_new_upi := left(trim(coalesce(v_op->>'upi', '')), 80);
        if v_new_upi <> '' and v_new_upi !~* '^[a-z0-9._-]{2,49}@[a-z][a-z0-9]{1,30}$' then
          raise exception 'Invalid UPI ID format';
        end if;
      end if;
      if v_op ? 'phone' then
        v_new_phone := left(trim(coalesce(v_op->>'phone', '')), 24);
      end if;

      insert into public.member_contacts (group_id, member_id, upi, phone, typed_by, updated_at)
      values (p_group, v_id, v_new_upi, v_new_phone, v_me, v_now)
      on conflict (group_id, member_id) do update
        set upi = excluded.upi,
            phone = excluded.phone,
            typed_by = v_me,
            updated_at = v_now;

      if v_op ? 'upi' and coalesce(v_old_upi, '') <> v_new_upi then
        insert into public.group_log (group_id, at, by_member, what, member_id, was, became)
        values (p_group, v_now, v_me, 'upi', v_id, coalesce(v_old_upi, ''), v_new_upi);
      end if;

    elsif v_type = 'member_del' then
      v_id := trim(coalesce(v_op->>'id', ''));
      if v_id = v_me then
        raise exception 'Use leave_group to leave this group';
      end if;
      select uid into v_target_uid from public.members where group_id = p_group and id = v_id;
      if not found then
        continue;
      end if;
      if v_target_uid = v_owner then
        raise exception 'Cannot remove the group owner';
      end if;
      if v_target_uid is not null and v_owner <> v_uid then
        raise exception 'Only the group owner can remove joined members';
      end if;
      select exists (
        select 1 from public.expenses e
         where e.group_id = p_group and (e.paid_by = v_id or exists (
           select 1 from public.expense_shares es where es.group_id = p_group and es.expense_id = e.id and es.member_id = v_id
         ))
      ) or exists (
        select 1 from public.settlements s
         where s.group_id = p_group and (s.from_member = v_id or s.to_member = v_id)
      ) into v_has_refs;
      if v_has_refs then
        raise exception 'This member has existing expenses or payments. Mark them inactive instead.';
      end if;
      delete from public.members where group_id = p_group and id = v_id;

    elsif v_type = 'expense' then
      v_id := trim(coalesce(v_op->>'id', ''));
      v_desc := left(trim(coalesce(v_op->>'desc', '')), 140);
      v_paid_by := trim(coalesce(v_op->>'paidBy', ''));
      v_mode := coalesce(v_op->>'mode', 'exact');
      v_date := coalesce(v_op->>'date', '');
      v_cancelled := coalesce((v_op->>'cancelled')::boolean, false);
      v_shares := coalesce(v_op->'shares', '{}'::jsonb);
      v_weights := case when jsonb_typeof(v_op->'weights') = 'object' then v_op->'weights' else '{}'::jsonb end;
      v_pcts := case when jsonb_typeof(v_op->'pcts') = 'object' then v_op->'pcts' else '{}'::jsonb end;

      if char_length(v_id) not between 1 and 80 then
        raise exception 'Invalid expense id';
      end if;
      if char_length(v_desc) not between 1 and 140 then
        raise exception 'Invalid expense description';
      end if;
      if v_mode not in ('equal', 'exact', 'percent', 'shares', 'items') then
        raise exception 'Invalid split mode';
      end if;
      if v_date !~ '^\d{4}-\d{2}-\d{2}$' then
        raise exception 'Invalid expense date';
      end if;
      if not exists (select 1 from public.members where group_id = p_group and id = v_paid_by) then
        raise exception 'Payer is not in this group';
      end if;

      v_amount := (v_op->>'amount')::integer;
      if v_amount is null or v_amount <= 0 or v_amount > 1000000000 then
        raise exception 'Invalid expense amount';
      end if;
      if jsonb_typeof(v_shares) <> 'object' then
        raise exception 'Invalid shares object';
      end if;

      v_share_sum := 0;
      for v_part_key, v_part_val in
        select key,
               case when jsonb_typeof(value) = 'number' then (value::text)::numeric else null end
          from jsonb_each(v_shares)
      loop
        if v_part_val is null or v_part_val <= 0 or v_part_val <> trunc(v_part_val) or v_part_val > 1000000000 then
          raise exception 'Each share must be a positive whole paise amount';
        end if;
        if not exists (select 1 from public.members where group_id = p_group and id = v_part_key) then
          raise exception 'Share participant is not in this group';
        end if;
        v_share_sum := v_share_sum + v_part_val::bigint;
      end loop;

      if v_share_sum <> v_amount::bigint then
        raise exception 'Shares must add up exactly to the expense total';
      end if;

      select * into v_existing_exp from public.expenses where group_id = p_group and id = v_id for update;
      if found then
        if (v_op ? 'ver') and coalesce(v_existing_exp.edited_at, 0) <> coalesce((v_op->>'ver')::bigint, 0) then
          raise exception 'Conflict: expense was updated by someone else';
        end if;

        select coalesce(jsonb_object_agg(member_id, amount), '{}'::jsonb) into v_old_shares
          from public.expense_shares
         where group_id = p_group and expense_id = v_id;

        update public.expenses
           set description = v_desc,
               amount = v_amount,
               paid_by = v_paid_by,
               mode = v_mode,
               expense_date = v_date,
               edited_at = v_now,
               edited_by = v_me,
               cancelled = v_cancelled,
               cancelled_at = case when v_cancelled and not v_existing_exp.cancelled then v_now else v_existing_exp.cancelled_at end,
               cancelled_by = case when v_cancelled and not v_existing_exp.cancelled then v_me else v_existing_exp.cancelled_by end,
               history = v_existing_exp.history || jsonb_build_array(
                 jsonb_build_object(
                   'at', v_now,
                   'by', v_me,
                   'wasDesc', v_existing_exp.description,
                   'wasAmount', v_existing_exp.amount
                 )
               )
         where group_id = p_group and id = v_id;

        for v_part_key in
          select key from jsonb_each(v_old_shares)
          union
          select key from jsonb_each(v_shares)
        loop
          v_old_amt := coalesce((v_old_shares->>v_part_key)::integer, 0);
          v_new_amt := coalesce((v_shares->>v_part_key)::integer, 0);
          if v_old_amt <> v_new_amt then
            insert into public.share_changes (group_id, expense_id, member_id, at, by_member, was, became)
            values (p_group, v_id, v_part_key, v_now, v_me, v_old_amt, v_new_amt)
            on conflict (group_id, expense_id, member_id, at) do nothing;
          end if;
        end loop;

        delete from public.expense_shares
         where group_id = p_group and expense_id = v_id
           and not (v_shares ? member_id);

        for v_part_key, v_part_val in select key, (value::text)::numeric from jsonb_each(v_shares) loop
          insert into public.expense_shares (group_id, expense_id, member_id, amount, weight, pct, disputed_at)
          values (
            p_group,
            v_id,
            v_part_key,
            v_part_val::integer,
            case when v_weights ? v_part_key then (v_weights->>v_part_key)::numeric else null end,
            case when v_pcts ? v_part_key then (v_pcts->>v_part_key)::numeric else null end,
            null
          )
          on conflict (group_id, expense_id, member_id) do update
            set amount = excluded.amount,
                weight = excluded.weight,
                pct = excluded.pct,
                disputed_at = case
                  when public.expense_shares.amount = excluded.amount then public.expense_shares.disputed_at
                  else null
                end;
        end loop;

        if v_cancelled and not v_existing_exp.cancelled then
          insert into public.notices (group_id, at, by_member, what, description, was)
          values (p_group, v_now, v_me, 'expense_cancelled', v_desc, v_existing_exp.amount);
        elsif v_existing_exp.amount <> v_amount or v_existing_exp.description <> v_desc then
          insert into public.notices (group_id, at, by_member, what, description, was)
          values (p_group, v_now, v_me, 'expense_edited', v_desc, v_existing_exp.amount);
        end if;
      else
        insert into public.expenses (
          group_id, id, description, amount, paid_by, added_by, mode, expense_date, at, cancelled, history
        ) values (
          p_group, v_id, v_desc, v_amount, v_paid_by, v_me, v_mode, v_date,
          least(greatest(coalesce((v_op->>'at')::bigint, v_now), v_now - 86400000), v_now + 60000),
          v_cancelled, '[]'::jsonb
        );
        for v_part_key, v_part_val in select key, (value::text)::numeric from jsonb_each(v_shares) loop
          insert into public.expense_shares (group_id, expense_id, member_id, amount, weight, pct)
          values (
            p_group,
            v_id,
            v_part_key,
            v_part_val::integer,
            case when v_weights ? v_part_key then (v_weights->>v_part_key)::numeric else null end,
            case when v_pcts ? v_part_key then (v_pcts->>v_part_key)::numeric else null end
          );
        end loop;
      end if;

    elsif v_type = 'expense_del' then
      v_id := trim(coalesce(v_op->>'id', ''));
      select * into v_existing_exp from public.expenses where group_id = p_group and id = v_id;
      if not found then
        continue;
      end if;
      if v_existing_exp.added_by <> v_me and v_owner <> v_uid then
        raise exception 'Only the person who added this expense or the group owner can delete it';
      end if;
      insert into public.notices (group_id, at, by_member, what, description, was)
      values (p_group, v_now, v_me, 'expense_deleted', v_existing_exp.description, v_existing_exp.amount);
      delete from public.expenses where group_id = p_group and id = v_id;

    elsif v_type = 'settlement' then
      v_id := trim(coalesce(v_op->>'id', ''));
      v_from := trim(coalesce(v_op->>'from', ''));
      v_to := trim(coalesce(v_op->>'to', ''));
      v_status := coalesce(v_op->>'status', '');
      v_note := left(trim(coalesce(v_op->>'note', '')), 240);
      v_amount := (v_op->>'amount')::integer;

      if char_length(v_id) not between 1 and 80 then
        raise exception 'Invalid settlement id';
      end if;
      if v_from = v_to then
        raise exception 'Cannot record a payment to yourself';
      end if;
      if v_amount is null or v_amount <= 0 or v_amount > 1000000000 then
        raise exception 'Invalid settlement amount';
      end if;
      if v_status not in ('claimed', 'confirmed', 'rejected') then
        raise exception 'Invalid settlement status';
      end if;
      if not exists (select 1 from public.members where group_id = p_group and id = v_from)
         or not exists (select 1 from public.members where group_id = p_group and id = v_to) then
        raise exception 'Settlement members must belong to this group';
      end if;

      select * into v_existing_st from public.settlements where group_id = p_group and id = v_id for update;
      if found then
        if v_existing_st.status = v_status then
          if v_me <> v_existing_st.from_member and v_me <> v_existing_st.to_member and v_owner <> v_uid then
            raise exception 'Only the payer or recipient can update this payment note';
          end if;
          update public.settlements set note = v_note where group_id = p_group and id = v_id;
        elsif v_existing_st.status = 'claimed' and v_status in ('confirmed', 'rejected') then
          if v_me <> v_existing_st.to_member then
            raise exception 'Only the recipient can confirm or reject this payment';
          end if;
          if v_status = 'confirmed' then
            select min(e.at) into v_oldest_exp_at
              from public.expenses e
              join public.expense_shares es on es.group_id = e.group_id and es.expense_id = e.id
             where e.group_id = p_group
               and not e.cancelled
               and e.paid_by = v_existing_st.to_member
               and es.member_id = v_existing_st.from_member;
            v_age_days := greatest(0, floor((v_now - coalesce(v_oldest_exp_at, v_existing_st.at)) / 86400000.0)::integer);
            v_within7 := (v_age_days <= 7);
            update public.settlements
               set status = 'confirmed', confirmed_at = v_now, age_days = v_age_days, within7 = v_within7, note = v_note
             where group_id = p_group and id = v_id;
          else
            update public.settlements
               set status = 'rejected', rejected_at = v_now, note = v_note
             where group_id = p_group and id = v_id;
          end if;
        elsif v_existing_st.status = 'confirmed' and v_status = 'claimed' then
          if v_me <> v_existing_st.to_member then
            raise exception 'Only the recipient can undo a confirmation';
          end if;
          if v_existing_st.confirmed_at is null or (v_now - v_existing_st.confirmed_at) > 3600000 then
            raise exception 'Confirmation can only be undone within 1 hour';
          end if;
          update public.settlements
             set status = 'claimed', confirmed_at = null, undone_at = v_now, age_days = null, within7 = null, note = v_note
           where group_id = p_group and id = v_id;
        else
          raise exception 'Unauthorized settlement status transition';
        end if;
      else
        if v_status = 'claimed' then
          if v_me <> v_from then
            raise exception 'Only the payer can mark a payment as paid';
          end if;
          insert into public.settlements (group_id, id, from_member, to_member, amount, status, at, note)
          values (p_group, v_id, v_from, v_to, v_amount, 'claimed', v_now, v_note);
        elsif v_status = 'confirmed' then
          if v_me <> v_to then
            raise exception 'Only the recipient can record money received';
          end if;
          select min(e.at) into v_oldest_exp_at
            from public.expenses e
            join public.expense_shares es on es.group_id = e.group_id and es.expense_id = e.id
           where e.group_id = p_group
             and not e.cancelled
             and e.paid_by = v_to
             and es.member_id = v_from;
          v_age_days := greatest(0, floor((v_now - coalesce(v_oldest_exp_at, v_now)) / 86400000.0)::integer);
          v_within7 := (v_age_days <= 7);
          insert into public.settlements (
            group_id, id, from_member, to_member, amount, status, at, confirmed_at, note, age_days, within7
          ) values (
            p_group, v_id, v_from, v_to, v_amount, 'confirmed', v_now, v_now, v_note, v_age_days, v_within7
          );
        else
          raise exception 'Cannot create a rejected settlement directly';
        end if;
      end if;

    elsif v_type = 'settlement_del' then
      v_id := trim(coalesce(v_op->>'id', ''));
      select * into v_existing_st from public.settlements where group_id = p_group and id = v_id;
      if not found then
        continue;
      end if;
      if v_existing_st.status <> 'claimed' then
        raise exception 'Only pending payment claims can be withdrawn';
      end if;
      if v_me <> v_existing_st.from_member and v_owner <> v_uid then
        raise exception 'Only the payer can withdraw this claim';
      end if;
      delete from public.settlements where group_id = p_group and id = v_id;

    elsif v_type = 'reminder' then
      v_id := trim(coalesce(v_op->>'id', ''));
      v_to := trim(coalesce(v_op->>'to', ''));
      v_tone := coalesce(v_op->>'tone', '');
      v_via := coalesce(v_op->>'via', '');
      if char_length(v_id) not between 1 and 80 then
        raise exception 'Invalid reminder id';
      end if;
      if v_tone not in ('', 'friendly', 'casual', 'firm') then
        raise exception 'Invalid reminder tone';
      end if;
      if v_via not in ('', 'copy', 'wa', 'in_app') then
        raise exception 'Invalid reminder channel';
      end if;
      if not exists (select 1 from public.members where group_id = p_group and id = v_to) then
        raise exception 'Reminder recipient is not in this group';
      end if;
      if not exists (select 1 from public.reminders where group_id = p_group and id = v_id) then
        select count(*) into v_recent_rem_count
          from public.reminders
         where group_id = p_group and to_member = v_to and at > (v_now - 86400000);
        if v_recent_rem_count >= 5 then
          raise exception 'Too many reminders sent to this person today';
        end if;
        insert into public.reminders (group_id, id, to_member, tone, via, at)
        values (p_group, v_id, v_to, v_tone, v_via, v_now);
      end if;

    else
      raise exception 'Unsupported group operation: %', left(v_type, 32);
    end if;
  end loop;

  update public.groups set updated_at = v_now where id = p_group;
end;
$$;

-- Owner accepts or declines a pending join request
create or replace function public.answer_request(
  p_req_id text,
  p_accept boolean,
  p_member_id text default null
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_now bigint := (extract(epoch from now()) * 1000)::bigint;
  v_req record;
  v_owner uuid;
  v_me text;
  v_out_member_id text;
  v_next_pos integer;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_req from public.join_requests where id = p_req_id for update;
  if not found then
    raise exception 'Join request not found';
  end if;

  select owner into v_owner from public.groups where id = v_req.group_id for update;
  if v_owner <> v_uid then
    raise exception 'Only the group owner can review join requests';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'This join request has already been handled';
  end if;

  select id into v_me
    from public.members
   where group_id = v_req.group_id and uid = v_uid and not inactive and not erased
   limit 1;

  if not coalesce(p_accept, false) then
    update public.join_requests set status = 'declined' where id = p_req_id;
    update public.groups set updated_at = v_now where id = v_req.group_id;
    return null;
  end if;

  -- Check if user is already linked to a member in this group
  select id into v_out_member_id
    from public.members
   where group_id = v_req.group_id and uid = v_req.user_id
   limit 1;

  if v_out_member_id is not null then
    update public.members set inactive = false, erased = false where group_id = v_req.group_id and id = v_out_member_id;
  elsif p_member_id is not null and trim(p_member_id) <> '' then
    select id into v_out_member_id
      from public.members
     where group_id = v_req.group_id and id = trim(p_member_id) and uid is null and not erased
     for update;
    if v_out_member_id is null then
      raise exception 'Selected member placeholder is not available to link';
    end if;
    update public.members
       set uid = v_req.user_id,
           joined_at = v_now,
           inactive = false
     where group_id = v_req.group_id and id = v_out_member_id;
  else
    select coalesce(max(pos), -1) + 1 into v_next_pos from public.members where group_id = v_req.group_id;
    if v_next_pos >= 50 then
      raise exception 'Maximum group size reached';
    end if;
    v_out_member_id := 'm_' || encode(gen_random_bytes(6), 'hex');
    insert into public.members (group_id, id, name, uid, joined_at, inactive, erased, pos)
    values (v_req.group_id, v_out_member_id, left(trim(v_req.name), 80), v_req.user_id, v_now, false, false, v_next_pos);
    insert into public.member_contacts (group_id, member_id, upi, phone, typed_by, updated_at)
    values (v_req.group_id, v_out_member_id, '', '', v_out_member_id, v_now)
    on conflict (group_id, member_id) do nothing;
  end if;

  update public.join_requests set status = 'accepted' where id = p_req_id;
  insert into public.group_log (group_id, at, by_member, what, member_id, was, became)
  values (v_req.group_id, v_now, coalesce(v_me, v_out_member_id), 'joined', v_out_member_id, '', left(trim(v_req.name), 80));
  update public.groups set updated_at = v_now where id = v_req.group_id;
  return v_out_member_id;
end;
$$;

-- Owner blocks a join request so the user cannot re-request via invite code
create or replace function public.block_request(p_req_id text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_now bigint := (extract(epoch from now()) * 1000)::bigint;
  v_req record;
  v_owner uuid;
  v_me text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_req from public.join_requests where id = p_req_id for update;
  if not found then
    raise exception 'Join request not found';
  end if;

  select owner into v_owner from public.groups where id = v_req.group_id for update;
  if v_owner <> v_uid then
    raise exception 'Only the group owner can block join requests';
  end if;

  select id into v_me
    from public.members
   where group_id = v_req.group_id and uid = v_uid and not inactive and not erased
   limit 1;

  update public.join_requests set status = 'blocked' where id = p_req_id;
  insert into public.group_log (group_id, at, by_member, what, member_id, was, became)
  values (v_req.group_id, v_now, coalesce(v_me, ''), 'blocked_request', v_req.id, v_req.status, 'blocked');
  update public.groups set updated_at = v_now where id = v_req.group_id;
end;
$$;

-- Owner pauses, enables, rotates, or sets expiry for a group's invite code
create or replace function public.new_invite(
  p_group_id text,
  p_enable boolean default true,
  p_rotate boolean default true,
  p_days integer default 30
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_now bigint := (extract(epoch from now()) * 1000)::bigint;
  v_group record;
  v_days integer := least(greatest(coalesce(p_days, 30), 1), 365);
  v_code text;
  v_until bigint;
  v_enable boolean := coalesce(p_enable, true);
  v_rotate boolean := coalesce(p_rotate, true);
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select id, owner, code, invite_until into v_group
    from public.groups
   where id = p_group_id
   for update;

  if not found then
    raise exception 'Group not found';
  end if;

  if v_group.owner <> v_uid then
    raise exception 'Only the group owner can manage invite links';
  end if;

  if v_rotate or v_group.code is null then
    v_code := public.gen_invite_code();
  else
    v_code := v_group.code;
  end if;

  if v_enable then
    v_until := v_now + (v_days::bigint * 86400000::bigint);
  else
    v_until := v_group.invite_until;
  end if;

  update public.groups
     set code = v_code,
         invite = v_enable,
         invite_until = v_until,
         updated_at = v_now
   where id = p_group_id;

  return jsonb_build_object(
    'code', v_code,
    'invite', v_enable,
    'inviteUntil', v_until
  );
end;
$$;

-- Active non-owner member leaves a group and immediately loses read/write access
create or replace function public.leave_group(p_group_id text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_now bigint := (extract(epoch from now()) * 1000)::bigint;
  v_owner uuid;
  v_me text;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select owner into v_owner from public.groups where id = p_group_id for update;
  if v_owner is null then
    raise exception 'Group not found';
  end if;

  if v_owner = v_uid then
    raise exception 'The group owner must delete the group instead of leaving';
  end if;

  select id into v_me
    from public.members
   where group_id = p_group_id and uid = v_uid and not inactive and not erased
   for update;

  if v_me is null then
    raise exception 'You are not an active member of this group';
  end if;

  if exists (
    select 1 from public.settlements
     where group_id = p_group_id
       and status = 'claimed'
       and (from_member = v_me or to_member = v_me)
  ) then
    raise exception 'Resolve pending payment confirmations before leaving this group';
  end if;

  update public.members
     set inactive = true, uid = null
   where group_id = p_group_id and id = v_me;

  insert into public.group_log (group_id, at, by_member, what, member_id, was, became)
  values (p_group_id, v_now, v_me, 'left', v_me, 'active', 'inactive');

  update public.groups set updated_at = v_now where id = p_group_id;
end;
$$;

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
set search_path = public, pg_temp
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
  where e.user_id not in (select user_id from public.app_admins)
    and e.user_id not in (select user_id from public.test_accounts);

  select
    count(*),
    count(*) filter (where w.selected_plan = 'monthly'),
    count(*) filter (where w.selected_plan = 'yearly')
  into v_wl_total, v_wl_monthly, v_wl_yearly
  from public.plus_waitlist w
  where w.user_id not in (select user_id from public.app_admins)
    and w.user_id not in (select user_id from public.test_accounts);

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

-- Revoke public/anon execution on all custom RPCs
revoke all on function public.gen_invite_code() from public, anon;
revoke all on function public.is_group_member(text) from public, anon;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.find_group(text) from public, anon;
revoke all on function public.request_join_group(text, text, text) from public, anon;
revoke all on function public.create_group(text, text, jsonb) from public, anon;
revoke all on function public.delete_group(text) from public, anon;
revoke all on function public.change_group(text, jsonb) from public, anon;
revoke all on function public.answer_request(text, boolean, text) from public, anon;
revoke all on function public.block_request(text) from public, anon;
revoke all on function public.new_invite(text, boolean, boolean, integer) from public, anon;
revoke all on function public.leave_group(text) from public, anon;
revoke all on function public.scoreboard_totals() from public, anon;
revoke all on function public.erase_me() from public, anon;
revoke all on function public.join_plus_waitlist(text) from public, anon;
revoke all on function public.record_plus_event(text) from public, anon;
revoke all on function public.plus_waitlist_analytics() from public, anon;

grant execute on function public.is_group_member(text) to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.find_group(text) to authenticated;
grant execute on function public.request_join_group(text, text, text) to authenticated;
grant execute on function public.create_group(text, text, jsonb) to authenticated;
grant execute on function public.delete_group(text) to authenticated;
grant execute on function public.change_group(text, jsonb) to authenticated;
grant execute on function public.answer_request(text, boolean, text) to authenticated;
grant execute on function public.block_request(text) to authenticated;
grant execute on function public.new_invite(text, boolean, boolean, integer) to authenticated;
grant execute on function public.leave_group(text) to authenticated;
grant execute on function public.scoreboard_totals() to authenticated;
grant execute on function public.erase_me() to authenticated;
grant execute on function public.join_plus_waitlist(text) to authenticated;
grant execute on function public.record_plus_event(text) to authenticated;
grant execute on function public.plus_waitlist_analytics() to authenticated;
