import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {buildSessionPdfModel,renderSessionPdf,sessionPdfRecord,downloadSessionPdf} from '../src/m26/workflows/session-pdf.js';
import {createSessionDraft,addCatalogExercise,addTrainingGroup,closeTrainingGroup,acceptSessionPreview} from '../src/m26/workflows/session-builder.js';
const entries=[{id:'squat',name_es:'Sentadilla con barra',equipment:'barra',pattern:'sentadilla'},{id:'press',name_es:'Press de banca',equipment:'barra'},{id:'row',name_es:'Remo con mancuerna'},{id:'run',name_es:'Carrera continua',pattern:'cíclico'}];
const catalog=new Map(entries.map(ex=>[ex.id,ex]));
function fixture(){
 const draft=createSessionDraft({clientId:'client-a',title:'Fuerza y resistencia',durationMinutes:60});
 addCatalogExercise(draft,'squat',catalog,{sets:3,reps:'8–12',plannedLoad:'40 kg',restSeconds:90,plannedWarmupMinutes:5,targetRpe:7,targetRir:3,prescriptionNotes:'Aproximación: 10 repeticiones con barra vacía.\nMantén el control durante el descenso.',progression:'Ajustar según indicaciones del entrenador.',alternativeId:'press'});
 addTrainingGroup(draft,'biserie');addCatalogExercise(draft,'press',catalog,{reps:'10',plannedLoad:'20 kg',restSeconds:0});addCatalogExercise(draft,'row',catalog,{reps:'12 por lado',plannedLoad:'12 kg',restSeconds:60});
 addCatalogExercise(draft,'run',catalog,{sets:1,plannedDurationMinutes:15,plannedDistanceKm:'2',plannedPace:'7:30',targetHeartRateZone:'Z2',plannedWarmupMinutes:'3',plannedCooldownMinutes:'2'});
 acceptSessionPreview(draft,catalog);return draft;
}
test('reviewed draft exports all ordered blocks and prescribed values, without private arbitrary fields',()=>{
 const draft=fixture();draft.privateNotes='SECRET';draft.blocks[0].internalNote='PRIVATE';const before=JSON.stringify(draft);
 const model=buildSessionPdfModel(draft,catalog,{clientName:'Persona de ejemplo'});
 assert.equal(JSON.stringify(draft),before);assert.equal(model.blocks.length,3);
 assert.match(model.blocks[0].heading,/Sentadilla/);assert.equal(model.blocks[0].exercises[0].quantity,'3 series');
 const flat=JSON.stringify(model);for(const value of ['40 kg','8–12','Descanso (s): 90','Calentamiento previsto (min): 5','Aproximación','Alternativa prevista: Press de banca','Biserie · 3 rondas','12 por lado','Ritmo objetivo (min/km): 7:30','Zona de FC (ej. Z2): Z2'])assert.ok(flat.includes(value),value);
 assert.doesNotMatch(flat,/SECRET|PRIVATE|client-a/);assert.equal(model.published,false);
});
test('unreviewed, invalid, missing or incomplete prescriptions fail closed',()=>{
 const draft=fixture();assert.throws(()=>buildSessionPdfModel({...draft,previewAccepted:false},catalog),/INVALID_PLAN/);
 assert.throws(()=>buildSessionPdfModel({...draft,blocks:[]},catalog),/INVALID_PLAN/);
 assert.throws(()=>buildSessionPdfModel(draft,new Map()),/INVALID_PLAN/);
});
test('published source requires exact client and session IDs and rejects conflicting or withdrawn data',()=>{
 const draft=fixture();const body={...draft,status:'published',visibleToClient:true};const record={id:draft.id,clientId:'client-a',status:'publicado',body};
 const opts={clientId:'client-a',sessionId:draft.id};const source=sessionPdfRecord(record,catalog,opts);
 assert.equal(buildSessionPdfModel(source,catalog,{published:true}).published,true);
 for(const invalid of [{...record,clientId:'other'},{...record,status:'withdrawn'},{...record,body:{...body,clientId:'other'}},{...record,body:{...body,id:'other'}},{...record,body:{...body,status:'draft'}},{...record,visibleToClient:false},{...record,body:{...body,visible_to_client:'false'}},{...record,estado:'retirado'}])assert.throws(()=>sessionPdfRecord(invalid,catalog,opts),/M26_SESSION_PDF_/);
 assert.throws(()=>sessionPdfRecord(record,catalog,{...opts,sessionId:'wrong'}),/SCOPE/);
});
test('valid PDF uses ASCII syntax, hex-encoded data, page tree, accurate cross-reference offsets',()=>{
 const draft=fixture();draft.title='Sesión (a) <script> / ü ñ';const pdf=Buffer.from(renderSessionPdf(buildSessionPdfModel(draft,catalog))).toString('ascii');
 assert.ok(pdf.startsWith('%PDF-1.4\n'));assert.ok(pdf.endsWith('%%EOF\n'));assert.doesNotMatch(pdf,/<script>/);
 const xref=Number(pdf.match(/startxref\n(\d+)/)[1]);assert.equal(pdf.slice(xref,xref+4),'xref');
 const lines=pdf.slice(xref).split('\n'),size=Number(lines[1].split(' ')[1]);for(let id=1;id<size;id++)assert.ok(pdf.slice(Number(lines[id+2].slice(0,10))).startsWith(`${id} 0 obj\n`));
});
test('long prescriptions paginate without truncation; unsupported text fails rather than corrupting content',()=>{
 const draft=fixture();draft.blocks[0].prescriptionNotes=('Indicaciones detalladas para el movimiento. '.repeat(20))+' FINAL123';
 for(let i=0;i<12;i++)draft.blocks.push({...draft.blocks[0],id:'copy'+i});
 const pdf=Buffer.from(renderSessionPdf(buildSessionPdfModel(draft,catalog))).toString('ascii');assert.ok(Number(pdf.match(/\/Type \/Pages \/Count (\d+)/)[1])>1);assert.ok(pdf.includes(Buffer.from('FINAL123').toString('hex').toUpperCase()));
 draft.title='Sesión 🏋';assert.throws(()=>renderSessionPdf(buildSessionPdfModel(draft,catalog)),/UNSUPPORTED_TEXT/);
});
test('download creates PDF blob with generic filename and removes object URL',async()=>{
 const model=buildSessionPdfModel(fixture(),catalog);let blob,clicked=false,removed=false,revoked=false,timer;
 const anchor={click(){clicked=true;},remove(){removed=true;}};
 downloadSessionPdf(model,{scope:{document:{body:{append(){}},createElement(){return anchor;}},URL:{createObjectURL(b){blob=b;return 'blob:test';},revokeObjectURL(){revoked=true;}},setTimeout(fn){timer=fn;}}});
 assert.equal(blob.type,'application/pdf');assert.equal(anchor.download,'IBERFIT-sesion.pdf');assert.ok(clicked&&removed);assert.equal(revoked,false);timer();assert.equal(revoked,true);
 assert.match(Buffer.from(await blob.arrayBuffer()).toString('ascii'),/^%PDF-1\.4/);
});
test('both exports are explicitly wired and draft UI is coach scoped',()=>{
 const source=fs.readFileSync(new URL('../src/m26/workflows/session-controller.js',import.meta.url),'utf8');assert.match(source,/data-session-pdf-draft/);assert.match(source,/state\.selectedClientId!==context\.draft\.clientId/);
 const workflow=fs.readFileSync(new URL('../src/m26/app/workflow-controller.js',import.meta.url),'utf8');assert.match(workflow,/action==='download-session-pdf'\)exportPublishedSessionPdf/);
 const route=fs.readFileSync(new URL('../src/m26/modules/route-render.js',import.meta.url),'utf8');assert.match(route,/data-workflow-action="download-session-pdf"/);
 const builder=fs.readFileSync(new URL('../src/m26/workflows/session-ui.js',import.meta.url),'utf8');assert.match(builder,/role==='coach'\?'<button type="button" data-session-pdf-draft/);
});
if(process.env.IBERFIT_PDF_FIXTURE_DIR){
 const model=buildSessionPdfModel(fixture(),catalog,{clientName:'Persona de ejemplo'});fs.writeFileSync(process.env.IBERFIT_PDF_FIXTURE_DIR+'/session-example.pdf',renderSessionPdf(model));
 const published={...fixture(),status:'published',visibleToClient:true};fs.writeFileSync(process.env.IBERFIT_PDF_FIXTURE_DIR+'/session-published.pdf',renderSessionPdf(buildSessionPdfModel(published,catalog,{clientName:'Persona de ejemplo',published:true})));
 const long=fixture();long.blocks[0].prescriptionNotes='Control del movimiento. '.repeat(39)+' FIN DE LA INDICACIÓN';for(let i=0;i<12;i++)long.blocks.push({...long.blocks[0],id:'long'+i});fs.writeFileSync(process.env.IBERFIT_PDF_FIXTURE_DIR+'/session-long.pdf',renderSessionPdf(buildSessionPdfModel(long,catalog,{clientName:'Persona de ejemplo'})));
}

