import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createConnected360ProductionSync} from '../src/m26/wearables/v46-production-sync.js';
import {createConnected360SummaryReader} from '../src/m26/wearables/v46-production-summary.js';
import {createConnected360V46ProdNativeChannel,isConnected360ProdNativeAvailable}
  from '../src/m26/wearables/v46-prod-native-channel.js';

const OWNER='11111111-1111-4111-8111-111111111111';
const CLIENT='22222222-2222-4222-8222-222222222222';
const GRANT='33333333-3333-4333-8333-333333333333';
const observed='2026-10-12T14:00:00Z';
const clock=Date.parse(observed);
function fixture({
  enabled=true,authorized=true,scopes=['generalHeartRate','exerciseSessions'],
  switchOwnerOnRead=false,midreadRevoke=false,refreshState=async()=>{},onPersisted=()=>{},switchOwnerOnAck=false,
}={}){
  let identity={role:'client',ownerId:OWNER,clientId:CLIENT};
  let state={authorized,grantId:authorized?GRANT:null,revocationCursor:0,scopes};
  const writes=[],events=[];
  const data={schema:'iberfit.connected360.v46.ingest.v1',
    heartRateDaily:[{date:'2026-10-12',aggregationTimeZone:'America/Santiago',
      windowStartedAt:'2026-10-12T03:00:00Z',windowEndedAt:observed,
      acquiredAt:observed,sampleCount:700,minBpm:53,maxBpm:171}],
    exerciseEvidence:[{observationKey:'a'.repeat(64),sport:'running',
      startedAt:'2026-10-12T10:00:00Z',endedAt:'2026-10-12T10:45:00Z',
      acquiredAt:observed,heartRateSamples:25,avgBpm:130,minBpm:100,maxBpm:155,
      distanceMeters:6000}],
  };
  const transport={
    connected360ProductionCapabilities:async()=>{
      events.push('capabilities');
      return {ok:true,serverEnabled:enabled};
    },
    connected360ProductionAuthorizationStatus:async()=>{
      events.push('status');
      return {...state,scopes:[...state.scopes]};
    },
    authorizeConnected360Production:async(_token,{expectedCursor,expectedGrant,scopes})=>{
      events.push('authorize');
      assert.equal(expectedCursor,0);
      assert.equal(expectedGrant,state.grantId);
      state={authorized:true,grantId:GRANT,revocationCursor:0,
        scopes:[...new Set([...state.scopes,...scopes])]};
      return {ok:true,provider:'health_connect',grantId:GRANT,
        revocationCursor:0,scopes:[...state.scopes]};
    },
    importConnected360Production:async(_token,grant,payload)=>{
      events.push('import');
      writes.push({grant,payload});
      if(switchOwnerOnAck)identity={...identity,ownerId:'44444444-4444-4444-8444-444444444444'};
      return {ok:true,persisted:true,automatic:false,inserted:
        payload.heartRateDaily.length+payload.exerciseEvidence.length,
        updated:0,unchanged:0};
    },
  };
  const native={
    readLocal:async({metrics})=>{
      events.push('read');
      if(switchOwnerOnRead)identity={...identity,ownerId:'44444444-4444-4444-8444-444444444444'};
      if(midreadRevoke)state={...state,authorized:false,grantId:null,scopes:[]};
      return {ownerId:OWNER,clientId:CLIENT,provider:'health_connect',
        persisted:false,metrics,envelope:data};
    },
    invalidate:()=>events.push('invalidate'),
    destroy:()=>events.push('destroy'),
  };
  const api=createConnected360ProductionSync({
    transport,native,getIdentity:()=>identity,
    getToken:async()=> 'synthetic-production-JWT-for-unit-tests',
    isOnline:()=>true,now:()=>clock,refreshState,onPersisted,
  });
  return {api,events,writes,setState:x=>{state=x;}};
}
test('production refuses to authorize or ingest if the server rollout switch is off',async()=>{
  const x=fixture({enabled:false,authorized:false,scopes:[]});
  await assert.rejects(x.api.authorize(['generalHeartRate']),/NOT_ACTIVATED/u);
  const out=await x.api.sync();
  assert.equal(out.skipped,'release-disabled');
  assert.equal(x.writes.length,0);
  x.api.destroy();
});
test('production never falls back to the QA-only provider status guard',async()=>{
  const x=fixture({authorized:false,scopes:[]});
  await x.api.authorize(['steps']);
  assert.deepEqual(x.events.slice(0,3),['capabilities','status','authorize']);
  x.api.destroy();
});
test('first-day user consent is independent from Android OS read',async()=>{
  const x=fixture({authorized:false,scopes:[]});
  await x.api.authorize(['generalHeartRate','exerciseSessions']);
  assert.equal(x.events.includes('read'),false);
  const out=await x.api.sync();
  assert.equal(out.ok,true);
  assert.equal(out.inserted,2);
  assert.equal(x.writes[0].grant,GRANT);
  assert.equal(x.writes[0].payload.schema,'iberfit.connected360.v46.ingest.v1');
  assert.ok(x.events.indexOf('authorize')<x.events.indexOf('read'));
  x.api.destroy();
});
test('exercise-only consent never transmits pulse data',async()=>{
  const x=fixture({scopes:['exerciseSessions']});
  const out=await x.api.sync();
  assert.equal(out.inserted,1);
  assert.equal(x.writes[0].payload.heartRateDaily.length,0);
  const exercise=x.writes[0].payload.exerciseEvidence[0];
  for(const field of ['heartRateSamples','avgBpm','minBpm','maxBpm'])
    assert.equal(Object.hasOwn(exercise,field),false);
  x.api.destroy();
});
test('revocation while OS is reading blocks late backend writes',async()=>{
  const x=fixture({midreadRevoke:true});
  await assert.rejects(x.api.sync(),/CONSENT_REVOKED/u);
  assert.equal(x.writes.length,0);
  x.api.destroy();
});
test('switching user while reading cannot export data into next client',async()=>{
  const x=fixture({switchOwnerOnRead:true});
  await assert.rejects(x.api.sync(),/OWNER_CHANGED/u);
  assert.equal(x.writes.length,0);
  x.api.destroy();
});
test('background invalidation permits a subsequent read, unlike logout',async()=>{
  const x=fixture();
  x.api.invalidate();
  assert.ok(x.events.includes('invalidate'));
  const out=await x.api.sync();
  assert.equal(out.ok,true);
  x.api.destroy();
  assert.ok(x.events.includes('destroy'));
  await assert.rejects(x.api.sync(),/DISPOSED/u);
});
test('native channel is pinned to production HTTPS and a private bridge',()=>{
  const base={IBERFIT_CONNECTED360_NATIVE:{postMessage(){},addEventListener(){}},
    location:{origin:'https://app.iberfit.cl'}};
  assert.equal(isConnected360ProdNativeAvailable(base),true);
  assert.equal(isConnected360ProdNativeAvailable({
    ...base,location:{origin:'https://m26-canary.iberfit.cl'},
  }),false);
  assert.equal(isConnected360ProdNativeAvailable({
    ...base,location:{origin:'http://app.iberfit.cl'},
  }),false);
  assert.equal(typeof createConnected360V46ProdNativeChannel,'function');
});
test('production migration enforces closed-by-default, owner scope and erased data',()=>{
  const sql=readFileSync(new URL('../supabase/migrations/20261012160000_connected360_production_native_e2e_macro.sql',import.meta.url),'utf8');
  for(const x of ['m26_wearable_v46_authorize_prod_v1','m26_wearable_v46_import_prod_v1',
    'm26_wearable_v46_release_control_prod','m26_wearable_v46_cleanup_prod_v1',
    'M26_V46_WORKOUT_HR_SCOPE_DENIED','M26_V46_PRODUCTION_DISABLED','M26_V46_GRANT_REVOKED'])
    assert.ok(sql.includes(x),x);
  assert.match(sql,/enabled boolean NOT NULL DEFAULT false/u);
  assert.match(sql,/FORCE ROW LEVEL SECURITY/u);
  assert.match(sql,/REVOKE ALL ON FUNCTION[\s\S]*FROM PUBLIC,anon/u);
  assert.doesNotMatch(sql,/grant insert on table public\.m26_wearable_/iu);
  assert.doesNotMatch(sql,/source_identity_verified\s*=\s*true/iu);
});

