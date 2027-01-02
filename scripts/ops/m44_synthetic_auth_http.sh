#!/usr/bin/env bash
# Real GoTrue HTTP exercise against a fresh synthetic DB, no recovered or hosted data.
set -euo pipefail
umask 077
fail(){ printf 'M44_SYNTHETIC_AUTH_HTTP_%s\n' "$1" >&2; exit 79; }
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_OS:-}" == Linux &&
   "${GITHUB_REPOSITORY:-}" == iberfit/iberfit-m26-app &&
   "${GITHUB_EVENT_NAME:-}" == pull_request &&
   "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ && "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]+$ &&
  \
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
# Dedicated Supabase PG17 image with its native roles/schema bootstrap, as in
# the already-certified M44 PG17 fixture. Never attaches to that fixture.
POSTGRES_PASSWORD=$(openssl rand -hex 32)
[[ "$POSTGRES_PASSWORD" =~ ^[a-f0-9]{64}$ ]] || fail FIXTURE_CREDENTIAL
export POSTGRES_PASSWORD
echo "::add-mask::$POSTGRES_PASSWORD"
start --network-alias m44db -e POSTGRES_PASSWORD -e POSTGRES_USER=supabase_admin -e POSTGRES_DB=postgres supabase/postgres:17.6.1.147
db="${ids[0]}"
ready=false
for attempt in $(seq 1 40); do
 if docker exec "$db" pg_isready -h 127.0.0.1 -U supabase_admin -d postgres >/dev/null 2>&1; then ready=true; break; fi
 sleep 1
done
[[ "$ready" == true ]] || fail DATABASE_READY
docker exec -i "$db" psql -X -v ON_ERROR_STOP=1 -U supabase_admin -d postgres  >"$scratch/db-init-private.log" 2>&1 <<'SQL' || fail DATABASE_INIT
-- These fixed roles are only created if absent in this disposable instance.
SELECT format('CREATE ROLE %I NOLOGIN;', roles.role_name)
 FROM (VALUES ('postgres'),('anon'),('authenticated'),('authenticator'),
   ('service_role'),('supabase_auth_admin'),('supabase_storage_admin')) AS roles(role_name)
 WHERE NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles p WHERE p.rolname=roles.role_name)
\gexec
CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
SQL
docker exec "$db" psql -X -qAt -v ON_ERROR_STOP=1 -U supabase_admin -d postgres \
 -c "SELECT (current_database()='postgres' AND to_regnamespace('auth') IS NOT NULL AND EXISTS(SELECT 1 FROM pg_roles WHERE rolname='supabase_auth_admin'))::int" \
 >"$scratch/db-layout-private.log" 2>&1 || fail DATABASE_LAYOUT
grep -qx 1 "$scratch/db-layout-private.log" || fail DATABASE_LAYOUT
echo M44_SYNTHETIC_AUTH_HTTP_NATIVE_PG17_LAYOUT_VERIFIED
openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 1 \
 -subj '/CN=iberfit-m44-smtp-isolated' \
 -addext 'subjectAltName=DNS:iberfit-m44-smtp-isolated' \
 -addext 'extendedKeyUsage=serverAuth' \
 -keyout "$scratch/smtp.key" -out "$scratch/smtp.pem" >"$scratch/tls-private.log" 2>&1 || fail TLS
chmod 600 "$scratch/smtp.key"
chmod 644 "$scratch/smtp.pem"
start --network-alias iberfit-m44-smtp-isolated --cap-drop ALL --user "$(id -u):$(id -g)" \
 --tmpfs /tmp:rw,noexec,nosuid,mode=1777,size=32m \
 -v "$scratch/smtp.key:/certs/smtp.key:ro" -v "$scratch/smtp.pem:/certs/smtp.pem:ro" \
 -e MP_DATABASE=/tmp/m44-mailpit.db -e MP_DISABLE_VERSION_CHECK=true \
 -e MP_SMTP_AUTH_ACCEPT_ANY=true -e MP_SMTP_REQUIRE_STARTTLS=true \
 -e MP_SMTP_TLS_CERT=/certs/smtp.pem -e MP_SMTP_TLS_KEY=/certs/smtp.key axllent/mailpit:v1.27.2
