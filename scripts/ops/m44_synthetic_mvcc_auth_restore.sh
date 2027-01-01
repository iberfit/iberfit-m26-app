#!/usr/bin/env bash
# Integration test in the run-bound networkless PostgreSQL 17 cluster ONLY.
# No hosted Supabase connection, no customer data or real credentials.
set -euo pipefail
umask 077
source scripts/ops/m44_synthetic_recovery_service.sh
m44_fixture_connect
fixture_network="container:$M44_SYNTHETIC_CONTAINER"
source_db=iberfit_m44_snapshot_synthetic_source
restored_db=iberfit_m44_snapshot_synthetic_restored
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
docker run --rm --network "$fixture_network" -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER \
  postgres:17-alpine createdb "$source_db"
docker run --rm --network "$fixture_network" -i -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER \
  postgres:17-alpine psql -X -q -v ON_ERROR_STOP=1 -d "$source_db" <<'SQL'
CREATE SCHEMA auth;
CREATE SCHEMA vault;
CREATE SCHEMA storage;
CREATE SCHEMA supabase_migrations;
CREATE TABLE supabase_migrations.schema_migrations(version text PRIMARY KEY, name text);
INSERT INTO supabase_migrations.schema_migrations VALUES ('001','synthetic');
CREATE TABLE auth.users(id integer PRIMARY KEY, label text NOT NULL DEFAULT 'synthetic');
CREATE TABLE auth.identities(id integer PRIMARY KEY);
CREATE TABLE auth.sessions(id integer PRIMARY KEY);
CREATE TABLE auth.refresh_tokens(id integer PRIMARY KEY);
CREATE TABLE auth.mfa_factors(id integer PRIMARY KEY);
CREATE TABLE auth.webauthn_credentials(id integer PRIMARY KEY);
CREATE TABLE auth.oauth_clients(id integer PRIMARY KEY);
CREATE TABLE auth.sso_providers(id integer PRIMARY KEY);
CREATE TABLE auth.saml_providers(id integer PRIMARY KEY);
CREATE TABLE auth.custom_oauth_providers(id integer PRIMARY KEY);
CREATE TABLE vault.secrets(id integer PRIMARY KEY, secret text NOT NULL);
INSERT INTO vault.secrets VALUES (1,'synthetic-ciphertext-a'),(2,'synthetic-ciphertext-b');
CREATE TABLE storage.buckets(id integer PRIMARY KEY, label text NOT NULL DEFAULT 'private',
 name text NOT NULL DEFAULT 'fixture', public boolean NOT NULL DEFAULT false,
 file_size_limit bigint, allowed_mime_types text[]);
CREATE TABLE storage.objects(id uuid PRIMARY KEY, bucket_id text NOT NULL, name text NOT NULL,
 version text, updated_at timestamptz, metadata jsonb);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_read ON storage.objects FOR SELECT TO PUBLIC USING (false);
GRANT USAGE ON SCHEMA storage TO PUBLIC;
GRANT SELECT (name) ON storage.objects TO PUBLIC;
INSERT INTO auth.users(id) VALUES (1),(2);
INSERT INTO auth.identities VALUES (1),(2);
INSERT INTO auth.sessions VALUES (1);
INSERT INTO auth.refresh_tokens VALUES (1),(2),(3);
INSERT INTO storage.buckets(id) VALUES (1);
INSERT INTO storage.objects VALUES ('00000000-0000-4000-8000-000000000001','fixture','synthetic',NULL,'2026-01-01T00:00:00Z','{"size":0}');
SQL
# The helper itself uses only its supplied database URL and an allowlisted
# read-only SQL census. The source and destination are isolated local DBs.
export IBERFIT_PROD_DATABASE_URL="postgresql://supabase_admin:$PGPASSWORD@127.0.0.1:5432/$source_db?sslmode=disable"
bash scripts/ops/m44_consistent_source_dump.sh "$scratch" --synthetic
docker run --rm --network "$fixture_network" -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER \
  postgres:17-alpine createdb "$restored_db"
docker run --rm --network "$fixture_network" -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER \
  -v "$scratch:/work" postgres:17-alpine pg_restore --exit-on-error \
  -d "$restored_db" /work/database.pgcustom >/dev/null
docker run --rm --network "$fixture_network" --user "$(id -u):$(id -g)" -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER \
  -v "$scratch:/work" \
  -v "$PWD/scripts/ops/m44_auth_vault_census.sql:/m44-census.sql:ro" \
  postgres:17-alpine sh -c \
  'umask 077; psql -X -q -A -t -v ON_ERROR_STOP=1 -d "$1" -f /m44-census.sql \
    > /work/auth-vault-restored.json' sh "$restored_db"
node scripts/ops/m44_auth_vault_cardinality_contract.mjs \
  "$scratch/auth-vault-source.json" "$scratch/auth-vault-restored.json" >/dev/null