test('production client observation read model is owner-only and does not infer resting HR',()=>{
  const sql=readFileSync(new URL('../supabase/migrations/20261012160000_connected360_production_native_e2e_macro.sql',import.meta.url),'utf8');
  const start=sql.indexOf('CREATE OR REPLACE FUNCTION public.m26_wearable_v46_my_summary_prod_v1()');
  const end=sql.indexOf('$my_summary$;',start);
  assert.ok(start>=0&&end>start);
  const func=sql.slice(start,end);
  assert.match(func,/public\.iberfit_require_privileged_assurance_v65d/u);
  assert.match(func,/auth\.uid\(\)/u);
  assert.match(func,/public\.iberfit_client_id\(\)/u);
  assert.match(func,/owner_user_id=v_owner AND client_id=v_client/g);
  assert.match(func,/'restingHeartRate',null/u);
  assert.match(func,/'linkedToTraining',false/u);
  assert.match(sql,/REVOKE ALL ON FUNCTION public\.m26_wearable_v46_my_summary_prod_v1\(\) FROM PUBLIC,anon/u);
  const t=readFileSync(new URL('../src/m26/supabase-transport.js',import.meta.url),'utf8');
  assert.match(t,/async function connected360ProductionSummary\(token\)/u);
  assert.match(t,/assertConnected360Production\(\)/u);
  assert.match(t,/r\.restingHeartRate!==null/u);
});
test('client UI renders observations only for original signed-in owner and differentiates FC reposo',()=>{
  const c=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  assert.match(c,/expected\.ownerId===current\.ownerId&&expected\.clientId===current\.clientId/u);
  assert.match(c,/requestEpoch===productionSummaryEpoch/u);
  assert.match(c,/Connected360ProductionSummary|connected360ProductionSummary/u);
  const formatter=readFileSync(new URL('../src/m26/wearables/v46-production-summary.js',import.meta.url),'utf8');
  assert.match(c,/formatConnected360ProductionSummary/u);
  assert.match(formatter,/FC general no equivale a FC en reposo/u);
  assert.match(c,/qaV46Importer\.destroy\(\)/u);
});

