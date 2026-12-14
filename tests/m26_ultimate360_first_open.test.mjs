import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import * as policy from '../src/m26/app/preauth-start-policy.js';
const source=readFileSync('public/m26/app.js','utf8');
const preflight=readFileSync('public/m26/pwa-preflight.js','utf8');
const key='iberfit.m26.remembered-email.v1';
function fixture(saved){
 const map=new Map(saved?[[key,saved]]:[]), writes=[];
 const storage={getItem:k=>map.get(k),setItem:(k,v)=>{writes.push([k,v]);map.set(k,v)},removeItem:k=>map.delete(k)};
 const email={value:''},remember={checked:false};
 const form={querySelector:s=>s.includes('rememberEmail')?remember:s.includes('"email"')?email:(()=>{throw Error('Unexpected credential read')})()};
 return {map,writes,storage,email,remember,form};
}
test('lightweight email preference shares the full access key and never persists password',()=>{
 const f=fixture('previous@example.test');policy.applyRememberedEmail(f.form,{storage:f.storage});
 assert.equal(f.email.value,'previous@example.test');assert.equal(f.remember.checked,true);
 f.email.value='new@example.test';policy.saveRememberedEmail(f.form,{storage:f.storage});
 assert.deepEqual(f.writes,[[key,'new@example.test']]);
 assert.match(source,/minimalEmailPreference\.applyRememberedEmail\(minimalAuthForm\(\)\);/);
 assert.match(source,/minimalEmailPreference\?\.saveRememberedEmail\(form\);/);
 const full=readFileSync('src/m26/app/access-ui.js','utf8');assert.match(full,/applyRememberedEmail\(form,\{storage:providedStorage\}\)/);assert.match(full,/saveRememberedEmail\(form,\{storage:providedStorage\}\)/);
});
test('remembered email never replaces existing autofill; opt-out and denied storage are safe',()=>{
 const f=fixture('previous@example.test');f.email.value='typed@example.test';policy.applyRememberedEmail(f.form,{storage:f.storage});assert.equal(f.email.value,'typed@example.test');
 f.remember.checked=false;policy.saveRememberedEmail(f.form,{storage:f.storage});assert.equal(f.map.has(key),false);
 f.storage.setItem(key,'previous@example.test');policy.forgetRememberedEmail({storage:f.storage});assert.equal(f.map.has(key),false);
 const denied=new Proxy({}, {get(){throw Error('denied')}});assert.doesNotThrow(()=>{policy.applyRememberedEmail(f.form,{storage:denied});policy.saveRememberedEmail(f.form,{storage:denied});policy.forgetRememberedEmail({storage:denied})});
});
function repairFixture(storage,repair){
 let calls=0,reloads=0;
 const ctx=vm.createContext({sessionStorage:storage,bootstrapAutoRepairKey:()=> 'guard',bootstrapRecoveryMounted:false,bootstrapPhase:'initial',BOOTSTRAP_PHASE_TIMEOUTS:{repair:5000},bootstrapDeadline:p=>p,repairInstalledAppShell:()=>{calls++;return repair?.()},location:{reload:()=>reloads++}});
 vm.runInContext(source.slice(source.indexOf('async function autoRepairBootstrapOnce()'),source.indexOf('function startBootstrapWatchdog()')),ctx);
 return {ctx,run:()=>vm.runInContext('autoRepairBootstrapOnce()',ctx),count:()=>({calls,reloads})};
}
test('auto-repair cannot loop when storage is blocked, missing, or silently fails',async()=>{
 for(const storage of [undefined,{getItem(){throw Error('denied')}},{getItem:()=>null,setItem:()=>{}}]){
  const f=repairFixture(storage);assert.equal(await f.run(),false);assert.deepEqual(f.count(),{calls:0,reloads:0});
 }
});
test('auto repair is one-shot and never reloads if the app becomes ready during repair',async()=>{
 let stored=null;const storage={getItem:()=>stored,setItem:(_,v)=>stored=v};let finish;
 const f=repairFixture(storage,()=>new Promise(r=>finish=r));const pending=f.run();f.ctx.__IBERFIT_M26_APP__={};finish();assert.equal(await pending,false);assert.deepEqual(f.count(),{calls:1,reloads:0});assert.equal(await f.run(),false);
 stored=null;const g=repairFixture(storage);assert.equal(await g.run(),true);assert.equal(await g.run(),false);assert.deepEqual(g.count(),{calls:1,reloads:1});
});
function preflightFixture(){
 const fallback={hidden:true},progress={hidden:false},card={setAttribute:(k,v)=>card[k]=v};let reloads=0,timer,error,click;
 fallback.querySelector=()=>({addEventListener:(_,cb)=>click=cb});
 const document={querySelector:s=>s==='[data-entry-fallback]'?fallback:s==='.m26-entry-progress'?progress:card,addEventListener:(_,cb)=>error=cb};
 const ctx=vm.createContext({document,setTimeout:cb=>timer=cb,location:{reload:()=>reloads++}});vm.runInContext(preflight,ctx);
 return {ctx,fallback,progress,card,timer:()=>timer(),error:src=>error({target:{getAttribute:()=>src}}),click:()=>click(),reloads:()=>reloads};
}
test('entry module failure or excessive wait exposes manual recovery, never auto reload',()=>{
 for(const mode of ['timer','error']){const f=preflightFixture();assert.equal(f.fallback.hidden,true);f.error('/unrelated.js');assert.equal(f.fallback.hidden,true);mode==='timer'?f.timer():f.error('/m26/app.js');assert.equal(f.fallback.hidden,false);assert.equal(f.progress.hidden,true);assert.equal(f.card['aria-busy'],'false');assert.equal(f.reloads(),0);f.click();assert.equal(f.reloads(),1)}
});
test('independent watchdog never interrupts the main entry after handover',()=>{const f=preflightFixture();f.ctx.__IBERFIT_M26_ENTRY_STARTED__=true;f.timer();f.error('/m26/app.js');assert.equal(f.fallback.hidden,true);assert.equal(f.progress.hidden,false);assert.equal(f.reloads(),0)});
test('pre-auth dependencies and manual repair have bounded wait; unknown auth context does not reveal login',()=>{
 assert.match(source,/bootstrapDeadline\(Promise\.all\(\[\s*import\('\/src\/m26\/app\/session-vault\.js'\),[\s\S]*?6000,'M26_PREAUTH_MODULE_TIMEOUT'/);
 assert.match(source,/if\(preauthDecisionKnown&&minimalAuthInstalled&&!minimalAuthBusy\)surfaceDeferredFullAppFailure\(error\);\s*else renderBootstrapRecovery\(error\);/);
 assert.match(source,/bootstrapDeadline\(repairInstalledAppShell\(\),BOOTSTRAP_PHASE_TIMEOUTS\.repair,'M26_BOOTSTRAP_MANUAL_REPAIR_TIMEOUT'\)/);
});
test('startup error diagnostics never echo arbitrary exception text or URLs',()=>{
 const ctx=vm.createContext({});vm.runInContext(source.slice(source.indexOf('function safeBootstrapIncident(error)'),source.indexOf('function clearBootstrapReloadGuard()')),ctx);
 const safe=e=>{ctx.error=e;return vm.runInContext('safeBootstrapIncident(error)',ctx)};
 assert.equal(safe(Error('Failed to fetch https://example.test/?token=private')),'M26_BOOTSTRAP_FAILED');
 assert.equal(safe(Error('M26_BOOTSTRAP_MODULE_TIMEOUT:module')),'M26_BOOTSTRAP_MODULE_TIMEOUT');
 assert.equal(safe(Error('M26_RUNTIME_CONFIG_UNAVAILABLE')),'M26_RUNTIME_CONFIG_UNAVAILABLE');
});
test('missing runtime configuration is recoverable and does not masquerade as disabled QA',()=>{
 assert.match(source,/if\(!globalThis\.__IBERFIT_M26_RUNTIME__\)renderBootstrapRecovery\(new Error\('M26_RUNTIME_CONFIG_UNAVAILABLE'\)\);\s*else settleDisabledAuthShell\(\);/);
 assert.match(source,/if\(!globalThis\.__IBERFIT_M26_RUNTIME__\)\{globalThis\.location\?\.reload\?\.\(\);return;\}/);
});
