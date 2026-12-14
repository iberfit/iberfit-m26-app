import test from 'node:test';
import assert from 'node:assert/strict';
import {createSessionDraft,addCatalogExercise,addTrainingGroup,updateSessionBlock,validateSessionDraft,reviewSessionPrescription} from '../src/m26/workflows/session-builder.js';
import {buildPeriodizationSnapshot} from '../src/m26/planning/periodization-workbench.js';
const catalog=new Map([['a',{id:'a',name_es:'Sentadilla',measurementProfile:'strength'}],['b',{id:'b',name_es:'Remo',measurementProfile:'strength'}]]);
const draft=()=>{const d=createSessionDraft({clientId:'c'});addCatalogExercise(d,'a',catalog,{sets:2,reps:'10',restSeconds:0,targetRir:0});return d;};
test('malformed scalar prescriptions cannot pass the draft validation as numeric zero or one',()=>{
 for(const [field,values] of Object.entries({sets:[true,[1],'0x2'],restSeconds:[null,'',false,[],[0],'0x0'],targetRpe:[true,[7],'0x7'],targetRir:[null,'',false,[],[0],'0x0']}))for(const value of values){const d=draft();d.blocks[0][field]=value;assert.equal(validateSessionDraft(d,catalog).ok,false,`${field}: ${JSON.stringify(value)}`);}
 const d=draft();assert.equal(validateSessionDraft(d,catalog).ok,true);d.blocks[0].restSeconds='0';d.blocks[0].targetRir='0';assert.equal(validateSessionDraft(d,catalog).ok,true);
});
test('group validation rejects malformed rounds, rest and RIR; preserves explicit zero',()=>{
 const d=draft();addTrainingGroup(d,'biserie',['a','b']);const group=d.blocks[1];
 group.prescriptions.a.restSeconds='0';group.prescriptions.a.targetRir=0;assert.equal(validateSessionDraft(d,catalog).ok,true);
 for(const value of [null,'',false,[],[0],'0x0']){const copy=structuredClone(d);copy.blocks[1].prescriptions.a.restSeconds=value;assert.equal(validateSessionDraft(copy,catalog).ok,false);copy.blocks[1].prescriptions.a.restSeconds=0;copy.blocks[1].prescriptions.a.targetRir=value;assert.equal(validateSessionDraft(copy,catalog).ok,false);}
 for(const value of [true,[1],'0x2']){const copy=structuredClone(d);copy.blocks[1].rounds=value;assert.equal(validateSessionDraft(copy,catalog).ok,false);}
});
test('invalid block collections return validation errors rather than throwing',()=>{
 for(const blocks of [{},'a',42,null]){const d={...draft(),blocks};assert.equal(validateSessionDraft(d,catalog).ok,false);assert.equal(reviewSessionPrescription(d,catalog).available,false);}
});
test('draft edit refuses hexadecimal numeric coercion and keeps previous valid inputs',()=>{
 const d=draft(),blockId=d.blocks[0].id;updateSessionBlock(d,{blockId,field:'sets',value:'0x8',catalog});assert.equal(d.blocks[0].sets,2);updateSessionBlock(d,{blockId,field:'targetRpe',value:'0x9',catalog});assert.equal(d.blocks[0].targetRpe,7);
});
const cycle={clientId:'c',startDate:'2026-11-01',endDate:'2026-11-30',weeklyFrequency:2};
const snap=extra=>buildPeriodizationSnapshot({collections:{}},'c',{cycle:{...cycle,...extra},now:new Date('2026-11-15T15:00:00Z')});
test('periodization rejects malformed date suffixes and inconsistent aliases',()=>{
 for(const startDate of ['2026-11-01 basura','2026-11-01Txx:xx:xxZ','2026-11-01Z'])assert.equal(snap({startDate}),null,startDate);
 assert.equal(snap({start_date:'2026-11-01-invalid'}),null);
});
test('periodization preserves valid historical timestamps and civil boundaries',()=>{
 for(const startDate of ['2026-11-01','2026-11-01T00:00:00Z',new Date('2026-11-01T00:00:00Z')]){const s=snap({startDate});assert.equal(s?.start,'2026-11-01');assert.equal(s?.weeks.length,5);}
});
test('builder index and planned steps never present invalid numeric data as configured work',async()=>{
 const {renderSessionBuilder}=await import('../src/m26/workflows/session-ui.js');
 const uiCatalog={get:id=>catalog.get(id),has:id=>catalog.has(id),search:()=>[...catalog.values()],facets:{patterns:[],equipment:[],difficulty:[],intent:[]}};
 const d=draft();addCatalogExercise(d,'b',catalog,{sets:3});d.blocks[0].sets=true;
 const html=renderSessionBuilder({draft:d,catalog:uiCatalog,role:'coach'});
 assert.match(html,/Series<\/span>: <span>—<\/span>/u);
 assert.match(html,/<span>Pasos previstos<\/span><strong>—<\/strong>/u);
 assert.match(html,/data-session-action="preview" disabled/u);
});
