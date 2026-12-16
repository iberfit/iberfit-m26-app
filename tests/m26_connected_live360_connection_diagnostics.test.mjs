import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createConnected360ProductionSync} from '../src/m26/wearables/v46-production-sync.js';
import {wearableManualSyncMessage} from '../src/m26/wearables/foreground-sync.js';
const ownerId='11111111-1111-4111-8111-111111111111',clientId='22222222-2222-4222-8222-222222222222',grantId='33333333-3333-4333-8333-333333333333';
function fixture({error=null,granted=['steps'],empty=false,enabled=true,authorized=true}={}){
 const counts={read:0,write:0,refresh:0};let owner={role:'client',ownerId,clientId};
 const scopes=['steps','exerciseSessions'];
 const native={async readLocal(){counts.read++;if(error)throw Error(error);return {ownerId,clientId,provider:'health_connect',persisted:false,metrics:granted,envelope:{schema:'iberfit.connected360.v46.ingest.v1',heartRateDaily:[],exerciseEvidence:[],dailyHealth:empty?[]:[{date:'2026-12-14',steps:4800}]}};},invalidate(){}};
 const sync=createConnected360ProductionSync({native,transport:{
  connected360ProductionCapabilities:async()=>({serverEnabled:enabled}),
  connected360ProductionAuthorizationStatus:async()=>({authorized,grantId,revocationCursor:0,scopes}),
  async importConnected360DailyProduction(){counts.write++;return {ok:true,persisted:true,inserted:1,updated:0,unchanged:0};},
 },getIdentity:()=>owner,getToken:async()=> 'synthetic-unit-token',isOnline:()=>true,refreshState:async()=>{counts.refresh++;}});
 return {sync,counts,changeOwner:()=>{owner={role:'client',ownerId:clientId,clientId};}};
}
test('partial Android grant explicitly identifies missing workout permission after acknowledged daily import',async()=>{
 const {sync,counts}=fixture();const r=await sync.sync();assert.equal(r.ok,true);assert.deepEqual(r.missingPermissions,['exerciseSessions']);assert.equal(counts.write,1);assert.match(wearableManualSyncMessage(r),/Falta el permiso de actividades y entrenamientos/u);sync.destroy();
});
test('empty partial grant also explains missing exercise permission instead of blaming watch',async()=>{
 const {sync,counts}=fixture({empty:true});const r=await sync.sync();assert.equal(r.skipped,'no-recent-observations');assert.deepEqual(r.missingPermissions,['exerciseSessions']);assert.equal(counts.write,0);assert.match(wearableManualSyncMessage(r),/Revisa los permisos de Android/u);sync.destroy();
});
for(const [error,skipped,copy] of [
 ['M26_HEALTH_PERMISSION_REQUIRED','android-permission-required',/Faltan permisos/u],
 ['M26_HEALTH_CONNECT_UPDATE_REQUIRED','health-connect-update-required',/actualizar Health Connect/u],
 ['M26_HEALTH_CONNECT_UNAVAILABLE','health-connect-unavailable',/no está disponible/u],
])test('typed native failure '+skipped+' gives a truthful no-write diagnosis',async()=>{
 const {sync,counts}=fixture({error});const r=await sync.sync();assert.equal(r.skipped,skipped);assert.equal(counts.write,0);assert.equal(counts.refresh,0);assert.match(wearableManualSyncMessage(r),copy);sync.destroy();
});
test('old APK generic failure is not falsely interpreted as a denied permission',async()=>{const {sync,counts}=fixture({error:'M26_HEALTH_PERMISSION_OR_READ_FAILED'});await assert.rejects(sync.sync(),/M26_HEALTH_PERMISSION_OR_READ_FAILED/);assert.equal(counts.write,0);sync.destroy();});
test('release-disabled and absent consent do not call the native reader',async()=>{for(const [input,reason] of [[{enabled:false},'release-disabled'],[{authorized:false},'consent-required']]){const {sync,counts}=fixture(input);assert.equal((await sync.sync()).skipped,reason);assert.equal(counts.read,0);assert.equal(counts.write,0);sync.destroy();}});
test('native diagnostic and retry are separate from permission requests and owner-fenced',()=>{const c=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');assert.match(c,/data-prod-connected360-sync-state/u);assert.match(c,/productionAvailabilityChecks\.set\(wrap,checkAvailability\)/u);assert.match(c,/if\(availabilityRequest\)return availabilityRequest/u);assert.match(c,/paintProductionSyncReceipt\(receipt\)/u);assert.match(c,/await foregroundSync\.trigger\(\{force:true\}\)/u);assert.match(c,/try\{return assertWearableClientContinuity\(expected,qaClientIdentity\(\)\);\}catch\{return false;\}/u);});