GOTRUE_JWT_KEYS="$(node --input-type=module -e '
import {generateKeyPairSync,randomUUID} from "node:crypto";
const {privateKey}=generateKeyPairSync("ec",{namedCurve:"prime256v1"});
process.stdout.write(JSON.stringify([{...privateKey.export({format:"jwk"}),kid:randomUUID(),alg:"ES256",key_ops:["sign","verify"],use:"sig"}]));
')"
GOTRUE_JWT_SECRET="$(openssl rand -hex 32)"
GOTRUE_SMTP_PASS="$(openssl rand -hex 32)"
GOTRUE_DB_DATABASE_URL="postgres://supabase_admin:${POSTGRES_PASSWORD}@m44db:5432/postgres?sslmode=disable&options=-csearch_path%3Dauth"
export GOTRUE_JWT_KEYS GOTRUE_JWT_SECRET GOTRUE_SMTP_PASS GOTRUE_DB_DATABASE_URL
echo "::add-mask::$GOTRUE_JWT_KEYS"
echo "::add-mask::$GOTRUE_JWT_SECRET"
echo "::add-mask::$GOTRUE_SMTP_PASS"
echo "::add-mask::$GOTRUE_DB_DATABASE_URL"
start --network-alias m44-auth --cap-drop ALL --tmpfs /tmp:rw,nosuid,size=32m \
 -v "$scratch/smtp.pem:/certs/smtp.pem:ro" -e SSL_CERT_FILE=/certs/smtp.pem \
 -e GOTRUE_JWT_KEYS -e GOTRUE_JWT_SECRET -e GOTRUE_DB_DATABASE_URL -e GOTRUE_SMTP_PASS \
 -e GOTRUE_API_HOST=0.0.0.0 -e GOTRUE_API_PORT=9999 -e GOTRUE_DB_DRIVER=postgres -e DB_NAMESPACE=auth \
 -e GOTRUE_SITE_URL=http://m44-auth:9999 -e API_EXTERNAL_URL=http://m44-auth:9999 \
 -e GOTRUE_JWT_ISSUER=http://m44-auth:9999 -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_EXP=3600 \
 -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED=true \
 -e GOTRUE_DISABLE_SIGNUP=false -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=false \
 -e GOTRUE_MFA_TOTP_ENROLL_ENABLED=true -e GOTRUE_MFA_TOTP_VERIFY_ENABLED=true \
 -e GOTRUE_SMTP_MAX_FREQUENCY=1s -e GOTRUE_MAILER_URLPATHS_RECOVERY=/verify -e GOTRUE_MAILER_URLPATHS_CONFIRMATION=/verify -e GOTRUE_MAILER_SECURE_EMAIL_CHANGE_ENABLED=true -e GOTRUE_SMTP_HOST=iberfit-m44-smtp-isolated \
 -e GOTRUE_SMTP_PORT=1025 -e GOTRUE_SMTP_USER=only-local -e GOTRUE_SMTP_ADMIN_EMAIL=m44-recovery-sink@gmail.com \
 -e GOTRUE_SMTP_SENDER_NAME=IBERFIT-DR-LOCAL supabase/gotrue:v2.198.0
