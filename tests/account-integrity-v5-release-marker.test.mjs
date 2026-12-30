import test from 'node:test';
import assert from 'node:assert/strict';
import {
 ACCOUNT_PREVIOUS,
 ACCOUNT_V5_PREVIOUS,
 ACCOUNT_CERTIFIED,
 ACCOUNT_BLOBS,
 ACCOUNT_V5_BLOBS,
 validateAccountMarker,
 verifyAccountReleaseScope
} from '../scripts/release/verify_account_lifecycle_scope.mjs';

const sourceSha='b'.repeat(40);
const ctx={sourceSha,expectedPreviousLiveSha:ACCOUNT_V5_PREVIOUS};
const legacyCtx={sourceSha,expectedPreviousLiveSha:ACCOUNT_PREVIOUS};

const marker={
 schema:'iberfit.production.release.v1',
 promote:true,
 target:'iberfit-m26-production',
 domain:'app.iberfit.cl',
 sourceSha,
 sourceBranch:'canary/rc74-4',
 expectedPreviousLiveSha:ACCOUNT_V5_PREVIOUS,
 frontendOnly:true,
 datedTrainingMode:'active',
 backendActivationProof:'verified-dated-sql-edge',
 ultimate360ReportContinuation:true,
 accountLifecycleActivation:true,
 accountLifecycleGeneration:5
};

function fakeGit(pins){
 return args=>{
  if(args[0]==='diff'){
   if(args.includes(ACCOUNT_V5_PREVIOUS)){
    return Object.keys(pins).filter(p=>!Object.hasOwn(ACCOUNT_BLOBS,p)).join('\n');
   }
   return Object.keys(pins).join('\n');
  }
  if(args[0]==='rev-parse')return pins[args[1].split(':')[1]];
  if(args[0]==='merge-base')return '';
  throw Error('UNEXPECTED_GIT_COMMAND');
 };
}

test('explicit V5 marker retains activation route',()=>{
 assert.equal(validateAccountMarker(marker,ctx),'activation');
});

test('unknown generations rejected',()=>{
 for(const generation of [0,4,6,'5',null,false])
  assert.throws(()=>validateAccountMarker({
   ...marker,accountLifecycleGeneration:generation
  },ctx));
});

test('V5 marker requires six exact migrations',()=>{
 const result=verifyAccountReleaseScope(
  marker,ctx,fakeGit(ACCOUNT_V5_BLOBS)
 );
 assert.equal(result.paths.length,6);
 assert.equal(result.backendMutationsAuthorized,false);
});

test('V5 marker rejects V4-only source',()=>{
 assert.throws(()=>verifyAccountReleaseScope(
  marker,ctx,fakeGit(ACCOUNT_BLOBS)
 ));
});

test('legacy marker cannot authorize V5 source',()=>{
 const legacy={...marker,...legacyCtx};
 delete legacy.accountLifecycleGeneration;
 assert.throws(()=>verifyAccountReleaseScope(
  legacy,legacyCtx,fakeGit(ACCOUNT_V5_BLOBS)
 ));
});

test('legacy V4 marker remains valid',()=>{
 const legacy={...marker,...legacyCtx};
 delete legacy.accountLifecycleGeneration;
 assert.equal(verifyAccountReleaseScope(
  legacy,legacyCtx,fakeGit(ACCOUNT_BLOBS)
 ).paths.length,5);
});

test('V5 marker cannot bypass previous live SHA',()=>{
 const previous='c'.repeat(40);
 assert.throws(()=>validateAccountMarker({
  ...marker,expectedPreviousLiveSha:previous
 },{sourceSha,expectedPreviousLiveSha:previous}));
});

test('V5 marker cannot authorize unrelated backend route',()=>{
 assert.throws(()=>validateAccountMarker({
  ...marker,gx350BackendActivation:true
 },ctx));
});


test('V5 rejects the obsolete V4 predecessor',()=>{
 assert.throws(()=>validateAccountMarker(
  {...marker,...legacyCtx},legacyCtx
 ));
});

test('V5 rejects unrelated protected migrations',()=>{
 const base=fakeGit(ACCOUNT_V5_BLOBS);
 const git=args=>args[0]==='diff'
  ?base(args)+'\\nsupabase/migrations/unauthorized.sql'
  :base(args);
 assert.throws(()=>verifyAccountReleaseScope(marker,ctx,git));
});

test('V5 rejects changed historical migration pins',()=>{
 const base=fakeGit(ACCOUNT_V5_BLOBS);
 const historical=Object.keys(ACCOUNT_BLOBS)[0];
 const git=args=>args[0]==='rev-parse' &&
  args[1]===ACCOUNT_V5_PREVIOUS+':'+historical
  ?'0'.repeat(40):base(args);
 assert.throws(()=>verifyAccountReleaseScope(marker,ctx,git));
});

test('V5 rejects a modified migration blob',()=>{
 const base=fakeGit(ACCOUNT_V5_BLOBS);
 const migration=Object.keys(ACCOUNT_V5_BLOBS)
  .find(p=>!Object.hasOwn(ACCOUNT_BLOBS,p));
 const git=args=>args[0]==='rev-parse' &&
  args[1]===sourceSha+':'+migration
  ?'0'.repeat(40):base(args);
 assert.throws(()=>verifyAccountReleaseScope(marker,ctx,git));
});
