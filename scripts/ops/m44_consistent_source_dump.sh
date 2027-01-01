#!/usr/bin/env bash
# M44 · export a PostgreSQL custom dump and an Auth/Vault/Storage census from
# ONE MVCC snapshot, including the Storage metadata and platform catalog. The source connection is READ ONLY. All output stays in
# the ephemeral protected runner and is encrypted before artifact upload.
set -euo pipefail
umask 077
if [[ $# -lt 1 || $# -gt 2 || -z "${1:-}" || "$1" != /* || ! -d "$1" ||
      -z "${IBERFIT_PROD_DATABASE_URL:-}" ]]; then
  echo 'IBERFIT_M44_SNAPSHOT_ARGUMENTS_OR_CREDENTIAL_MISSING' >&2
  exit 41
fi
work="$1"
# The existing protected backup uses its established host route. The only
# alternate route is a verified same-namespace synthetic runner, with an
# exact loopback fixture URI (never a hosted connection or caller network).
source_network=host
if [[ $# == 2 ]]; then
  [[ "$2" == --synthetic ]] || { echo 'IBERFIT_M44_SNAPSHOT_MODE_INVALID' >&2; exit 41; }
  source scripts/ops/m44_synthetic_recovery_service.sh
  m44_fixture_connect
  expected_uri="postgresql://supabase_admin:$PGPASSWORD@127.0.0.1:5432/iberfit_m44_snapshot_synthetic_source?sslmode=disable"
  [[ "$IBERFIT_PROD_DATABASE_URL" == "$expected_uri" ]] ||
    { echo 'IBERFIT_M44_SYNTHETIC_SOURCE_URI_INVALID' >&2; exit 41; }
  # Coprocess output must remain machine-only; the masking command was emitted
  # before opening the private PostgreSQL connection.
  source_network="container:$M44_SYNTHETIC_CONTAINER"
fi
sql="$PWD/scripts/ops/m44_auth_vault_census.sql"
vault_sql="$PWD/scripts/ops/m44_vault_ciphertext_commitment.sql"
rows_sql="$PWD/scripts/ops/m44_auth_storage_row_commitment.sql"
storage_sql="$PWD/scripts/ops/m44_storage_metadata_snapshot.sql"
catalog_sql="$PWD/scripts/ops/m44_platform_recovery_catalog.sql"
acl_sql="$PWD/scripts/ops/m44_access_acl_supplement_v1.sql"
if [[ ! -f "$storage_sql" || ! -f "$catalog_sql" || ! -f "$acl_sql" ||
      -e "$work/access-acl-source.json" || -L "$work/access-acl-source.json" ||
      -e "$work/storage-inventory.json" || -e "$work/platform-catalog-source.json" ||
      -L "$work/storage-inventory.json" || -L "$work/platform-catalog-source.json" ||
      ! -f "$sql" || ! -f "$vault_sql" || ! -f "$rows_sql" ||
      -e "$work/auth-storage-rows-source.json" ||
      -e "$work/vault-ciphertext-source.json" || -e "$work/source-snapshot.ready" || -e "$work/database.pgcustom" ||
      -e "$work/auth-vault-source.json" || -e "$work/source-snapshot.id" ]]; then
  echo 'IBERFIT_M44_SNAPSHOT_SOURCE_NOT_CLEAN' >&2
  exit 42
fi
# Keep this session alive until pg_dump has successfully imported its exact
# exported MVCC snapshot. Never use two independent READ COMMITTED censuses.
coproc M44_SOURCE {
  docker run --rm --network "$source_network" --user "$(id -u):$(id -g)" -i -e IBERFIT_PROD_DATABASE_URL \
    -v "$work:/work" -v "$sql:/m44-census.sql:ro" -v "$vault_sql:/m44-vault.sql:ro" \
    -v "$rows_sql:/m44-rows.sql:ro" \
    -v "$storage_sql:/m44-storage.sql:ro" -v "$catalog_sql:/m44-catalog.sql:ro" \
    -v "$acl_sql:/m44-acl.sql:ro" \
    postgres:17-alpine sh -c \
    'umask 077; exec psql -X -q -A -t -v ON_ERROR_STOP=1 --dbname="$IBERFIT_PROD_DATABASE_URL"'
} 2>"$work/m44-source-private-errors"
snapshot_pid=$M44_SOURCE_PID
cleanup(){
  kill "$snapshot_pid" 2>/dev/null || true
  wait "$snapshot_pid" 2>/dev/null || true
  rm -f "$work/source-snapshot.id" "$work/source-snapshot.ready" "$work/m44-source-private-errors" \
    "$work/m44-dump-private-errors"
}
trap cleanup EXIT
printf '%s\n' \
  'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;' \
  '\o /work/source-snapshot.id' \
  'SELECT pg_export_snapshot();' \
  '\o /work/auth-vault-source.json' \
  '\i /m44-census.sql' \
  '\o /work/vault-ciphertext-source.json' \
  '\i /m44-vault.sql' \
  '\o /work/auth-storage-rows-source.json' \
  '\i /m44-rows.sql' \
  '\o /work/storage-inventory.json' \
  '\i /m44-storage.sql' \
  '\o /work/platform-catalog-source.json' \
  '\i /m44-catalog.sql' \
  '\o /work/access-acl-source.json' \
  '\i /m44-acl.sql' \
  '\o /work/source-snapshot.ready' \
  "SELECT 'ready';" \
  '\o' >&"${M44_SOURCE[1]}"
# psql \o closes/flushes files when switching output destinations. Never
# print the snapshot identifier, counts, DB URI, credentials, or SQL errors.
ready=false
for ((i=0;i<600;i++)); do
  if [[ -s "$work/source-snapshot.id" && -s "$work/auth-vault-source.json" &&
        -s "$work/vault-ciphertext-source.json" && -s "$work/auth-storage-rows-source.json" && -s "$work/storage-inventory.json" &&
        -s "$work/platform-catalog-source.json" && -s "$work/access-acl-source.json" && -s "$work/source-snapshot.ready" ]]; then
    ready=true
    break
  fi
  if ! kill -0 "$snapshot_pid" 2>/dev/null; then break; fi
  sleep 0.2
done
if [[ "$ready" != true ]]; then
  echo 'IBERFIT_M44_MVCC_SNAPSHOT_EXPORT_FAILED' >&2
  exit 43
fi
snapshot="$(tr -d '\r\n' < "$work/source-snapshot.id")"
if [[ ! "$snapshot" =~ ^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{8}-[0-9]+$ ]]; then
  echo 'IBERFIT_M44_EXPORTED_SNAPSHOT_ID_INVALID' >&2
  exit 44
fi
if ! node --input-type=module - "$work/auth-vault-source.json" >/dev/null 2>&1 <<'NODE'
import fs from 'node:fs';
import {validateAuthVaultCensus} from './scripts/ops/m44_auth_vault_cardinality_contract.mjs';
const data=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
validateAuthVaultCensus(data);
NODE
then
  echo 'IBERFIT_M44_SOURCE_AUTH_VAULT_CENSUS_INVALID' >&2
  exit 45
fi
# The commitment is completed inside this same exported snapshot.
if ! node scripts/ops/m44_vault_ciphertext_commitment.mjs validate "$work/vault-ciphertext-source.json" >/dev/null 2>&1; then
  echo 'IBERFIT_M44_SOURCE_VAULT_CIPHERTEXT_INVALID' >&2
  exit 50
fi
# Both independent per-table counts and digests must match the same census.
if ! node scripts/ops/m44_auth_storage_row_commitment.mjs validate "$work/auth-storage-rows-source.json" "$work/auth-vault-source.json" >/dev/null 2>&1; then
  echo 'IBERFIT_M44_SOURCE_AUTH_STORAGE_ROWS_INVALID' >&2
  exit 51
fi
# Validate both new snapshot components before creating any usable dump.
if ! node --input-type=module - "$work" >/dev/null 2>&1 <<'NODE'
import fs from 'node:fs';
import path from 'node:path';
import {validatePlatformCatalog,validateAccessCatalog} from './scripts/ops/m44_platform_recovery_compare.mjs';
import {validateStorageMetadataSnapshot} from './scripts/ops/m44_storage_metadata_parity.mjs';
const root=process.argv[2];
validatePlatformCatalog(JSON.parse(fs.readFileSync(path.join(root,'platform-catalog-source.json'),'utf8')));
validateAccessCatalog(JSON.parse(fs.readFileSync(path.join(root,'access-acl-source.json'),'utf8')));
validateStorageMetadataSnapshot(JSON.parse(fs.readFileSync(path.join(root,'storage-inventory.json'),'utf8')));
NODE
then
  echo 'IBERFIT_M44_SOURCE_CATALOG_OR_STORAGE_INVALID' >&2
  exit 52
fi
# The pg_dump session imports the SAME exported snapshot as the census.
# Any failure aborts backup; never silently retry without the source lock.
if ! docker run --rm --network "$source_network" -e IBERFIT_PROD_DATABASE_URL \
    -v "$work:/work" postgres:17-alpine sh -c \
    'pg_dump -Fc --snapshot="$1" --dbname="$IBERFIT_PROD_DATABASE_URL" \
      -f /work/database.pgcustom 2>/work/m44-dump-private-errors' \
    sh "$snapshot" >/dev/null 2>&1; then
  echo 'IBERFIT_M44_MATCHING_SNAPSHOT_DUMP_FAILED' >&2
  exit 46
fi
if [[ ! -s "$work/database.pgcustom" ]]; then
  echo 'IBERFIT_M44_DUMP_EMPTY' >&2
  exit 47
fi
# Close the exported snapshot AFTER pg_dump succeeds. On any error the trap
# also terminates the source connection; never leave an idle transaction.
if ! printf '%s\n' 'ROLLBACK;' '\q' >&"${M44_SOURCE[1]}"; then
  echo 'IBERFIT_M44_SOURCE_SNAPSHOT_RELEASE_FAILED' >&2
  exit 48
fi
if ! wait "$snapshot_pid"; then
  echo 'IBERFIT_M44_SOURCE_SESSION_FAILED' >&2
  exit 49
fi
echo 'IBERFIT_M44_SAME_MVCC_SOURCE_CENSUS_AND_PGCUSTOM_READY'
