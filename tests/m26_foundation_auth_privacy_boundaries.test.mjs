import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionVault} from '../src/m26/app/session-vault.js';
import {inspectPasswordRecoveryHash,recoveryUrlWithoutFragment} from '../src/m26/app/password-recovery.js';
import {projectIdentityForRole,projectCollectionsForRole,projectEnvironmentForRole,
 projectCanaryForRole,projectRemoteRevisionsForRole,assertClientProjectionSafe} from '../src/m26/security/role-projection.js';

const KEY='iberfit:m26:session:v1',FENCE='iberfit:m26:session-shared:v1';
const session=id=>({token:'fixture-access-'+id,refreshToken:'fixture-refresh-'+id,expiresAt:2000000000,user:{id,email:id+'@example.invalid'}});
function storage(){const data=new Map();return {
 getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,String(value)),removeItem:key=>data.delete(key)
};}
function withBrowserStores(local,initial,run){
 const descriptors=['localStorage','sessionStorage'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]);
 const tab=next=>Object.defineProperty(globalThis,'sessionStorage',{value:next,writable:true,configurable:true});
 try{Object.defineProperty(globalThis,'localStorage',{value:local,configurable:true});tab(initial);run(tab);}
 finally{for(const [name,descriptor] of descriptors)if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}
}
test('first historical session migrates once, another tab cannot resurrect it after logout',()=>{
 const local=storage(),legacyA=storage(),legacyB=storage();
 legacyA.setItem(KEY,JSON.stringify(session('a')));legacyB.setItem(KEY,JSON.stringify(session('a')));
 withBrowserStores(local,legacyA,tab=>{
   assert.deepEqual(createSessionVault().load(),session('a'));
   assert.equal(local.getItem(FENCE),'1');assert.equal(legacyA.getItem(KEY),null);
   assert.equal(createSessionVault().clear(),true);
   tab(legacyB);assert.equal(createSessionVault().load(),null);
   assert.equal(local.getItem(KEY),null);assert.equal(legacyB.getItem(KEY),null);
   createSessionVault().save(session('b'));assert.deepEqual(createSessionVault().load(),session('b'));
 });
});
test('shared vault clear without prior load prevents stale legacy session; no identity stored in fence',()=>{
 const local=storage(),a=storage(),b=storage();
 b.setItem(KEY,JSON.stringify(session('a')));
 withBrowserStores(local,a,tab=>{
   assert.equal(createSessionVault().clear(),true);
   tab(b);assert.equal(createSessionVault().load(),null);
   assert.equal(local.getItem(FENCE),'1');
 });
});
test('readable migration fence blocks stale fallback even when shared storage write probe fails',()=>{
 const local=storage(),tab=storage();local.setItem(FENCE,'1');tab.setItem(KEY,JSON.stringify(session('a')));
 local.setItem=()=>{throw Error('quota');};
 withBrowserStores(local,tab,()=>{assert.equal(createSessionVault().load(),null);assert.equal(tab.getItem(KEY),null);});
});
test('transient credential read failure does not delete valid stored credentials',()=>{
 const local=storage(),original=local.getItem;local.setItem(KEY,JSON.stringify(session('a')));
 let fail=false;local.getItem=key=>{if(fail&&key===KEY)throw Error('temporary');return original(key);};
 const vault=createSessionVault({storage:local});fail=true;assert.equal(vault.load(),null);
 fail=false;assert.deepEqual(vault.load(),session('a'));
});
test('unmarked sessionStorage fallback remains usable when shared storage is inaccessible',()=>{
 const local=storage(),tab=storage();local.setItem=()=>{throw Error('unavailable');};
 withBrowserStores(local,tab,()=>{createSessionVault().save(session('b'));assert.deepEqual(createSessionVault().load(),session('b'));});
});
const nowSeconds=2000000000, opts={nowSeconds};
const valid='#type=recovery&access_token=synthetic-recovery&expires_in=3600';
test('recovery links deny ambiguous credentials, errors, token types and malformed expiries',()=>{
 for(const fragment of [valid+'&refresh_token=a&refresh_token=b',valid+'&error_code=access_denied',
  valid+'&error=access_denied',valid+'&error_description=failed',valid+'&type=invite',
  valid+'&expires_at=invalid',valid+'&expires_at=0',valid+'&token_type=basic',valid+'&refresh_token=%00',
  '#type=invite&access_token=a&expires_at=2000003600&expires_in=wrong',
  '#type=recovery&access_token=a&error_code=otp_expired&error_code=other&expires_in=3600']){
   assert.notEqual(inspectPasswordRecoveryHash(fragment,opts).status,'valid');
 }
});
test('legitimate invitation/recovery and absolute plus relative expiry preserve bounded access only',()=>{
 const correctlyFormed=valid+'&token_type=bearer&refresh_token=synthetic-unused&expires_at=2000003500';
 assert.deepEqual(inspectPasswordRecoveryHash(correctlyFormed,opts),{status:'valid',session:{accessToken:'synthetic-recovery',expiresAt:2000003500,type:'recovery'}});
 assert.equal(inspectPasswordRecoveryHash(valid.replace('recovery&','invite&'),opts).status,'valid');
 assert.equal(inspectPasswordRecoveryHash('#error=access_denied&error_code=otp_expired',opts).status,'expired');
 assert.equal(inspectPasswordRecoveryHash('#route=hoy',opts).status,'none');
});
test('abusive oversized recovery fragment is marked invalid for scrub; unsafe fragment removal path rejected',()=>{
 assert.deepEqual(inspectPasswordRecoveryHash('#access_token='+ 'a'.repeat(38000),opts),{status:'invalid',session:null});
 for(const pathname of ['//other.invalid','/\\other.invalid','/abc#fragment','/a?b'])assert.equal(recoveryUrlWithoutFragment({pathname,search:''}),'/');
 assert.equal(recoveryUrlWithoutFragment({pathname:'/home',search:'?return=1#token'}),'/');
 assert.equal(recoveryUrlWithoutFragment({pathname:'/home',search:'?source=invite'}),'/home?source=invite');
});
const owner='CLIENT-A',other='CLIENT-B',client={id:'USER-A',role:'client',clientId:owner};
test('unknown roles, prototype properties and conflicting client identity never unlock privileged projection',()=>{
 for(const role of ['unknown','constructor','__proto__','toString',null]){
  const bad={id:'USER-A',role,clientId:owner};
  for(const fn of [()=>projectIdentityForRole(bad),()=>projectCollectionsForRole({privateNotes:[{}]},bad),
   ()=>projectEnvironmentForRole({secret:'synthetic'},bad),()=>projectCanaryForRole({},bad),
   ()=>projectRemoteRevisionsForRole({},bad),()=>assertClientProjectionSafe({},bad)])assert.throws(fn,/M26_IDENTITY_REQUIRED/);
 }
 assert.throws(()=>projectCollectionsForRole({},Object.assign(Object.create({role:'coach'}),{id:'USER-A'})),/M26_IDENTITY_REQUIRED/);
 const conflicted={...client,client_id:other};
 assert.throws(()=>projectIdentityForRole(conflicted),/M26_CLIENT_IDENTITY_REQUIRED/);
 assert.throws(()=>projectCollectionsForRole({},conflicted),/M26_CLIENT_IDENTITY_REQUIRED/);
 assert.deepEqual(projectIdentityForRole({...client,role:'Cliente',client_id:owner}).clientId,owner);
});
test('all wrapper/body ownership aliases must agree for Client without affecting Coach',()=>{
 const records={clients:[{id:owner,name:'own'},{id:owner,body:{id:other,name:'private'}},null],
  clientProfiles:[{id:'profile-a',clientId:owner},{id:'profile-b',clientId:owner,body:{client_id:other}}],
  reports:[{id:'good',clientId:owner,status:'published'},{id:'conflict',clientId:owner,status:'published',body:{client_id:other}}],
  habits:[{id:'good-habit',client_id:owner},{id:'bad-habit',clientId:owner,body:{clienteId:other}}]};
 const p=projectCollectionsForRole(records,client);
 assert.deepEqual(p.clients.map(x=>x.id),[owner]);assert.deepEqual(p.clientProfiles.map(x=>x.id),['profile-a']);
 assert.deepEqual(p.reports.map(x=>x.id),['good']);assert.deepEqual(p.habits.map(x=>x.id),['good-habit']);
 assert.equal(assertClientProjectionSafe(p,client),true);
 assert.throws(()=>assertClientProjectionSafe({reports:[records.reports[1]]},client),/CROSS_SCOPE_EXPOSED/);
 assert.deepEqual(projectCollectionsForRole(records,{id:'COACH',role:'coach'}),records);
});
test('contradictory visibility and publication aliases are denied; historical public synonyms remain valid',()=>{
 const records={reports:[
  {id:'published',clientId:owner,status:'published',body:{estado:'publicado'}},
  {id:'draft',clientId:owner,status:'published',body:{estado:'borrador'}},
  {id:'visibility',clientId:owner,status:'published',visibleToClient:true,body:{visible_to_client:false}},
  {id:'bad-value',clientId:owner,status:'published',visibleToClient:'ambiguous'}],
  habits:[{id:'visible',clientId:owner},{id:'hidden',clientId:owner,visibleToClient:true,body:{client_visible:false}}]};
 const p=projectCollectionsForRole(records,client);
 assert.deepEqual(p.reports.map(x=>x.id),['published']);assert.deepEqual(p.habits.map(x=>x.id),['visible']);
 assert.equal(assertClientProjectionSafe(p,client),true);
});

