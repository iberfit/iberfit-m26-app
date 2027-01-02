#!/usr/bin/env bash
# CP23: synthetic SQL access matrix only; not an actual hosted Auth API proof.
set -euo pipefail
umask 077
for name in IBERFIT_PROD_DATABASE_URL IBERFIT_PROD_STORAGE_SERVICE_KEY IBERFIT_PROD_STORAGE_URL IBERFIT_BACKUP_PASSPHRASE SUPABASE_ACCESS_TOKEN SUPABASE_SERVICE_ROLE_KEY SUPABASE_DB_URL DATABASE_URL; do
  [[ -z "${!name:-}" ]] || { echo M44_CP23_SYNTHETIC_EXCESS_CREDENTIAL >&2; exit 60; }
done
source scripts/ops/m44_synthetic_recovery_service.sh
m44_fixture_connect
pg(){ docker exec -i -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER "$M44_SYNTHETIC_CONTAINER" "$@"; }
src=iberfit_cp23_synthetic_source
dst=iberfit_cp23_synthetic_restore
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
pg createdb "$src"
pg psql -X -q -v ON_ERROR_STOP=1 -d "$src" > /dev/null <<'SQL'
CREATE ROLE m44_cp23_client NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE m44_cp23_coach NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE m44_cp23_admin NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE SCHEMA cp23_auth;
CREATE SCHEMA cp23_app;
CREATE TABLE cp23_auth.users(id integer PRIMARY KEY);
CREATE TABLE cp23_auth.sessions(id integer PRIMARY KEY, user_id integer REFERENCES cp23_auth.users);
CREATE TABLE cp23_auth.refresh_tokens(id integer PRIMARY KEY, session_id integer REFERENCES cp23_auth.sessions);
CREATE TABLE cp23_auth.mfa_factors(id integer PRIMARY KEY, user_id integer REFERENCES cp23_auth.users);
CREATE TABLE cp23_auth.webauthn_credentials(id integer PRIMARY KEY, user_id integer REFERENCES cp23_auth.users);
INSERT INTO cp23_auth.users VALUES (1),(2),(3);
INSERT INTO cp23_auth.sessions VALUES (1,1),(2,2),(3,3);
INSERT INTO cp23_auth.refresh_tokens VALUES (1,1),(2,2),(3,3);
INSERT INTO cp23_auth.mfa_factors VALUES (1,1),(2,2),(3,3);
INSERT INTO cp23_auth.webauthn_credentials VALUES (1,1),(2,2),(3,3);
CREATE TABLE cp23_app.training(id integer PRIMARY KEY, client_id integer NOT NULL, note text NOT NULL);
CREATE TABLE cp23_app.storage_objects(id integer PRIMARY KEY, client_id integer NOT NULL, note text NOT NULL);
INSERT INTO cp23_app.training VALUES (1,1,'fixture'),(2,2,'fixture');
INSERT INTO cp23_app.storage_objects VALUES (1,1,'fixture'),(2,2,'fixture');
ALTER TABLE cp23_app.training ENABLE ROW LEVEL SECURITY;
ALTER TABLE cp23_app.storage_objects ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA cp23_app TO m44_cp23_client,m44_cp23_coach,m44_cp23_admin;
GRANT SELECT,INSERT ON cp23_app.training,cp23_app.storage_objects TO m44_cp23_client,m44_cp23_coach,m44_cp23_admin;
CREATE POLICY client_scope ON cp23_app.training TO m44_cp23_client USING (client_id=1) WITH CHECK (client_id=1);
CREATE POLICY coach_scope ON cp23_app.training TO m44_cp23_coach USING (client_id=1) WITH CHECK (client_id=1);
CREATE POLICY admin_scope ON cp23_app.training TO m44_cp23_admin USING (true) WITH CHECK (true);
CREATE POLICY client_scope ON cp23_app.storage_objects TO m44_cp23_client USING (client_id=1) WITH CHECK (client_id=1);
CREATE POLICY coach_scope ON cp23_app.storage_objects TO m44_cp23_coach USING (client_id=1) WITH CHECK (client_id=1);
CREATE POLICY admin_scope ON cp23_app.storage_objects TO m44_cp23_admin USING (true) WITH CHECK (true);
SQL
pg pg_dump -Fc -d "$src" > "$scratch/fixture.dump"
pg createdb "$dst"
pg pg_restore --exit-on-error --no-owner -d "$dst" < "$scratch/fixture.dump" >/dev/null
# Purge only the restored fixture; assert the recovered MFA/WebAuthn rows and
# user identities remain untouched. These are synthetic stand-ins, not factors.
pg psql -X -q -v ON_ERROR_STOP=1 -d "$dst" >/dev/null <<'SQL'
BEGIN;
DO $guard$
BEGIN
 IF current_database()<>'iberfit_cp23_synthetic_restore' OR
    (SELECT count(*) FROM cp23_auth.sessions)<>3 OR
    (SELECT count(*) FROM cp23_auth.refresh_tokens)<>3 THEN
  RAISE EXCEPTION 'CP23_INVALID_RESTORE_TARGET';
 END IF;
