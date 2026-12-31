-- Evenly: marks every record made during the pilot as simulated.
-- Run once in the Supabase SQL Editor, after the other files. It keeps every record and is safe to repeat.
--
--   * expenses and settlements get a "simulated" column, so test records can be told apart later.
--   * The database sets it, not the app: nobody can save a record as real while testing is on,
--     and nobody can change the mark afterwards.
--   * Every record that exists when this file is run was made during testing, so it is marked too.
--   * When the pilot ends, replace evenly_test_mode() so that it returns false. New records are then real,
--     and the test records keep their mark.
begin;

do $$ begin
  if to_regprocedure('public.evenly_test_mode()') is null then
    create function public.evenly_test_mode() returns boolean language sql immutable set search_path = '' as 'select true';
  end if;
end $$;
revoke all on function public.evenly_test_mode() from public, anon, authenticated;

alter table public.expenses add column if not exists simulated boolean not null default true;
alter table public.settlements add column if not exists simulated boolean not null default true;

create or replace function public.evenly_mark_simulated() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then new.simulated := public.evenly_test_mode();
  else new.simulated := old.simulated; end if;
  return new;
end $$;
revoke all on function public.evenly_mark_simulated() from public, anon, authenticated;

drop trigger if exists evenly_mark_simulated on public.expenses;
create trigger evenly_mark_simulated before insert or update on public.expenses for each row execute function public.evenly_mark_simulated();
drop trigger if exists evenly_mark_simulated on public.settlements;
create trigger evenly_mark_simulated before insert or update on public.settlements for each row execute function public.evenly_mark_simulated();

commit;
