import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import vm from 'node:vm';
const root=resolve(process.env.IBERFIT_FIXTURE_ROOT||'.');
const source=path=>readFileSync(resolve(root,path),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function bootEnv(){
  const calls={messages:[],reload:0,update:0,registered:[],events:{},registrationEvents:{},workerEvents:{}};
  const waiting={postMessage:value=>calls.messages.push(value.type)};
  const installing={state:'installing',addEventListener:(n,f)=>calls.workerEvents[n]=f,removeEventListener:()=>{}};
  const registration={waiting,installing:null,addEventListener:(n,f)=>calls.registrationEvents[n]=f,update:async()=>{calls.update++;}};
  const sw={controller:{},register:async(...args)=>{calls.registered.push(args);return registration;},getRegistration:async()=>registration,addEventListener:(n,f)=>calls.events[n]=f};
  const ctx=vm.createContext({navigator:{serviceWorker:sw},location:{reload:()=>calls.reload++},sessionStorage:{getItem:()=>null,setItem:()=>{}},IBERFIT_CANONICAL_SW:'/m26/iberfit-sw.js',BOOTSTRAP_UPDATE_RELOAD_KEY:'guard'});
  const app=source('public/m26/app.js');
  const start=app.includes('function controllerReloadOnce(){')?app.indexOf('function controllerReloadOnce(){'):app.indexOf('async function prepareInstalledPwaUpdate(){');
  const stop=app.indexOf('\nfunction warmReleaseCacheInBackground()',start);
  assert.ok(start>=0);
  vm.runInContext(app.slice(start,stop<0?undefined:stop),ctx);
  return {ctx,calls,registration,installing,sw};
}
function workerEnv(){
  const events={}; const calls={skip:0,claim:0,install:0,warm:0,navigate:0,message:0,deleted:[]};
  const shell='iberfit-m26-current-shell',previous='iberfit-m26-previous-shell';
  const windows=[{url:'https://app.iberfit.cl/',postMessage:()=>calls.message++,navigate:async()=>calls.navigate++},{url:'https://app.iberfit.cl/m26/',postMessage:()=>calls.message++,navigate:async()=>calls.navigate++}];
  const self={location:{origin:'https://app.iberfit.cl'},clients:{claim:async()=>calls.claim++,matchAll:async()=>windows},skipWaiting:async()=>calls.skip++,addEventListener:(n,f)=>events[n]=f};
  const caches={keys:async()=>[shell,previous,'iberfit-m26-obsolete-shell','other-cache'],delete:async k=>calls.deleted.push(k)};
  const ctx=vm.createContext({self,caches,URL,VERSION:'test',SHELL:shell,PREVIOUS_SHELL:previous,installShell:async()=>calls.install++,warmReleaseShell:async()=>calls.warm++});
  const sw=source('public/m26/sw.js');
  const install=sw.indexOf("self.addEventListener('install',");
  assert.ok(install>=0);
  const start=sw.includes('async function refreshInstalledClients(){')?sw.indexOf('async function refreshInstalledClients(){'):install;
  const msg=sw.indexOf("  'message',",install);assert.ok(msg>=0);
  const end=sw.indexOf('\n);',msg);assert.ok(end>=0);
  vm.runInContext((sw.includes('let refreshClientsOnActivate=false;')?'let refreshClientsOnActivate=false;\n':'')+sw.slice(start,end+3),ctx);
  async function fire(name,data){const work=[];events[name]({data,waitUntil:p=>work.push(p)});await Promise.all(work);}
  return {calls,fire};
}
test('preflight never sends SKIP_WAITING while a version waits',async()=>{const {ctx,calls}=bootEnv();vm.runInContext(source('public/m26/pwa-preflight.js'),ctx);await tick();assert.deepEqual(calls.messages,[]);});
test('preflight never forces an update installed later',async()=>{const {ctx,calls,registration,installing}=bootEnv();registration.waiting=null;registration.installing=installing;vm.runInContext(source('public/m26/pwa-preflight.js'),ctx);await tick();registration.waiting={postMessage:v=>calls.messages.push(v.type)};installing.state='installed';calls.workerEvents.statechange?.();assert.deepEqual(calls.messages,[]);});
test('cold-start registration checks for a new release',async()=>{const {ctx,calls}=bootEnv();await vm.runInContext('prepareInstalledPwaUpdate()',ctx);assert.equal(calls.registered.length,1);assert.equal(calls.registered[0][0],'/m26/iberfit-sw.js');assert.equal(calls.registered[0][1].scope,'/');assert.equal(calls.registered[0][1].updateViaCache,'none');assert.equal(calls.update,1);});
test('cold-start registration does not activate a waiting release',async()=>{const {ctx,calls}=bootEnv();await vm.runInContext('prepareInstalledPwaUpdate()',ctx);assert.deepEqual(calls.messages,[]);});
test('late installation cannot force a controller reload',async()=>{const {ctx,calls,registration,installing}=bootEnv();registration.waiting=null;registration.installing=installing;await vm.runInContext('prepareInstalledPwaUpdate()',ctx);registration.waiting={postMessage:v=>calls.messages.push(v.type)};installing.state='installed';calls.workerEvents.statechange?.();calls.events.controllerchange?.();assert.deepEqual(calls.messages,[]);assert.equal(calls.reload,0);});
test('registration unsupported returns null without throwing',async()=>{const {ctx}=bootEnv();ctx.navigator={};assert.equal(await vm.runInContext('prepareInstalledPwaUpdate()',ctx),null);});
test('failed update check does not break registration',async()=>{const {ctx,registration}=bootEnv();registration.update=async()=>{throw Error('offline');};assert.equal(await vm.runInContext('prepareInstalledPwaUpdate()',ctx),registration);await tick();});
test('synchronous worker update error does not interrupt registration or waiting status',async()=>{
  const {ctx,calls,registration}=bootEnv();
  registration.update=()=>{calls.update++;throw Error('worker unavailable');};
  assert.equal(await vm.runInContext('prepareInstalledPwaUpdate()',ctx),registration);
  await tick();
  assert.equal(calls.update,1);
  assert.equal(ctx.__IBERFIT_M26_PWA_WAITING__,true);
  assert.equal(calls.reload,0);
  assert.deepEqual(calls.messages,[]);
});
test('pending worker update never blocks launch or triggers reload',{timeout:2000},async()=>{
  const {ctx,calls,registration}=bootEnv();
  let settle;
  const pending=new Promise(resolve=>{settle=resolve;});
  registration.update=()=>{calls.update++;return pending;};
  try{
    assert.equal(await vm.runInContext('prepareInstalledPwaUpdate()',ctx),registration);
    assert.equal(calls.update,1);
    assert.equal(calls.reload,0);
    assert.deepEqual(calls.messages,[]);
  }finally{settle();}
  await tick();
});
test('registration without update method is still usable',async()=>{
  const {ctx,registration}=bootEnv();
  delete registration.update;
  assert.equal(await vm.runInContext('prepareInstalledPwaUpdate()',ctx),registration);
  await tick();
});
test('legacy cached client cannot force worker activation',async()=>{const {calls,fire}=workerEnv();await fire('message',{type:'SKIP_WAITING'});assert.equal(calls.skip,0);});
test('activation never navigates any existing window even after legacy messages',async()=>{const {calls,fire}=workerEnv();await fire('message',{type:'SKIP_WAITING'});await fire('activate');assert.equal(calls.navigate,0);assert.equal(calls.message,0);});
test('natural activation preserves current and previous shell and unrelated caches',async()=>{const {calls,fire}=workerEnv();await fire('activate');assert.deepEqual(calls.deleted,['iberfit-m26-obsolete-shell']);assert.equal(calls.claim,1);});
test('install still builds shell and warming still runs',async()=>{const {calls,fire}=workerEnv();await fire('install');await fire('message',{type:'WARM_RELEASE'});assert.equal(calls.install,1);assert.equal(calls.warm,1);});
test('unknown worker messages do not trigger any side effects',async()=>{const {calls,fire}=workerEnv();await fire('message',{type:'UNKNOWN'});assert.equal(calls.skip+calls.warm+calls.navigate,0);});
test('legacy platform helper no longer forces activation',()=>{const s=source('src/m26/platform/pwa.js');const match=s.match(/export function activateWaitingWorker\([^\n]*\)\{[^\n]*\}/);assert.ok(match);const ctx=vm.createContext({calls:0});vm.runInContext(match[0].replace('export ','')+'\nresult=activateWaitingWorker({waiting:{postMessage:()=>calls++}});',ctx);assert.equal(ctx.calls,0);assert.equal(ctx.result,false);});

test('waiting release status is announced without touching the active document or forcing activation',async()=>{
  const {ctx,calls,registration,installing}=bootEnv();
  const indicator={hidden:true};
  ctx.document={querySelectorAll:()=>[indicator]};
  registration.waiting=null;
  registration.installing=installing;
  await vm.runInContext('prepareInstalledPwaUpdate()',ctx);
  assert.equal(indicator.hidden,true);
  registration.waiting={postMessage:value=>calls.messages.push(value.type)};
  installing.state='installed';
  calls.workerEvents.statechange();
  assert.equal(ctx.__IBERFIT_M26_PWA_WAITING__,true);
  assert.equal(indicator.hidden,false);
  assert.deepEqual(calls.messages,[]);
  registration.waiting=null;
  calls.events.controllerchange();
  assert.equal(indicator.hidden,true);
  assert.equal(calls.reload,0);
});
test('waiting release instructions stay localized and outside active workout controls',()=>{
  const shell=source('src/m26/shell/shell-render.js');
  const translations=source('src/m26/ui/i18n-shell.js');
  assert.match(shell,/data-m26-pwa-waiting role="status"/u);
  assert.equal((translations.match(/'shell\.pwa\.waiting':/g)||[]).length,4);
});
