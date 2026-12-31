#!/bin/bash
# Checks on a throwaway local Postgres that the assistant's one query (the person's groups) returns only their own groups.
# Uses supabase/schema.sql with a minimal stand-in for Supabase's auth. Needs Postgres 16 and, when run as root, the "postgres" user.
set -e
cd "$(dirname "$0")/../.."
BIN=${PGBIN:-/usr/lib/postgresql/16/bin}; D=$(mktemp -d); cp supabase/schema.sql "$D/schema.sql"
AS=""; if [ "$(id -u)" = 0 ]; then chown -R postgres "$D"; AS="runuser -u postgres --"; fi
trap '$AS $BIN/pg_ctl -D "$D/db" -m immediate stop >/dev/null 2>&1; rm -rf "$D"' EXIT
$AS $BIN/initdb -D "$D/db" -A trust >/dev/null
$AS $BIN/pg_ctl -D "$D/db" -o "-c listen_addresses='' -k $D" -l "$D/log" -w start >/dev/null
P="$AS psql -h $D -d postgres -v ON_ERROR_STOP=1 -qAt"
$P -c "create role anon; create role authenticated; create role service_role; create schema auth;
create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}', is_anonymous boolean default false);
create function auth.uid() returns uuid language sql stable as \$\$ select nullif(current_setting('request.uid', true),'')::uuid \$\$;
create function auth.role() returns text language sql stable as \$\$ select 'authenticated'::text \$\$;
create function auth.jwt() returns jsonb language sql stable as \$\$ select '{}'::jsonb \$\$;
grant usage on schema auth, public to anon, authenticated;"
$P -f "$D/schema.sql" >/dev/null 2>"$D/err" || { cat "$D/err"; exit 1; }
A=11111111-1111-4111-8111-111111111111; B=22222222-2222-4222-8222-222222222222
$P -c "grant select on all tables in schema public to authenticated;
insert into auth.users(id,email) values ('$A','a@x.co'),('$B','b@x.co');
insert into groups(id,name,owner) values ('ga','Asha group','$A'),('gb','Secret group','$B');
insert into members(group_id,id,name,uid) values ('ga','a','Asha','$A'),('gb','b','Bina','$B'),('gb','c','Chirag',null);
insert into expenses(group_id,id,description,amount,paid_by,added_by,mode,expense_date,at) values ('gb','e','Secret dinner',5000,'b','b','equal','2026-01-01',1);
insert into expense_shares(group_id,expense_id,member_id,amount) values ('gb','e','c',5000);
insert into settlements(group_id,id,from_member,to_member,amount,status,at) values ('gb','s','c','b',100,'claimed',1);"
Q="select (select string_agg(name,',') from groups)||'|'||(select count(*) from members where group_id='gb')||(select count(*) from expenses)||(select count(*) from expense_shares)||(select count(*) from settlements)"
GOT_A=$($P -c "set role authenticated; set request.uid='$A'; $Q"); GOT_B=$($P -c "set role authenticated; set request.uid='$B'; $Q")
echo "Asha sees: $GOT_A   Bina sees: $GOT_B"
[ "$GOT_A" = "Asha group|0000" ] && [ "$GOT_B" = "Secret group|2111" ] && echo "PASS  only a person's own groups are returned" || { echo "FAIL"; exit 1; }