echo 'IBERFIT_M44_REAL_PG17_SYNTHETIC_SOURCE_SNAPSHOT_AND_AUTH_VAULT_PARITY_PASS'
# Same-cluster synthetic restore retains owner and ACL; compare the complete
# version-1 catalog and independently read the restored Storage metadata.
capture_catalog(){
 docker run --rm --network "$fixture_network" --user "$(id -u):$(id -g)" -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER \
  -v "$scratch:/work" -v "$PWD/scripts/ops/m44_platform_recovery_catalog.sql:/catalog.sql:ro" \
  postgres:17-alpine sh -c \
  'umask 077; psql -X -q -A -t -v ON_ERROR_STOP=1 -d "$1" -f /catalog.sql > /work/platform-catalog-restored.json' sh "$restored_db"
}
compare_catalog(){
 node scripts/ops/m44_platform_recovery_compare.mjs "$scratch/platform-catalog-source.json" "$scratch/platform-catalog-restored.json"
}
capture_catalog
compare_catalog
# Supplemental source commitments cover owner/schema/column/database
# metadata; the ordinary dump does not restore database ACLs. This fixture
# starts both databases with identical default database privileges.
capture_access(){
 docker run --rm --network "$fixture_network" --user "$(id -u):$(id -g)" -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER \
  -v "$scratch:/work" -v "$PWD/scripts/ops/m44_access_acl_supplement_v1.sql:/acl.sql:ro" \
  postgres:17-alpine sh -c \
  'umask 077; psql -X -q -A -t -v ON_ERROR_STOP=1 -d "$1" -f /acl.sql > /work/access-acl-restored.json' sh "$restored_db"
}
compare_access(){
 node scripts/ops/m44_platform_recovery_compare.mjs "$scratch/platform-catalog-source.json" "$scratch/platform-catalog-restored.json" \
  "$scratch/access-acl-source.json" "$scratch/access-acl-restored.json"
}
capture_access
compare_access
# Independent rollback-only changes detect each category without leaving
# normalized ACL arrays or other mutations in the downstream fixture.
for category in schema_acl column_acl database_acl; do
 case "$category" in
  schema_acl) mutation='GRANT CREATE ON SCHEMA storage TO PUBLIC';;
  column_acl) mutation='GRANT SELECT (version) ON storage.objects TO PUBLIC';;
  database_acl) mutation="REVOKE CONNECT ON DATABASE $restored_db FROM PUBLIC";;
 esac
 docker run --rm --network "$fixture_network" --user "$(id -u):$(id -g)" -i -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER \
  -v "$scratch:/work" -v "$PWD/scripts/ops/m44_access_acl_supplement_v1.sql:/acl.sql:ro" \
  postgres:17-alpine psql -X -q -A -t -v ON_ERROR_STOP=1 -d "$restored_db" <<SQL
BEGIN;
$mutation;
\o /work/access-acl-restored.json
\i /acl.sql
\o
ROLLBACK;
SQL
 if compare_access >"$scratch/access.out" 2>"$scratch/access.err"; then
  echo 'IBERFIT_M44_SYNTHETIC_ACCESS_ACL_DRIFT_NOT_REJECTED' >&2; exit 1
 fi
 grep -qx "M44_PLATFORM_CATALOG_ACCESS_MISMATCH:$category" "$scratch/access.err"
 capture_access
 compare_access
done
echo 'IBERFIT_M44_SAME_SNAPSHOT_SCHEMA_COLUMN_DATABASE_ACL_DRIFT_PASS'
docker run --rm --network "$fixture_network" --user "$(id -u):$(id -g)" -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER \
 -v "$scratch:/work" -v "$PWD/scripts/ops/m44_storage_metadata_snapshot.sql:/storage.sql:ro" \
 postgres:17-alpine sh -c \
 'umask 077; psql -X -q -A -t -v ON_ERROR_STOP=1 -d "$1" -f /storage.sql > /work/storage-inventory-restored.json' sh "$restored_db"
cmp -s "$scratch/storage-inventory.json" "$scratch/storage-inventory-restored.json"
# Mutation must alter the RLS fingerprint without changing a single data row.
docker run --rm --network "$fixture_network" -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER postgres:17-alpine \
 psql -X -q -v ON_ERROR_STOP=1 -d "$restored_db" -c 'ALTER POLICY fixture_read ON storage.objects USING (true)'
capture_catalog
if compare_catalog >"$scratch/catalog.out" 2>"$scratch/catalog.err"; then
 echo 'IBERFIT_M44_SYNTHETIC_POLICY_DRIFT_NOT_REJECTED' >&2; exit 1
