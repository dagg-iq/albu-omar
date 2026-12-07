#!/usr/bin/env bash
# يختبر الـ migrations والصلاحيات على Postgres 16 محلي (بلا Supabase):
#   ١. قاعدة جديدة + محاكاة auth (auth_stub.sql)
#   ٢. كل الـ migrations (عدا التخزين) + seed مرتين — للتأكد أنها آمنة لإعادة التشغيل
#   ٣. اختبارات الصلاحيات والمال (rls_test.sql)
#   ٤. تطابق الخوارزميات مع packages/shared (sql-parity) + عقد استدعاءات SupabaseBackend (supabase-contract) — SKIP_PARITY=1 لتخطيهما
# الاتصال من متغيرات libpq المعتادة: PGHOST PGPORT PGUSER (الافتراضي postgres). القاعدة: albuomar_test (أو TEST_DB).
set -euo pipefail
cd "$(dirname "$0")/.."
DB=${TEST_DB:-albuomar_test}
export PGUSER=${PGUSER:-postgres}
export PGOPTIONS='-c client_min_messages=warning'
PSQL="psql -X -v ON_ERROR_STOP=1 -q"

node scripts/gen-seed.mjs --check

$PSQL -d postgres -c "drop database if exists $DB" -c "create database $DB"
$PSQL -d "$DB" -f tests/auth_stub.sql
for pass in 1 2; do
  for f in migrations/*.sql; do
    case "$f" in *_storage.sql) continue;; esac
    $PSQL -d "$DB" -f "$f" >/dev/null
  done
  $PSQL -d "$DB" -f seed.sql >/dev/null
done
echo "✓ migrations + seed (مرتان)"

$PSQL -d "$DB" -o /dev/null -f tests/rls_test.sql
echo "✓ rls_test.sql"

if [ "${SKIP_PARITY:-0}" != "1" ]; then
  (cd ../packages/shared && PG_PARITY=1 PGDATABASE="$DB" npx vitest run src/sql-parity.test.ts src/supabase-contract.test.ts)
  echo "✓ تطابق الخوارزميات + عقد SupabaseBackend مع القاعدة"
fi
echo "✓ كل الاختبارات نجحت"
