#!/usr/bin/env bash
# CP22/25: local custody simulation, not independent Drive or production RTO.
set -euo pipefail
umask 077
# Never accept hosted configuration, even on an otherwise valid runner.
for name in IBERFIT_PROD_DATABASE_URL IBERFIT_PROD_STORAGE_SERVICE_KEY IBERFIT_PROD_STORAGE_URL IBERFIT_BACKUP_PASSPHRASE SUPABASE_ACCESS_TOKEN SUPABASE_SERVICE_ROLE_KEY SUPABASE_DB_URL DATABASE_URL; do
  [[ -z "${!name:-}" ]] || { echo 'M44_SYNTHETIC_LOSS_EXCESS_CREDENTIAL' >&2; exit 60; }
done
source scripts/ops/m44_synthetic_recovery_service.sh
m44_fixture_connect
pg_service() {
  docker exec -i -e PGPASSWORD -e PGHOST -e PGPORT -e PGUSER "$M44_SYNTHETIC_CONTAINER" "$@"
}
source_db=iberfit_m44_loss_source
restored_db=iberfit_m44_loss_restored
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$scratch/source/storage/files" "$scratch/custody" "$scratch/recovery"
fixture_archive_nonce=$(openssl rand -hex 32)
[[ "$fixture_archive_nonce" =~ ^[a-f0-9]{64}$ ]]
echo "::add-mask::$fixture_archive_nonce"
export IBERFIT_BACKUP_PASSPHRASE=$fixture_archive_nonce
unset fixture_archive_nonce
# A successful createdb proves this exact disposable namespace did not exist.
pg_service createdb "$source_db"
pg_service psql -X -q -v ON_ERROR_STOP=1 -d "$source_db" -c   "CREATE TABLE public.iberfit_restore_fixture(id integer PRIMARY KEY, note text NOT NULL); INSERT INTO public.iberfit_restore_fixture VALUES (1,'safe fixture'),(2,'checkpoint fixture');"
pg_service pg_dump -Fc -d "$source_db" -t public.iberfit_restore_fixture > "$scratch/source/database.pgcustom"
# Only generated text bytes; production project ref is a fixed archive-format
# discriminator required by the existing parser, never a connection target.
printf 'IBERFIT synthetic storage fixture\n' > "$scratch/source/storage/files/000000.bin"
python3 -I - "$scratch/source" <<'PY'
import hashlib, json, pathlib, sys
base = pathlib.Path(sys.argv[1])
data = (base / "storage/files/000000.bin").read_bytes()
manifest = {"schema":"iberfit.storage.backup.v1","project":"pjhmrhejsoofmouedavw","objects":[
    {"bucket":"synthetic","name":"fixture","relative":"files/000000.bin","bytes":len(data),"sha256":hashlib.sha256(data).hexdigest()}]}
(base / "storage/manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
PY
tar -cf "$scratch/source.tar" -C "$scratch/source" database.pgcustom storage
node scripts/ops/m44_encrypted_backup_archive.mjs encrypt "$scratch/source.tar" "$scratch/iberfit-prod-recovery.ibf"
bundle_script="$PWD/scripts/ops/m44_private_ciphertext_bundle.py"
(cd "$scratch" && python3 -I "$bundle_script" --synthetic)
expected_hash=$(sha256sum "$scratch/custody/archive.zip" | cut -d' ' -f1)
[[ "$expected_hash" =~ ^[a-f0-9]{64}$ ]]
# Deliberate post-checkpoint write proves the recovery-point boundary.
pg_service psql -X -q -v ON_ERROR_STOP=1 -d "$source_db" -c   "INSERT INTO public.iberfit_restore_fixture VALUES (3,'after checkpoint');"
[[ "$(pg_service psql -X -At -v ON_ERROR_STOP=1 -d "$source_db" -c 'SELECT count(*) FROM public.iberfit_restore_fixture')" == 3 ]]
monotonic_ms(){ python3 -I -c 'import time; print(time.monotonic_ns() // 1000000)'; }
loss_start=$(monotonic_ms)
# Only the freshly created fixture inside the verified networkless container.
pg_service dropdb "$source_db"
rm -rf "$scratch/source"
rm -f "$scratch/source.tar" "$scratch/iberfit-prod-recovery.ibf"
[[ "$(pg_service psql -X -At -v ON_ERROR_STOP=1 -d postgres -c "SELECT count(*) FROM pg_database WHERE datname='iberfit_m44_loss_source'")" == 0 ]]
# Recovery consumes ONLY the retained ZIP and separately held digest/key.
python3 -I scripts/ops/m44_offsite_archive_guard.py unwrap "$scratch/custody/archive.zip" "$expected_hash" "$scratch/recovery/cipher.ibf"
node scripts/ops/m44_encrypted_backup_archive.mjs decrypt "$scratch/recovery/cipher.ibf" "$scratch/recovery/decrypted.tar"
python3 -I scripts/ops/m44_offsite_archive_guard.py unpack "$scratch/recovery/decrypted.tar" "$scratch/recovery/data"
pg_service createdb "$restored_db"
pg_service pg_restore --exit-on-error --no-owner --no-acl -d "$restored_db" < "$scratch/recovery/data/database.pgcustom"
result="$(pg_service psql -X -At -v ON_ERROR_STOP=1 -d "$restored_db" -c \
  "SELECT count(*)=2 AND count(*) FILTER (WHERE id=1 AND note='safe fixture')=1 AND count(*) FILTER (WHERE id=2 AND note='checkpoint fixture')=1 AND count(*) FILTER (WHERE id=3)=0 FROM public.iberfit_restore_fixture")"
[[ "$result" == t ]]
printf 'IBERFIT synthetic storage fixture\n' | cmp -s - "$scratch/recovery/data/storage/files/000000.bin"
loss_end=$(monotonic_ms)
[[ "$loss_start" =~ ^[0-9]+$ && "$loss_end" =~ ^[0-9]+$ && "$loss_end" -ge "$loss_start" ]]
elapsed=$((loss_end - loss_start))
echo 'IBERFIT_SYNTHETIC_POSTGRES17_ENCRYPTED_RESTORE_SUCCESS'
echo "M44_SYNTHETIC_LOSS_RECOVERY:elapsed_ms=$elapsed;checkpoint_rows=2;post_checkpoint_rows=1;restored_rows=2;storage_verified=true;local_custody_only=true;production_rto_rpo_certified=false"
