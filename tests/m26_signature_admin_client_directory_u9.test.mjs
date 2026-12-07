import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderAdminRoute} from '../src/m26/admin/route-render.js';
import {__adminControllerInternals} from '../src/m26/admin/controller.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
import {leadFollowup,resolveLeadNextAction} from '../src/m26/admin/lead-followup.js';

const matches=__adminControllerInternals.personDirectoryMatchesFilter;
const c=(name,id,serviceKind,trainingServiceStatus)=>({
  id,name,email:`${id}@example.cl`,status:'active',
  serviceKind,trainingServiceStatus,
  lifecycle:{status:'active',access:{status:'activo'}},coachNames:[],
  revision:3,profile:{},
});
const clients=[
  c('Training active','client-active','training','active'),
  c('Training paused','client-paused','training','paused'),
  c('Training ended','client-ended','training','ended'),
  c('IRI only','client-iri','none','none'),
];
const vm=(canManage=true)=>({
  admin:true,kind:'admin-clientes',canManage,
  clients,coaches:[],currentUserId:'admin-1',
  leads:[{id:'lead-1',name:'Potential client',status:'new',email:'lead@example.cl',revision:7}],
  organization:{timezone:'America/Santiago',locale:'es-CL'},
});
test('Admin no-active-training filter includes paused, ended and IRI-only but not active training',()=>{
  assert.equal(typeof matches,'function');
  const values=clients.map(x=>matches({
    personStatus:x.lifecycle.status,
    serviceKind:x.serviceKind,
    trainingServiceStatus:x.trainingServiceStatus,
  },'no-training'));
  assert.deepEqual(values,[false,true,true,true]);
  assert.deepEqual(clients.map(x=>matches({
    personStatus:x.status,serviceKind:x.serviceKind,
    trainingServiceStatus:x.trainingServiceStatus,
  },'training')),[true,true,true,false]);
  assert.equal(matches({personStatus:'inactive',serviceKind:'training',trainingServiceStatus:'ended'},'inactive'),true);
  assert.equal(matches({personStatus:'active',serviceKind:'training',trainingServiceStatus:'active'},'onboarding'),false);
  assert.equal(matches({personStatus:'active',serviceKind:'training',trainingServiceStatus:'active'},'all'),true);
  assert.equal(matches({personStatus:'active',serviceKind:'none',trainingServiceStatus:''},'no-training'),true);
});

