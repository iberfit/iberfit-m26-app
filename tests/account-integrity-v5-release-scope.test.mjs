import test from 'node:test';
import assert from 'node:assert/strict';
import {
 ACCOUNT_BLOBS,
 ACCOUNT_V5_BLOBS,
 verifyAccountDelta,
 verifyAccountV5Delta
} from '../scripts/release/verify_account_lifecycle_scope.mjs';

const paths=Object.keys(ACCOUNT_V5_BLOBS);
const blob=p=>ACCOUNT_V5_BLOBS[p];
const migration=paths.at(-1);

test('V4 scope remains unchanged',()=>{
 assert.equal(Object.keys(ACCOUNT_BLOBS).length,5);
 assert.equal(verifyAccountDelta(Object.keys(ACCOUNT_BLOBS),blob).length,5);
});

test('V5 exact six migrations accepted',()=>{
 assert.equal(verifyAccountV5Delta(paths,blob).length,6);
});

test('V5 missing migration denied',()=>{
 assert.throws(()=>verifyAccountV5Delta(paths.slice(0,-1),blob));
});

test('V5 changed migration denied',()=>{
 assert.throws(()=>verifyAccountV5Delta(paths,p=>p===migration?'drift':blob(p)));
});

test('V5 previous migration drift denied',()=>{
 assert.throws(()=>verifyAccountV5Delta(paths,p=>p===paths[0]?'drift':blob(p)));
});

test('V5 additional SQL denied',()=>{
 assert.throws(()=>verifyAccountV5Delta([...paths,'supabase/migrations/extra.sql'],blob));
});

test('V5 additional Edge denied',()=>{
 assert.throws(()=>verifyAccountV5Delta([...paths,'supabase/functions/extra/index.ts'],blob));
});

test('V5 Hosted Auth changes denied',()=>{
 assert.throws(()=>verifyAccountV5Delta([...paths,'scripts/auth/extra.mjs'],blob));
});

test('V5 ordinary frontend changes permitted',()=>{
 assert.equal(verifyAccountV5Delta([...paths,'src/m26/app/application.js'],blob).length,6);
});

test('V5 duplicate paths denied',()=>{
 assert.throws(()=>verifyAccountV5Delta([...paths,migration],blob));
});

test('V4 cannot silently authorize V5',()=>{
 assert.throws(()=>verifyAccountDelta(paths,blob));
});
