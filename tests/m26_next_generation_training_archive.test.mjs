import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {connected360TrainingArchivePage,connected360SelectedDayTimeline,connected360WorkoutHistory,connected360RecentTrainingRows} from '../src/m26/wearables/v46-production-summary.js';
import {confirmedTrainingRecords,mountConfirmedTrainingArchive} from '../src/m26/wearables/controller.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const now=new Date('2026-12-12T15:00:00Z');
const day='2026-10-12';
const entries=Array.from({length:45},(_,i)=>({title:'Entrenamiento '+i,completedAt:new Date(Date.parse('2026-10-12T13:00:00Z')-i*60000).toISOString()}));
const make=(id,extras={})=>({id,clientId:'a',status:'completed',completedAt:'2026-10-12T13:00:00Z',title:id,...extras});
const state={identity:{role:'client',id:'owner-a',clientId:'a'},collections:{sessionExecutions:[]}};
const store={getState:()=>state};
test('NG19 archive spans all loaded confirmed dates, not just seven days; 20 bounded rows without duplicates',()=>{
 const rows=[...entries,{title:'older',completedAt:'2024-01-01T15:00:00Z'}];
 const pages=[0,1,2].map(page=>connected360TrainingArchivePage(rows,{now,page}));
 assert.deepEqual(pages.map(p=>p.rows.length),[20,20,6]);assert.equal(pages[0].total,46);
 assert.equal(new Set(pages.flatMap(p=>p.rows.map(r=>r.label))).size,46);
 assert.equal(pages[2].rows.at(-1).label,'older');assert.equal(pages[2].hasNext,false);assert.equal(pages[0].hasPrevious,false);
 assert.equal(connected360RecentTrainingRows(rows,{now}).length,0);
 assert.equal(connected360TrainingArchivePage(rows,{now,day,page:99}).page,2);
});
test('NG19 archive rejects invalid dates and future/missing/noncanonical timestamps; Chile civil date',()=>{
 const records=[{title:'late',completedAt:'2026-10-13T02:59:59.999Z'},{title:'next',completedAt:'2026-10-13T03:00:00Z'},...['2026-12-13T00:00:00Z','2026-02-30T12:00:00Z','2026-10-12',null].map(completedAt=>({completedAt,title:'bad'}))];
 assert.deepEqual(connected360TrainingArchivePage(records,{now,day}).rows.map(r=>r.label),['late']);
 assert.equal(connected360TrainingArchivePage(records,{now}).total,2);
 for(const options of [{day:'2026-02-30'},{page:-1},{limit:21},{day:null}])assert.equal(connected360TrainingArchivePage(records,{now,...options}),null);
});
test('NG19 projection uses canonical confirmation and scope; no raw feedback or foreign aliases',()=>{
 state.collections.sessionExecutions=[make('good',{privateNotes:'secret',body:{clientId:'a',sourceSnapshot:{title:'Título real'},privateNotes:'secret'}}),make('good',{privateNotes:'secret',body:{clientId:'a',sourceSnapshot:{title:'Título real'},privateNotes:'secret'}}),make('foreign',{clientId:'b'}),make('contradictory',{body:{client_id:'b'}}),make('optimistic',{syncStatus:'pending'}),make('denied',{serverConfirmed:false}),make('notclosed',{status:'planned'}),make('dated',{status:''}),make('pending',{pendingOperationIds:['op']}),make('typed',{executionStatus:'cerrada_confirmada'}),make('no-date',{completedAt:null,createdAt:'2026-10-12T13:00:00Z'})];
 const projected=confirmedTrainingRecords(store,'a');assert.equal(connected360TrainingArchivePage(projected,{now}).total,1);assert.equal(projected.find(r=>r.completedAt)?.title,'Título real');assert.ok(!JSON.stringify(projected).includes('secret'));
 assert.deepEqual(confirmedTrainingRecords(store,'b'),[]);state.identity.role='coach';assert.deepEqual(confirmedTrainingRecords(store,'a'),[]);state.identity.role='client';
});
test('NG19 selected date combines at most 20 imported and 10 own rows, preserves separate identities and time ordering',()=>{
 const imported=connected360WorkoutHistory({ok:true,provider:'health_connect',exerciseEvidence:[{sport:'running',startedAt:'2026-10-12T13:00:00Z',endedAt:'2026-10-12T13:30:00Z',authorizationState:'current'},{sport:'running',startedAt:'2026-10-11T13:00:00Z',endedAt:'2026-10-11T13:30:00Z',authorizationState:'current'}]},{now});
 const page=connected360SelectedDayTimeline(imported,entries,{day,now});assert.equal(page.ownTotal,45);assert.equal(page.rows.length,11);assert.equal(page.rows.filter(r=>r.source==='imported').length,1);assert.ok(page.rows.every(r=>r.dayKey===day));assert.ok(page.rows.every((r,i)=>!i||page.rows[i-1].orderAt>=r.orderAt));
 assert.equal(connected360SelectedDayTimeline([],entries,{day,now}).rows.length,10);
 assert.equal(connected360SelectedDayTimeline(imported,entries,{day:'2026-10-10',now}).rows.length,0);
});
function fixture(){
 const document={createElement(tag){return {tag,childNodes:[],dataset:{},listeners:{},attributes:{},textContent:'',value:'',isConnected:true,ownerDocument:document,append(...nodes){for(const n of nodes){n.parentNode=this;this.childNodes.push(n);}},replaceChildren(...nodes){this.childNodes.forEach(n=>n.isConnected=false);this.childNodes=[];this.append(...nodes);},setAttribute(k,v){this.attributes[k]=v;},addEventListener(type,fn){this.listeners[type]=fn;},remove(){this.isConnected=false;this.parentNode.childNodes=this.parentNode.childNodes.filter(n=>n!==this);}};},createTextNode(text){return {textContent:text,childNodes:[]};}};
 const all=(node,predicate)=>[...(predicate(node)?[node]:[]),...(node.childNodes||[]).flatMap(x=>all(x,predicate))];return {document,all};
}
test('NG19 independent archive lazy loads, pages, date-searches and clears; stale owner cannot access rows',async()=>{
 const {document,all}=fixture(),host=document.createElement('div');let active=true,reads=0;
 const archive=mountConfirmedTrainingArchive(host,{getRecords:()=>{reads++;return entries;},active:()=>active,now:()=>now});
 const panel=archive.panel,rows=()=>all(panel,n=>n.className==='m26-activity-entry');assert.equal(reads,0);
 panel.open=true;panel.listeners.toggle();assert.equal(rows().length,20);
 all(panel,n=>n.tag==='button'&&n.textContent==='Siguiente')[0].listeners.click();assert.equal(rows().length,20);assert.equal(all(panel,n=>n.tag==='strong')[0].textContent,'Entrenamiento 20');
 const form=all(panel,n=>n.tag==='form')[0];all(form,n=>n.tag==='input')[0].value='2026-10-11';form.listeners.submit({preventDefault(){}});assert.equal(rows().length,0);
 all(panel,n=>n.textContent==='Todas las fechas')[0].listeners.click();assert.equal(rows().length,20);
 panel.open=false;panel.listeners.toggle();assert.equal(rows().length,0);
 active=false;panel.open=true;panel.listeners.toggle();assert.equal(rows().length,0);assert.equal(host.hidden,true);assert.equal(archive.active(),false);
});
test('NG19 route and both provider controllers use the bounded archive without remote read additions',()=>{
 const ctl=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
 assert.match(ctl,/renderSelectedHistoryDay\(document,page,\{day,now:at,first:history.length===0/);assert.match(ctl,/renderSelectedHistoryDay\(document,page,\{day,now:new Date\(\),first:previousCursors.length===0/);
 assert.match(ctl,/confirmedArchive\?\.retire\(\);confirmedArchive=null;\s*clearProductionHistorySurface/);
 const route=readFileSync(new URL('../src/m26/modules/route-render.js',import.meta.url),'utf8');assert.match(route,/vm.role==='client'\?'<section class="m26-panel" data-confirmed-training-archive-host hidden/);
});
test('NG19 archive controls and limits localized in all four languages',()=>{
 for(const lang of ['en','fr','pt'])for(const phrase of ['Historial de entrenamientos IBERFIT','Fecha del entrenamiento','Entrenamientos confirmados disponibles:','No hay entrenamientos confirmados disponibles para esta consulta.','Consulta los demás entrenamientos IBERFIT en su historial independiente.'])assert.notEqual(iberfitSurfaceTranslate(phrase,{language:lang}),phrase);
});