test('foreground restart never joins an invalidated native-sync promise',async()=>{
  let releaseToken;
  let first=true;
  const blocked=new Promise(resolve=>{releaseToken=resolve;});
  const writes=[];
  const identity={role:'client',ownerId:OWNER,clientId:CLIENT};
  const scopes=['generalHeartRate'];
  const transport={
    connected360ProductionCapabilities:async()=>({serverEnabled:true}),
    connected360ProductionAuthorizationStatus:async()=>({authorized:true,grantId:GRANT,revocationCursor:0,scopes}),
    importConnected360Production:async()=>{writes.push('write');return {inserted:1,updated:0,unchanged:0};},
  };
  const native={readLocal:async()=>({
    provider:'health_connect',ownerId:OWNER,clientId:CLIENT,persisted:false,metrics:scopes,
    envelope:{schema:'iberfit.connected360.v46.ingest.v1',
      heartRateDaily:[{date:'2026-10-12',sampleCount:1}],exerciseEvidence:[]},
  }),invalidate:()=>{}};
  const api=createConnected360ProductionSync({transport,native,getIdentity:()=>identity,
    getToken:()=>first?(first=false,blocked):Promise.resolve('valid-token'),
    isOnline:()=>true,refreshState:async()=>{}});
  const old=api.sync();
  api.invalidate();
  assert.equal((await api.sync()).ok,true);
  releaseToken('valid-token');
  await assert.rejects(old,/M26_V46_PROD_ABORTED/u);
  assert.equal(writes.length,1);
  api.destroy();
});

test('future running, power and recovery variables stay ungranted even with OS scope',async()=>{
  const {CONNECTED360_METRIC_CATALOGUE,CONNECTED360_RELEASED_V46_SCOPES,
    evaluateConnected360V46Scope}=await import('../src/m26/wearables/measurement-capability-contract.js');
  assert.deepEqual(CONNECTED360_RELEASED_V46_SCOPES,['generalHeartRate','exerciseSessions']);
  for(const key of ['runningPace','runningCadence','runningIntervals','trainingLoad',
    'heartRateVariability','cyclingPower','recoveryContext']){
    assert.equal(CONNECTED360_METRIC_CATALOGUE[key].stage,'future');
    assert.equal(evaluateConnected360V46Scope(key,{
      explicitConsent:[key],osPermission:[key],releaseEnabled:true,
    }).reason,'requires-independent-release');
  }
  assert.equal(evaluateConnected360V46Scope('generalHeartRate',{
    explicitConsent:['generalHeartRate'],osPermission:['generalHeartRate'],releaseEnabled:true,
  }).allowed,true);
  assert.equal(evaluateConnected360V46Scope('exerciseSessions',{
    explicitConsent:['exerciseSessions'],osPermission:[],releaseEnabled:true,
  }).reason,'os-permission-required');
});

