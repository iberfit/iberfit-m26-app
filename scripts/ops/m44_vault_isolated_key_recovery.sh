#!/usr/bin/env bash
# Runs ONLY inside the networkless read-only-image disposable PostgreSQL
# container. Stdin: one hex-key line followed by optional binary PG archive.
# Stdout: synthetic dump OR strict ciphertext-commitment/status evidence.
set -Eeuo pipefail
set +x
# Only fixed stage numbers leave the container on failure. Diagnostics remain
# private even for real archives. Explicit exits retain their existing codes.
stage=50
trap 'exit "$stage"' ERR
umask 077
mode="${1:-}"
case "$mode" in
  fixture-source|fixture-correct|fixture-wrong|archive-correct) ;;
  *) exit 41 ;;
esac
# No real key in argv, environment, Docker metadata, log or persistent volume.
IFS= read -r key
[[ "$key" =~ ^[0-9a-f]{64}$ ]] || exit 42
printf '%s\n' "$key" > /tmp/m44-vault-root.key
unset key
cat > /tmp/m44-vault-getkey <<'KEYSCRIPT'
#!/bin/sh
exec cat /tmp/m44-vault-root.key
KEYSCRIPT
chmod 700 /tmp/m44-vault-getkey
bindir="$(pg_config --bindir)"
"$bindir/postgres" --version | grep -Eq 'PostgreSQL\) 17\.' || exit 43
export PGDATA=/tmp/m44-vault-pg PGHOST=/tmp PGPORT=55432 PGUSER=postgres PGDATABASE=postgres
unset PGPASSWORD PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS
cleanup(){
  "$bindir/pg_ctl" -D "$PGDATA" -m immediate -w stop </dev/null >/dev/null 2>&1 || true
  rm -f /tmp/m44-vault-root.key /tmp/m44-vault-getkey
}
trap cleanup EXIT
stage=51
"$bindir/initdb" -D "$PGDATA" --username=postgres --auth=trust --no-locale --encoding=UTF8 </dev/null >/tmp/m44-init.log 2>&1
stage=52
cat >> "$PGDATA/postgresql.conf" <<'CONF'
listen_addresses = ''
unix_socket_directories = '/tmp'
port = 55432
shared_buffers = '24MB'
max_connections = 10
shared_preload_libraries = 'supabase_vault'
vault.getkey_script = '/tmp/m44-vault-getkey'
log_statement = 'none'
log_min_error_statement = 'panic'
log_error_verbosity = 'terse'
CONF
stage=53
"$bindir/pg_ctl" -D "$PGDATA" -l /tmp/m44-postgres.log -w -t 45 start </dev/null >/dev/null 2>&1
# The extension implements authenticated encryption and root-key derivation.
# No custom crypto and no project credentials. Local Unix socket only.
stage=54
psql_cmd=("$bindir/psql" -X -q -A -t -v ON_ERROR_STOP=1)
"${psql_cmd[@]}" -c 'CREATE EXTENSION supabase_vault CASCADE' </dev/null >/dev/null 2>/tmp/m44-extension.log
if [[ "$mode" == fixture-source ]]; then
  stage=55
  "${psql_cmd[@]}" >/dev/null 2>/tmp/m44-source.log <<'SQL'
SELECT vault.create_secret('m44-nonsecret-fixture-a','m44-a');
SELECT vault.create_secret('m44-nonsecret-fixture-b','m44-b');
DO $$
BEGIN
 IF (SELECT count(*) FROM vault.decrypted_secrets
     WHERE (name='m44-a' AND decrypted_secret='m44-nonsecret-fixture-a')
        OR (name='m44-b' AND decrypted_secret='m44-nonsecret-fixture-b')) <> 2
 THEN RAISE EXCEPTION 'M44 fixture source failed'; END IF;
END $$;
SQL
  stage=56
  "$bindir/pg_dump" -Fc --data-only --no-owner --no-acl --table=vault.secrets 2>/tmp/m44-dump.log
  exit 0
fi
# From the already-authenticated archive, replay ONLY one table's DATA.
# A valid archive without the table has zero rows and cannot earn proof.
stage=57
"$bindir/pg_restore" --exit-on-error --data-only --no-owner --no-acl \
  --schema=vault --table=secrets --dbname=postgres >/dev/null 2>/tmp/m44-restore.log
stage=58
rows="$("${psql_cmd[@]}" -c 'SELECT count(*) FROM vault.secrets' 2>/tmp/m44-count.log)"
[[ "$rows" =~ ^[1-9][0-9]*$ ]] || exit 44
# Digest is private stdout captured by controller; never forwarded to CI.
stage=59
"${psql_cmd[@]}" -f /m44-commitment.sql 2>/tmp/m44-commitment.log
if [[ "$mode" == fixture-wrong ]]; then
  stage=60
  # Negative control is successful ONLY if actual authenticated decryption
  # rejects ciphertext. A generic database error does NOT count.
  "${psql_cmd[@]}" >/dev/null 2>/tmp/m44-negative.log <<'SQL'
DO $$
BEGIN
 PERFORM count(decrypted_secret) FROM vault.decrypted_secrets;
 RAISE EXCEPTION 'M44 wrong key unexpectedly decrypted ciphertext';
EXCEPTION WHEN data_exception THEN
 IF SQLERRM NOT LIKE '%invalid ciphertext' THEN RAISE; END IF;
END $$;
SQL
  printf '%s\n' 'M44_VAULT_EXPECTED_WRONG_KEY_REJECTION'
  exit 0
fi
# COUNT(expr), not COUNT(*): each decrypted value must be evaluated and
# authenticated. No plaintext, name or per-row value is returned or logged.
stage=61
"${psql_cmd[@]}" >/dev/null 2>/tmp/m44-positive.log <<'SQL'
DO $$
DECLARE expected bigint; verified bigint;
BEGIN
 SELECT count(*) INTO expected FROM vault.secrets;
 SELECT count(decrypted_secret) INTO verified FROM vault.decrypted_secrets;
 IF expected=0 OR verified<>expected THEN
  RAISE EXCEPTION 'M44 incomplete Vault decryption'; END IF;
END $$;
SQL
if [[ "$mode" == fixture-correct ]]; then
  stage=62
  "${psql_cmd[@]}" >/dev/null 2>/tmp/m44-fixture.log <<'SQL'
DO $$
BEGIN
 IF (SELECT count(*) FROM vault.decrypted_secrets
     WHERE (name='m44-a' AND decrypted_secret='m44-nonsecret-fixture-a')
        OR (name='m44-b' AND decrypted_secret='m44-nonsecret-fixture-b')) <> 2
    OR (SELECT count(*) FROM vault.secrets) <> 2
 THEN RAISE EXCEPTION 'M44 fixture restore failed'; END IF;
END $$;
SQL
fi
printf '%s\n' 'M44_VAULT_ALL_ROWS_AUTHENTICATED'
