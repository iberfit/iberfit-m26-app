import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const w=fs.readFileSync(new URL('../.github/workflows/m44-encrypted-disaster-recovery.yml',import.meta.url),'utf8');
const db=fs.readFileSync(new URL('../scripts/ops/m44_encrypted_backup_archive.mjs',import.meta.url),'utf8');
const storage=fs.readFileSync(new URL('../scripts/ops/m44_storage_backup_bytes.mjs',import.meta.url),'utf8');
test('offsite production archive cannot run for pull requests and requires protected secrets',()=>{
 assert.match(w,/if: github.event_name != 'pull_request'/);
 for(const name of ['IBERFIT_PROD_DATABASE_URL','IBERFIT_PROD_STORAGE_SERVICE_KEY','IBERFIT_BACKUP_PASSPHRASE'])
  assert.match(w,new RegExp('secrets\\.'+name));
 assert.match(w,/sslmode/);
 assert.match(w,/pjhmrhejsoofmouedavw/);
 assert.match(w,/IBERFIT_BACKUP_DATABASE_URL_NOT_CONFIGURED/);
 assert.match(w,/IBERFIT_BACKUP_STORAGE_KEY_NOT_CONFIGURED/);
 assert.match(w,/IBERFIT_BACKUP_PASSPHRASE_NOT_CONFIGURED/);
});
test('cipher archive alone goes to artifacts, restores cannot reach production',()=>{
 const upload=w.split('      - name: Publish verified encrypted archive for immediate private-drive transfer')[1]?.split(/\n      - name: /)[0];
 assert.ok(upload);
 assert.match(upload,/uses: actions\/upload-artifact@v4/);
 const paths=upload.split('\n').filter(line=>/^\s*path:/.test(line));
 assert.deepEqual(paths,['          path: ${{ runner.temp }}/iberfit-recovery/cipher/*.ibf']);
 assert.match(upload,/retention-days: 1/);
 assert.doesNotMatch(upload,/pgcustom|storage-inventory|plain\.tar|\/isolated/);
 assert.match(w,/ibf-gcm-v1|IBERFIT_CIPHERTEXT_ONLY_READY/);
 assert.match(w,/pg_restore --exit-on-error/);
 assert.match(w,/iberfit_recovery_test/);
 assert.doesNotMatch(w,/pg_restore[^\n]*IBERFIT_PROD_DATABASE_URL/);
 assert.match(w,/rm -rf "\$RUNNER_TEMP\/iberfit-recovery"/);
});
test('database and Storage both included and authenticated before sign-off',()=>{
 const production=w.split('  production-backup:')[1]||'';
 const indexes=['m44_consistent_source_dump.sh','m44_storage_backup_bytes.mjs export','m44_storage_metadata_snapshot.sql:/storage-query.sql:ro',
 'm44_encrypted_backup_archive.mjs encrypt','m44_encrypted_backup_archive.mjs decrypt',
 'm44_storage_backup_bytes.mjs verify','pg_restore --exit-on-error'];
 for(let i=1;i<indexes.length;i++)
  assert.ok(production.indexOf(indexes[i])>production.indexOf(indexes[i-1]),'Order mismatch: '+indexes[i]);
 const snapshot=fs.readFileSync(new URL('../scripts/ops/m44_storage_metadata_snapshot.sql',import.meta.url),'utf8');
 assert.match(snapshot,/FROM storage\.objects;/);
 assert.match(production,/m44_storage_metadata_parity\.mjs source/);
 assert.match(production,/m44_storage_metadata_parity\.mjs isolated/);
 assert.match(w,/IBERFIT_PROD_LOCAL_DB_AND_STORAGE_RESTORE_SUCCESS/);
 assert.match(storage,/sha256/);
 assert.match(db,/aes-256-gcm/);
 assert.match(db,/scryptSync/);
 const consistent=fs.readFileSync(new URL('../scripts/ops/m44_consistent_source_dump.sh',import.meta.url),'utf8');
 assert.match(consistent,/pg_dump -Fc --snapshot=/);
 assert.match(consistent,/pg_export_snapshot\(\)/);
 assert.match(consistent,/REPEATABLE READ READ ONLY/);
 assert.match(storage,/DOWNLOAD_DENIED_OR_MISSING/);
});

