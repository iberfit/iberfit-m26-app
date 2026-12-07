// Tests against the real integrated source. MFA dependencies are deliberately
// simulated; no credentials, network calls or production state are used.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createBrowserKeyValueStore,createMemoryKeyValueStore} from '../src/m26/platform/key-value-store.js';
import {createExecutionRecoveryStore} from '../src/m26/workflows/session-recovery.js';
import {withAuthOperationTimeout} from '../src/m26/app/auth-operation-timeout.js';
const app=readFileSync(new URL('../src/m26/app/application.js',import.meta.url),'utf8');
function section(start,end){const a=app.indexOf(start);assert.notEqual(a,-1);const b=app.indexOf(end,a+start.length);assert.notEqual(b,-1);return app.slice(a,b);}
const helper=section('  let mfaOperationGeneration=0;','  async function refreshSessionIfNeeded(){');
const mfa=section('  async function requestMfaEmailCode(','  function surfaceRetriableSessionFailure(');
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject};}
const factory=new Function('overrides','withAuthOperationTimeout',`
let session={token:'A',user:{id:'A',email:'a@test'},lease:{}},mfaState={kind:'challenge',factorId:'factor',email:'a@test',privilegedRole:'coach',emailOtpAvailable:true},authMode='mfa-challenge',loginBusy=false,emailOtpSession=null,sessionRetryAvailable=false;
const events=[],calls=[],revoked=[];
function hydrationLeaseFor(s){return s?.lease||null}
function authMessage(...args){events.push([session?.token,authMode,...args])}
function qaStage(){} function beginAuthAttempt(){} function postMfaSetupBudgetMs(){return 10000}
const runtime={qaOnly:false},MFA_BACKEND_TIMEOUT_MS=10000;
const store={reset(){calls.push(['reset',session?.token])}};
const transport={
 async authUser(t){calls.push(['user',t]);return {id:session.user.id,email:session.user.email}},
 async requestEmailOtp(email){calls.push(['email',email])},
 async verifyEmailOtp(email,otp){calls.push(['otp',email]);return {token:'OTP-A',user:{id:'A'}}},
 async finalizeEmailAssurance(t,otp){calls.push(['finalize',t,otp]);return {user:{id:session.user.id}}},
 async authAssuranceContext(t){calls.push(['assurance',t]);return {privileged:true,iberfitAssurance:'verified'}},
 async challengeWebAuthn(t,f){calls.push(['challenge',t]);return {type:'request',challengeId:'ch'}},
 async verifyWebAuthn(t,p){calls.push(['verify',t]);return {user:{id:session.user.id},privilegedRole:'coach'}},
 async logout(t){revoked.push(t)},
 ...overrides.transport
};
const refreshSessionIfNeeded=overrides.refresh||async function(){};
const runWebAuthnCeremony=overrides.ceremony||async function(){return {type:'request',credentialResponse:{}}};
const webAuthnSupported=()=>overrides.supported!==false;
const mfaDeviceMode=()=>mfaState?.kind==='challenge'?'mfa-challenge':'mfa-required';
const emailOtpRequestFailureMode=({fallbackMode})=>fallbackMode;
const emailOtpFailureMessage=e=>String(e.message);
const webAuthnFailureRecovery=()=>({});
const surfaceRetriableSessionFailure=(e)=>{calls.push(['recovery',String(e)]);authMode='recoverable-session'};
const setupAuthenticated=overrides.setup||async function(){calls.push(['setup',session?.token])};
${helper}\n${mfa}
return {request:requestMfaEmailCode,verify:verifyMfaEmailCode,web:continueMfaWithWebAuthn,
 state:()=>({session,mfaState,authMode,loginBusy,emailOtpSession,events,calls,revoked}),
 switchAccount(id='B',busy=true){mfaOperationGeneration++;session={token:id,user:{id,email:id+'@test'},lease:{}};mfaState={kind:'challenge',factorId:'new-factor',email:id+'@test',privilegedRole:'coach',emailOtpAvailable:true};authMode='mfa-challenge';loginBusy=busy;emailOtpSession={token:'OTP-'+id}},
 rotate(){session={...session,token:'A2'}},
 invalidate(){mfaOperationGeneration++;loginBusy=false}
};`);
const make=(overrides={})=>factory(overrides,withAuthOperationTimeout);
function barrier(){const entered=deferred(),result=deferred();return {entered:entered.promise,resolve:result.resolve,reject:result.reject,call(){entered.resolve();return result.promise;}};}
const isNew=(x,id='B')=>{assert.equal(x.state().authMode,'mfa-challenge');assert.equal(x.state().loginBusy,true);assert.equal(x.state().mfaState.email,id+'@test');};
test('MFA: old email request cannot repaint another account',async()=>{const b=barrier(),x=make({transport:{requestEmailOtp:b.call}});const p=x.request();await b.entered;x.switchAccount();b.resolve();assert.equal(await p,false);isNew(x)});
test('MFA: stale email error cannot repaint',async()=>{const b=barrier(),x=make({transport:{requestEmailOtp:b.call}});const p=x.request();await b.entered;x.switchAccount();b.reject(Error('old request'));assert.equal(await p,false);isNew(x);assert.ok(x.state().events.every(e=>e[0]==='A'))});
test('MFA: stale OTP must revoke only its own session',async()=>{const b=barrier(),x=make({transport:{verifyEmailOtp:b.call}});const p=x.verify('123456');await b.entered;x.switchAccount();b.resolve({token:'OTP-A',user:{id:'A'}});assert.equal(await p,false);isNew(x);assert.equal(x.state().emailOtpSession.token,'OTP-B');assert.deepEqual(x.state().revoked,['OTP-A']);assert.ok(!x.state().calls.some(c=>c[0]==='finalize'))});
test('MFA: late assurance cannot mount another workspace',async()=>{const b=barrier(),x=make({transport:{finalizeEmailAssurance:b.call}});const p=x.verify('123456');await b.entered;x.switchAccount();b.resolve({user:{id:'B'}});assert.equal(await p,false);isNew(x);assert.ok(!x.state().calls.some(c=>['assurance','reset','setup'].includes(c[0])));assert.equal(x.state().emailOtpSession.token,'OTP-B')});
test('WebAuthn: stale challenge cannot open ceremony',async()=>{const b=barrier();let count=0;const x=make({transport:{challengeWebAuthn:b.call},ceremony:async()=>{count++;return {type:'request',credentialResponse:{}}}});const p=x.web();await b.entered;x.switchAccount();b.resolve({type:'request',challengeId:'ch'});assert.equal(await p,false);assert.equal(count,0);isNew(x)});
test('WebAuthn: stale ceremony cannot verify with new JWT',async()=>{const b=barrier(),x=make({ceremony:b.call});const p=x.web();await b.entered;x.switchAccount();b.resolve({type:'request',credentialResponse:{}});assert.equal(await p,false);assert.ok(!x.state().calls.some(c=>c[0]==='verify'));isNew(x)});
test('WebAuthn: stale error cannot mark new host unsupported',async()=>{const b=barrier(),x=make({ceremony:b.call});const p=x.web();await b.entered;x.switchAccount();b.reject(Error('M26_WEBAUTHN_UNSUPPORTED'));assert.equal(await p,false);assert.notEqual(x.state().mfaState.deviceVerificationUnavailable,true);isNew(x)});
test('MFA: valid rotation preserves operation',async()=>{const b=barrier(),x=make({transport:{requestEmailOtp:b.call}});const p=x.request();await b.entered;x.rotate();b.resolve();assert.equal(await p,true);assert.equal(x.state().authMode,'mfa-email-code');assert.equal(x.state().loginBusy,false)});
test('MFA: new login with same identity retires old operation',async()=>{const b=barrier(),x=make({transport:{requestEmailOtp:b.call}});const p=x.request();await b.entered;x.switchAccount('A');b.resolve();assert.equal(await p,false);isNew(x,'A')});
test('MFA: duplicate request suppressed',async()=>{const b=barrier(),x=make({transport:{requestEmailOtp:b.call}});const p=x.request();await b.entered;assert.equal(await x.request(),false);b.resolve();assert.equal(await p,true)});
test('MFA: valid email OTP path preserved',async()=>{const x=make();assert.equal(await x.verify('123456'),true);assert.ok(x.state().calls.some(c=>c[0]==='setup'));assert.deepEqual(x.state().revoked,['OTP-A']);assert.equal(x.state().loginBusy,false)});
test('WebAuthn: valid path preserved',async()=>{const x=make();assert.equal(await x.web(),true);assert.ok(x.state().calls.some(c=>c[0]==='setup'));assert.equal(x.state().loginBusy,false)});
test('WebAuthn: unsupported host does not dispatch',async()=>{const x=make({supported:false});assert.equal(await x.web(),false);assert.equal(x.state().calls.length,0)});
test('MFA: explicit invalidation retires request',async()=>{const b=barrier(),x=make({transport:{requestEmailOtp:b.call}});const p=x.request();await b.entered;x.invalidate();b.resolve();assert.equal(await p,false);assert.equal(x.state().authMode,'mfa-challenge')});
test('WebAuthn: guard inside deferred backend dispatch',async()=>{const x=make();const p=x.web();x.switchAccount();assert.equal(await p,false);assert.equal(x.state().calls.length,0);isNew(x)});
function webStorage(){const m=new Map();return {get length(){return m.size},key:i=>[...m.keys()][i]??null,getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}}
const browser=()=>createBrowserKeyValueStore({sessionStorageImpl:webStorage(),indexedDBImpl:{}});
function recovery(){let now=new Date('2026-12-06T12:00:00Z');const storage=createMemoryKeyValueStore();const store=createExecutionRecoveryStore({storage,ownerId:'owner',now:()=>now,ttlDays:30});const context={session:{id:'s',clientId:'client'},execution:{id:'e',sessionId:'s',clientId:'client',status:'paused',queue:[{blockId:'b',exerciseId:'x',sets:1}],index:0,setIndex:0,revision:0,accumulatedActiveMs:0}};return {store,storage,context,clock:v=>now=new Date(v)}}
test('storage: capture immutable input at invocation',async()=>{const s=browser(),v={reps:8,load:20};const p=s.set('exercise',v);v.reps=12;assert.equal((await p).reps,8);assert.equal((await s.get('exercise')).reps,8)});
test('storage: capture individual values in queue',async()=>{const s=browser(),v={n:1};const p=s.set('k',v);v.n=2;const q=s.set('k',v);v.n=3;assert.equal((await p).n,1);assert.equal((await q).n,2);assert.equal((await s.get('k')).n,2)});
test('storage: capture key before waiting',async()=>{const s=browser(),key={id:'A',toString(){return this.id}};const p=s.set(key,{n:1});key.id='B';await p;assert.equal((await s.get('A')).n,1);assert.equal(await s.get('B'),undefined)});
test('storage: latest invocation wins',async()=>{const s=browser();await Promise.all([s.set('k',{n:1}),s.set('k',{n:2})]);assert.equal((await s.get('k')).n,2)});
test('recovery: clock rollback preserves load',async()=>{const x=recovery();await x.store.save(x.context);x.clock('2026-12-05T12:00:00Z');assert.equal((await x.store.load('e')).execution.id,'e');assert.ok(await x.storage.get('m26:execution:owner:e'))});
test('recovery: clock rollback preserves list',async()=>{const x=recovery();await x.store.save(x.context);x.clock('2026-12-05T12:00:00Z');assert.equal((await x.store.list()).length,1)});
test('recovery: clock rollback preserves purge',async()=>{const x=recovery();await x.store.save(x.context);x.clock('2026-12-05T12:00:00Z');assert.equal(await x.store.purgeExpired(),0);assert.ok(await x.store.load('e'))});
test('recovery: normal expiry remains',async()=>{const x=recovery();await x.store.save(x.context);x.clock('2027-01-08T12:00:00Z');assert.equal(await x.store.purgeExpired(),1);assert.equal(await x.store.load('e'),null)});
test('recovery: foreign owner cannot see snapshot',async()=>{const x=recovery();await x.store.save(x.context);const other=createExecutionRecoveryStore({storage:x.storage,ownerId:'other',now:()=>new Date('2026-12-06T12:00:00Z')});assert.equal(await other.load('e'),null);assert.equal((await other.list()).length,0);assert.ok(await x.store.load('e'))});
test('recovery: input snapshot has no shared references',async()=>{const x=recovery();const p=x.store.save(x.context);x.context.execution.queue[0].sets=2;await p;assert.equal((await x.store.load('e')).execution.queue[0].sets,1)});
