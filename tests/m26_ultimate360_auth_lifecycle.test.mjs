import test from 'node:test';
import assert from 'node:assert/strict';
import {createM26Application} from '../src/m26/app/application.js';
import {createSessionForegroundRefreshCoordinator} from '../src/m26/app/session-foreground-refresh.js';
import {observeConnectivity} from '../src/m26/platform/pwa.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const key='iberfit:m26:session:v1';
const saved={token:'synthetic-old-access',refreshToken:'synthetic-old-refresh',expiresAt:1,user:{id:'qa-user',email:'iberfit.cl+qa.coach@gmail.com'}};
const runtimeConfig={enabled:true,qaOnly:true,projectRef:'gjztkdwfmunnzhtvxrsu',url:'https://gjztkdwfmunnzhtvxrsu.supabase.co',publishableKey:'synthetic-test-publishable-key'};
function response(body){return {ok:true,status:200,headers:{get:()=> 'application/json'},json:async()=>body,text:async()=>JSON.stringify(body)};}
async function withApp(fetcher,run){
 const descriptors=Object.fromEntries(['localStorage','sessionStorage','fetch'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 const data=new Map([[key,JSON.stringify(saved)]]);
 const storage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,String(v)),removeItem:k=>data.delete(k)};
 const root={innerHTML:'',addEventListener(){},removeEventListener(){}};
 for(const [k,value] of Object.entries({localStorage:storage,sessionStorage:undefined,fetch:fetcher}))Object.defineProperty(globalThis,k,{value,configurable:true,writable:true});
 let app;
 try{
  app=await createM26Application({root,runtimeConfig,locationLike:{hostname:'m26-canary.iberfit.cl',pathname:'/',search:'',hash:''},historyLike:{}});
  await run(app,data,root);
 }finally{
  app?.destroy();
  for(const [k,d] of Object.entries(descriptors))if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];
 }
}

test('destroy before scheduled resume cannot start authentication or alter saved credentials',async()=>{
 let calls=0;
 await withApp(async()=>{calls++;throw new Error('unexpected request');},async(app,data,root)=>{
  await app.mount();app.destroy();const markup=root.innerHTML;
  await new Promise(r=>setTimeout(r,20));
  assert.equal(calls,0);assert.equal(root.innerHTML,markup);assert.deepEqual(JSON.parse(data.get(key)),saved);
 });
});

test('destroy during refresh cannot publish a late rotated credential to the vault',async()=>{
 const request=deferred(),started=deferred();let calls=0;
 await withApp(async(url)=>{calls++;assert.match(String(url),/grant_type=refresh_token/);started.resolve();return request.promise;},async(app,data,root)=>{
  await app.mount();await started.promise;app.destroy();const markup=root.innerHTML;
  request.resolve(response({access_token:'synthetic-new-access',refresh_token:'synthetic-new-refresh',expires_at:2000000000,user:saved.user}));
  await tick();await tick();
  assert.equal(calls,1);assert.deepEqual(JSON.parse(data.get(key)),saved);assert.equal(root.innerHTML,markup);
 });
});

test('reentrant connectivity notification serializes callbacks and preserves final offline state',async()=>{
 const target=new EventTarget(),navigatorLike={onLine:true},gate=deferred();const calls=[];
 target.addEventListener('m26:connectivity',event=>{
  if(event.detail.online){navigatorLike.onLine=false;target.dispatchEvent(new Event('offline'));}
 });
 const stop=observeConnectivity(target,{navigatorLike,onOnline:async()=>{calls.push('online-start');await gate.promise;calls.push('online-end');},onOffline:()=>calls.push('offline')});
 try{target.dispatchEvent(new Event('online'));await tick();assert.deepEqual(calls,['online-start']);gate.resolve();await tick();assert.deepEqual(calls,['online-start','online-end','offline']);}finally{gate.resolve();stop();}
});

test('stop during connectivity notification suppresses callbacks for retired controller',async()=>{
 const target=new EventTarget(),calls=[];let stop;
 target.addEventListener('m26:connectivity',()=>stop());
 stop=observeConnectivity(target,{navigatorLike:{onLine:true},onOnline:()=>calls.push('online')});
 target.dispatchEvent(new Event('online'));await tick();assert.deepEqual(calls,[]);
});

test('same credentials in a new authentication generation do not share old permanent failure',async()=>{
 let current={...saved},owner={},calls=0;const first=deferred(),permanent=[];
 const scope=new EventTarget();
 const svc=createSessionForegroundRefreshCoordinator({scope,documentLike:{visibilityState:'visible'},getSession:()=>current,getSessionOwner:()=>owner,refreshSession:()=>++calls===1?first.promise:true,isPermanentFailure:()=>true,onPermanentFailure:()=>permanent.push('ended')});
 try{
  const old=svc.run('focus');await tick();owner={};current={...saved};
  const fresh=svc.run('focus');await tick();first.reject(new Error('expired'));
  assert.equal(await old,false);assert.equal(await fresh,true);assert.equal(calls,2);assert.deepEqual(permanent,[]);
 }finally{svc.destroy();}
});
