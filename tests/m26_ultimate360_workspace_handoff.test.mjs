import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
const app=readFileSync(new URL('../src/m26/app/application.js',import.meta.url),'utf8');
const handler=app.slice(app.indexOf('  async function onSwitchRole(event){'),app.indexOf('  function onInspectOperation'));
function fixture(){
 const calls=[],jobs=[];let lease={},state={identity:{role:'coach'},applicationAccess:{authorizedRoles:['coach','admin'],roleChoiceConfirmed:false}};
 const deps={store:{getOnboardingAccessSnapshot:()=>state},canSwitchApplication:()=>true,workspaceEntryGate:{cancel(){}},hydrate:()=>new Promise((resolve,reject)=>jobs.push({resolve,reject})),surfaceRoleSwitchError:e=>calls.push(['error',e.message]),showRoleChoiceStatus:(...a)=>calls.push(['status',...a]),render:()=>calls.push(['render']),root:{querySelector:()=>null},restoreExecutionAfterAuthentication:async()=>{},hydrationLeaseFor:()=>lease};
 const f=new Function(...Object.keys(deps),`let roleSwitchBusy=false,roleSwitchGeneration=0,session={},activeApplicationRole='coach',sessionUi=null,datedUi=null;${handler};return {choose:role=>onSwitchRole({detail:{role}}),retire:()=>{session={};activeApplicationRole='coach';roleSwitchGeneration++;roleSwitchBusy=false;},role:()=>activeApplicationRole,busy:()=>roleSwitchBusy}`)(...Object.values(deps));
 return {...f,calls,jobs,replaceOwner(){lease={};f.retire();},confirm(role){state={identity:{role},applicationAccess:{authorizedRoles:['coach','admin'],roleChoiceConfirmed:true}};}};
}
test('retired role switch rejection cannot roll back the next owner or release their pending lock',async()=>{const f=fixture();const old=f.choose('admin');f.replaceOwner();const next=f.choose('admin');assert.equal(f.busy(),true);const count=f.calls.length;f.jobs[0].reject(new Error('old'));assert.equal(await old,false);assert.equal(f.role(),'admin');assert.equal(f.busy(),true);assert.equal(f.calls.length,count);f.confirm('admin');f.jobs[1].resolve();assert.equal(await next,true);assert.equal(f.busy(),false);});
test('retired role switch success cannot render or report confirmation in the new workspace',async()=>{const f=fixture();const old=f.choose('admin');f.replaceOwner();f.confirm('admin');const count=f.calls.length;f.jobs[0].resolve();assert.equal(await old,false);assert.equal(f.calls.length,count);assert.equal(f.role(),'coach');});
test('same-owner role switch keeps failure feedback and retry',async()=>{const f=fixture();const first=f.choose('admin');f.jobs[0].reject(new Error('network'));assert.equal(await first,false);assert.equal(f.role(),'coach');assert.equal(f.busy(),false);assert.ok(f.calls.some(x=>x[0]==='error'));const next=f.choose('admin');f.confirm('admin');f.jobs[1].resolve();assert.equal(await next,true);});
test('teardown explicitly invalidates role switch generation and clears busy state',()=>assert.match(app,/function destroyControllers\([^\n]+roleSwitchGeneration\+\+;roleSwitchBusy=false;/u));
test('authenticated progressive frame communicates loading rather than an empty result',()=>{const source=readFileSync(new URL('../src/m26/shell/shell-render.js',import.meta.url),'utf8');assert.match(source,/m26-route-placeholder[^"`]*" data-content-state="loading"[^>]*role="status"/u);assert.match(source,/shell\.workspace\.preparing/u);});
