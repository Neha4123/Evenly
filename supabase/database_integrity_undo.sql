-- Takes database_integrity.sql away again. Groups, expenses, payments and accounts are not touched,
-- and the money log (app.money_log) stays, because it is a record. This brings the old gaps back.
-- Afterwards run security_hardening.sql once more.
begin;
drop trigger if exists evenly_log_money on public.expenses;
drop trigger if exists evenly_log_money on public.settlements;
drop trigger if exists evenly_log_money on public.groups;
drop trigger if exists evenly_total on public.expenses;
drop trigger if exists evenly_total on public.expense_shares;
drop trigger if exists evenly_guard_payment on public.settlements;
drop trigger if exists evenly_tidy_cancelled on public.expenses;
drop trigger if exists evenly_guard_leaving on public.members;
drop trigger if exists evenly_pass_on on public.groups;
alter table public.settlements drop constraint if exists settlements_status_time_chk;
do $$ declare f record; begin
  for f in select * from (values ('change_group', 'text, jsonb'), ('create_group', 'text, text, jsonb'), ('erase_me', '')) as x(name, args) loop
    if to_regprocedure(format('app.%I(%s)', f.name || '_inner', f.args)) is null then continue; end if;
    execute format('drop function public.%I(%s)', f.name, f.args);
    execute format('alter function app.%I(%s) set schema public', f.name || '_inner', f.args);
    execute format('alter function public.%I(%s) rename to %I', f.name || '_inner', f.args, f.name);
    execute format('grant execute on function public.%I(%s) to authenticated', f.name, f.args);
  end loop;
end $$;
drop function if exists app.health_check();
commit;
notify pgrst, 'reload schema';