const jwt=(id,serverSession,revision)=>'fixture.'+Buffer.from(JSON.stringify({sub:id,session_id:serverSession,iat:revision})).toString('base64url')+'.fixture';
const jwtSession=(id,serverSession,revision)=>({...session(id),token:jwt(id,serverSession,revision),refreshToken:'fixture-refresh-'+revision});
test('shared authority distinguishes a rotation, new login for same user, and logout without trusting event values',()=>{
 const local=storage(),tabA=storage(),tabB=storage(),a=jwtSession('a','server-a',1);
 withBrowserStores(local,tabA,tab=>{
  const first=createSessionVault();first.save(a);
  assert.equal(first.sharedSessionState(a).kind,'current');
  tab(tabB);const other=createSessionVault();
  const rotated=jwtSession('a','server-a',2);
  other.save(rotated);
  assert.deepEqual(first.sharedSessionState(a),{kind:'rotated',session:rotated});
  assert.equal(first.verifiesRefreshLineage(a,rotated),true);
  const fresh=jwtSession('a','new-server-session',3);other.save(fresh);
  assert.equal(first.sharedSessionState(a).kind,'replaced');
  assert.equal(first.verifiesRefreshLineage(a,fresh),false);
  assert.equal(first.verifiesRefreshLineage(a,session('a')),false);
  other.clear();assert.equal(first.sharedSessionState(a).kind,'retired');
 });
});
test('storage watcher filters unrelated storage and keys, re-reads authority, and removes listener',()=>{
 const local=storage(),tabA=storage(),tabB=storage(),a=jwtSession('a','server-a',1),listeners=new Map();
 const scope={addEventListener:(key,fn)=>listeners.set(key,fn),removeEventListener:(key,fn)=>{if(listeners.get(key)===fn)listeners.delete(key);}};
 withBrowserStores(local,tabA,tab=>{
  const first=createSessionVault();first.save(a);
  const statuses=[];const stop=first.watchSharedSession(scope,()=>statuses.push(first.sharedSessionState(a).kind));
  const emit=event=>listeners.get('storage')?.(event);
  tab(tabB);const other=createSessionVault();
  emit({storageArea:tabA,key:KEY,newValue:null});emit({storageArea:local,key:'theme',newValue:null});
  assert.deepEqual(statuses,[]);
  other.save(jwtSession('b','server-b',2));
  emit({storageArea:local,key:KEY,newValue:JSON.stringify(a)});
  assert.deepEqual(statuses,['replaced']);
  other.clear();emit({storageArea:local,key:null});
  assert.deepEqual(statuses,['replaced','retired']);
  stop();assert.equal(listeners.size,0);emit({storageArea:local,key:KEY});assert.equal(statuses.length,2);
 });
});
test('temporary shared storage read failure is distinct from confirmed logout',()=>{
 const local=storage(),tab=storage(),a=jwtSession('a','server-a',1),read=local.getItem;
 withBrowserStores(local,tab,()=>{
  const vault=createSessionVault();vault.save(a);
  local.getItem=key=>{if(key===KEY)throw Error('read denied');return read(key);};
  assert.deepEqual(vault.sharedSessionState(a),{kind:'unavailable'});
  local.getItem=read;assert.equal(vault.sharedSessionState(a).kind,'current');
 });
});