test('Admin directory preserves labeled records and keyboard selection; leads retain semantic table',()=>{
  const html=renderAdminRoute(vm(false));
  assert.match(html,/<nav class="m26-crm-directory" aria-label="Expedientes">/);
  assert.equal((html.match(/data-admin-person-select=/g)||[]).length,4);
  assert.equal((html.match(/aria-pressed="true"/g)||[]).length,1);
  assert.equal((html.match(/class="m26-crm-record"/g)||[]).length,4);
  assert.equal((html.match(/data-training-service-status="[^"]*" hidden/g)||[]).length,3);
  assert.match(html,/class="m26-admin-table m26-admin-lead-table" role="region" aria-label="Contactos y seguimiento" tabindex="0"/);
  assert.equal((html.match(/<table><thead><tr>/g)||[]).length,1);
  assert.equal((html.match(/<th scope="col">/g)||[]).length,4);
  assert.match(html,/data-training-service-status="active"/);
  assert.match(html,/data-training-service-status="paused"/);
  assert.match(html,/data-training-service-status="ended"/);
  assert.match(html,/data-training-service-status="none"/);
  assert.match(html,/data-admin-person-filter-status role="status" aria-live="polite"/);
  assert.match(html,/data-admin-person-search/);
  assert.match(html,/<dl class="m26-crm-facts">/);
  assert.doesNotMatch(html,/data-admin-form="client-training-service"/);
  assert.doesNotMatch(html,/data-admin-client-edit-open=/);
});

test('Client and lead action forms keep every privileged command and gain input labels',()=>{
  const html=renderAdminRoute(vm(true));
  assert.equal((html.match(/data-admin-form="client-training-service"/g)||[]).length,4);
  assert.equal((html.match(/data-admin-form="lead-update"/g)||[]).length,1);
  assert.equal((html.match(/data-admin-client-edit-open=/g)||[]).length,4);
  assert.equal((html.match(/data-admin-form="client-delete"/g)||[]).length,4);
  assert.equal((html.match(/data-m26-open-client-area="expediente"/g)||[]).length,3);
  assert.match(html,/<label>Estado del contacto<select name="status" required>/);
  assert.match(html,/<label>Próxima acción<input type="datetime-local" name="nextActionAt">/);
  assert.match(html,/<label>Estado del servicio<select name="status">/);
  assert.match(html,/<label>Motivo del cambio<input name="reason" minlength="3" maxlength="500" required/);
  assert.match(html,/name="baseRevision" value="7"/);
  assert.match(html,/data-admin-client-edit-dialog/);
  assert.match(html,/data-client-create-wizard/);
  const retryVm=vm(true);
  retryVm.clients=[{
    ...clients[0],
    lifecycle:{status:'active',access:{status:'invitacion_pendiente',invitationDeliveryStatus:'error'}},
  }];
  assert.match(renderAdminRoute(retryVm),/data-admin-form="client-invite-resend"/);
});

test('Client names remain escaped when inserted into table rows and attributes',()=>{
  const dirty=vm(false);
  dirty.clients=[c('<script>alert(1)</script>','bad\" onmouseover=\"evil','training','paused')];
  const html=renderAdminRoute(dirty);
  assert.doesNotMatch(html,/<script>|onmouseover="evil"/);
  assert.match(html,/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html,/data-admin-client-id="bad&quot; onmouseover=&quot;evil"/);
});

test('Client table mobile ergonomics preserve semantic table and keyboard scroll controls',()=>{
  const css=readFileSync(new URL('../src/m26/admin/admin.css',import.meta.url),'utf8');
  const block=css.slice(css.indexOf('SIGNATURE 360 U9 · Client/lead'));
  assert.ok(block.length>100);
  assert.match(block,/overflow-x:auto/);
  assert.match(block,/scroll-padding-inline:1rem/);
  assert.match(block,/:focus-visible/);
  assert.match(block,/outline:3px solid var\(--iberfit-color-focus/);
  assert.match(block,/@media\(max-width:700px\)/);
  assert.match(block,/@media\(forced-colors:active\)/);
  assert.match(block,/\.m26-admin-client-table \.m26-admin-client-row-actions>button/u);
});

test('Client table navigation copy has ES EN FR PT registered translations',()=>{
  const phrases=[
    'Estado del contacto','Próxima acción','Estado del servicio','Motivo del cambio',
    'Contactos y seguimiento','Personas con expediente y gestión',
    'Desplaza la tabla lateralmente para ver todas las columnas y acciones.',
  ];
  for(const phrase of phrases)for(const language of ['en','fr','pt']){
    const result=iberfitSurfaceTranslate(phrase,{language});
    assert.notEqual(result,phrase,`${language}: ${phrase}`);
  }
});

test('UX07D commercial followup sorts explicit deadlines without treating won or lost as active',()=>{
 const now='2026-12-07T15:00:00Z';
 const items=[{id:'closed',status:'won',nextActionAt:'2026-12-06T12:00:00Z'},{id:'missing',status:'contacted'},{id:'future',status:'qualified',nextActionAt:'2026-12-08T15:00:00Z'},{id:'today',status:'evaluation',nextActionAt:'2026-12-07T17:00:00Z'},{id:'overdue',status:'new',nextActionAt:'2026-12-07T14:00:00Z'},{id:'bad',status:'new',nextActionAt:'2026-02-30T12:00:00Z'}];
 assert.deepEqual(leadFollowup(items,{now}).map(x=>[x.lead.id,x.kind]),[['overdue','overdue'],['today','today'],['bad','review'],['missing','unscheduled'],['future','future'],['closed','closed']]);
 assert.equal(leadFollowup([items[4]])[0].kind,'unverified');
});
test('UX07D preserves original timestamp and requires explicit replacement or removal',()=>{
 const current='2026-12-07T12:34:56.789-03:00';
 assert.equal(resolveLeadNextAction({current}),current);
 assert.equal(resolveLeadNextAction({mode:'remove',current}),'');
 assert.equal(resolveLeadNextAction({mode:'remove',current,local:'2026-12-08T10:00'}),null);
 assert.equal(resolveLeadNextAction({mode:'replace',current,local:'2026-02-30T10:00'}),null);
 assert.equal(resolveLeadNextAction({mode:'replace',current,local:'2026-12-08T10:00'}),new Date('2026-12-08T10:00').toISOString());
 assert.equal(resolveLeadNextAction({current:'invalid'}),null);
});
test('UX07D existing commercial state is selected and date preservation is the default',()=>{
 const data=vm(true);data.serverTime='2026-12-07T15:00:00Z';data.leads=[{id:'late',name:'Contacto pendiente',status:'qualified',revision:2,nextActionAt:'2026-12-06T12:00:00Z'}];
 const html=renderAdminRoute(data);
 assert.match(html,/<option value="qualified" selected>Cualificado<\/option>/u);
 assert.match(html,/<option value="keep">Conservar fecha actual<\/option>/u);
 assert.match(html,/Seguimiento vencido/u);
 assert.match(html,/1 con seguimiento vencido o previsto hoy/u);
});

test('UX08B canonical Admin commercial vocabulary remains compatible with existing commands',()=>{
 const html=renderAdminRoute(vm(true));
 assert.match(html,/Registrar contacto/u);
 assert.match(html,/Estado del contacto/u);
 assert.match(html,/Contactos y seguimiento/u);
 assert.doesNotMatch(html,/>Registrar lead<|>Estado del lead<|>Lead<|>Sin leads</u);
 assert.match(html,/data-admin-form="lead-create"/u);
 assert.match(html,/data-admin-form="lead-update"/u);
 for(const phrase of ['Centro de dirección','Equipo de entrenadores','Registrar contacto','Estado del contacto','Contactos y seguimiento','Contacto registrado.','Contacto actualizado.']){
  for(const language of ['en','fr','pt']) assert.notEqual(iberfitSurfaceTranslate(phrase,{language}),phrase);
 }
});
