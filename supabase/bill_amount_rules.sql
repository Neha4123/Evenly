-- Evenly: one rule for bill amounts.
-- Run this once in the Supabase SQL Editor, AFTER all the other files, and before the matching app version goes live.
-- It keeps every record, is safe to repeat, and must be run again if schema.sql, upgrade_existing.sql
-- or any other file that replaces change_group() is run later.
--
--   * A bill must be more than ₹1, in whole paise. src/utils/bill.ts holds the same rule for the app and server.
--   * There is no business maximum. The only ceiling is 9007199254740991 paise, the largest whole number
--     the app can read back without losing a paisa.
--   * One person's part of a bill, and a payment, may still be ₹1 or less.
--   * Bills of ₹1 or less that were saved earlier stay, and can still be cancelled or corrected.
begin;

-- 1. Amounts are whole paise in bigint columns, with the exactness ceiling instead of the old ₹1 crore one.
do $$
declare t text; c record; v_triggers text[] := '{}'; v text;
begin
  -- Postgres will not change the type of a column a trigger names, so such triggers are set aside and put back as they were.
  if exists (select 1 from information_schema.columns where table_schema = 'public' and data_type = 'integer'
               and table_name in ('expenses', 'expense_shares', 'settlements') and column_name = 'amount') then
    for c in
      select g.tgname, g.tgrelid::regclass as tbl, pg_get_triggerdef(g.oid) as def from pg_trigger g
       where not g.tgisinternal and g.tgattr::text <> ''
         and g.tgrelid in ('public.expenses'::regclass, 'public.expense_shares'::regclass, 'public.settlements'::regclass)
    loop
      v_triggers := v_triggers || c.def;
      execute format('drop trigger %I on %s', c.tgname, c.tbl);
    end loop;
  end if;
  foreach t in array array['expenses', 'expense_shares', 'settlements'] loop
    for c in
      select k.conname from pg_constraint k
       where k.conrelid = format('public.%I', t)::regclass and k.contype = 'c'
         and k.conkey = array[(select a.attnum from pg_attribute a where a.attrelid = k.conrelid and a.attname = 'amount')]
    loop
      execute format('alter table public.%I drop constraint %I', t, c.conname);
    end loop;
    if (select a.atttypid from pg_attribute a where a.attrelid = format('public.%I', t)::regclass and a.attname = 'amount') <> 'bigint'::regtype then
      execute format('alter table public.%I alter column amount type bigint', t);
    end if;
    execute format('alter table public.%I add constraint %I check (amount > 0 and amount <= 9007199254740991)', t, t || '_amount_check');
  end loop;
  foreach v in array v_triggers loop execute v; end loop;
end $$;
alter table public.share_changes alter column was type bigint, alter column became type bigint;
alter table public.notices alter column was type bigint;

-- 2. Reads the amount of a bill sent by the app: a JSON number of whole paise that can be held exactly.
create or replace function public.evenly_bill_amount(p_value jsonb) returns bigint
language plpgsql immutable set search_path = '' as $$
declare v numeric;
begin
  if p_value is null or jsonb_typeof(p_value) = 'null' then raise exception 'Enter a bill amount.'; end if;
  if jsonb_typeof(p_value) <> 'number' then raise exception 'Enter a valid bill amount.'; end if;
  v := (p_value #>> '{}')::numeric;
  if v <= 0 then raise exception 'Enter a bill amount greater than ₹1.'; end if;
  if v <> trunc(v) or v > 9007199254740991 then raise exception 'Enter a valid bill amount.'; end if;
  return v::bigint;
end $$;
revoke all on function public.evenly_bill_amount(jsonb) from public, anon, authenticated;

-- 3. More than ₹1, for every new bill and every changed amount, whoever writes the row.
create or replace function public.evenly_bill_minimum() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.amount <= 100 and (tg_op = 'INSERT' or new.amount is distinct from old.amount) then
    raise exception 'Enter a bill amount greater than ₹1.';
  end if;
  return new;
end $$;
revoke all on function public.evenly_bill_minimum() from public, anon, authenticated;
drop trigger if exists evenly_bill_minimum on public.expenses;
create trigger evenly_bill_minimum before insert or update on public.expenses for each row execute function public.evenly_bill_minimum();

-- 4. change_group() differs between new and upgraded databases, so only its amount handling is changed in place.
--    If the function does not look as expected, this file stops and nothing in it is applied.
do $$
declare
  -- database_integrity.sql, when it is installed, keeps the real function under this other name.
  v_fn regprocedure := coalesce(to_regprocedure('app.change_group_inner(text, jsonb)'), 'public.change_group(text, jsonb)'::regprocedure);
  v_old text := pg_get_functiondef(v_fn);
  v_new text := v_old;
begin
  v_new := regexp_replace(v_new,
    'v_amount := \(v_op->>''amount''\)::(integer|bigint);\s+if v_amount is null or v_amount <= 0 or v_amount > 1000000000 then\s+raise exception ''Invalid expense amount'';\s+end if;',
    'v_amount := public.evenly_bill_amount(v_op->''amount'');');
  v_new := replace(v_new, '> 1000000000 ', '> 9007199254740991 ');
  v_new := regexp_replace(v_new, '\m(v_amount|v_old_amt|v_new_amt) integer;', '\1 bigint;', 'g');
  v_new := regexp_replace(v_new,
    '(\(v_op->>''amount''\)|\(v_old_shares->>v_part_key\)|\(v_shares->>v_part_key\)|v_part_val|v_old_amt|v_new_amt|v_existing_exp\.amount)::integer',
    '\1::bigint', 'g');
  if v_new !~ 'v_amount := public\.evenly_bill_amount\(' or v_new ~ '1000000000|Invalid expense amount'
     or v_new !~ '\mv_amount bigint;' or v_new !~ '\mv_old_amt bigint;' or v_new !~ '\mv_new_amt bigint;' then
    raise exception 'change_group() is not the version this file expects, so nothing was changed';
  end if;
  if v_new <> v_old then execute v_new; end if;
end $$;

commit;
notify pgrst, 'reload schema';
