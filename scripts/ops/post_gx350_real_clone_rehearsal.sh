#!/usr/bin/env bash
# Reuse a verified M44 encrypted archive on the protected Canary runner.
# Never connects to hosted Supabase, never uploads a restored archive.
set -Eeuo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_OS:-}" == Linux && "${GITHUB_REF:-}" == refs/heads/canary/rc74-4 ]] || exit 65
[[ "${GITHUB_REPOSITORY:-}" == iberfit/iberfit-m26-app && "${IBERFIT_POST_GX350_REAL_CLONE:-}" == YES ]] || exit 65
for key in IBERFIT_PROD_DATABASE_URL SUPABASE_ACCESS_TOKEN IBERFIT_PROD_STORAGE_SERVICE_KEY IBERFIT_BACKUP_PASSPHRASE DATABASE_URL SUPABASE_DB_URL GITHUB_TOKEN GH_TOKEN DOCKER_HOST DOCKER_CONTEXT; do
 [[ -z "${!key:-}" ]] || exit 65
done
umask 077
work="$RUNNER_TEMP/iberfit-recovery"
[[ -d "$work/isolated" && ! -L "$work/isolated" && -f "$work/isolated/database.pgcustom" && -f "$work/isolated/global-roles.sql" ]] || exit 65
[[ ! -e "$work/real-proof.log" ]] || exit 65
credential="$(openssl rand -hex 32)"
[[ "$credential" =~ ^[a-f0-9]{64}$ ]] || exit 65
printf '::add-mask::%s\n' "$credential"
export PGPASSWORD=$credential POSTGRES_PASSWORD=$credential
unset credential
cid="$(docker run --detach --rm --name iberfit-m44-local-restore --publish 127.0.0.1:5432:5432 --env POSTGRES_USER=supabase_admin --env POSTGRES_DB=postgres --env POSTGRES_PASSWORD supabase/postgres:17.6.1.147)"
trap 'docker rm -f "$cid" >/dev/null 2>&1 || true; unset PGPASSWORD POSTGRES_PASSWORD' EXIT
unset POSTGRES_PASSWORD
export PGHOST=127.0.0.1 PGPORT=5432 PGUSER=supabase_admin PGDATABASE=iberfit_recovery_acl_test M44_SQL_DRILL_ENABLED=true
ready=false
for ((attempt=0;attempt<90;attempt++)); do
 if docker exec -e PGPASSWORD "$cid" psql -X -h 127.0.0.1 -U supabase_admin -d postgres -Atqc 'SELECT 1' >/dev/null 2>&1; then ready=true; break; fi
 sleep 2
done
[[ "$ready" == true ]] || exit 65
# Existing, audited owner/ACL restore; no new hosted connection.
bash scripts/ops/m44_isolated_backend_cutover_drill.sh "$work/isolated"
db(){ docker run --rm --interactive --network host -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER -e PGDATABASE postgres:17-alpine "$@"; }
fingerprint(){
 db pg_dump "$1" --format=plain 2>"$work/dump-error-private.log" | sed '/^\\restrict /d;/^\\unrestrict /d' | sha256sum | cut -d ' ' -f 1
}
schema_before="$(fingerprint --schema-only)"
data_before="$(fingerprint --data-only)"
[[ "$schema_before" =~ ^[a-f0-9]{64}$ && "$data_before" =~ ^[a-f0-9]{64}$ ]] || exit 65
node scripts/ops/post_gx350_real_clone_sql.mjs >"$work/real-proof.sql"
if ! db psql -X -q -v ON_ERROR_STOP=1 -v VERBOSITY=sqlstate <"$work/real-proof.sql" >"$work/real-proof.log" 2>&1; then
 # Only fixed markers and SQLSTATE codes; no source data or private errors.
 grep -E '^POST_GX350_REAL_(STEP_[0-9]{2}|CHECK_CLOSED_BOUNDARIES)$' "$work/real-proof.log" | tail -n 1 || true
 grep -E '^ERROR:  [0-9A-Z]{5}$' "$work/real-proof.log" | tail -n 1 || true
 echo POST_GX350_REAL_CLONE_NOT_CERTIFIED
 exit 65
fi
grep -Fxq POST_GX350_REAL_TRANSACTION_ROLLED_BACK "$work/real-proof.log"
[[ "$(grep -Ec '^POST_GX350_REAL_STEP_[0-9]{2}$' "$work/real-proof.log")" == 32 ]]
[[ "$(fingerprint --schema-only)" == "$schema_before" && "$(fingerprint --data-only)" == "$data_before" ]] || { echo POST_GX350_REAL_CLONE_ROLLBACK_DRIFT; exit 65; }
echo 'POST_GX350_REAL_CLONE_TRANSACTION_PROOF_ONLY:32:rollback=true:productionAuthorized=false'
