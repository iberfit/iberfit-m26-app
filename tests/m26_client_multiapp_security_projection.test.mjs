import test from 'node:test';
import assert from 'node:assert/strict';

import {stateFromBootstrap} from '../src/m26/production-state.js';
import {createShellViewModel} from '../src/m26/shell/shell-view-model.js';

function snapshot(userOverrides={}){
  return {
    user:{
      id:'usr-client-multiapp',
      name:'Cliente multiapp',
      email:'client.multiapp@example.org',
      role:'client',
      clientId:'client-own',
      authorizedRoles:['client','admin'],
      roleChoiceConfirmed:false,
      ...userOverrides,
    },
    canary:{active:true,scope:'allowlist',version:'26.0.0'},
    environment:{mode:'QA'},
    data:{
      clients:[
        {id:'client-own',name:'Cliente propio'},
        {id:'client-other',name:'Otro cliente'},
      ],
      privateNotes:[
        {id:'note-own',clientId:'client-own',note:'privada'},
      ],
    },
  };
}

test('Client identity remains minimized while app authorization is stored separately',()=>{
  const state=stateFromBootstrap(snapshot());
  assert.deepEqual(state.identity,{
    id:'usr-client-multiapp',
    role:'client',
    clientId:'client-own',
    name:'Cliente multiapp',
    email:'client.multiapp@example.org',
  });
  assert.deepEqual(state.applicationAccess.authorizedRoles,['client','admin']);
  assert.equal(state.applicationAccess.roleChoiceConfirmed,false);
});

test('Client multiapp access does not weaken Client data projection',()=>{
  const state=stateFromBootstrap(snapshot({authorizedRoles:['client','coach','admin']}));
  assert.deepEqual(state.applicationAccess.authorizedRoles,['client','coach','admin']);
  assert.equal(Object.hasOwn(state.identity,'authorizedRoles'),false);
  assert.equal(Object.hasOwn(state.identity,'roleChoiceConfirmed'),false);
  assert.deepEqual(state.collections.clients.map((item)=>item.id),['client-own']);
  assert.deepEqual(state.collections.privateNotes,[]);
});

test('shell receives authorized apps without expanding persisted Client identity',()=>{
  const state=stateFromBootstrap(snapshot());
  const vm=createShellViewModel(state);
  assert.deepEqual(vm.identity.authorizedRoles,['admin','client']);
  assert.equal(vm.canSwitchApplication,true);
  assert.equal(vm.needsRoleChoice,true);
  assert.equal(Object.hasOwn(state.identity,'authorizedRoles'),false);
});

test('role aliases are normalized and the active role is retained only in application access',()=>{
  const state=stateFromBootstrap(snapshot({authorizedRoles:['administrador','cliente','admin']}));
  assert.deepEqual(state.applicationAccess.authorizedRoles,['admin','client']);
  assert.equal(state.identity.role,'client');
  assert.equal(Object.hasOwn(state.identity,'authorizedRoles'),false);
});

test('wellbeing projection preserves submitted optional scores, measured zero and actual recorded time through progress',async()=>{
  const {computeProgressSummary}=await import('../src/m26/engagement/progress-engine.js');
  const {buildClientDayContext,renderClientDayContext}=await import('../src/m26/experience/client-day-context.js');
  const raw=snapshot();
  raw.data.checkins=[{
    id:'checkin-own',clientId:'client-own',revision:1,createdAt:'2026-12-28T19:00:00Z',
    body:{recordedAt:'2026-12-28T12:00:00Z',energy:7,sueño:8,estrés:2,pain:0,fatiga:0,motivación:'9',privateNotes:'PRIVATE_MARKER'},
  },{id:'checkin-other',clientId:'client-other',energy:10,fatigue:10,motivation:10}];
  const state=stateFromBootstrap(raw);
  const projected=state.collections.checkins[0];
  assert.equal(state.collections.checkins.length,1);
  assert.equal(projected.fatigue,0);
  assert.equal(projected.motivation,9);
  assert.equal(projected.recordedAt,'2026-12-28T12:00:00Z');
  assert.ok(!JSON.stringify(state).includes('PRIVATE_MARKER'));
  const now=new Date('2026-12-28T16:00:00Z');
  const progress=computeProgressSummary(state,'client-own',{now});
  assert.equal(progress.latestCheckin.fatigue,0);
  assert.equal(progress.latestCheckin.motivation,9);
  assert.equal(progress.latestCheckinAt,projected.recordedAt);
  const html=renderClientDayContext(buildClientDayContext({clientId:'client-own',progress,now}));
  assert.match(html,/Fatiga<\/dt><dd>0 \/ 10/);
  assert.match(html,/Motivación<\/dt><dd>9 \/ 10/);
});

