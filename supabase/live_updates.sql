-- Evenly: live updates between friends.
-- Run once in the Supabase SQL Editor, after testing_mode.sql. It keeps every record and is safe to repeat.
--
--   * user_pulse says only "something changed for you, look again". It holds no names, amounts or groups,
--     and each person can read only their own row. The app then loads the change under the normal access rules.
--   * The person who is reminded can see that reminder. Before, only the sender could.
--   * my_join_requests() tells people what happened to their own requests to join a group.
begin;

create table if not exists public.user_pulse (
  user_id uuid primary key references auth.users(id) on delete cascade,
  n bigint not null default 1,
  at timestamptz not null default now()
);
alter table public.user_pulse enable row level security;
revoke all on public.user_pulse from public, anon, authenticated;
grant select on public.user_pulse to authenticated;
drop policy if exists user_pulse_select_own on public.user_pulse;
create policy user_pulse_select_own on public.user_pulse for select to authenticated using (user_id = (select auth.uid()));

-- People are always marked in the same order, so two changes at once cannot lock each other out.
create or replace function public.evenly_pulse(p_users uuid[]) returns void
language sql security definer set search_path = '' as $$
  insert into public.user_pulse as p (user_id)
  select u.id from auth.users u where u.id = any(p_users) order by u.id
  on conflict (user_id) do update set n = p.n + 1, at = now()
$$;
revoke all on function public.evenly_pulse(uuid[]) from public, anon, authenticated;

create or replace function public.evenly_pulse_group() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_group text;
begin
  v_group := case when tg_op = 'DELETE' then old.id else new.id end;
  perform public.evenly_pulse(array(select m.uid from public.members m where m.group_id = v_group and m.uid is not null));
  if tg_op = 'DELETE' then return old; end if;
  return null;
end $$;
revoke all on function public.evenly_pulse_group() from public, anon, authenticated;
-- Every saved change to a group also moves its updated_at, so one trigger covers them all.
drop trigger if exists evenly_pulse_group on public.groups;
create trigger evenly_pulse_group after update on public.groups for each row execute function public.evenly_pulse_group();
drop trigger if exists evenly_pulse_group_gone on public.groups;
create trigger evenly_pulse_group_gone before delete on public.groups for each row execute function public.evenly_pulse_group();

create or replace function public.evenly_pulse_request() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.evenly_pulse(array[new.user_id, (select g.owner from public.groups g where g.id = new.group_id)]);
  return null;
end $$;
revoke all on function public.evenly_pulse_request() from public, anon, authenticated;
drop trigger if exists evenly_pulse_request on public.join_requests;
create trigger evenly_pulse_request after insert or update on public.join_requests for each row execute function public.evenly_pulse_request();

do $$ begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'user_pulse') then
    alter publication supabase_realtime add table public.user_pulse;
  end if;
end $$;

drop policy if exists reminders_select_receiver on public.reminders;
create policy reminders_select_receiver on public.reminders for select to authenticated using (
  exists (select 1 from public.members m where m.group_id = reminders.group_id and m.id = reminders.to_member and m.uid = (select auth.uid()))
);

-- "blocked" is shown as declined: whoever was blocked does not need to be told more than that.
create or replace function public.my_join_requests()
returns table (id text, group_name text, status text, at bigint)
language sql stable security definer set search_path = '' as $$
  select r.id::text, g.name::text, case when r.status = 'blocked' then 'declined' else r.status end::text, r.at::bigint
    from public.join_requests r join public.groups g on g.id = r.group_id
   where r.user_id = auth.uid() order by r.at desc limit 20
$$;
revoke all on function public.my_join_requests() from public, anon;
grant execute on function public.my_join_requests() to authenticated;

commit;
