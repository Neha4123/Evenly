-- Test only: about 230,000 invented expenses. Run on the throwaway stack, never on a real project.
-- Group "perf-big-group" has 20,000 expenses and 5 people; 2,000 other groups have about 100 each.
\set ON_ERROR_STOP 1
begin;
set local session_replication_role = replica; -- skip triggers while filling; the health check afterwards proves the data is right
insert into auth.users (id, email, aud, role, email_confirmed_at, created_at, updated_at)
  select ('00000000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, 'perf' || i || '@example.com', 'authenticated', 'authenticated', now(), now(), now() from generate_series(1, 2005) i on conflict do nothing;
create temp table g as select 0 as n, 'perf-big-group' as id, 20000 as many union all select i, 'perf-group-' || i, 100 from generate_series(1, 2000) i;
insert into public.groups (id, name, code, owner, created_at, updated_at)
  select id, 'Perf ' || n, translate(upper(lpad(to_hex(n + 1048576), 8, 'f')), '01', 'XY'), ('00000000-0000-4000-8000-' || lpad((n + 1)::text, 12, '0'))::uuid, 1, 1 from g;
insert into public.members (group_id, id, name, uid, joined_at)
  select g.id, 'p' || k, 'Person ' || k, ('00000000-0000-4000-8000-' || lpad((n + k)::text, 12, '0'))::uuid, 1 from g, generate_series(1, 5) k;
insert into public.member_contacts (group_id, member_id) select group_id, id from public.members where group_id like 'perf-%';
insert into public.expenses (group_id, id, description, amount, paid_by, added_by, mode, expense_date, at)
  select g.id, 'e' || i, 'Expense ' || i, 5000, 'p' || (i % 5 + 1), 'p' || (i % 5 + 1), 'equal', '2026-06-01', 1700000000000 + i * 1000 from g, generate_series(1, many) i;
insert into public.expense_shares (group_id, expense_id, member_id, amount)
  select e.group_id, e.id, 'p' || k, 1000 from public.expenses e, generate_series(1, 5) k where e.group_id like 'perf-%';
insert into public.settlements (group_id, id, from_member, to_member, amount, status, at, confirmed_at)
  select g.id, 's' || i, 'p' || (i % 5 + 1), 'p' || ((i + 1) % 5 + 1), 10, 'confirmed', 1700000000000 + i, 1700000000000 + i from g, generate_series(1, many / 10) i;
commit;
analyze;