test('dedicated native PDF channel uses only generated bytes; never creates a blob or path',()=>{
 const model=buildSessionPdfModel(fixture(),catalog);const messages=[];
 const scope={IBERFIT_SESSION_PDF_NATIVE:{postMessage(value){messages.push(value);}},URL:{createObjectURL(){assert.fail('native blob fallback');}}};
 downloadSessionPdf(model,{scope});assert.equal(messages.length,1);assert.equal(messages[0],Buffer.from(renderSessionPdf(model)).toString('ascii'));
});
test('older pinned Android and Apple hosts fail visibly rather than pretend a download',()=>{
 const model=buildSessionPdfModel(fixture(),catalog);
 for(const scope of [{IBERFIT_CONNECTED360_NATIVE:{}},{IBERFIT_CONNECTED360_QA:{}},{webkit:{messageHandlers:{iberfitConnected360AppleQa:{}}}},{webkit:{messageHandlers:{iberfitConnected360AppleForegroundQa:{}}}}]){
  assert.throws(()=>downloadSessionPdf(model,{scope}),/NATIVE_UNAVAILABLE/);
 }
});
test('native bridge failure never silently falls back to a browser download',()=>{
 const model=buildSessionPdfModel(fixture(),catalog);
 assert.throws(()=>downloadSessionPdf(model,{scope:{IBERFIT_SESSION_PDF_NATIVE:{postMessage(){throw new Error('bridge unavailable');}}}}),/bridge unavailable/);
});
test('native PDF export is origin-bound, explicit document picker, retired on controller destruction',async()=>{
 const {invalidateSessionPdfExport,sessionPdfErrorMessage}=await import('../src/m26/workflows/session-pdf.js');const messages=[];
 invalidateSessionPdfExport({IBERFIT_SESSION_PDF_NATIVE:{postMessage(value){messages.push(value);}}});assert.deepEqual(messages,['invalidate']);
 assert.doesNotThrow(()=>invalidateSessionPdfExport({IBERFIT_SESSION_PDF_NATIVE:{postMessage(){throw Error('closed');}}}));
 assert.match(sessionPdfErrorMessage(Error('M26_SESSION_PDF_NATIVE_UNAVAILABLE')),/Usa el navegador/);
 const app=fs.readFileSync(new URL('../src/m26/app/application.js',import.meta.url),'utf8');assert.match(app,/function destroyControllers\([^\n]+\)\{(?:roleSwitchGeneration\+\+;roleSwitchBusy=false;)?invalidateSessionPdfExport\(\);/);
 const native=fs.readFileSync(new URL('../native/android-host/phone-app/src/main/java/cl/iberfit/m26/phone/Connected360SecureWebViewActivity.kt',import.meta.url),'utf8');
 const bridge=native.slice(native.indexOf('// Separate origin-bound export channel:'));
 assert.match(bridge,/SessionPdfExportLease.CHANNEL/);assert.match(bridge,/Connected360OriginGate.trusted\(/);assert.match(bridge,/isMainFrame, production/);assert.match(bridge,/!trustedTopPage\(view\)/);assert.match(bridge,/hasWindowFocus\(\)/);assert.match(bridge,/pdfPicker.launch\(SessionPdfExportLease.FILENAME\)/);
 assert.match(native,/ActivityResultContracts.CreateDocument\("application\/pdf"\)/);assert.match(native,/uri\?\.scheme == "content"/);assert.match(native,/allowFileAccess = false/);assert.match(native,/allowContentAccess = false/);assert.doesNotMatch(native,/addJavascriptInterface\(/);
});
