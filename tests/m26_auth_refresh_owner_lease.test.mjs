import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../src/m26/app/application.js',import.meta.url),'utf8');
const start=source.indexOf('  async function refreshSessionIfNeeded(){');
const end=source.indexOf('  async function fetchCatalog(',start);
assert.ok(start>=0&&end>start,'Execute the real refresh implementation');
const body=source.slice(start,end);
const makeSession=(id,token)=>({
  token:token+'-access',refreshToken:token+'-refresh',user:{id},expiresAt:1,
});
function deferred(){
  let resolve,reject;
  const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});
  return {promise,resolve,reject};
}
function fixture(){
  const calls=[],saved=[],requests=new Map();
  let shared={kind:'untracked'};let retired=0;
  const hydrationSessionLeases=new WeakMap();
  const hydrationLeaseFor=(value)=>{
    if(!hydrationSessionLeases.has(value))hydrationSessionLeases.set(value,Object.freeze({}));
    return hydrationSessionLeases.get(value);
  };
  const state={
    session:null,
    refreshInFlight:null,
    refreshInFlightOwnerSession:null,
    hydrationSessionLeases,hydrationLeaseFor,
    nextExpiry:()=>true,
    transport:{refresh(token){
      calls.push(token);
      const deferredResponse=deferred();
      requests.set(token,deferredResponse);
      return deferredResponse.promise;
    }},
    vault:{save(session){saved.push(session);},sharedSessionState(){return shared;}},
    retireExternalSession(){retired++;state.session=null;},
    Promise,Error,
  };
  const refresh=runInNewContext(body+'\nrefreshSessionIfNeeded',state);
  return {refresh,state,calls,saved,requests,setShared(value){shared=value;},get retired(){return retired;}};
}
const drain=async()=>{await Promise.resolve();await Promise.resolve();};

test('logout while access refresh is pending never restores the old account',async()=>{
  const x=fixture(),a=makeSession('A','a');
  x.state.session=a;
  const old=x.refresh();
  await drain();
  x.state.session=null;
  x.requests.get('a-refresh').resolve(makeSession('A','refreshed-a'));
  await assert.rejects(old,/M26_REFRESH_STALE_SESSION/);
  assert.equal(x.state.session,null);
  assert.deepEqual(x.saved,[]);
  assert.equal(x.state.refreshInFlight,null);
});

test('new account starts a separate refresh and stale A cannot clear B lease',async()=>{
  const x=fixture(),a=makeSession('A','a'),b=makeSession('B','b');
  x.state.session=a;
  const old=x.refresh();
  await drain();
  x.state.session=b;
  const newer=x.refresh();
  await drain();
  assert.deepEqual(x.calls,['a-refresh','b-refresh']);
  x.requests.get('a-refresh').resolve(makeSession('A','old-a'));
  await assert.rejects(old,/M26_REFRESH_STALE_SESSION/);
  assert.equal(x.state.refreshInFlightOwnerSession,b);
  assert.equal(x.state.session,b);
  x.requests.get('b-refresh').resolve(makeSession('B','new-b'));
  const updated=await newer;
  assert.equal(updated.user.id,'B');
  assert.equal(x.state.session,updated);
  assert.deepEqual(x.saved,[updated]);
  assert.equal(x.state.refreshInFlight,null);
});

test('same session refresh storms coalesce and save a single result',async()=>{
  const x=fixture(),a=makeSession('A','a');
  x.state.session=a;
  const lease=x.state.hydrationLeaseFor(a);
  const first=x.refresh(),second=x.refresh();
  await drain();
  assert.deepEqual(x.calls,['a-refresh']);
  const updated=makeSession('A','updated-a');
  x.requests.get('a-refresh').resolve(updated);
  assert.equal(await first,updated);
  assert.equal(await second,updated);
  assert.deepEqual(x.saved,[updated]);
  assert.equal(x.state.hydrationLeaseFor(updated),lease,
    'verified token rotation must preserve hydration lineage');
});

test('relogging the same user retires the old token refresh generation',async()=>{
  const x=fixture(),a=makeSession('A','old');
  x.state.session=a;
  const old=x.refresh();
  await drain();
  const freshLogin=makeSession('A','new-login');
  x.state.session=freshLogin;
  x.requests.get('old-refresh').resolve(makeSession('A','old-result'));
  await assert.rejects(old,/M26_REFRESH_STALE_SESSION/);
  assert.equal(x.state.session,freshLogin);
  assert.deepEqual(x.saved,[]);
});

