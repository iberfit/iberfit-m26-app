import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderAdminRoute} from '../src/m26/admin/route-render.js';
import {deriveAdminOperationsTriage} from '../src/m26/admin/operation-triage.js';
import {adminPrimaryDecision} from '../src/m26/admin/command-center.js';

const home=({tasks=[],clients=[],audit=[]}={})=>renderAdminRoute({
  admin:true,kind:'admin-inicio',summary:{activeClients:2},
  organization:{timezone:'America/Santiago',locale:'es-CL'},
  operationTriage:deriveAdminOperationsTriage({tasks,now:'2026-10-23T12:00:00-03:00',timeZone:'America/Santiago'}),
  commandCenter:{summary:{activeClients:2,pausedClients:0,unassignedClients:1,iriPending:1,
    planningPending:0,schedulingPending:1,openTasks:tasks.length,criticalTasks:1},
    priorities:clients,coachLoad:[]},tasks,audit,
});

test('B4 orders verified urgent tasks before client action and KPIs',()=>{
  const html=home({
    tasks:[{id:'past',title:'Vencimiento',priority:'normal',status:'open',dueAt:'2026-10-22'},
      {id:'critical',title:'Incidencia crítica',priority:'critical',status:'open',assigneeUserId:'staff'},
      {id:'closed',title:'No pendiente',priority:'critical',status:'resolved'}],
    clients:[{kind:'warning',stageLabel:'Evaluación',clientName:'Cliente visible',
      action:{area:'admin-clientes',label:'Revisar',reason:'IRI pendiente'}}],
  });
  const critical=html.indexOf('Incidencia crítica'),past=html.indexOf('Vencimiento');
  assert.ok(critical>0&&past>critical&&html.indexOf('Cliente visible')>past);
  assert.ok(html.indexOf('m30-admin-kpis')>html.indexOf('Cliente visible'));
  assert.match(html,/Responsable sin nombre verificado/u);
  assert.match(html,/Vencida/u);
  assert.ok(!html.includes('No pendiente'));
  assert.match(html,/data-m26-area="admin-operaciones"/u);
});

test('B4 labels bounded previews and preserves route access',()=>{
  const tasks=Array.from({length:14},(_,i)=>({id:String(i),title:'Incidencia '+i,status:'open',priority:i<4?'critical':'normal'}));
  const clients=Array.from({length:10},(_,i)=>({kind:'warning',clientName:'Cliente '+i,stageLabel:'Seguimiento',
    action:{area:'admin-clientes',label:'Revisar',reason:'Pendiente'}}));
  const html=home({tasks,clients});
  assert.match(html,/Se muestran 3 de 4/u);
  assert.match(html,/Mostrando 12 de 14/u);
  assert.match(html,/Primeros 8 de 10/u);
  for(const x of ['Ver incidencias','Ver auditoría','Ver equipo','Capacidad de Coaches','Actividad administrativa reciente']){
    assert.ok(html.includes(x),x);
  }
});

test('B4 protects HTML from input injection and does not invent audit results',()=>{
  assert.ok(!home().includes('m26-admin-command-urgent-row'));
  const html=home({tasks:[{id:'x',priority:'critical',status:'open',title:'<img src=x onerror=alert(1)>'}],
    audit:[{summary:'Cambio autorizado',occurredAt:'2026-10-23T14:00:00Z'}]});
  assert.match(html,/&lt;img src=x onerror=alert\(1\)&gt;/u);
  assert.ok(!html.includes('<img src=x'));
  assert.match(html,/<time datetime="2026-10-23T14:00:00.000Z">/u);
  assert.match(html,/Últimos registros visibles, sin presumir resultado/u);
});

test('B4 uses canonical Admin CSS, focus, compact mobile and forced-colors without overrides',()=>{
  const css=readFileSync(new URL('../src/m26/admin/admin.css',import.meta.url),'utf8');
  const start=css.indexOf('/* SIGNATURE 360 B4 ·');
  const end=css.indexOf('/* SIGNATURE 360 B4 END */',start);
  assert.ok(start>=0&&end>start,'B4 section markers remain intact');
  const b4=css.slice(start,end);
  assert.ok(b4.startsWith('/* SIGNATURE 360 B4 ·'));
  for(const term of ['.m30-admin-command-route .m30-admin-kpis','@media(max-width:1180px)',
    '@media(max-width:620px)','@media(max-width:390px)',':focus-visible','@media(forced-colors:active)']){
    assert.ok(b4.includes(term),term);
  }
  assert.ok(!b4.includes('!important'));
  assert.ok(!b4.includes('display:none'));
});


