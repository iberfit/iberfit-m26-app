import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {filterCoachPlanRecords,collectCoachPlanRecords,revealCoachPlanRecord,renderCoachPlanFinder,COACH_PLAN_FINDER_PAGE} from '../src/m26/planning/coach-plan-finder.js';
import {renderCoachPlanningSessionsProgressive,renderCoachSessionPreparationContext} from '../src/m26/modules/route-render.js';
import {renderCoachSessionsProgressive,renderRc39Route} from '../src/m26/rc39/route-render.js';
import {buildPreparedSessionOutline,renderPreparedSessionOutline} from '../src/m26/intelligence/prepared-session-outline.js';
import {buildNextSessionPreparation} from '../src/m26/intelligence/next-session-prep.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';

test('Coach finder matches every query token with accent folding, stable order and explicit status',()=>{
  const rows=Object.freeze([
    {title:'Fuerza A',search:'fuerza a 2026-12-01 sentadilla publicado',status:'published'},
    {title:'Fuerza B',search:'fuerza b 2026-12-02 sentadilla retirado',status:'withdrawn'},
    {title:'Movilidad A',search:'movilidad a 2026-12-03 borrador',status:'draft'},
    {title:'Fuerza C',search:'fuerza c 2026-12-04 archivado',status:'archived'},
  ].map(Object.freeze));
  assert.deepEqual(filterCoachPlanRecords(rows,{query:'  FÚERZA   sentadílla '}).records.map(r=>r.title),['Fuerza A','Fuerza B']);
  assert.deepEqual(filterCoachPlanRecords(rows,{query:'fuerza',status:'retired'}).records.map(r=>r.title),['Fuerza B','Fuerza C']);
  assert.equal(filterCoachPlanRecords(rows,{query:'2026-12-03',status:'draft'}).records[0],rows[2]);
  assert.equal(filterCoachPlanRecords(rows,{query:'sentadilla',status:'draft'}).total,0);
  assert.equal(filterCoachPlanRecords(rows,{status:'__proto__'}).total,4);
  assert.equal(filterCoachPlanRecords(rows,{query:'f'}).total,3);
});
test('finder bounds result DOM to eight per page, not the underlying record count',()=>{
  const rows=Array.from({length:231},(_,i)=>Object.freeze({title:'Entrenamiento '+(i+1),search:'entrenamiento '+(i+1),status:'published'}));
  const before=JSON.stringify(rows);
  const first=filterCoachPlanRecords(rows,{query:'entrenamiento',page:-5}),last=filterCoachPlanRecords(rows,{page:9999});
  assert.equal(first.total,231);assert.equal(first.records.length,COACH_PLAN_FINDER_PAGE);
  assert.equal(last.pages,29);assert.equal(last.page,28);assert.equal(last.records.length,7);
  assert.equal(last.records.at(-1),rows.at(-1));assert.equal(JSON.stringify(rows),before);
});
const planRecord=(i,status='published')=>({id:'s-'+i,title:'Sesión '+i,dateLabel:'Día '+i,date:'2026-12-01',publication:{status,statusLabel:status==='withdrawn'?'Retirado':'Publicado',actions:status==='published'?[{action:'withdraw',label:'Retirar',requiresReason:true}]:[]},clientContent:{title:'Sesión '+i,sections:[{title:'Contenido',items:[{title:'Sentadilla',detail:'3 series'}]}]},raw:{}});
test('planning finder is embedded only in professional list; all original canonical actions remain once',()=>{
  const rows=Array.from({length:50},(_,i)=>planRecord(i+1,i===49?'withdrawn':'published'));
  const html=renderCoachPlanningSessionsProgressive(rows);
  assert.match(html,/data-plan-finder-scope/);
  assert.match(html,/data-plan-finder-total="50"/);
  assert.equal((html.match(/data-plan-finder-record/g)||[]).length,50);
  assert.equal((html.match(/data-publication-card(?:>| )/g)||[]).length,50);
  assert.equal((html.match(/data-publication-action="withdraw"/g)||[]).length,49);
  assert.match(html,/data-plan-finder-state="withdrawn"/);
  assert.match(html,/data-coach-planning-template/);
  assert.doesNotMatch(renderCoachPlanningSessionsProgressive(rows.slice(0,2)),/data-plan-finder-query/);
  assert.match(renderCoachPlanningSessionsProgressive(rows,'planning'),/Buscar ciclos/);
});
function fakeCard(title,state,date,exercises=[]){
  const heading={textContent:title,focus(){this.focused=true;},scrollIntoView(){this.scrolled=true;}};
  const card={dataset:{planFinderState:state,planFinderDate:date},attrs:{},
    querySelector(selector){if(selector.includes('h3'))return heading;if(selector.includes('eyebrow'))return{textContent:date};if(selector.includes('badge'))return{textContent:state};return null;},
    querySelectorAll(){return exercises.map(textContent=>({textContent}));},
    matches:s=>s==='[data-plan-finder-record]',
    closest(){return this.batch||null;},contains:n=>n===heading,
    setAttribute(k,v){this.attrs[k]=v;},removeAttribute(k){delete this.attrs[k];}};
  return {card,heading};
}
test('finder indexes inert records without mounting them, and reveals exactly one original batch without cloning actions',()=>{
  const f=fakeCard('Actual','published','2026-12-02',['Remo']);
  const h=fakeCard('Anterior','withdrawn','2026-11-02',['Sentadilla búlgara']);
  const outer={tagName:'DETAILS',open:false,parentElement:null};
  let mounted=0,removed=0;
  const content={querySelectorAll:()=>[h.card]};
  const template={content,remove(){removed++;}};
  const mount={querySelectorAll:()=>mounted?[h.card]:[],append(c){assert.equal(c,content);mounted++;h.card.parentElement=batch;h.card.batch=batch;}};
  const batch={tagName:'DETAILS',open:false,parentElement:outer,matches:()=>false,hasAttribute:x=>x==='data-coach-planning-batch',
    querySelector:s=>s.includes('template')?(removed?null:template):mount};
  const scope={isConnected:true,contains:n=>n===batch||n===f.card||(mounted>0&&n===h.card),
    querySelectorAll:()=>mounted?[f.card,batch,h.card]:[f.card,batch]};
  outer.parentElement=scope;f.card.parentElement=scope;
  const rows=collectCoachPlanRecords(scope);
  assert.equal(rows.length,2);assert.equal(mounted,0);
  const found=filterCoachPlanRecords(rows,{query:'sentadilla bulgara',status:'retired'}).records[0];
  assert.equal(found.card,h.card);
  assert.equal(revealCoachPlanRecord(scope,found),true);
  assert.equal(mounted,1);assert.equal(removed,1);assert.equal(batch.open,true);assert.equal(outer.open,true);
  assert.equal(h.heading.focused,true);assert.equal(h.heading.scrolled,true);
  assert.equal(h.card.attrs['data-plan-finder-selected'],'true');
  assert.equal(collectCoachPlanRecords(scope).length,2);
  assert.equal(revealCoachPlanRecord(scope,found),true);assert.equal(mounted,1);
  assert.equal(revealCoachPlanRecord(scope,rows[0]),true);assert.equal(h.card.attrs['data-plan-finder-selected'],undefined);
  assert.equal(f.card.attrs['data-plan-finder-selected'],'true');
  scope.isConnected=false;assert.equal(revealCoachPlanRecord(scope,found),false);
});
const cid='client-a';
const session={id:'prepared-a',clientId:cid,status:'publicado',title:'Fuerza y control',durationMinutes:48,deliveryModality:'presencial',blocks:[
  {id:'b1',type:'exercise',exerciseId:'squat',name:'Sentadilla',sets:3},
  {id:'b2',type:'biserie',exerciseIds:['row','squat'],rounds:2,prescriptions:{}},
  {id:'b3',type:'tabata',exerciseIds:['bike'],rounds:8},
  {id:'b4',type:'exercise',exerciseId:'press',name:'<img src=x onerror=1>',sets:null},
  {id:'b5',type:'amrap',exerciseIds:['run'],rounds:null},
]};
const names=id=>({row:'Remo',bike:'Bicicleta',run:'Carrera'}[id]||id);
test('prepared outline preserves block semantics, repeated occurrences and absent counts without inventing training volume',()=>{
  const before=JSON.stringify(session);
  const p=buildPreparedSessionOutline(session,{clientId:cid,exerciseName:names});
  assert.equal(p.blockCount,5);assert.equal(p.movementOccurrences,6);assert.equal(p.distinctExercises,5);assert.equal(p.durationMinutes,48);
  assert.deepEqual(p.rows.map(r=>[r.type,r.quantity]),[['exercise',3],['biserie',2],['tabata',8],['exercise',null],['amrap',null]]);
  assert.deepEqual(p.rows[1].movements,['Remo',null]);assert.equal(p.rows[0].movements[0],'Sentadilla');
  assert.equal(JSON.stringify(session),before);
  assert.ok(Object.isFrozen(p.rows));assert.ok(Object.isFrozen(p.rows[1].movements));
  const html=renderPreparedSessionOutline(p);
  assert.match(html,/3 series/);assert.match(html,/2 rondas/);assert.match(html,/Cantidad sin verificar/);
  assert.match(html,/Consultar los bloques restantes/);assert.match(html,/&lt;img src=x onerror=1&gt;/);assert.doesNotMatch(html,/<img src=x/);
  assert.doesNotMatch(html,/data-workflow-action|series realizadas|sesión completada/);
});
test('prepared outline refuses conflicting scope, mirrored blocks, duplicate block IDs or unrecognized group semantics',()=>{
  for(const invalid of [
    {...session,clientId:'other'},
    {...session,body:{client_id:'other',blocks:session.blocks}},
    {...session,body:{clientId:cid,blocks:session.blocks.slice(1)}},
    {...session,blocks:[session.blocks[0],session.blocks[0]]},
    {...session,blocks:[{id:'bad',type:'emom',exerciseIds:['squat'],rounds:4}]},
    {...session,blocks:[{id:'b',type:'biserie',exerciseIds:['row','row'],rounds:3}]},
  ])assert.equal(buildPreparedSessionOutline(invalid,{clientId:cid}),null);
  const p=buildPreparedSessionOutline({...session,body:{clientId:cid,blocks:structuredClone(session.blocks),duration_minutes:50}},{clientId:cid});
  assert.equal(p.durationMinutes,null);assert.equal(p.blockCount,5);
});
function state(role,sessionRecords=[session],appointments=[]){
  return {identity:{id:'actor',role},selectedClientId:cid,collections:{clients:[{id:cid,name:'Cliente'}],sessions:sessionRecords,appointments,sessionExecutions:[],checkins:[],iriAssessments:[],m26Entities:[]}};
}
test('actual preparation uses the selected appointment session only, and outline stays Coach-only',()=>{
  const now=new Date('2026-12-29T12:00:00Z');
  const other={...session,id:'newer',updatedAt:'2026-12-29T11:00:00Z',blocks:[{id:'other',type:'exercise',exerciseId:'other',sets:8}]};
  const app={id:'appt',clientId:cid,status:'confirmada',sessionId:session.id,startAt:'2026-12-29T13:00:00Z',endAt:'2026-12-29T14:00:00Z'};
  const coach=buildNextSessionPreparation(state('coach',[session,other],[app]),cid,{now,exerciseName:names});
  assert.equal(coach.session.id,session.id);assert.equal(coach.preparedOutline.blockCount,5);
  const vm={kind:'sesion',role:'coach',clientId:cid,rc39:{role:'coach'},nextSessionPreparation:coach};
  const rendered=renderCoachSessionPreparationContext(vm);
  assert.match(rendered,/data-coach-prepared-outline/);
  assert.equal(renderCoachSessionPreparationContext({...vm,clientId:'another-client'}),'');
  for(const role of ['client','admin'])assert.equal(Object.hasOwn(buildNextSessionPreparation(state(role),cid,{now}), 'preparedOutline'),false);
  const unavailable=buildNextSessionPreparation(state('coach',[other],[app]),cid,{now});
  assert.equal(unavailable.session.source,'appointment-mismatch');assert.equal(unavailable.preparedOutline,null);
});
test('Coach real RC39 session route uses read-only finder without confusing ownership with publication status',()=>{
  const item=i=>({id:'work-'+i,clientId:cid,title:'Trabajo '+i,ownership:'coach_led',visibility:'summary_only',visible:true,modality:'presencial',session:{...session,id:'work-'+i},startAt:'2026-12-28T10:00:00Z'});
  const items=[item(1),item(2),item(3)];
  const html=renderCoachSessionsProgressive(items,'presencial');
  assert.match(html,/data-plan-finder-total="3"/);assert.doesNotMatch(html,/data-plan-finder-status/);
  assert.equal((html.match(/data-rc39-session="/g)||[]).length,3);
  assert.equal((html.match(/data-plan-finder-record/g)||[]).length,3);
  for(const role of ['coach','client','admin']){
    const rendered=renderRc39Route({kind:'sesion',role,serviceActive:true,rc39:{role,sessionProjections:items},sessionPreviewAssets:{catalog:[]},selectedClient:{modality:'presencial'}});
    if(role==='coach'){assert.match(rendered,/id="m26-coach-session-cards" data-plan-finder-scope/);assert.match(rendered,/data-plan-finder-query/);}
    else assert.doesNotMatch(rendered,/data-plan-finder-query|data-plan-finder-record|data-plan-finder-scope/);
  }
});
test('new Coach tools have translations, accessible fallback and precache coverage',()=>{
  for(const label of ['Buscar sesiones','Buscar ciclos','Ir al registro','Consultar los bloques restantes','Estructura del entrenamiento preparado']){
    for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate(label,{language}),label,{label,language});
  }
  const html=renderCoachPlanFinder('session',8);assert.match(html,/data-plan-finder-total="8" hidden/);assert.match(html,/role="status" aria-live="polite"/);
  const src=readFileSync('src/m26/planning/coach-plan-finder.js','utf8');assert.match(src,/records\?\?=collectCoachPlanRecords\(scope\)/);assert.doesNotMatch(src,/fetch\(|localStorage|data-workflow-action/);
  const sw=readFileSync('public/m26/sw.js','utf8');assert.match(sw,/\/src\/m26\/planning\/coach-plan-finder.js/);assert.match(sw,/\/src\/m26\/intelligence\/prepared-session-outline.js/);
});

test('prepared equipment lists exact distinct catalog references, not gear quantities or availability',()=>{
  const lookups=[];
  const equipment=id=>{lookups.push(id);return {squat:'Mancuernas',row:'Mancuernas',bike:'Bicicleta',run:'',press:null}[id];};
  const p=buildPreparedSessionOutline(session,{clientId:cid,exerciseName:names,exerciseEquipment:equipment});
  assert.equal(lookups.length,5);assert.equal(new Set(lookups).size,5);
  assert.deepEqual(p.equipment,{covered:3,total:5,labels:[{label:'Mancuernas',count:2},{label:'Bicicleta',count:1}]});
  const html=renderPreparedSessionOutline(p);
  assert.match(html,/Material de referencia del catálogo/);assert.match(html,/3 \/ 5/);assert.match(html,/No confirma disponibilidad ni cantidades/);
  const prep=buildNextSessionPreparation(state('coach'),cid,{now:new Date('2026-12-29T12:00:00Z'),exerciseEquipment:equipment});
  assert.equal(prep.preparedOutline.equipment.covered,3);
  const other=buildNextSessionPreparation(state('admin'),cid,{now:new Date('2026-12-29T12:00:00Z'),exerciseEquipment:()=>{throw Error('must not read');}});
  assert.equal(Object.hasOwn(other,'preparedOutline'),false);
});

test('the actual Coach route view model projects catalog material into the same owner-scoped preparation',async()=>{
  const {createRouteViewModel}=await import('../src/m26/modules/route-view-model.js');
  const {renderRouteView}=await import('../src/m26/modules/route-render.js');
  const value=state('coach');
  value.collections.clients[0].trainingServiceStatus='active';
  const catalog=[{id:'squat',name_es:'Sentadilla',equipment:'Mancuernas'},{id:'row',name_es:'Remo',equipment:'Mancuernas'},{id:'bike',name_es:'Bicicleta',equipment:'Bicicleta'}];
  const vm=createRouteViewModel({activeArea:'sesion',identity:value.identity,page:{title:'Sesión'}},value,new Date('2026-12-29T12:00:00Z'),{catalog});
  assert.equal(vm.nextSessionPreparation?.preparedOutline?.equipment?.covered,3);
  assert.match(renderRouteView(vm),/Material de referencia del catálogo/);
});
