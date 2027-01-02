#!/usr/bin/env bash
# Real GoTrue HTTP exercise against a fresh synthetic DB, no recovered or hosted data.
set -euo pipefail
umask 077
fail(){ printf 'M44_SYNTHETIC_AUTH_HTTP_%s\n' "$1" >&2; exit 79; }
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_OS:-}" == Linux &&
   "${GITHUB_REPOSITORY:-}" == iberfit/iberfit-m26-app &&
   "${GITHUB_EVENT_NAME:-}" == pull_request &&
   "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ && "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]+$ &&
   -d "${RUNNER_TEMP:-}" ]] || fail CONTEXT
for key in IBERFIT_PROD_DATABASE_URL IBERFIT_PROD_STORAGE_SERVICE_KEY IBERFIT_PROD_STORAGE_URL IBERFIT_BACKUP_PASSPHRASE SUPABASE_ACCESS_TOKEN SUPABASE_SERVICE_ROLE_KEY SUPABASE_DB_URL DATABASE_URL; do
 [[ -z "${!key:-}" ]] || fail LIVE_CREDENTIALS
done
scratch="$(mktemp -d "$RUNNER_TEMP/m44-synthetic-auth.XXXXXXXX")"
suffix="$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
net=iberfit-m44-auth-test-$suffix
ids=()
netid=''
cleanup(){
 local status=$? cleanup_failed=false idx
 trap - EXIT
 for ((idx=${#ids[@]}-1;idx>=0;idx--)); do
  docker rm -f "${ids[idx]}" >/dev/null 2>&1 || cleanup_failed=true
 done
 if [[ -n "$netid" ]]; then docker network rm "$netid" >/dev/null 2>&1 || cleanup_failed=true; fi
 rm -rf "$scratch" || cleanup_failed=true
 if [[ "$cleanup_failed" == true ]]; then fail CLEANUP; fi
 exit "$status"
}
trap cleanup EXIT
# The daemon returns immutable IDs; only resources created here are removed.
netid="$(docker network create --internal --label "iberfit.m44.auth-run=$suffix" "$net")" || fail NETWORK_CREATE
[[ "$netid" =~ ^[a-f0-9]{64}$ && "$(docker network inspect --format '{{.Internal}}' "$netid")" == true ]] || fail NETWORK_ISOLATION
[[ "$(docker network inspect --format '{{index .Labels "iberfit.m44.auth-run"}}' "$netid")" == "$suffix" ]] || fail NETWORK_IDENTITY
start(){
 local id
 id="$(docker run -d --network "$netid" --label "iberfit.m44.auth-run=$suffix" "$@" 2>"$scratch/docker-private.log")" || fail CONTAINER_START
 [[ "$id" =~ ^[a-f0-9]{64}$ ]] || fail CONTAINER_ID
 ids+=("$id")
 [[ "$(docker inspect --format '{{index .Config.Labels "iberfit.m44.auth-run"}}' "$id")" == "$suffix" &&
    -z "$(docker port "$id")" &&
    "$(docker inspect --format '{{len .NetworkSettings.Networks}}' "$id")" == 1 ]] || fail CONTAINER_ISOLATION
}
# Dedicated PostgreSQL 17 instance. Never attaches to the existing M44 fixture.
POSTGRES_PASSWORD="$(openssl rand -hex 32)"
export POSTGRES_PASSWORD
echo "::add-mask::$POSTGRES_PASSWORD"
start --network-alias m44db -e POSTGRES_PASSWORD -e POSTGRES_USER=m44_fixture_admin  -e POSTGRES_DB=m44_auth_fixture postgres:17-alpine
db="${ids[0]}"
ready=false
for attempt in $(seq 1 40); do
 if docker exec "$db" pg_isready -h 127.0.0.1 -U m44_fixture_admin -d m44_auth_fixture >/dev/null 2>&1; then ready=true; break; fi
 sleep 1
done
[[ "$ready" == true ]] || fail DATABASE_READY
docker exec -i "$db" psql -X -v ON_ERROR_STOP=1 -U m44_fixture_admin -d m44_auth_fixture  >"$scratch/db-init-private.log" 2>&1 <<'SQL' || fail DATABASE_INIT
CREATE SCHEMA auth;
CREATE SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
SQL
openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 1  -subj '/CN=iberfit-m44-smtp-isolated'  -addext 'subjectAltName=DNS:iberfit-m44-smtp-isolated'  -addext 'extendedKeyUsage=serverAuth'  -keyout "$scratch/smtp.key" -out "$scratch/smtp.pem" >"$scratch/tls-private.log" 2>&1 || fail TLS
chmod 600 "$scratch/smtp.key"
chmod 644 "$scratch/smtp.pem"
start --network-alias iberfit-m44-smtp-isolated --cap-drop ALL --user "$(id -u):$(id -g)"  --tmpfs /tmp:rw,noexec,nosuid,mode=1777,size=32m  -v "$scratch/smtp.key:/certs/smtp.key:ro" -v "$scratch/smtp.pem:/certs/smtp.pem:ro"  -e MP_DATABASE=/tmp/m44-mailpit.db -e MP_DISABLE_VERSION_CHECK=true  -e MP_SMTP_AUTH_ACCEPT_ANY=true -e MP_SMTP_REQUIRE_STARTTLS=true  -e MP_SMTP_TLS_CERT=/certs/smtp.pem -e MP_SMTP_TLS_KEY=/certs/smtp.key axllent/mailpit:v1.27.2
GOTRUE_JWT_KEYS="$(node --input-type=module -e '
import {generateKeyPairSync,randomUUID} from "node:crypto";
const {privateKey}=generateKeyPairSync("ec",{namedCurve:"prime256v1"});
process.stdout.write(JSON.stringify([{...privateKey.export({format:"jwk"}),kid:randomUUID(),alg:"ES256",key_ops:["sign","verify"],use:"sig"}]));
')"
GOTRUE_JWT_SECRET="$(openssl rand -hex 32)"
GOTRUE_SMTP_PASS="$(openssl rand -hex 32)"
GOTRUE_DB_DATABASE_URL="postgres://m44_fixture_admin:${POSTGRES_PASSWORD}@m44db:5432/m44_auth_fixture?sslmode=disable&options=-csearch_path%3Dauth"
export GOTRUE_JWT_KEYS GOTRUE_JWT_SECRET GOTRUE_SMTP_PASS GOTRUE_DB_DATABASE_URL
echo "::add-mask::$GOTRUE_JWT_KEYS"
echo "::add-mask::$GOTRUE_JWT_SECRET"
echo "::add-mask::$GOTRUE_SMTP_PASS"
echo "::add-mask::$GOTRUE_DB_DATABASE_URL"
start --network-alias m44-auth --cap-drop ALL --tmpfs /tmp:rw,nosuid,size=32m  -v "$scratch/smtp.pem:/certs/smtp.pem:ro" -e SSL_CERT_FILE=/certs/smtp.pem  -e GOTRUE_JWT_KEYS -e GOTRUE_JWT_SECRET -e GOTRUE_DB_DATABASE_URL -e GOTRUE_SMTP_PASS  -e GOTRUE_API_HOST=0.0.0.0 -e GOTRUE_API_PORT=9999 -e GOTRUE_DB_DRIVER=postgres -e DB_NAMESPACE=auth  -e GOTRUE_SITE_URL=http://m44-auth:9999 -e API_EXTERNAL_URL=http://m44-auth:9999  -e GOTRUE_JWT_ISSUER=http://m44-auth:9999 -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_EXP=3600  -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED=true  -e GOTRUE_DISABLE_SIGNUP=false -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=false  -e GOTRUE_MAILER_SECURE_EMAIL_CHANGE_ENABLED=true -e GOTRUE_SMTP_HOST=iberfit-m44-smtp-isolated  -e GOTRUE_SMTP_PORT=1025 -e GOTRUE_SMTP_USER=only-local -e GOTRUE_SMTP_ADMIN_EMAIL=m44-recovery-sink@gmail.com  -e GOTRUE_SMTP_SENDER_NAME=IBERFIT-DR-LOCAL supabase/gotrue:v2.198.0
unset POSTGRES_PASSWORD GOTRUE_JWT_KEYS GOTRUE_JWT_SECRET GOTRUE_SMTP_PASS GOTRUE_DB_DATABASE_URL
start --cap-drop ALL --read-only -v "$PWD/scripts/ops/m44_isolated_auth_roundtrip.mjs:/work/probe.mjs:ro"  node:22-alpine node /work/probe.mjs
probe="${ids[3]}"
status="$(timeout 150s docker wait "$probe")" || fail PROBE_TIMEOUT
docker logs "$probe" >"$scratch/probe-private.log" 2>&1 || fail PROBE_LOG
if [[ "$status" != 0 ]]; then
 code="$(grep -Eom1 '^M44_AUTH_PROBE_[A-Z0-9_]{3,100}$' "$scratch/probe-private.log" || true)"
 printf '%s\n' "${code:-M44_AUTH_PROBE_UNKNOWN_ERROR}" >&2
 fail PROBE_FAILED
fi
grep -qx 'M44_ISOLATED_GOTRUE_NEW_ES256_SIGNUP_SMTP_REFRESH_LOGOUT_PASS' "$scratch/probe-private.log" || fail PROBE_EVIDENCE
docker exec "$db" psql -X -qAt -v ON_ERROR_STOP=1 -U m44_fixture_admin -d m44_auth_fixture  -c 'SELECT ((SELECT count(*) FROM auth.users WHERE email_confirmed_at IS NOT NULL)=1 AND (SELECT count(*) FROM auth.sessions)=0)::int'  >"$scratch/db-proof-private.log" 2>&1 || fail DB_PROOF
grep -qx 1 "$scratch/db-proof-private.log" || fail DB_STATE
echo M44_SYNTHETIC_AUTH_HTTP_SIGNUP_SESSION_REVOCATION_VERIFIED_ONLY