test('Client projection preserves explicit negative confirmation and highest-revision cancellation',async()=>{
  const {confirmedCheckinRecordsForClient}=await import('../src/m26/engagement/progress-engine.js');
  const raw=snapshot();
  const base={clientId:'client-own',recordedAt:'2026-12-28T12:00:00Z',energy:6};
  raw.data.checkins=[
    {...base,id:'replaced',revision:1},
    {...base,id:'replaced',revision:2,body:{sync_status:'pending'}},
    {...base,id:'pending-flag',body:{server_confirmed:false}},
    {...base,id:'cancelled',status:'confirmed',body:{estado:'cancelada'}},
    {...base,id:'cross-owner',body:{clientId:'client-other',motivation:10}},
    {...base,id:'conflict',fatigue:3,body:{fatiga:8},motivation:11},
    {...base,id:'legacy',fatigue:null,motivation:0},
  ];
  const state=stateFromBootstrap(raw);
  const rows=confirmedCheckinRecordsForClient(state,'client-own');
  assert.deepEqual(rows.map(r=>r.id).sort(),['conflict','legacy']);
  assert.equal(state.collections.checkins.some(r=>r.id==='cross-owner'),false);
  assert.equal(Object.hasOwn(rows.find(r=>r.id==='conflict'),'fatigue'),false);
  assert.equal(Object.hasOwn(rows.find(r=>r.id==='conflict'),'motivation'),false);
  assert.equal(rows.find(r=>r.id==='legacy').motivation,0);
});

test('Client activity navigation lands on existing focusable sections without exposing restricted training',async()=>{
  const {renderActivityRoute}=await import('../src/m26/modules/route-render.js');
  const vm={role:'client',serviceKind:'training',capabilities:{checkins:{ready:true},habits:{ready:true}},checkins:[],habits:[],
    wearables:{summary:{metrics:{},providers:[],daysWithData:0},connections:[],providers:[],canControl:true}};
  const html=renderActivityRoute(vm);
  const nav=html.match(/<nav class="m26-activity-section-nav".*?<\/nav>/)?.[0];
  assert.ok(nav);
  for(const id of ['m26-activity-checkin','m26-activity-habits','m26-device-hub-heading']){
    assert.ok(nav.includes('href="#'+id+'"'));
    assert.equal(html.split('id="'+id+'" tabindex="-1"').length,2);
  }
  assert.ok(html.indexOf(nav)<html.indexOf('data-prod-connected360-feed'));
  assert.match(html,/data-engagement-form="checkin"/);
  assert.doesNotMatch(renderActivityRoute({...vm,serviceKind:'none'}),/m26-activity-section-nav|data-engagement-form="checkin"/);
  assert.doesNotMatch(renderActivityRoute({...vm,role:'coach',wearables:{...vm.wearables,canControl:false}}),/m26-activity-section-nav/);
  const restricted=renderActivityRoute({...vm,wearables:{...vm.wearables,canControl:false}});
  assert.doesNotMatch(restricted,/href="#m26-device-hub-heading"/);
});

test('new activity shortcuts and landmark translate with the existing four-language surface catalog',async()=>{
  const {iberfitSurfaceTranslate}=await import('../src/m26/ui/i18n-surface.js');
  const labels=['Secciones de mis actividades','Mis hábitos','Mis dispositivos','Registrar bienestar'];
  for(const language of ['en','fr','pt'])for(const label of labels){
    const translated=iberfitSurfaceTranslate(label,{language});
    assert.ok(translated&&translated!==label,language+': '+label);
  }
});

