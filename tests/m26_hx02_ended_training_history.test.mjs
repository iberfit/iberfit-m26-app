import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {projectEndedClientTrainingHistory,renderCompletedSessionHistory} from '../src/m26/rc39/completed-session-history.js';
const owner='client-a';
const record=(id,extra={})=>({id,clientId:owner,status:'completed',syncStatus:'clean',completedAt:'2026-12-10T18:00:00Z',title:'Entrenamiento '+id,...extra});
function state(rows,extra={}){return {identity:{role:'client',clientId:owner},collections:{clients:[{id:owner,trainingServiceStatus:'ended'}],sessionExecutions:rows},...extra};}
test('HX02 ended history projects only explicitly completed confirmed owner rows',()=>{
  const good=record('good',{results:{a:{load:20,note:'PRIVATE'}},feedback:{sessionRpe:7,comment:'PRIVATE'},coachNotes:'PRIVATE'});
  const s=state([good,record('other',{clientId:'client-b'}),record('pending',{syncStatus:'pending'}),record('conflict',{syncStatus:'conflict'}),record('rejected',{syncStatus:'rejected'}),record('unfinished',{status:'active'}),record('missing-status',{status:undefined}),record('operation-blocked'),record('local-pending',{pendingOperationIds:['x']}),record('no-ack',{executionStatus:'cerrada_confirmada'}),record('mismatch',{client_id:'client-b'})],{pendingOperations:[{type:'EJECUCION_COMPLETAR',entityId:'operation-blocked'}]});
  const rows=projectEndedClientTrainingHistory(s,owner);assert.deepEqual(rows.map(x=>x.id),['good']);
  assert.equal(rows[0].recordCount,1);assert.equal(rows[0].body.feedback.sessionRpe,7);
  assert.doesNotMatch(JSON.stringify(rows),/PRIVATE|coachNotes|results|comment/u);
});
test('HX02 no read-only history projection for another identity or a non-ended service',()=>{
  for(const status of ['active','paused','none']){
    const s=state([record('x')]);s.collections.clients[0].trainingServiceStatus=status;
    assert.equal(projectEndedClientTrainingHistory(s,owner),null);
  }
  assert.equal(projectEndedClientTrainingHistory(state([record('x')]),'client-b'),null);
  assert.equal(projectEndedClientTrainingHistory(state([record('x')],{identity:{role:'coach',clientId:owner}}),owner),null);
});
test('HX02 canonical duplicate revisions and contradictory completion are not promoted into history',()=>{
  const s=state([record('same',{revision:2,title:'A',results:{a:{reps:1}}}),record('same',{revision:2,title:'B',results:{a:{reps:2}}}),record('later',{revision:1}),record('later',{revision:2,status:'active'}),record('conflicting',{executionStatus:'en_curso'})]);
  assert.deepEqual(projectEndedClientTrainingHistory(s,owner),[]);
});
test('HX02 unknown completion date and RPE remain absent; no creation date or zero is invented',()=>{
  const rows=projectEndedClientTrainingHistory(state([record('legacy',{completedAt:null,createdAt:'2026-12-01',feedback:{sessionRpe:null}})]),owner);
  assert.equal(rows.length,1);assert.equal(rows[0].date,null);assert.equal(rows[0].body.feedback,undefined);
  const html=renderCompletedSessionHistory({executions:rows});assert.match(html,/Fecha pendiente/u);assert.doesNotMatch(html,/Esfuerzo percibido|2026-12-01/u);
});
test('HX02 read-only history reuses existing presentation, escapes titles and exposes no workout action',()=>{
  const rows=projectEndedClientTrainingHistory(state([record('x',{title:'<img src=x onerror=alert(1)>',results:{a:{reps:8}},feedback:{sessionRpe:8}})]),owner);
  const html=renderCompletedSessionHistory({executions:rows},{hideEmpty:true});
  assert.match(html,/data-m43-session-history/u);assert.match(html,/&lt;img src=x onerror=alert\(1\)&gt;/u);assert.match(html,/>1 registro<\/span>/u);assert.match(html,/Esfuerzo percibido 8\/10/u);
  assert.doesNotMatch(html,/<img|data-workflow-action|data-session-action|data-m26-area/u);
});
test('HX02 Reports wires the read-only projection separately from IRI and preserves the route fence',()=>{
  const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
  const model=read('../src/m26/modules/route-view-model.js'),render=read('../src/m26/modules/route-render.js'),guard=read('../src/m26/shell/route-guard.js');
  assert.match(model,/endedTrainingHistory:role==='client'\?projectEndedClientTrainingHistory\(state,clientId\):null/u);
  assert.match(render,/\$\{endedHistory\}\$\{clientDiagnosis\}\$\{iriDocuments\}/u);
  assert.match(render,/No hay sesiones confirmadas disponibles en esta vista\./u);
  assert.match(guard,/TRAINING_SERVICE_AREAS=new Set\(\['planificacion','sesion','progreso','actividad','retos','inteligencia'\]\)/u);
  assert.match(guard,/!hasTrainingService\(serviceClient\)&&\s*TRAINING_SERVICE_AREAS\.has\(requested\)/u);
});

test('HX10 existing history does not promote an empty or invalid effort to a measured zero',()=>{
  for(const value of [null,undefined,false,'',0,'0',11,NaN]){
    const html=renderCompletedSessionHistory({executions:[{statusRaw:'completed',body:{feedback:{sessionRpe:value}}}]});
    assert.doesNotMatch(html,/Esfuerzo percibido/u);
  }
  const valid=renderCompletedSessionHistory({executions:[{statusRaw:'completed',body:{feedback:{sessionRpe:'6'}}}]});
  assert.match(valid,/Esfuerzo percibido 6\/10/u);
});
