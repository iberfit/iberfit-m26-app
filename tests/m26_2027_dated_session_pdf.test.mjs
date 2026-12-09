import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {webcrypto} from 'node:crypto';
import {createSessionDraft,addCatalogExercise} from '../src/m26/workflows/session-builder.js';
import {buildDatedSessionPdfModel,renderSessionPdf} from '../src/m26/workflows/session-pdf.js';
import {createDatedOccurrenceQaUi} from '../src/m26/workflows/occurrence-qa-ui.js';
import {M26_ACTION_REGISTRY} from '../src/m26/ui/interactive-audit.js';
const OWNER='10000000-0000-4000-8000-000000000001',CLIENT='20000000-0000-4000-8000-000000000001',OTHER='20000000-0000-4000-8000-000000000002',SESSION='30000000-0000-4000-8000-000000000001',OCC='40000000-0000-4000-8000-000000000001';
const catalog=new Map([['squat',{id:'squat',name_es:'Sentadilla con barra',equipment:'barra',pattern:'sentadilla'}]]);
function fixture(day='2026-12-08'){
 const draft=createSessionDraft({clientId:CLIENT,title:'Fuerza de piernas',durationMinutes:60});
 addCatalogExercise(draft,'squat',catalog,{sets:3,reps:'10',plannedLoad:'40 kg',restSeconds:90,prescriptionNotes:'Aproximación con barra vacía.'});
 const blocks=draft.blocks;
 const queue=blocks.map(({id,type,exerciseId,sets,...prescription})=>({blockId:id,exerciseId,sets:Number(sets),prescription}));
 const occurrence={id:OCC,clientId:CLIENT,sessionId:SESSION,appointmentId:null,localDate:day,localTime:null,timeZone:'America/Santiago',durationMinutes:60,status:'confirmada',revision:1,executionId:null};
 const row={...occurrence,appointmentStatus:null,title:'Nombre de calendario no autoritativo'};
 const privateRecord={kind:'private-occurrence',occurrence,prescriptionSnapshot:{clientId:CLIENT,sessionId:SESSION,title:draft.title,blocks,queue},executionBody:null};
 return {row,privateRecord};
}
const modelFor=({row,privateRecord})=>buildDatedSessionPdfModel(privateRecord,catalog,{row,clientId:CLIENT});
test('dated PDF uses frozen private prescription and Chilean civil date, not mutable calendar title or actual results',()=>{
 const f=fixture();const before=JSON.stringify(f);const model=modelFor(f);
 assert.equal(model.title,'Fuerza de piernas');assert.equal(model.duration,60);assert.equal(model.scheduledDate,'08/12/2026');assert.equal(JSON.stringify(f),before);
 const data=JSON.stringify(model);assert.match(data,/40 kg/);assert.doesNotMatch(data,/Nombre de calendario|20000000|40000000/);
 const pdf=Buffer.from(renderSessionPdf(model));assert.match(pdf.toString('ascii'),/^%PDF-1\.4/);
 if(process.env.IBERFIT_PDF_FIXTURE_DIR)fs.writeFileSync(process.env.IBERFIT_PDF_FIXTURE_DIR+'/dated.pdf',pdf);
});
test('calendar and private read must match client, occurrence, source, date, time, revision, status and duration',()=>{
 for(const [key,value] of Object.entries({clientId:OTHER,id:OTHER,sessionId:OTHER,localDate:'2026-12-09',localTime:'09:00',revision:2,status:'cancelada',durationMinutes:45,appointmentId:OTHER,timeZone:'UTC'})){
  const f=fixture();f.privateRecord.occurrence[key]=value;assert.throws(()=>modelFor(f),/DATE_SCOPE_CHANGED/,key);
 }
 for(const state of ['planificada','cancelada']){const f=fixture();f.row.status=state;f.privateRecord.occurrence.status=state;assert.throws(()=>modelFor(f),/DATE_SCOPE_CHANGED/);}
});
test('frozen queue mismatch or unavailable catalog must not yield a partial document',()=>{
 const f=fixture();f.privateRecord.prescriptionSnapshot.queue[0].prescription.plannedLoad='99 kg';assert.throws(()=>modelFor(f),/PRESCRIPTION_DRIFT/);
 const g=fixture();assert.throws(()=>buildDatedSessionPdfModel(g.privateRecord,new Map(),{row:g.row,clientId:CLIENT}),/INVALID_PLAN/);
});
test('timed and historical confirmed dates are labelled as prescription, not proof of execution',()=>{
 const f=fixture();f.row.localTime=f.privateRecord.occurrence.localTime='08:30:00';f.row.status=f.privateRecord.occurrence.status='completada';
 f.privateRecord.executionBody={feedback:{comment:'PRIVATE'},results:{x:{load:'999 kg'}}};const m=modelFor(f);assert.equal(m.scheduledDate,'08/12/2026 · 08:30');assert.doesNotMatch(JSON.stringify(m),/PRIVATE|999 kg/);
});
function harness(role='coach'){
 const state={identity:{role,clientId:CLIENT},selectedClientId:CLIENT,collections:{clients:[{id:CLIENT},{id:OTHER}],sessions:[],appointments:[]}};
 const listeners=new Map(),calls=[],downloads=[];let current,mutateRead=null;
 const clock={URL:{createObjectURL(blob){downloads.push(blob);return 'blob:synthetic';},revokeObjectURL(){}},setTimeout(){},document:{body:{append(){}},createElement(){return {click(){},remove(){}};}}};
 const root={ownerDocument:{defaultView:clock},addEventListener(k,v){listeners.set(k,v);},removeEventListener(k){listeners.delete(k);},contains:()=>true,querySelector:()=>null};
 const transport={async occurrenceCalendar(token,q){calls.push('calendar');current=fixture(q.startDate);return {kind:'calendar',clientId:CLIENT,count:1,hasMore:false,occurrences:[current.row]};},async occurrencePrivateRead(token,q){calls.push('private');assert.deepEqual(q,{clientId:CLIENT,occurrenceId:OCC});if(mutateRead)await mutateRead();return current.privateRecord;},occurrenceCommand(){throw Error('UNEXPECTED_WRITE');}};
 const original=globalThis.indexedDB;globalThis.indexedDB={open(){throw Error('UNEXPECTED_IDB_ACCESS');}};
 const ui=createDatedOccurrenceQaUi({enabled:true,root,ownerId:OWNER,projectRef:'gjztkdwfmunnzhtvxrsu',transport,getAuthContext:async()=>({userId:OWNER,role:state.identity.role,clientId:CLIENT,accessToken:'synthetic-token'}),getState:()=>state,onRender:()=>ui.renderPanel(),cryptoImpl:webcrypto,getCatalogExercise:id=>catalog.get(id)});ui.mount();
 async function click(action){const button={disabled:false,dataset:{u60Id:OCC},getAttribute:()=>action,closest:()=>null};await listeners.get('click')({target:{closest:selector=>selector==='[data-iberdates-action]'?button:null},preventDefault(){},stopPropagation(){}});}
 return {ui,state,calls,downloads,click,changeRead(fn){mutateRead=fn;},record:()=>current,close(){ui.destroy();globalThis.indexedDB=original;}};
}
test('Coach calendar action performs exactly one explicit private read and downloads without recovery key or write',async()=>{
 const h=harness();try{await h.click('u60-calendar');assert.match(h.ui.renderPanel(),/u60-download-pdf/);await h.click('u60-download-pdf');assert.deepEqual(h.calls,['calendar','private']);assert.equal(h.downloads.length,1);assert.equal(h.downloads[0].type,'application/pdf');assert.match(h.ui.renderPanel(),/PDF preparado/);}finally{h.close();}
});
test('client cannot export via forged action or see the Coach button',async()=>{
 const h=harness('client');try{await h.click('u60-calendar');assert.doesNotMatch(h.ui.renderPanel(),/u60-download-pdf/);await h.click('u60-download-pdf');assert.deepEqual(h.calls,['calendar']);assert.equal(h.downloads.length,0);}finally{h.close();}
});
test('date revision changes, cancellation and cross-client/ABA during private read prevent download',async()=>{
 for(const mode of ['revision','cancelled','switch','aba']){
  const h=harness();try{await h.click('u60-calendar');h.changeRead(()=>{if(mode==='revision')h.record().privateRecord.occurrence.revision++;else if(mode==='cancelled')h.record().privateRecord.occurrence.status='cancelada';else {h.state.selectedClientId=OTHER;h.ui.renderPanel();if(mode==='aba'){h.state.selectedClientId=CLIENT;h.ui.renderPanel();}}});await h.click('u60-download-pdf');assert.equal(h.downloads.length,0,mode);assert.deepEqual(h.calls,['calendar','private']);}finally{h.close();}
 }
 assert.deepEqual(M26_ACTION_REGISTRY['u60-download-pdf'].roles,['coach']);
});

test('dated PDF preserves structured approximation from the exact confirmed snapshot, not execution results',()=>{
 const f=fixture();const p=f.privateRecord.prescriptionSnapshot;const prescription={plannedWarmupMinutes:'5',prescriptionNotes:'Control técnico.\nSeries de aproximación: 10 × barra vacía; 6 × 30 kg.'};
 Object.assign(p.blocks[0],prescription);Object.assign(p.queue[0].prescription,prescription);
 f.privateRecord.executionBody={results:{x:{load:'999 kg'}}};const before=JSON.stringify(f);
 const m=modelFor(f),ex=m.blocks[0].exercises[0];assert.deepEqual(ex.preparation,['10 × barra vacía','6 × 30 kg']);assert.deepEqual(ex.guidance,['Indicaciones: Control técnico.']);assert.equal(ex.quantity,'3 series');assert.doesNotMatch(JSON.stringify(m),/999 kg/);assert.equal(JSON.stringify(f),before);
 assert.match(Buffer.from(renderSessionPdf(m)).toString('ascii'),/^%PDF-1\.4/);
 p.queue[0].prescription.prescriptionNotes='Series de aproximación: 1 × 1 kg.';assert.throws(()=>modelFor(f),/PRESCRIPTION_DRIFT/);
});
