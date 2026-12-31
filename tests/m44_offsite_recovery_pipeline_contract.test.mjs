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
 const indexes=['m44_consistent_source_dump.sh','m44_storage_metadata_snapshot.sql:/storage-query.sql:ro','m44_storage_backup_bytes.mjs export',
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
 assert.equal(w.split('image: supabase/postgres:17.6.1.147').length-1,1);
 assert.equal(w.split('supabase/postgres:17.6.1.147').length-1,3); // service, vault probe, protected ephemeral restore
 assert.ok(w.includes('pg_config --sharedir'));
 assert.ok(w.includes('supabase_vault.control'));
 assert.ok(w.includes('IBERFIT_SUPABASE_PG17_VAULT_EXTENSION_AVAILABLE'));
 const production=w.split('  production-backup:')[1]||'';
 assert.ok(production.includes('supabase/postgres:17.6.1.147'));
 assert.match(production,/--publish 127\.0\.0\.1:5432:5432/u);
 assert.match(production,/openssl rand -hex 32/u);
 assert.match(production,/trap 'docker stop iberfit-m44-local-restore/u);
 assert.ok(production.includes('pg_restore --exit-on-error'));
 assert.ok(!production.includes('image: postgres:17-alpine'));
 assert.equal(w.split('POSTGRES_USER: supabase_admin').length-1,1);
 assert.ok(production.includes('--env POSTGRES_USER=supabase_admin'));
 assert.ok(!production.includes('POSTGRES_PASSWORD: isolated-restore-only'));
 assert.ok(!production.includes('PGPASSWORD=isolated-restore-only'));
 assert.match(production,/--env POSTGRES_PASSWORD/u);
 assert.ok(w.includes('PGUSER=supabase_admin'));
 assert.ok(production.includes('-U supabase_admin -d iberfit_recovery_test'));

});