test('Admin surfaces deadlines due today and distinguishes missing counts from verified zeros',()=>{
 const due=home({tasks:[{id:'today',title:'Revisión de hoy',priority:'normal',status:'open',dueAt:'2026-10-23'}]});
 assert.match(due,/m26-admin-command-urgent-row[\s\S]*?Revisión de hoy[\s\S]*?Vence hoy/u);
 const partial=renderAdminRoute({admin:true,kind:'admin-inicio',summary:{activeClients:0}});
 assert.match(partial,/Clientes activos<\/span><strong>0<\/strong>/u);
 assert.match(partial,/Sin Coach<\/span><strong>—<\/strong>/u);
 assert.match(partial,/Estado no disponible/u);
 assert.doesNotMatch(partial,/Clientes al día/u);
});

test('UX07A leads with the highest actionable evidence and never guesses free capacity',()=>{
  const cc={summary:{unassignedClients:1},priorities:[{kind:'warning'}]};
  const empty={open:[],unverifiedCount:0};
  assert.equal(adminPrimaryDecision(cc,{open:[{priorityRank:0}],unverifiedCount:2}).kind,'urgent');
  assert.equal(adminPrimaryDecision(cc,{open:[],unverifiedCount:2}).kind,'verification');
  assert.equal(adminPrimaryDecision(cc,empty).area,'admin-equipo');
  assert.equal(adminPrimaryDecision({...cc,summary:{}},empty).kind,'client');
  const weeklyCapacity={validSlots:true,capacityMinutes:100,occupiedMinutes:85};
  const capacity={priorities:[],coachLoad:[{weeklyCapacity}]};
  assert.equal(adminPrimaryDecision(capacity,empty).kind,'capacity');
  assert.equal(adminPrimaryDecision({coachLoad:[{capacityHours:10,assignedHours:10}]},empty).kind,'routine');
  assert.equal(adminPrimaryDecision({coachLoad:[{weeklyCapacity:{...weeklyCapacity,validSlots:false}}]},empty).kind,'routine');
  assert.equal(adminPrimaryDecision({coachLoad:[{weeklyCapacity:{...weeklyCapacity,occupiedMinutes:84.9}}]},empty).kind,'routine');
  assert.equal(adminPrimaryDecision({},{}).kind,'routine');
});
test('UX07A primary action opens team, clients or verification without relying on selected client',()=>{
  const render=(commandCenter,operationTriage)=>renderAdminRoute({admin:true,kind:'admin-inicio',commandCenter,operationTriage});
  const base={summary:{},priorities:[],coachLoad:[]};
  const triage=deriveAdminOperationsTriage({tasks:[]});
  const nav=html=>html.match(/<nav class="m26-signature-admin-next"[\s\S]*?<\/nav>/u)?.[0]||'';
  const assignment=nav(render({...base,summary:{unassignedClients:1}},triage));
  assert.match(assignment,/Asignar entrenador a clientes[\s\S]*?data-m26-area="admin-equipo">Ver equipo/u);
  const clients=nav(render({...base,priorities:[{kind:'warning',clientName:'Cliente',action:{area:'admin-expediente'}}]},triage));
  assert.match(clients,/Revisar seguimiento de clientes[\s\S]*?data-m26-area="admin-clientes">Ver clientes/u);
  const verification=nav(render(base,{...triage,unverifiedCount:1}));
  assert.match(verification,/Verificar incidencias pendientes[\s\S]*?data-m26-area="admin-operaciones">Ver incidencias/u);
  const capacity=nav(render({...base,coachLoad:[{coachName:'Entrenador',weeklyCapacity:{validSlots:true,capacityMinutes:100,occupiedMinutes:100,identifiedPercent:100}}]},triage));
  assert.match(capacity,/Revisar ocupación del equipo[\s\S]*?data-m26-area="admin-equipo">Ver equipo/u);
});

test('EX23 daily capacity alert uses existing team navigation and all supported languages',async()=>{
 const {iberfitSurfaceTranslate}=await import('../src/m26/ui/i18n-surface.js');
 const commandCenter={summary:{},priorities:[],coachLoad:[{coachName:'Entrenador',weeklyCapacity:{validSlots:true,capacityMinutes:480,occupiedMinutes:60,identifiedPercent:13,days:[{minutes:0,occupiedMinutes:60,nominalExcessMinutes:null}]}}]};
 const triage=deriveAdminOperationsTriage({tasks:[]});
 const action=adminPrimaryDecision(commandCenter,triage);
 const html=renderAdminRoute({admin:true,kind:'admin-inicio',commandCenter,operationTriage:triage});
 const nav=html.match(/<nav class="m26-signature-admin-next"[\s\S]*?<\/nav>/u)?.[0]||'';
 assert.ok(nav.includes(action.detail));assert.match(nav,/data-m26-area="admin-equipo">Ver equipo/u);
 for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate(action.detail,{language}),action.detail);
});