END $guard$;
DELETE FROM cp23_auth.refresh_tokens;
DELETE FROM cp23_auth.sessions;
DO $guard$
BEGIN
 IF (SELECT count(*) FROM cp23_auth.sessions)<>0 OR
    (SELECT count(*) FROM cp23_auth.refresh_tokens)<>0 OR
    (SELECT count(*) FROM cp23_auth.users)<>3 OR
    (SELECT count(*) FROM cp23_auth.mfa_factors)<>3 OR
    (SELECT count(*) FROM cp23_auth.webauthn_credentials)<>3 THEN
  RAISE EXCEPTION 'CP23_SYNTHETIC_AUTH_PARITY';
 END IF;
END $guard$;
COMMIT;
SQL
# Each actor gets a fresh transaction, real RLS read/write and rollback.
# A denied cross-scope insertion must raise insufficient_privilege specifically.
for role in client coach admin; do
  if [[ "$role" == admin ]]; then visible=2; allowed=2; else visible=1; allowed=1; fi
  pg psql -X -q -v ON_ERROR_STOP=1 -d "$dst" >/dev/null <<SQL
BEGIN;
SET LOCAL ROLE m44_cp23_$role;
DO \$probe\$
BEGIN
 IF (SELECT count(*) FROM cp23_app.training)<>$visible OR
    (SELECT count(*) FROM cp23_app.storage_objects)<>$visible THEN
  RAISE EXCEPTION 'CP23_ROLE_READ_SCOPE';
 END IF;
 INSERT INTO cp23_app.training VALUES (3,$allowed,'write');
 INSERT INTO cp23_app.storage_objects VALUES (3,$allowed,'write');
 IF (SELECT count(*) FROM cp23_app.training WHERE id=3)<>1 OR
    (SELECT count(*) FROM cp23_app.storage_objects WHERE id=3)<>1 THEN
  RAISE EXCEPTION 'CP23_ROLE_WRITE_SCOPE';
 END IF;
 IF '$role'<>'admin' THEN
  BEGIN
   INSERT INTO cp23_app.training VALUES (4,2,'forbidden');
   RAISE EXCEPTION 'CP23_CROSS_TRAINING_ALLOWED';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
   INSERT INTO cp23_app.storage_objects VALUES (4,2,'forbidden');
   RAISE EXCEPTION 'CP23_CROSS_STORAGE_ALLOWED';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
 END IF;
END \$probe\$;
ROLLBACK;
SQL
done
[[ "$(pg psql -X -qAt -v ON_ERROR_STOP=1 -d "$src" -c 'SELECT (SELECT count(*) FROM cp23_auth.sessions)=3 AND (SELECT count(*) FROM cp23_auth.refresh_tokens)=3')" == t ]]
[[ "$(pg psql -X -qAt -v ON_ERROR_STOP=1 -d "$dst" -c 'SELECT (SELECT count(*) FROM cp23_app.training)=2 AND (SELECT count(*) FROM cp23_app.storage_objects)=2')" == t ]]
echo 'M44_CP23_SYNTHETIC_PG17_ROLE_RLS_WRITES_SESSION_PURGE_AND_FACTOR_ROWS_VERIFIED_ONLY'