test('refresh returning a different identity fails closed without saving',async()=>{
  const x=fixture(),a=makeSession('A','a');
  x.state.session=a;
  const old=x.refresh();
  await drain();
  x.requests.get('a-refresh').resolve(makeSession('B','wrong'));
  await assert.rejects(old,/M26_REFRESH_IDENTITY_MISMATCH/);
  assert.equal(x.state.session,a);
  assert.deepEqual(x.saved,[]);
});

test('shared logout retires an active tab even before token expiry',async()=>{
 const x=fixture();x.state.session=makeSession('A','a');x.state.nextExpiry=()=>false;
 x.setShared({kind:'retired'});await assert.rejects(x.refresh(),/M26_REFRESH_STALE_SESSION/);
 assert.equal(x.retired,1);assert.equal(x.state.session,null);assert.deepEqual(x.saved,[]);assert.deepEqual(x.calls,[]);
});
test('cross-tab change after network dispatch cannot persist obsolete identity',async()=>{
 const x=fixture();x.state.session=makeSession('A','a');
 const pending=x.refresh();await drain();x.setShared({kind:'replaced'});
 x.requests.get('a-refresh').resolve(makeSession('A','late'));
 await assert.rejects(pending,/M26_REFRESH_STALE_SESSION/);assert.equal(x.retired,1);assert.deepEqual(x.saved,[]);
});
test('same server session rotation renews via server with latest shared refresh token',async()=>{
 const x=fixture();x.state.session=makeSession('A','a');
 x.setShared({kind:'rotated',session:makeSession('A','latest')});
 const pending=x.refresh();await drain();assert.deepEqual(x.calls,['latest-refresh']);
 x.setShared({kind:'current'});const result=makeSession('A','verified');
 x.requests.get('latest-refresh').resolve(result);
 assert.equal(await pending,result);assert.deepEqual(x.saved,[result]);assert.equal(x.retired,0);
});
test('newer rotation or unreadable shared state does not get overwritten by late successful refresh',async()=>{
 for(const kind of ['rotated','unavailable']){
  const x=fixture();x.state.session=makeSession('A','original');
  const pending=x.refresh();await drain();x.setShared({kind,session:makeSession('A','newer')});
  const result=makeSession('A','verified');x.requests.get('original-refresh').resolve(result);
  assert.equal(await pending,result);assert.deepEqual(x.saved,[]);assert.equal(x.retired,0);
 }
});
test('server response with mismatched session lineage cannot be adopted',async()=>{
 const x=fixture();x.state.session=makeSession('A','original');x.state.vault.verifiesRefreshLineage=()=>false;
 const pending=x.refresh();await drain();x.requests.get('original-refresh').resolve(makeSession('A','other'));
 await assert.rejects(pending,/M26_REFRESH_IDENTITY_MISMATCH/);assert.deepEqual(x.saved,[]);
});

test('external retirement resets obsolete workspace and cancels hydration without touching the shared vault or remote session',()=>{
 const a=source.indexOf('  function retireExternalSession(){');
 const b=source.indexOf('  function finishLogout(',a);
 assert.ok(a>=0&&b>a);
 const effects=[];
 const state={session:makeSession('A','a'),activeApplicationRole:'coach',refreshInFlight:{},refreshInFlightOwnerSession:{},mfaState:{},emailOtpSession:{},
  sessionRetryAvailable:true,authMode:'workspace',loginBusy:true,
  hydrationCoordinator:{cancel:()=>effects.push('cancel')},invalidateAuthAttempt:()=>effects.push('invalidate'),
  destroyControllers:()=>effects.push('destroy'),store:{reset:()=>effects.push('reset')},
  authMessage:()=>effects.push('message'),vault:{sharedSessionState:()=>({kind:'replaced'}),clear:()=>{throw Error('must not touch shared vault');}},
  transport:{logout:()=>{throw Error('must not revoke new session');}},
 };
 const reconcile=runInNewContext(source.slice(a,b)+'\nreconcileSharedSession',state);
 assert.equal(reconcile(),true);assert.equal(state.session,null);assert.equal(state.activeApplicationRole,null);
 assert.equal(state.refreshInFlight,null);assert.equal(state.mfaState,null);assert.equal(state.emailOtpSession,null);
 assert.equal(state.loginBusy,false);assert.equal(state.authMode,'login');
 assert.deepEqual(effects,['cancel','invalidate','destroy','reset','message']);
 assert.equal(reconcile(),false);
});
