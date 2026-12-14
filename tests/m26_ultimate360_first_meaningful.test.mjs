import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createWorkspaceEntryGate} from '../src/m26/app/workspace-entry-gate.js';
import {runLocalRecoveryRead} from '../src/m26/workflows/session-entry-freshness.js';
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
test('passive restoration cannot override a new explicit entry, even after it finishes',async()=>{
 const gate=createWorkspaceEntryGate({getScope:()=> 'owner|coach|client'}),pending=deferred();
 const lease=gate.capturePassive();let committed=false;
 const restore=runLocalRecoveryRead({getScope:()=>lease()?'scope':null,subscribe:()=>()=>{},read:()=>pending.promise,commit:()=>{committed=true;return true;}});
 await Promise.resolve();await gate.run('builder:a',async()=>false);pending.resolve([]);
 assert.equal(await restore,false);assert.equal(committed,false);
});
test('passive restoration never blocks or joins an explicit workspace entry',async()=>{
 const gate=createWorkspaceEntryGate({getScope:()=> 'scope'}),pending=deferred();
 const existing=gate.run('session:a',()=>pending.promise);
 assert.equal(gate.capturePassive()(),false);pending.resolve(true);assert.equal(await existing,true);
 assert.equal(gate.capturePassive()(),true);
});
test('passive restoration is invalidated by cancellation, even with same scope',()=>{
 const gate=createWorkspaceEntryGate({getScope:()=> 'scope'});const lease=gate.capturePassive();assert.equal(lease(),true);gate.cancel();assert.equal(lease(),false);
});
test('automatic restore is limited to home and shares passive lease; manual path remains explicit',()=>{
 const source=readFileSync(new URL('../src/m26/app/application.js',import.meta.url),'utf8');
 assert.match(source,/const entryCurrent=workspaceEntryGate\.capturePassive\(\);/);
 assert.match(source,/restoreExecution:\(options\)=>restoreExecution\(\{\.\.\.options,entryCurrent\}\)/);
 assert.match(source,/manual\?scope\.activeArea!=='sesion':scope\.activeArea!=='hoy'/);
 assert.match(source,/workspaceEntryGate\.run\('resume-local-workout'/);
});
