import test from 'node:test';
import assert from 'node:assert/strict';
import {rehearse,protectedAdapter} from '../scripts/ops/post_gx350_restored_clone_drill.mjs';
const steps=[{install:'a',rollback:'-a'},{install:'b',rollback:'-b'}];
function fake({errorAt,drift=false}={}){
 let rows=[],calls=[],n=0;
 const a={calls,create(){calls.push('create');},destroy(){calls.push('destroy');},preflight(){calls.push('preflight');if(errorAt==='preflight')throw Error('POST_GX350_CLONE_LEGACY_SWITCH_REQUIRES_COMPATIBLE_RELEASE');},apply(p){calls.push(p);if(errorAt===p)throw Error('private customer text');if(p.startsWith('-'))rows.pop();else rows.push(p);},verifyClosed(){calls.push('closed');if(errorAt==='closed')throw Error('closed guard');},fingerprint(){n++;return {schema:rows.join(','),data:drift&&n===3?'changed':'same'};}};
 return a;
}
test('install inverse reinstall; always clean up',()=>{const a=fake();assert.deepEqual(rehearse({steps,adapter:a}),{install:2,inverse:2,reinstall:2,productionAuthorized:false,hostedRecoveryCertified:false});assert.deepEqual(a.calls,['create','preflight','a','closed','b','closed','-b','-a','a','closed','b','closed','destroy']);});
for(const [name,options,expected] of [['legacy switch',{errorAt:'preflight'},/PREFLIGHT:0:POST_GX350_CLONE_LEGACY_SWITCH/],['installer',{errorAt:'b'},/INSTALL:2:PRIVATE_ERROR/],['inverse',{errorAt:'-b'},/INVERSE:1:PRIVATE_ERROR/],['closed guard',{errorAt:'closed'},/INSTALL:1:PRIVATE_ERROR/],['data drift',{drift:true},/COMPARE:2:POST_GX350_CLONE_INVERSE_DRIFT/]])test('reject '+name+' and cleanup',()=>{const a=fake(options);assert.throws(()=>rehearse({steps,adapter:a}),expected);assert.equal(a.calls.at(-1),'destroy');});
test('nonprotected invocation denied',()=>{assert.throws(()=>protectedAdapter(),/PROTECTED_LOCAL_CONTEXT_REQUIRED/);});
test('duplicate stage rejected before creating database',()=>{const a=fake();assert.throws(()=>rehearse({steps:[steps[0],steps[0]],adapter:a}),/STEPS_INVALID/);assert.equal(a.calls.length,0);});
