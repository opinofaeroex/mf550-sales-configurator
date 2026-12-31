#!/usr/bin/env bash
# Database tests on a throw-away local Postgres: emulation of Supabase's auth parts + the migration + the tests.
#   supabase/tests/run.sh            (needs PostgreSQL 15+ binaries: initdb, pg_ctl, psql)
set -euo pipefail
cd "$(dirname "$0")/../.."
BIN=${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}
DIR=$(mktemp -d); PORT=$((55000 + RANDOM % 1000))
chown -R postgres "$DIR" 2>/dev/null || true
as_pg() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$*"; else bash -c "$*"; fi; }
as_pg "$BIN/initdb -D $DIR/data -A trust -U postgres >/dev/null"
as_pg "$BIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR' -l $DIR/log start >/dev/null"
trap 'as_pg "$BIN/pg_ctl -D $DIR/data stop -m fast >/dev/null"; rm -rf "$DIR"' EXIT
PGOPTIONS="-c client_min_messages=warning"; export PGOPTIONS
PSQL="$BIN/psql -h $DIR -p $PORT -U postgres -X -q -v ON_ERROR_STOP=1"
$PSQL -c "create database t" >/dev/null
$PSQL -d t -f supabase/tests/00_supabase_emulation.sql >/dev/null
$PSQL -d t -c "create extension pgcrypto with schema extensions" >/dev/null
$PSQL -d t -f supabase/migrations/20261217000000_sales_configurator.sql >/dev/null
for f in $(ls supabase/migrations/*.sql | sort | tail -n +2); do $PSQL -d t -f "$f" >/dev/null; done
$PSQL -d t -f supabase/tests/10_rls_and_functions.sql -At -F ' ' | tail -1 | { read p n; echo "database tests: $p/$n passed"; [ "$p" = "$n" ]; }
$PSQL -d t -At -c "select name from t.results order by n" | sed 's/^/  ✓ /'
