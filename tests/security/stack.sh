#!/bin/bash
# Local, throwaway stand-in for Supabase: Postgres + Supabase Auth + PostgREST + a fake mailbox.
# Never point this at a real project. All data is wiped on every start.
#
#   bash tests/security/stack.sh up fresh      schema.sql path (new project)
#   bash tests/security/stack.sh up existing   older setup + upgrade_existing.sql path
#   bash tests/security/stack.sh down
#
# Needs: Docker, Postgres 15+ server programs, Node 22, openssl.
# SQL_REF=<git ref> loads the supabase/*.sql files from that commit instead of the working tree.
# PG_IMAGE=postgres:17 uses that Docker image as the database server instead of the installed one.
# SKIP_INTEGRITY=1 leaves out supabase/database_integrity.sql, to show what it changes.
# SKIP_HARDENING=1 leaves out security_hardening.sql, bill_amount_rules.sql and database_integrity.sql, to show what it changes.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd); ROOT=$(cd "$HERE/../.." && pwd)
RUN=${STACK_DIR:-/tmp/evenly-stack}; PG=$RUN/pg; PORT_DB=5544
PGB=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)
SECRET=local-test-secret-local-test-secret-123
as() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$1"; else bash -c "$1"; fi; }
down() {
  docker rm -f evenly-test-auth evenly-test-rest evenly-test-pg >/dev/null 2>&1 || true
  if [ -f "$RUN/gateway.pid" ]; then kill "$(cat "$RUN/gateway.pid")" 2>/dev/null || true; rm -f "$RUN/gateway.pid"; fi
  if [ -f "$PG/PG_VERSION" ]; then as "$PGB/pg_ctl -D $PG -m immediate stop" >/dev/null 2>&1 || true; rm -rf "$PG"; fi
}
[ "${1:-}" = down ] && { down; exit 0; }
[ "${1:-}" = up ] || { sed -n 2,15p "$0"; exit 1; }
KIND=${2:-fresh}
down; mkdir -p "$RUN/mail" "$RUN/sql"; rm -f "$RUN"/mail/* "$RUN"/sql/*; chmod 777 "$RUN"
if [ -n "${PG_IMAGE:-}" ]; then
  docker run -d --name evenly-test-pg --network host -e POSTGRES_USER=boss -e POSTGRES_HOST_AUTH_METHOD=trust "$PG_IMAGE" -p $PORT_DB -c fsync=off -c listen_addresses=127.0.0.1 >/dev/null
  for _ in $(seq 80); do sleep .5; psql -q -h 127.0.0.1 -p $PORT_DB -U boss -d boss -c 'select 1' >/dev/null 2>&1 && break; done
else
  as "mkdir -p $PG && $PGB/initdb -D $PG -U boss -A trust >/dev/null && $PGB/pg_ctl -D $PG -w -l $RUN/pg.log -o '-p $PORT_DB -k /tmp -c fsync=off -c listen_addresses=127.0.0.1' start >/dev/null"
fi
sql() { PGOPTIONS="-c client_min_messages=warning" psql -q -h 127.0.0.1 -p $PORT_DB -v ON_ERROR_STOP=1 "$@"; }
sql -U boss -d postgres -f "$HERE/roles.sql"

AUTH_ENV=(-e GOTRUE_DB_DRIVER=postgres -e "DATABASE_URL=postgres://supabase_auth_admin@127.0.0.1:$PORT_DB/app?sslmode=disable"
  -e GOTRUE_DB_NAMESPACE=auth -e API_EXTERNAL_URL=https://localhost:8443/auth/v1 -e GOTRUE_API_HOST=127.0.0.1 -e PORT=9999
  -e GOTRUE_SITE_URL=http://localhost:3000 -e GOTRUE_JWT_SECRET=$SECRET -e GOTRUE_JWT_EXP=${JWT_EXP:-3600} -e GOTRUE_JWT_AUD=authenticated
  -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_JWT_ADMIN_ROLES=service_role -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true
  -e GOTRUE_MAILER_AUTOCONFIRM=false -e GOTRUE_MAILER_OTP_LENGTH=6 -e GOTRUE_MAILER_OTP_EXP=${OTP_EXP:-600} -e GOTRUE_PASSWORD_MIN_LENGTH=8
  -e GOTRUE_SMTP_HOST=127.0.0.1 -e GOTRUE_SMTP_PORT=2525 -e GOTRUE_SMTP_ADMIN_EMAIL=evenly@example.com -e GOTRUE_SMTP_MAX_FREQUENCY=${MAIL_GAP:-1s}
  -e GOTRUE_RATE_LIMIT_EMAIL_SENT=1000 -e GOTRUE_MAILER_TEMPLATES_CONFIRMATION=http://127.0.0.1:8090/confirm.html)
IMG_AUTH=supabase/gotrue:v2.200.0 IMG_REST=postgrest/postgrest:v12.2.8
docker run --rm --network host "${AUTH_ENV[@]}" $IMG_AUTH auth migrate >"$RUN/migrate.log" 2>&1 || { tail -5 "$RUN/migrate.log"; exit 1; }

load() {
  if [ -n "${SQL_REF:-}" ]; then (cd "$ROOT" && git show "$SQL_REF:$1") >"$RUN/sql/$(basename "$1")" || return 1
  else cp "$ROOT/$1" "$RUN/sql/$(basename "$1")"; fi
  echo "  $1"; sql -U postgres -d app -f "$RUN/sql/$(basename "$1")" >/dev/null
}
if [ "$KIND" = existing ]; then
  echo "  tests/security/original-setup.sql"; sql -U postgres -d app -f "$HERE/original-setup.sql" >/dev/null
  FILES="upgrade_existing onboarding_notifications legal_consent_migration enforce_single_admin"
else FILES="schema onboarding_notifications legal_consent_migration enforce_single_admin"; fi
[ -n "${SKIP_HARDENING:-}" ] || FILES="$FILES security_hardening bill_amount_rules"
[ -n "${SKIP_HARDENING:-}${SKIP_INTEGRITY:-}" ] || FILES="$FILES database_integrity"
FILES="$FILES testing_mode"
for f in $FILES; do load "supabase/$f.sql" || { echo "FAILED: supabase/$f.sql"; [ -n "${KEEP_GOING:-}" ] || exit 1; }; done

[ -f "$RUN/cert.pem" ] || openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj /CN=localhost -addext subjectAltName=DNS:localhost -keyout "$RUN/key.pem" -out "$RUN/cert.pem" 2>/dev/null
RUN=$RUN nohup node "$HERE/gateway.mjs" >"$RUN/gateway.log" 2>&1 & echo $! >"$RUN/gateway.pid"
docker run -d --name evenly-test-auth --network host "${AUTH_ENV[@]}" $IMG_AUTH >/dev/null
docker run -d --name evenly-test-rest --network host -e PGRST_DB_URI="postgres://authenticator@127.0.0.1:$PORT_DB/app" -e PGRST_DB_SCHEMAS=public \
  -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET=$SECRET -e PGRST_SERVER_PORT=3001 -e PGRST_DB_MAX_ROWS=1000 -e PGRST_DB_EXTRA_SEARCH_PATH=public,extensions $IMG_REST >/dev/null
for _ in $(seq 80); do
  if curl -sf --noproxy localhost,127.0.0.1 http://127.0.0.1:9999/health >/dev/null && curl -sf --noproxy localhost,127.0.0.1 http://127.0.0.1:3001/ >/dev/null; then echo "ready ($KIND)"; exit 0; fi
  sleep .25
done
echo "not ready, see $RUN and docker logs"; exit 1