fi
grep -qx 'M44_PLATFORM_CATALOG_MISMATCH:policies' "$scratch/catalog.err"
docker run --rm --network "$fixture_network" -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER postgres:17-alpine \
 psql -X -q -v ON_ERROR_STOP=1 -d "$restored_db" -c 'ALTER POLICY fixture_read ON storage.objects USING (false)'
capture_catalog
compare_catalog
# Separate privilege mutation; the relation ACL must now be the only drift.
docker run --rm --network "$fixture_network" -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER postgres:17-alpine \
 psql -X -q -v ON_ERROR_STOP=1 -d "$restored_db" -c 'GRANT SELECT ON storage.objects TO PUBLIC'
capture_catalog
if compare_catalog >"$scratch/catalog.out" 2>"$scratch/catalog.err"; then
 echo 'IBERFIT_M44_SYNTHETIC_ACL_DRIFT_NOT_REJECTED' >&2; exit 1
fi
grep -qx 'M44_PLATFORM_CATALOG_MISMATCH:relation_security' "$scratch/catalog.err"
echo 'IBERFIT_M44_SAME_SNAPSHOT_CATALOG_STORAGE_AND_POLICY_ACL_DRIFT_PASS'


# The same restored row count is not sufficient: exercise a real mutation
# against disposable PG17 only, then ensure the private comparison rejects it.
capture_vault(){
 docker run --rm --network "$fixture_network" --user "$(id -u):$(id -g)" -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER \
  -v "$scratch:/work" -v "$PWD/scripts/ops/m44_vault_ciphertext_commitment.sql:/vault.sql:ro" \
  postgres:17-alpine sh -c \
  'umask 077; psql -X -q -A -t -v ON_ERROR_STOP=1 -d "$1" -f /vault.sql > /work/vault-ciphertext-restored.json' sh "$restored_db"
}
capture_vault
node scripts/ops/m44_vault_ciphertext_commitment.mjs "$scratch/vault-ciphertext-source.json" "$scratch/vault-ciphertext-restored.json"
docker run --rm --network "$fixture_network" -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER postgres:17-alpine \
 psql -X -q -v ON_ERROR_STOP=1 -d "$restored_db" -c "UPDATE vault.secrets SET secret='synthetic-substitution' WHERE id=1"
capture_vault
if node scripts/ops/m44_vault_ciphertext_commitment.mjs "$scratch/vault-ciphertext-source.json" "$scratch/vault-ciphertext-restored.json" >"$scratch/substitution.out" 2>"$scratch/substitution.err"; then
 echo 'IBERFIT_M44_VAULT_SYNTHETIC_SUBSTITUTION_NOT_REJECTED' >&2
 exit 1
fi
grep -qx 'IBERFIT_M44_VAULT_CIPHERTEXT_MISMATCH' "$scratch/substitution.err"
echo 'IBERFIT_M44_VAULT_SAME_COUNT_SUBSTITUTION_REJECTED'

capture_rows(){
 docker run --rm --network "$fixture_network" --user "$(id -u):$(id -g)" -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER \
  -v "$scratch:/work" -v "$PWD/scripts/ops/m44_auth_storage_row_commitment.sql:/rows.sql:ro" \
  postgres:17-alpine sh -c \
  'umask 077; psql -X -q -A -t -v ON_ERROR_STOP=1 -d "$1" -f /rows.sql > /work/auth-storage-rows-restored.json' sh "$restored_db"
}
verify_rows(){
 node scripts/ops/m44_auth_storage_row_commitment.mjs \
  "$scratch/auth-storage-rows-source.json" "$scratch/auth-storage-rows-restored.json" \
  "$scratch/auth-vault-source.json" "$scratch/auth-vault-restored.json"
}
capture_rows
verify_rows
for relation in auth.users storage.buckets; do
 docker run --rm --network "$fixture_network" -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER postgres:17-alpine \
  psql -X -q -v ON_ERROR_STOP=1 -d "$restored_db" -c "UPDATE $relation SET label='synthetic-substitution' WHERE id=1"
 capture_rows
 if verify_rows >"$scratch/rows-substitution.out" 2>"$scratch/rows-substitution.err"; then
  echo 'IBERFIT_M44_AUTH_STORAGE_SYNTHETIC_SUBSTITUTION_NOT_REJECTED' >&2
  exit 1
 fi
 grep -qx 'IBERFIT_M44_AUTH_STORAGE_ROWS_MISMATCH' "$scratch/rows-substitution.err"
 # Restore prior state before testing the next relation independently.
 docker run --rm --network "$fixture_network" -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER postgres:17-alpine \
  psql -X -q -v ON_ERROR_STOP=1 -d "$restored_db" -c "UPDATE $relation SET label=DEFAULT WHERE id=1"
 capture_rows
 verify_rows
done
echo 'IBERFIT_M44_AUTH_STORAGE_SAME_COUNT_SUBSTITUTIONS_REJECTED' 