test('Android production UI hides diagnostic chrome and handles broken network/TLS',()=>{
  const kotlin=readFileSync(new URL('../native/android-host/phone-app/src/main/java/cl/iberfit/m26/phone/Connected360SecureWebViewActivity.kt',import.meta.url),'utf8');
  assert.match(kotlin,/if \(!production\) root\.addView\(permissions\)/u);
  assert.match(kotlin,/visibility = if \(production\) View\.GONE else View\.VISIBLE/u);
  assert.match(kotlin,/override fun onReceivedError\(/u);
  assert.match(kotlin,/"health\.readDaily" -> \{[\s\S]{0,300}if \(production\)/u);
  assert.match(kotlin,/"health\.permissions" ->/u);
  assert.match(kotlin,/Error de certificado TLS\. Canal bloqueado\./u);
});

test('Android Release verifies a self-signed AAB using its protected trust anchor',()=>{
  const workflow=readFileSync(new URL('../.github/workflows/connected360-android-production-release.yml',import.meta.url),'utf8');
  assert.match(workflow,/jarsigner -verify -strict \\\n\s+-keystore "\$IBERFIT_ANDROID_RELEASE_KEYSTORE_PATH" \\\n\s+-storepass "\$IBERFIT_ANDROID_RELEASE_STORE_PASSWORD" \\\n\s+"\$AAB"/u);
  assert.doesNotMatch(workflow,/^\s+jarsigner -verify -strict "\$AAB"$/mu);
  assert.match(workflow,/apksigner" verify --verbose --print-certs "\$APK"/u);
  assert.match(workflow,/test -s "\$APK" && test -s "\$AAB"/u);
  assert.match(workflow,/grep -F "package: name='cl\.iberfit\.m26'"/u);
});

test('one-click native consent requests only the explicit scope set from Android',()=>{
  const requests=[];
  const scope={
    location:{origin:'https://app.iberfit.cl'},
    crypto:{randomUUID:()=> 'abcd1234-1234-4234-8234-123456789abc'},
    IBERFIT_CONNECTED360_NATIVE:{
      postMessage(value){requests.push(JSON.parse(value));},
      addEventListener(){},removeEventListener(){},
    },
  };
  const channel=createConnected360V46ProdNativeChannel({
    scope,getIdentity:()=>({role:'client',clientId:CLIENT,ownerId:OWNER}),
    getToken:async()=> 'test-only-jwt',
  });
  channel.requestPermissions(['generalHeartRate']);
  assert.deepEqual(requests.at(-1).metrics,['generalHeartRate']);
  assert.equal(requests.at(-1).action,'health.permissions');
  channel.requestPermissions(['exerciseSessions']);
  assert.deepEqual(requests.at(-1).metrics,['exerciseSessions']);
  assert.throws(()=>channel.requestPermissions(['generalHeartRate','generalHeartRate']),
    /M26_V46_PROD_METRICS_INVALID/u);
  channel.requestPermissions(['sleepMinutes']);
  assert.deepEqual(requests.at(-1).metrics,['sleepMinutes']);
  channel.requestPermissions(['generalHeartRate','exerciseSessions','steps']);
  assert.deepEqual(requests.at(-1).metrics,
    ['generalHeartRate','exerciseSessions','steps']);
  assert.throws(()=>channel.requestPermissions(['recoveryContext']),
    /M26_V46_PROD_METRICS_INVALID/u);
  assert.throws(()=>channel.requestPermissions([
    'generalHeartRate','exerciseSessions','steps','sleepMinutes',
    'restingHeartRate','recoveryContext']),
    /M26_V46_PROD_METRICS_INVALID/u);
  channel.requestPermissions(); // manual permission management
  assert.deepEqual(requests.at(-1).metrics,[]);
  channel.destroy();
});

test('Android production resumes the authenticated sync only on return from its OS prompt',()=>{
  const kotlin=readFileSync(new URL('../native/android-host/phone-app/src/main/java/cl/iberfit/m26/phone/Connected360SecureWebViewActivity.kt',import.meta.url),'utf8');
  const ui=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  const permissionUi=readFileSync(new URL('../native/android-host/phone-app/src/main/java/cl/iberfit/m26/phone/Connected360HealthPermissionsActivity.kt',import.meta.url),'utf8');
  assert.match(kotlin,/healthPermissionReturnPending = true/u);
  assert.match(kotlin,/Connected360V46PermissionPolicy\.parseScopes\(values\)/u);
  assert.match(kotlin,/next\.putStringArrayListExtra\(/u);
  assert.match(kotlin,/m26:native-health-permissions-returned/u);
  assert.match(permissionUi,/Connected360V46PermissionPolicy\.osPermissions\(scopes\) - already/u);
  assert.match(permissionUi,/permissionLauncher\.launch\(missing\)/u);
  assert.match(permissionUi,/if \(firstDayScopes != null\)/u);
  assert.match(ui,/await productionSync\.authorize\(scopes\)/u);
  assert.match(ui,/productionNative\.requestPermissions\(scopes\)/u);
  assert.match(ui,/onNativeHealthPermissionsReturned/u);
  assert.match(ui,/requestForegroundSync\(\{force:true\}\)/u);
  assert.doesNotMatch(ui,/await productionSync\.sync\(\);\s*if\(note\)/u);
});

test('signed native host schedules the first automatic sync only after authenticated client boot',()=>{
  const app=readFileSync(new URL('../src/m26/app/application.js',import.meta.url),'utf8');
  assert.match(app,/isConnected360ProdNativeAvailable\(globalThis\)/u);
  assert.match(app,/wearables\.mount\(\{syncInitial:false\}\)/u);
  assert.match(app,/store\.getSessionActorSnapshot\(\)\.identity\?\.role==='client'/u);
  assert.match(app,/wearables\.queueNativeInitialSync\(\)/u);
  const wearable=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  assert.match(wearable,/requestForegroundSync\(\{force:true\}\)/u);
  assert.match(wearable,/productionSync\.sync\(\{signal\}\)/u);
  assert.match(wearable,/queueNativeInitialSync:\(\)=>\{/u);
});

test('Android Release handoff never touches uninitialized Bluetooth-only lifecycle resources',()=>{
  const kotlin=readFileSync(new URL('../native/android-host/phone-app/src/main/java/cl/iberfit/m26/phone/PhoneMainActivity.kt',import.meta.url),'utf8');
  assert.match(kotlin,/if \(\(applicationInfo\.flags and android\.content\.pm\.ApplicationInfo\.FLAG_DEBUGGABLE\) == 0\) \{/u);
  assert.match(kotlin,/startActivity\(android\.content\.Intent\(this, Connected360SecureWebViewActivity::class\.java\)\)/u);
  assert.match(kotlin,/if \(::discovery\.isInitialized\) discovery\.stopScan\(\)/u);
  const destroy=kotlin.slice(kotlin.indexOf('override fun onDestroy()'));
  assert.match(destroy,/if \(::dataLayer\.isInitialized\) \{[\s\S]*?val id = executionId[\s\S]*?if \(id != null\) dataLayer.sendCommand\("stop", id\) \{ confirmed ->[\s\S]*?dataLayer.stopListening\(\)[\s\S]*?\} else dataLayer.stopListening\(\)/u);
  assert.doesNotMatch(kotlin,/^\s+discovery\.stopScan\(\)\s*\n\s+dataLayer\.stopListening\(\)/mu);
});

test('incremental workout sweep resumes only after confirmed batch, retries failure and returns to recent window',async()=>{
  const cursors=['11111111-aaaa-4aaa-8aaa-111111111111','22222222-bbbb-4bbb-8bbb-222222222222'];
  const reads=[],writes=[];
  let fail=true,revocationCursor=0,scope=['exerciseSessions'];
  const data=key=>({schema:'iberfit.connected360.v46.ingest.v1',heartRateDaily:[],exerciseEvidence:[
    {observationKey:key.repeat(64),sport:'running',startedAt:'2026-10-12T10:00:00Z',
      endedAt:'2026-10-12T10:30:00Z',acquiredAt:observed},
  ]});
  const api=createConnected360ProductionSync({
    transport:{connected360ProductionCapabilities:async()=>({serverEnabled:true}),
      connected360ProductionAuthorizationStatus:async()=>({authorized:true,grantId:GRANT,revocationCursor,scopes:scope}),
      importConnected360Production:async(_token,_grant,rows)=>{
        writes.push(rows.exerciseEvidence[0].observationKey);
        if(fail&&rows.exerciseEvidence[0].observationKey==='b'.repeat(64)){
          fail=false;throw Error('network');
        }
        return {ok:true,persisted:true,inserted:1,updated:0,unchanged:0};
      }},
    native:{readLocal:async options=>{
      reads.push({...options});
      const cursor=options.workoutCursor;
      return {provider:'health_connect',ownerId:OWNER,clientId:CLIENT,persisted:false,metrics:scope,
        envelope:data(cursor===cursors[0]?'b':cursor===cursors[1]?'c':'a'),
        workoutPage:{days:options.workoutHistoryDays,nextCursor:cursor===cursors[0]?cursors[1]:cursor===cursors[1]?null:cursors[0]}};
    },invalidate(){}},
    getIdentity:()=>({role:'client',ownerId:OWNER,clientId:CLIENT}),
    getToken:async()=> 'synthetic-token-for-test',now:()=>clock,isOnline:()=>true,
  });
  assert.equal((await api.sync()).workoutHistoryPending,true);
  api.invalidate(); // ordinary foreground transition does not discard acknowledged progress
  await assert.rejects(api.sync(),/network/u);
  assert.equal((await api.sync()).workoutHistoryPending,true);
  assert.equal((await api.sync()).workoutHistoryPending,false);
  await api.sync();
  assert.deepEqual(reads.map(r=>[r.workoutHistoryDays,r.workoutCursor??null]),
    [[30,null],[30,cursors[0]],[30,cursors[0]],[30,cursors[1]],[7,null]]);
  revocationCursor++;
  await api.sync();
  assert.deepEqual([reads.at(-1).workoutHistoryDays,reads.at(-1).workoutCursor??null],[30,null]);
  api.destroy();
});
test('empty page and partial receipt cannot silently lose an exercise continuation',async()=>{
  const cursor='11111111-aaaa-4aaa-8aaa-111111111111';
  const reads=[];let invalidReceipt=true;
  const api=createConnected360ProductionSync({
    transport:{connected360ProductionCapabilities:async()=>({serverEnabled:true}),
      connected360ProductionAuthorizationStatus:async()=>({authorized:true,grantId:GRANT,revocationCursor:0,scopes:['exerciseSessions']}),
      importConnected360Production:async()=>({ok:true,persisted:true,inserted:invalidReceipt?0:1,updated:0,unchanged:0})},
    native:{readLocal:async options=>{
      reads.push(options);
      return {provider:'health_connect',ownerId:OWNER,clientId:CLIENT,persisted:false,metrics:['exerciseSessions'],
        envelope:{schema:'iberfit.connected360.v46.ingest.v1',heartRateDaily:[],
          exerciseEvidence:options.workoutCursor?[{observationKey:'a'.repeat(64)}]:[]},
        workoutPage:{days:options.workoutHistoryDays,nextCursor:options.workoutCursor?null:cursor}};
    },invalidate(){}},
    getIdentity:()=>({role:'client',ownerId:OWNER,clientId:CLIENT}),
    getToken:async()=> 'synthetic-token-for-test',now:()=>clock,isOnline:()=>true,
  });
  assert.equal((await api.sync()).workoutHistoryPending,true);
  await assert.rejects(api.sync(),/HISTORY_ACK_INVALID/u);
  invalidReceipt=false;
  assert.equal((await api.sync()).workoutHistoryPending,false);
  assert.deepEqual(reads.map(r=>r.workoutCursor??null),[null,cursor,cursor]);
  api.destroy();
});

test('native history extension accepts legacy initial replies but rejects mismatched or missing continuation metadata',async()=>{
  const cursor='11111111-aaaa-4aaa-8aaa-111111111111';
  let page,listener,requests=[],id=0;
  const scope={location:{origin:'https://app.iberfit.cl'},
    crypto:{randomUUID:()=>('abcd1234-1234-4234-8234-'+String(++id).padStart(12,'0'))},
    setTimeout,clearTimeout,
    IBERFIT_CONNECTED360_NATIVE:{
      addEventListener(_event,fn){listener=fn;},removeEventListener(){listener=null;},
      postMessage(raw){
        const request=JSON.parse(raw);requests.push(request);
        if(request.action!=='health.readV46')return;
        listener({data:JSON.stringify({schema:'iberfit.connected360.native.v46.local.v1',
          requestId:request.requestId,provider:'health_connect',persisted:false,automatic:false,
          grantedMetrics:['exerciseSessions'],envelope:{schema:'iberfit.connected360.v46.ingest.v1',
            heartRateDaily:[],exerciseEvidence:[]},...(page===undefined?{}:{workoutPage:page})})});
      }
    }};
  const channel=createConnected360V46ProdNativeChannel({scope,
    getIdentity:()=>({role:'client',ownerId:OWNER,clientId:CLIENT}),
    getToken:async()=> 'synthetic-token-for-test',now:()=>clock});
  const first={metrics:['exerciseSessions'],workoutHistoryDays:30};
  assert.equal((await channel.readLocal(first)).workoutPage,undefined);
  page={days:30,nextCursor:cursor};
  assert.equal((await channel.readLocal(first)).workoutPage.nextCursor,cursor);
  assert.equal(requests.at(-1).workoutHistoryDays,30);
  await assert.rejects(channel.readLocal({...first,workoutCursor:cursor}),/RESPONSE_INVALID/u);
  page={days:7,nextCursor:null};
  await assert.rejects(channel.readLocal({...first,workoutCursor:cursor}),/RESPONSE_INVALID/u);
  page=undefined;
  await assert.rejects(channel.readLocal({...first,workoutCursor:cursor}),/CURSOR_INVALID/u);
  page={days:30,nextCursor:null};
  assert.equal((await channel.readLocal({...first,workoutCursor:cursor})).workoutPage.nextCursor,null);
  assert.equal(requests.at(-1).workoutCursor,cursor);
  await assert.rejects(channel.readLocal({metrics:['steps'],workoutHistoryDays:30}),/HISTORY_REQUEST_INVALID/u);
  channel.destroy();
});

test('workout-only continuation never rereads daily observations or rehydrates for an unchanged replay',async()=>{
  const cursor='11111111-aaaa-4aaa-8aaa-111111111111';
  const scopes=['generalHeartRate','exerciseSessions','steps'];
  let dailyWrites=0,exerciseWrites=0,refreshes=0,repeatDaily=false;
  const nativeSource=readFileSync(new URL('../native/android-host/phone-app/src/main/java/cl/iberfit/m26/phone/Connected360SecureWebViewActivity.kt',import.meta.url),'utf8');
  assert.match(nativeSource,/val includeDaily = cursorHandle == null/u);
  assert.match(nativeSource,/val daily = if \(includeDaily && "generalHeartRate" in allowed\)/u);
  assert.match(nativeSource,/val healthDaily = if \(includeDaily && allowed.any/u);
  assert.match(nativeSource,/includeHeartRate = "generalHeartRate" in allowed/u);
  const api=createConnected360ProductionSync({
    transport:{connected360ProductionCapabilities:async()=>({serverEnabled:true}),
      connected360ProductionAuthorizationStatus:async()=>({authorized:true,grantId:GRANT,revocationCursor:0,scopes}),
      importConnected360Production:async(_token,_grant,rows)=>{
        exerciseWrites++;
        const n=rows.heartRateDaily.length+rows.exerciseEvidence.length;
        return {ok:true,persisted:true,inserted:exerciseWrites===1?n:0,updated:0,unchanged:exerciseWrites===1?0:n};
      },
      importConnected360DailyProduction:async(_token,_grant,rows)=>{
        dailyWrites++;return {ok:true,persisted:true,inserted:rows.length,updated:0,unchanged:0};
      }},
    native:{readLocal:async options=>{
      const daily=!options.workoutCursor||repeatDaily;
      return {provider:'health_connect',ownerId:OWNER,clientId:CLIENT,persisted:false,metrics:scopes,
        envelope:{schema:'iberfit.connected360.v46.ingest.v1',
          heartRateDaily:daily?[{date:'2026-10-12'}]:[],
          exerciseEvidence:[{observationKey:'a'.repeat(64)}],
          dailyHealth:daily?[{date:'2026-10-12',steps:123}]:[]},
        workoutPage:{days:options.workoutHistoryDays,nextCursor:options.workoutCursor?null:cursor}};
    },invalidate(){}},
    getIdentity:()=>({role:'client',ownerId:OWNER,clientId:CLIENT}),
    getToken:async()=> 'synthetic-token-for-test',now:()=>clock,isOnline:()=>true,
    refreshState:async()=>{refreshes++},
  });
  assert.equal((await api.sync()).workoutHistoryPending,true);
  assert.deepEqual([dailyWrites,exerciseWrites,refreshes],[1,1,1]);
  repeatDaily=true;
  await assert.rejects(api.sync(),/HISTORY_DAILY_REPEAT/u);
  assert.deepEqual([dailyWrites,exerciseWrites,refreshes],[1,1,1]);
  repeatDaily=false;
  assert.equal((await api.sync()).workoutHistoryPending,false);
  assert.deepEqual([dailyWrites,exerciseWrites,refreshes],[1,2,1]);
  api.destroy();
});

test('Android history rejects a non-adjacent cursor cycle before any write and restarts safely',async()=>{
  const a='11111111-aaaa-4aaa-8aaa-111111111111';
  const b='22222222-bbbb-4bbb-8bbb-222222222222';
  const reads=[],writes=[];
  let cycle=true;
  const api=createConnected360ProductionSync({
    transport:{connected360ProductionCapabilities:async()=>({serverEnabled:true}),
      connected360ProductionAuthorizationStatus:async()=>({authorized:true,grantId:GRANT,revocationCursor:0,scopes:['exerciseSessions']}),
      importConnected360Production:async(_token,_grant,rows)=>{
        writes.push(rows.exerciseEvidence[0].observationKey);
        return {ok:true,persisted:true,inserted:1,updated:0,unchanged:0};
      }},
    native:{readLocal:async options=>{
      const cursor=options.workoutCursor??null;
      reads.push([options.workoutHistoryDays,cursor]);
      const key=cursor===null?'a':cursor===a?'b':'c';
      return {provider:'health_connect',ownerId:OWNER,clientId:CLIENT,persisted:false,metrics:['exerciseSessions'],
        envelope:{schema:'iberfit.connected360.v46.ingest.v1',heartRateDaily:[],exerciseEvidence:[{observationKey:key.repeat(64)}]},
        workoutPage:{days:options.workoutHistoryDays,nextCursor:cursor===null?a:cursor===a?b:cycle?a:null}};
    },invalidate(){}},
    getIdentity:()=>({role:'client',ownerId:OWNER,clientId:CLIENT}),
    getToken:async()=> 'synthetic-token-for-test',now:()=>clock,isOnline:()=>true,
  });
  await api.sync();await api.sync();
  api.invalidate();
  await assert.rejects(api.sync(),/M26_HEALTH_V46_CURSOR_INVALID/u);
  assert.deepEqual(writes,['a'.repeat(64),'b'.repeat(64)]);
  cycle=false;
  await api.sync();await api.sync();
  assert.equal((await api.sync()).workoutHistoryPending,false);
  assert.deepEqual(reads,[[30,null],[30,a],[30,b],[30,null],[30,a],[30,b]]);
  assert.equal((await api.sync()).workoutHistoryPending,true);
  assert.deepEqual(reads.at(-1),[7,null]);
  api.destroy();
});

test('Android history resets malformed or self-repeating page metadata without losing acknowledged progress',async()=>{
  const cursor='11111111-aaaa-4aaa-8aaa-111111111111';
  for(const mode of ['self','malformed']){
    let invalid=true;
    const reads=[],writes=[];
    const api=createConnected360ProductionSync({
      transport:{connected360ProductionCapabilities:async()=>({serverEnabled:true}),
        connected360ProductionAuthorizationStatus:async()=>({authorized:true,grantId:GRANT,revocationCursor:0,scopes:['exerciseSessions']}),
        importConnected360Production:async(_token,_grant,rows)=>{
          writes.push(rows.exerciseEvidence[0].observationKey);
          return {ok:true,persisted:true,inserted:1,updated:0,unchanged:0};
        }},
      native:{readLocal:async options=>{
        const next=options.workoutCursor??null;reads.push(next);
        return {provider:'health_connect',ownerId:OWNER,clientId:CLIENT,persisted:false,metrics:['exerciseSessions'],
          envelope:{schema:'iberfit.connected360.v46.ingest.v1',heartRateDaily:[],exerciseEvidence:[{observationKey:(next?'b':'a').repeat(64)}]},
          workoutPage:{days:options.workoutHistoryDays,nextCursor:next===null?cursor:invalid?(mode==='self'?cursor:'invalid-handle'):null}};
      },invalidate(){}},
      getIdentity:()=>({role:'client',ownerId:OWNER,clientId:CLIENT}),
      getToken:async()=> 'synthetic-token-for-test',now:()=>clock,isOnline:()=>true,
    });
    assert.equal((await api.sync()).workoutHistoryPending,true);
    await assert.rejects(api.sync(),mode==='self'?/M26_HEALTH_V46_CURSOR_INVALID/u:/M26_V46_PROD_HISTORY_RESPONSE_INVALID/u);
    assert.deepEqual(writes,['a'.repeat(64)]);
    invalid=false;
    await api.sync();
    assert.equal((await api.sync()).workoutHistoryPending,false);
    assert.deepEqual(reads,[null,cursor,null,cursor]);
    api.destroy();
  }
});

test('durable workout ACK retires cached history even when app refresh fails or no activity view is mounted',async()=>{
  let reads=0;
  const cache=createConnected360SummaryReader({now:()=>clock});
  const load=async()=>({count:++reads});
  await cache.read('owner',load);
  const x=fixture({onPersisted:()=>cache.clear(),refreshState:async()=>{throw Error('REFRESH_FAILED');}});
  await assert.rejects(x.api.sync(),/REFRESH_FAILED/u);
  assert.equal(x.writes.length,1);
  assert.equal((await cache.read('owner',load)).count,2);
  x.api.destroy();
});
test('an obsolete owner receipt never invalidates or republishes the next owner history',async()=>{
  let receipts=0;
  const x=fixture({switchOwnerOnAck:true,onPersisted:()=>receipts++});
  await assert.rejects(x.api.sync(),/OWNER_CHANGED/u);
  assert.equal(x.writes.length,1);
  assert.equal(receipts,0);
  x.api.destroy();
});
test('controller retires memory cache independently of mounted view and recovers a partially acknowledged sync',()=>{
  const c=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
  assert.match(c,/onPersisted:\(\)=>\{productionReceiptEpoch\+\+;productionSummaryReader\.clear\(\);\}/u);
  assert.match(c,/if\(pendingPage\|\|productionReceiptEpoch!==receiptEpoch\)/u);
  assert.match(c,/\(savedPage\|\|productionReceiptEpoch!==receiptEpoch\)&&wrap\?\.isConnected/u);
});

test('Android reopens 30-day recovery after a long pause or clock rollback, without extra reads',async()=>{
 const reads=[];let time=clock,continuation=null;
 const api=createConnected360ProductionSync({
  transport:{connected360ProductionCapabilities:async()=>({serverEnabled:true}),
   connected360ProductionAuthorizationStatus:async()=>({authorized:true,grantId:GRANT,revocationCursor:0,scopes:['exerciseSessions']})},
  native:{readLocal:async options=>{
   reads.push([options.workoutHistoryDays,options.workoutCursor??null]);
   return {provider:'health_connect',ownerId:OWNER,clientId:CLIENT,persisted:false,metrics:['exerciseSessions'],
    envelope:{heartRateDaily:[],exerciseEvidence:[]},workoutPage:{days:options.workoutHistoryDays,nextCursor:continuation}};
  },invalidate(){}},
  getIdentity:()=>({role:'client',ownerId:OWNER,clientId:CLIENT}),getToken:async()=> 'synthetic-token-for-test',
  now:()=>time,isOnline:()=>true,
 });
 await api.sync();time+=5*86400000;await api.sync();
 api.invalidate();time+=8*86400000;await api.sync();
 time-=86400000;await api.sync();
 continuation='11111111-aaaa-4aaa-8aaa-111111111111';await api.sync();
 time+=10*86400000;continuation=null;await api.sync();
 assert.deepEqual(reads,[[30,null],[7,null],[30,null],[30,null],[7,null],[30,null]]);
 api.destroy();
});


function masteryHistoryFixture({revocationCursor=0,pulse=false,daily=false,completeReceipt=true}={}){
  const settings={revocationCursor,pulse,daily,completeReceipt};
  const reads=[],writes=[];
  const cursor='44444444-4444-4444-8444-444444444444';
  const scopes=['generalHeartRate','exerciseSessions','steps'];
  const api=createConnected360ProductionSync({
    transport:{connected360ProductionCapabilities:async()=>({serverEnabled:true}),
      connected360ProductionAuthorizationStatus:async()=>({authorized:true,grantId:GRANT,
        revocationCursor:settings.revocationCursor,scopes}),
      importConnected360DailyProduction:async(_token,_grant,rows)=>{
        writes.push(rows.length);
        return {ok:true,persisted:true,inserted:settings.completeReceipt?rows.length:0,updated:0,unchanged:0};
      }},
    native:{readLocal:async options=>{
      reads.push([options.workoutHistoryDays,options.workoutCursor??null]);
      return {ownerId:OWNER,clientId:CLIENT,provider:'health_connect',persisted:false,
        metrics:['exerciseSessions',...(settings.pulse?['generalHeartRate']:[]),...(settings.daily?['steps']:[])],
        envelope:{heartRateDaily:[],exerciseEvidence:[],dailyHealth:settings.daily?[{date:'2026-10-12',steps:100}]:[]},
        workoutPage:{days:options.workoutHistoryDays,nextCursor:settings.daily?cursor:null}};
    }},
    getIdentity:()=>({role:'client',ownerId:OWNER,clientId:CLIENT}),
    getToken:async()=> 'synthetic-token-for-test',now:()=>clock,isOnline:()=>true,
  });
  return {api,settings,reads,writes};
}
test('PM07B refuses an unknown revocation cursor before any native read',async()=>{
  for(const invalid of [undefined,null,-1,0.5,'0',Number.MAX_SAFE_INTEGER+1]){
    const x=masteryHistoryFixture();
    x.settings.revocationCursor=invalid;
    await assert.rejects(x.api.sync(),/M26_V46_PROD_AUTHORIZATION_UNKNOWN/u);
    assert.deepEqual(x.reads,[]);
    assert.deepEqual(x.writes,[]);
    x.api.destroy();
  }
});
test('PM07B a changed effective workout pulse permission restarts bounded recovery',async()=>{
  for(const pulse of [false,true]){
    const x=masteryHistoryFixture({pulse});
    await x.api.sync();
    x.settings.pulse=!pulse;
    await assert.rejects(x.api.sync(),/M26_HEALTH_V46_CURSOR_INVALID/u);
    await x.api.sync();
    await x.api.sync();
    assert.deepEqual(x.reads,[[30,null],[7,null],[30,null],[7,null]]);
    x.api.destroy();
  }
});
test('PM07B an incomplete daily receipt cannot advance a workout continuation',async()=>{
  const x=masteryHistoryFixture({daily:true,completeReceipt:false});
  await assert.rejects(x.api.sync(),/M26_V46_PROD_HISTORY_ACK_INVALID/u);
  x.settings.completeReceipt=true;
  assert.equal((await x.api.sync()).workoutHistoryPending,true);
  assert.deepEqual(x.reads,[[30,null],[30,null]]);
  assert.deepEqual(x.writes,[1,1]);
  x.api.destroy();
});


test('reopening native permissions reuses an existing server grant without consent mutation',async()=>{
  const x=fixture({authorized:true,scopes:['generalHeartRate','exerciseSessions','steps']});
  const result=await x.api.authorize(['generalHeartRate','exerciseSessions']);
  assert.equal(result.reused,true);assert.equal(result.grantId,GRANT);
  assert.deepEqual(x.events,['capabilities','status']);
  assert.equal(x.writes.length,0);x.api.destroy();
});