test('public code repository never publishes unverified or long-lived production ciphertext',()=>{
 assert.match(w,/if: \$\{\{ steps\.restore\.outcome == 'success' \}\}/);
 assert.match(w,/retention-days: 1/);
 assert.doesNotMatch(w,/if: \$\{\{ always\(\) && steps\.encrypt\.outcome == 'success' \}\}/);
 assert.match(w,/x\.username!==\"postgres\.\"\+ref/);
 assert.match(w,/pooler\\\.supabase\\\.com/);
 assert.match(w,/x\.port!==\"5432\"/);
});

test('isolated production restore uses exact Supabase PostgreSQL engine with Vault installed',()=>{
 const fixture=fs.readFileSync(new URL('../scripts/ops/m44_synthetic_recovery_service.sh',import.meta.url),'utf8');
 assert.match(fixture,/supabase\/postgres:17\.6\.1\.147/);
 assert.ok(fixture.includes('pg_config --sharedir'));
 assert.ok(fixture.includes('supabase_vault.control'));
 assert.ok(fixture.includes('IBERFIT_M44_SYNTHETIC_NETWORK_NONE_NO_PORTS_AND_VAULT_VERIFIED'));
 const production=w.split('  production-backup:')[1]||'';
 assert.ok(production.includes('supabase/postgres:17.6.1.147'));
 assert.match(production,/--publish 127\.0\.0\.1:5432:5432/u);
 assert.match(production,/openssl rand -hex 32/u);
 assert.match(production,/trap 'docker stop iberfit-m44-local-restore/u);
 assert.ok(production.includes('pg_restore --exit-on-error'));
 assert.ok(!production.includes('image: postgres:17-alpine'));
 assert.doesNotMatch(w,/POSTGRES_USER: supabase_admin/); // no Actions service or static fixture credentials
 assert.ok(production.includes('--env POSTGRES_USER=supabase_admin'));
 assert.ok(!production.includes('POSTGRES_PASSWORD: isolated-restore-only'));
 assert.ok(!production.includes('PGPASSWORD=isolated-restore-only'));
 assert.match(production,/--env POSTGRES_PASSWORD/u);
 assert.ok(fixture.includes('PGUSER=supabase_admin'));
 assert.ok(production.includes('-U supabase_admin -d iberfit_recovery_test'));

});

test('synthetic export and binary restore bind the run-owned networkless fixture and stream private files',()=>{
 const synthetic=w.split('  synthetic-restore:')[1].split('  production-backup:')[0];
 const role=synthetic.split('Prove passwordless global role export against isolated PostgreSQL 17')[1].split('Exercise binary dump')[0];
 const binaryStep=synthetic.split('Exercise binary dump')[1].split('Prepare PostgreSQL client image')[0];
 assert.match(binaryStep,/run: bash scripts\/ops\/m44_synthetic_loss_recovery\.sh/);
 const binary=fs.readFileSync(new URL('../scripts/ops/m44_synthetic_loss_recovery.sh',import.meta.url),'utf8');
 for(const step of [role,binary]){
  assert.match(step,/source scripts\/ops\/m44_synthetic_recovery_service\.sh/);
  assert.match(step,/m44_fixture_connect/);
  assert.match(step,/docker exec -i .*"\$M44_SYNTHETIC_CONTAINER" "\$@"/);
  assert.doesNotMatch(step,/docker run|--network host|postgres:17-alpine|secrets\./);
  assert.match(step,/umask 077/);
 }
 assert.match(role,/if ! pg_service psql [\s\S]*?<<'SQL'[\s\S]*?\\gexec[\s\S]*?IBERFIT_SYNTHETIC_GLOBAL_ROLE_SETUP_FAILED/);
 assert.match(role,/pg_service pg_dumpall --roles-only --no-role-passwords/);
 assert.match(role,/> "\$scratch\/synthetic-roles\.sql" 2>/);
 assert.match(binary,/pg_service pg_dump -Fc .* > "\$scratch\/source\/database\.pgcustom"/);
 assert.match(binary,/pg_service pg_restore --exit-on-error --no-owner --no-acl[\s\S]*?< "\$scratch\/recovery\/data\/database\.pgcustom"/);
 assert.match(binary,/count\(\*\)=2 AND count\(\*\) FILTER \(WHERE id=1 AND note='safe fixture'\)=1 AND count\(\*\) FILTER \(WHERE id=2 AND note='checkpoint fixture'\)=1 AND count\(\*\) FILTER \(WHERE id=3\)=0/);
 const stages=['m44_private_ciphertext_bundle.py','pg_service dropdb','m44_offsite_archive_guard.py unwrap','m44_encrypted_backup_archive.mjs decrypt','m44_offsite_archive_guard.py unpack','pg_service pg_restore'];
 for(let i=1;i<stages.length;i++)assert.ok(binary.indexOf(stages[i])>binary.indexOf(stages[i-1]),stages[i]);
 assert.match(binary,/cmp -s - "\$scratch\/recovery\/data\/storage\/files\/000000\.bin"/);
 assert.doesNotMatch(synthetic,/services:|ports:|local-synthetic-only|--network host|secrets\./);
 assert.match(synthetic,/if: always\(\)[\s\S]*?m44_synthetic_recovery_service\.sh stop/);
 assert.match(binary,/fixture_archive_nonce=\$\(openssl rand -hex 32\)/);
 assert.match(synthetic,/for attempt in 1 2 3;/);
 assert.match(synthetic,/IBERFIT_SYNTHETIC_PG17_CLIENT_IMAGE_UNAVAILABLE/);
});