test('Client activity section navigation is local, preserves native modified clicks and focuses the exact target',async()=>{
  const {handleClientActivitySectionNavigation}=await import('../src/m26/engagement/engagement-controller.js');
  function fixture({href='#m26-activity-checkin',role='client',present=true,visible=true,eventProps={}}={}){
    const calls=[];
    const target={getClientRects:()=>visible?[{}]:[],focus:options=>calls.push(['focus',options]),scrollIntoView:options=>calls.push(['scroll',options])};
    const route={closest:selector=>selector==='.m26-shell[data-m26-role="client"]'&&role==='client'?{}:null,
      querySelector:selector=>{calls.push(['query',selector]);return present?target:null;}};
    const link={closest:selector=>selector==='.m26-route'?route:null,getAttribute:()=>href};
    const event={target:{closest:()=>link},preventDefault:()=>calls.push(['prevent']),...eventProps};
    return {event,calls};
  }
  for(const id of ['m26-activity-checkin','m26-activity-habits','m26-device-hub-heading']){
    const {event,calls}=fixture({href:'#'+id});
    assert.equal(handleClientActivitySectionNavigation(event),true);
    assert.deepEqual(calls,[['query','#'+id],['prevent'],['focus',{preventScroll:true}],['scroll',{block:'center',inline:'nearest',behavior:'instant'}]]);
  }
  for(const options of [{href:'#unknown'},{href:'https://example.invalid'},{role:'coach'},{role:'admin'},
    {present:false},{visible:false},{eventProps:{defaultPrevented:true}},{eventProps:{ctrlKey:true}},
    {eventProps:{metaKey:true}},{eventProps:{shiftKey:true}},{eventProps:{altKey:true}},{eventProps:{button:1}}]){
    const {event,calls}=fixture(options);
    assert.equal(handleClientActivitySectionNavigation(event),false);
    assert.ok(!calls.some(([kind])=>['prevent','focus','scroll'].includes(kind)));
  }
});

test('large valid QA Coach archive survives the synthetic-data scan without weakening wire or role guards',async()=>{
  const {compactQaCoachArchive,__qaCoachArchiveInternals}=await import('../src/m26/domain/qa-coach-archive-compact.js');
  const {assertProductionSnapshot,containsSyntheticData}=await import('../src/m26/production-state.js');
  // A compact archive may contain a much wider node array than the JS engine
  // allows as arguments to Array.push. The archive itself is well below 20 MB.
  const reports=Array.from({length:1800},(_,i)=>({
    id:'report-'+i,client_id:'client-own',
    body:{repeat:'x'.repeat(6000),...Object.fromEntries(Array.from({length:85},(_,j)=>['datum'+j,'v-'+i+'-'+j]))},
  }));
  const raw={user:{id:'coach-archive',role:'coach'},canary:{active:true,scope:'allowlist'},
    environment:{mode:'QA'},data:{clients:[{id:'client-own',name:'Cliente'}],reports}};
  const packed=compactQaCoachArchive(raw);
  assert.ok(packed.data[__qaCoachArchiveInternals.MARK].nodes.length>150_000);
  assert.ok(new TextEncoder().encode(JSON.stringify(packed)).length<20_000_000);
  assert.equal(assertProductionSnapshot(packed),packed);
  const reconstructed=stateFromBootstrap(packed);
  assert.equal(reconstructed.collections.reports.length,reports.length);
  assert.deepEqual(reconstructed.collections.reports.at(-1),reports.at(-1));
  // The scanner must still detect disallowed markers buried in a wide array,
  // including at the end, without throwing an engine-specific RangeError.
  const wide=Array.from({length:160_000},(_,i)=>'value-'+i);
  wide[0]='CLI-DEMO';
  assert.equal(containsSyntheticData(wide),true);
  assert.throws(()=>assertProductionSnapshot({...raw,environment:{mode:'PRODUCTION'},data:{clients:[],payload:{wide}}}),/M26_SYNTHETIC_DATA_REJECTED/);
  assert.throws(()=>stateFromBootstrap({...packed,environment:{mode:'PRODUCTION'}}),/QA_COACH_ARCHIVE_DAG_INVALID/);
});
