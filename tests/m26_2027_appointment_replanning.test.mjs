import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as agenda from '../src/m26/workflows/agenda-workflow.js';
import {syncAppointmentFormState} from '../src/m26/app/workflow-controller.js';
import {renderRc39Route} from '../src/m26/rc39/route-render.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const startAt='2026-12-09T12:00:00Z',endAt='2026-12-09T13:00:00Z';
const proposal={id:'appointment',clientId:'client',startAt,endAt,modality:'presencial',status:'propuesta',visibleToClient:false};
const command={type:'CITA_CREAR',entityId:proposal.id,clientId:proposal.clientId,payload:{appointment:proposal}};
const count=(appointments,extra={})=>agenda.appointmentOverlapCount({clientId:'client',startAt,endAt,appointments,...extra});
test('EX50 counts overlapping appointments once and excludes the source on replan',()=>{
 assert.equal(count([proposal,{...proposal},{...proposal,id:'second',startAt:'2026-12-09T12:59:00Z',endAt:'2026-12-09T14:00:00Z'}]),2);
 assert.equal(count([proposal],{excludeId:'appointment'}),0);
});
test('EX50 back-to-back intervals do not overlap',()=>{
 assert.equal(count([{...proposal,endAt:startAt,startAt:'2026-12-09T11:00:00Z'},{...proposal,startAt:endAt,endAt:'2026-12-09T14:00:00Z'}]),0);
});
test('EX50 no foreign, cancelled, completed or malformed rows are disclosed',()=>{
 assert.equal(count([{...proposal,clientId:'other'},...['cancelada','realizada','ausencia_cliente','borrador','unknown'].map(status=>({...proposal,status})),{...proposal,startAt:'2026-12-09T12:00:00'},{...proposal,endAt:null},null]),0);
 assert.equal(count([proposal],{endAt:startAt}),0);
});
test('EX50 compares explicit offsets and normalized nested records',()=>{
 assert.equal(count([{body:{id:'second',client_id:'client',status:'confirmada',start_at:'2026-12-09T09:30:00-03:00',end_at:'2026-12-09T10:30:00-03:00'}}]),1);
});
test('EX50 both linked and standalone proposals require exact readback',()=>{
 assert.equal(agenda.appointmentProposalReadback(proposal,command),true);
 assert.equal(agenda.appointmentProposalReadback(null,command),false);
 const linked={...proposal,sessionId:'session'};
 const linkedCommand={...command,payload:{appointment:linked}};
 assert.equal(agenda.appointmentProposalReadback(linked,linkedCommand),true);
 assert.equal(agenda.appointmentProposalReadback(proposal,linkedCommand),false);
 assert.equal(agenda.appointmentProposalReadback(linked,command),false);
});
test('EX50 rejects identity, schedule, visibility and modality drift on readback',()=>{
 for(const patch of [{id:'other'},{clientId:'other'},{endAt:'2026-12-09T14:00:00Z'},{startAt:'2026-12-09T12:00:00'},{modality:'guiada_en_app'},{visibleToClient:true},{status:'cancelada'},{status:'confirmada'}])assert.equal(agenda.appointmentProposalReadback({...proposal,...patch},command),false,JSON.stringify(patch));
 assert.equal(agenda.appointmentProposalReadback({body:{...proposal,startAt:'2026-12-09T09:00:00-03:00',endAt:'2026-12-09T10:00:00-03:00'}},command),true);
});
test('EX50 live warning follows date and client without mutating the draft',()=>{
 const notice={textContent:'',hidden:true};
 const fields={clientId:{value:'client'},startAt:{value:'2026-12-09T09:00'},endAt:{value:'2026-12-09T10:00',dataset:{}},modality:{value:'presencial',dataset:{}}};
 const form={elements:{namedItem:k=>fields[k]},querySelector:q=>q==='[data-appointment-overlap]'?notice:null};
 const root={querySelector:()=>null};
 syncAppointmentFormState(form,root,[proposal]);assert.equal(notice.hidden,false);assert.match(notice.textContent,/coincide/);
 fields.clientId.value='other';syncAppointmentFormState(form,root,[proposal]);assert.equal(notice.hidden,true);assert.equal(notice.textContent,'');
 fields.clientId.value='client';fields.startAt.value='2026-09-06T00:30';syncAppointmentFormState(form,root,[proposal]);assert.equal(notice.hidden,true);
 assert.equal(fields.endAt.value,'2026-12-09T10:00');
});
test('EX50 agenda exposes the advisory only in professional proposal form',()=>{
 const vm={kind:'agenda',role:'coach',clients:[],rc39:{appointments:[],sessionProjections:[]}};
 assert.match(renderRc39Route(vm),/data-appointment-overlap role="status" hidden/);
 assert.doesNotMatch(renderRc39Route({...vm,role:'client'}),/data-appointment-overlap/);
});
test('EX50 verification and duplicate guard remain on the actual creation path',()=>{
 const source=readFileSync('src/m26/app/workflow-controller.js','utf8');const fn=source.slice(source.indexOf('async function createAppointment(){'),source.indexOf('async function confirmAppointment('));
 assert.ok(fn.indexOf('form.dataset?.m26AppointmentUnverified')>=0&&fn.indexOf('form.dataset?.m26AppointmentUnverified')<fn.indexOf('commandBus.execute'));
 assert.match(fn,/appointmentProposalReadback\(persisted,command\)/);
 assert.match(fn,/if\(!refreshed\|\|!linkVerified\)/);
});
test('EX50 messages are translated in all supported languages',()=>{
 for(const message of ['El horario coincide con otra cita visible del cliente. Revisa las fechas antes de continuar.','El servidor confirmó la propuesta, pero falta verificar sus datos en Agenda. Actualiza antes de crear otra.'])for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate(message,{language}),message);
});
