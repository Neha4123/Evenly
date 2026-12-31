-- Evenly: expense categories, group pictures and the numbers for the pilot.
-- Run once in the Supabase SQL Editor, after live_updates.sql and before deploying the matching app version.
-- It keeps every record and is safe to repeat.
--
--   * Categories and pictures live in their own tables, away from the money records: changing one can never
--     change an amount, a balance or the money log. Only members of the group can see them.
--   * set_group_labels() is the only way to write them. Whoever may edit an expense chooses its
--     category; the group's creator chooses the picture.
--   * usage_counts holds how often a person did something per day (opened the app, asked the assistant). It never holds
--     what they wrote, and nobody can read it, not even their own rows. The admin page only gets totals.
begin;

create table if not exists public.expense_labels (
  group_id text not null,
  expense_id text not null,
  category text not null check (category in ('food', 'groceries', 'travel', 'stay', 'rent', 'bills', 'shopping', 'fun', 'health', 'gifts', 'other')),
  primary key (group_id, expense_id),
  foreign key (group_id, expense_id) references public.expenses(group_id, id) on delete cascade
);
create table if not exists public.group_pictures (
  group_id text primary key references public.groups(id) on delete cascade,
  k integer not null check (k between 0 and 999)
);
create table if not exists public.usage_counts (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null default current_date,
  kind text not null check (kind in ('app_open', 'invite_shared', 'ai_answer', 'ai_failed', 'note_shown', 'note_opened', 'save_failed', 'app_error')),
  n integer not null default 1,
  primary key (user_id, day, kind)
);

alter table public.expense_labels enable row level security;
alter table public.group_pictures enable row level security;
alter table public.usage_counts enable row level security;
revoke all on public.expense_labels, public.group_pictures, public.usage_counts from public, anon, authenticated;
grant select on public.expense_labels, public.group_pictures to authenticated;

-- The members table has its own access rules, so these follow them.
drop policy if exists expense_labels_select_member on public.expense_labels;
create policy expense_labels_select_member on public.expense_labels for select to authenticated using (
  exists (select 1 from public.groups g where g.id = expense_labels.group_id));
drop policy if exists group_pictures_select_member on public.group_pictures;
create policy group_pictures_select_member on public.group_pictures for select to authenticated using (
  exists (select 1 from public.groups g where g.id = group_pictures.group_id));

create or replace function public.set_group_labels(p_group text, p_categories jsonb default '{}'::jsonb, p_picture integer default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid; v_closed boolean; v_me text;
begin
  select g.owner, coalesce(g.closed, false) into v_owner, v_closed from public.groups g where g.id = p_group;
  if auth.uid() is null or not exists (
    select 1 from public.members m where m.group_id = p_group and m.uid = auth.uid() and not coalesce(m.inactive, false)) then
    raise exception 'You are not a member of this group.';
  end if;
  if v_closed then raise exception 'This group is closed.'; end if;
  if jsonb_typeof(coalesce(p_categories, '{}'::jsonb)) <> 'object' or (select count(*) from jsonb_object_keys(coalesce(p_categories, '{}'::jsonb))) > 200 then
    raise exception 'Too many changes at once.';
  end if;
  select m.id into v_me from public.members m where m.group_id = p_group and m.uid = auth.uid();
  if v_owner is distinct from auth.uid() and exists (
    select 1 from jsonb_object_keys(coalesce(p_categories, '{}'::jsonb)) c(id)
      join public.expenses e on e.group_id = p_group and e.id = c.id
     where e.paid_by is distinct from v_me and e.added_by is distinct from v_me) then
    raise exception 'Only the person who added or paid this expense can change it.';
  end if;
  insert into public.expense_labels as l (group_id, expense_id, category)
  select p_group, e.id, c.value from jsonb_each_text(coalesce(p_categories, '{}'::jsonb)) c
    join public.expenses e on e.group_id = p_group and e.id = c.key
   order by e.id
  on conflict (group_id, expense_id) do update set category = excluded.category where l.category <> excluded.category;
  if p_picture is not null then
    if v_owner is distinct from auth.uid() then raise exception 'Only the group''s creator can change its picture.'; end if;
    insert into public.group_pictures (group_id, k) values (p_group, p_picture) on conflict (group_id) do update set k = excluded.k;
  end if;
  perform public.evenly_pulse(array(select m.uid from public.members m where m.group_id = p_group and m.uid is not null));
end $$;
revoke all on function public.set_group_labels(text, jsonb, integer) from public, anon;
grant execute on function public.set_group_labels(text, jsonb, integer) to authenticated;

-- Counts one thing for the person who is signed in, at most 500 of each a day.
create or replace function public.count_usage(p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  insert into public.usage_counts as u (user_id, kind) values (auth.uid(), p_kind)
  on conflict (user_id, day, kind) do update set n = u.n + 1 where u.n < 500;
end $$;
revoke all on function public.count_usage(text) from public, anon;
grant execute on function public.count_usage(text) to authenticated;

-- Totals only: no names, emails, groups or descriptions.
create or replace function public.admin_pilot_numbers() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_week bigint := (extract(epoch from now()) * 1000)::bigint - 7 * 86400000::bigint;
begin
  if not public.is_admin() then raise exception 'Only an administrator can see this.'; end if;
  return jsonb_build_object(
    'users', (select count(*) from auth.users),
    'new_users', (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'active_users', (select count(distinct user_id) from public.usage_counts where kind = 'app_open' and day > current_date - 7),
    -- Activated: has an expense in a group they share with at least one other person who has an account.
    'activated_users', (select count(distinct m.uid) from public.members m
        where m.uid is not null and exists (select 1 from public.expenses e where e.group_id = m.group_id)
          and exists (select 1 from public.members o where o.group_id = m.group_id and o.uid is not null and o.uid <> m.uid)),
    'groups', (select count(*) from public.groups),
    'invites_shared', (select coalesce(sum(n), 0) from public.usage_counts where kind = 'invite_shared'),
    'join_requests', (select count(*) from public.join_requests),
    'join_accepted', (select count(*) from public.join_requests where status = 'accepted'),
    'expenses', (select count(*) from public.expenses where not cancelled),
    'expense_value', (select coalesce(sum(amount), 0) from public.expenses where not cancelled),
    'settlements_pending', (select count(*) from public.settlements where status = 'claimed'),
    'settlements_done', (select count(*) from public.settlements where status = 'confirmed'),
    'settlement_days', (select round(avg(age_days)::numeric, 1) from public.settlements where status = 'confirmed'),
    'settled_within7', (select count(*) from public.settlements where status = 'confirmed' and within7),
    'reminders', (select count(*) from public.reminders),
    'reminders_week', (select count(*) from public.reminders where at > v_week),
    'usage', (select coalesce(jsonb_object_agg(kind, n), '{}'::jsonb) from (select kind, sum(n) as n from public.usage_counts group by kind) u),
    'categories', (select coalesce(jsonb_object_agg(category, n), '{}'::jsonb) from (select category, count(*) as n from public.expense_labels group by category) c)
  );
end $$;
revoke all on function public.admin_pilot_numbers() from public, anon;
grant execute on function public.admin_pilot_numbers() to authenticated;

commit;
notify pgrst, 'reload schema';