auth="${ids[2]}"
unset POSTGRES_PASSWORD GOTRUE_JWT_KEYS GOTRUE_JWT_SECRET GOTRUE_SMTP_PASS GOTRUE_DB_DATABASE_URL
start --cap-drop ALL --read-only -v "$PWD/scripts/ops/m44_isolated_auth_roundtrip.mjs:/work/probe.mjs:ro"  node:22-alpine node /work/probe.mjs --extended-synthetic
probe="${ids[3]}"
status="$(timeout 150s docker wait "$probe")" || fail PROBE_TIMEOUT
docker logs "$probe" >"$scratch/probe-private.log" 2>&1 || fail PROBE_LOG
if [[ "$status" != 0 ]]; then
 code="$(grep -Eom1 '^M44_AUTH_PROBE_[A-Z0-9_]{3,100}$' "$scratch/probe-private.log" || true)"
 printf '%s\n' "${code:-M44_AUTH_PROBE_UNKNOWN_ERROR}" >&2
 # Record only allowlisted failure categories, never raw container logs.
 docker logs "$auth" >"$scratch/auth-private.log" 2>&1 || true
 reason=UNCLASSIFIED
 if grep -Eiq 'SQLSTATE.?28P01|password authentication failed' "$scratch/auth-private.log"; then reason=DATABASE_AUTH
 elif grep -Eiq 'SQLSTATE.?42501|permission denied|insufficient privilege' "$scratch/auth-private.log"; then reason=DATABASE_PERMISSION
 elif grep -Eiq 'SQLSTATE.?(42P01|42703|42704|3F000)|role .* does not exist|relation .* does not exist|schema .* does not exist' "$scratch/auth-private.log"; then reason=DATABASE_LAYOUT
 elif grep -Eiq 'dial tcp|connection refused|network is unreachable|no such host|connection timed out' "$scratch/auth-private.log"; then reason=CONNECTIVITY
 elif grep -Eiq 'migration|migrate' "$scratch/auth-private.log"; then reason=MIGRATION
 elif grep -Eiq 'jwt|jwk|signing key' "$scratch/auth-private.log"; then reason=JWT_CONFIG
 elif grep -Eiq 'configuration|config.*invalid|missing required|failed to parse' "$scratch/auth-private.log"; then reason=CONFIG
 elif grep -Eiq 'starttls|x509|certificate|tls handshake' "$scratch/auth-private.log"; then reason=SMTP_TLS
 fi
 printf 'M44_SYNTHETIC_AUTH_HTTP_PRIVATE_CAUSE_%s\n' "$reason" >&2
 case "$(docker inspect --format '{{.State.Status}}' "$auth" 2>/dev/null || true)" in
  running) echo M44_SYNTHETIC_AUTH_HTTP_AUTH_RUNNING >&2;;
  exited) echo M44_SYNTHETIC_AUTH_HTTP_AUTH_EXITED >&2;;
  *) echo M44_SYNTHETIC_AUTH_HTTP_AUTH_STATE_UNKNOWN >&2;;
 esac
 fail PROBE_FAILED
fi
for marker in M44_ISOLATED_GOTRUE_NEW_ES256_SIGNUP_SMTP_REFRESH_LOGOUT_PASS M44_SYNTHETIC_TOTP_AAL2_AND_UNENROLL_VERIFIED M44_SYNTHETIC_PASSWORD_RECOVERY_AND_OLD_SESSION_DENIAL_VERIFIED; do
 grep -qx "$marker" "$scratch/probe-private.log" || fail PROBE_EVIDENCE
done
docker exec "$db" psql -X -qAt -v ON_ERROR_STOP=1 -U supabase_admin -d postgres \
 -c 'SELECT ((SELECT count(*) FROM auth.users WHERE email_confirmed_at IS NOT NULL)=1 AND (SELECT count(*) FROM auth.sessions)=0 AND (SELECT count(*) FROM auth.mfa_factors)=0)::int'  >"$scratch/db-proof-private.log" 2>&1 || fail DB_PROOF
grep -qx 1 "$scratch/db-proof-private.log" || fail DB_STATE
echo M44_SYNTHETIC_AUTH_HTTP_SIGNUP_SESSION_REVOCATION_VERIFIED_ONLY
echo M44_SYNTHETIC_AUTH_HTTP_TOTP_AND_PASSWORD_RECOVERY_VERIFIED_ONLY
