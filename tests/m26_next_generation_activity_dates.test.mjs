import test from 'node:test';
import assert from 'node:assert/strict';
import {connected360WorkoutHistory,connected360RecentTrainingRows,connected360FilterActivityRows} from '../src/m26/wearables/v46-production-summary.js';
import {renderActivityJournalPage} from '../src/m26/wearables/controller.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const now=new Date('2026-12-12T13:00:00Z');
const make=(startedAt,endedAt,sport='running')=>({sport,startedAt,endedAt,distanceMeters:3000,authorizationState:'current'});
const imported=connected360WorkoutHistory({ok:true,provider:'health_connect',exerciseEvidence:[
 make('2026-12-12T02:50:00Z','2026-12-12T03:20:00Z'),
 make('2026-12-12T03:00:00Z','2026-12-12T03:30:00Z','cycling'),
 make('2026-12-10T13:00:00Z','2026-12-10T13:30:00Z'),
]},{now});
const confirmed=connected360RecentTrainingRows([{title:'Fuerza',completedAt:'2026-12-12T09:00:00Z'}],{now});
const rows=Object.freeze([...confirmed,...imported]);
function fixture(){
 const document={createElement(tag){return {tag,childNodes:[],dataset:{},listeners:{},attributes:{},textContent:'',value:'',append(...nodes){this.childNodes.push(...nodes);},replaceChildren(...nodes){this.childNodes=nodes;},setAttribute(k,v){this.attributes[k]=v;},addEventListener(type,fn){this.listeners[type]=fn;}};},createTextNode(text){return {textContent:text,childNodes:[]};}};
 const all=(node,predicate)=>[...(predicate(node)?[node]:[]),...(node.childNodes||[]).flatMap(x=>all(x,predicate))];
 return {document,all};
}
test('NG03A date filter composes with source and sport using Santiago day rather than UTC',()=>{
 assert.deepEqual(connected360FilterActivityRows(rows,'','','2026-12-11'),[imported[1]]);
 assert.deepEqual(connected360FilterActivityRows(rows,'','iberfit','2026-12-12'),confirmed);
 assert.deepEqual(connected360FilterActivityRows(rows,'Carrera','health_connect','2026-12-10'),[imported[2]]);
 assert.deepEqual(connected360FilterActivityRows(rows,'Carrera','health_connect','2026-12-12'),[]);
 assert.deepEqual(connected360FilterActivityRows(rows),rows);
});
test('NG03A date filter rejects invalid dates, nonstrings and contradictory civil day',()=>{
 for(const day of ['2026-02-30','2026-12-12T00:00:00Z',' 2026-12-12',null,12])assert.deepEqual(connected360FilterActivityRows(rows,'','',day),[]);
 const wrong={...imported[1],dayKey:'2026-12-12'};
 assert.deepEqual(connected360FilterActivityRows([wrong],'','','2026-12-12'),[]);
});
test('NG03A journal exposes only loaded dates and preserves overlap across midnight and filters',()=>{
 const {document,all}=fixture();const before=JSON.stringify(rows);const panel=renderActivityJournalPage(document,rows);
 const find=label=>all(panel,x=>x.tag==='select'&&x.attributes['aria-label']===label)[0];
 const date=find('Fecha en esta página');assert.ok(date);
 assert.deepEqual(date.childNodes.map(x=>x.value),['','2026-12-12','2026-12-11','2026-12-10']);
 const entries=()=>all(panel,x=>x.className==='m26-activity-entry');
 const status=()=>all(panel,x=>x.attributes?.role==='status')[0].textContent;
 date.value='2026-12-11';date.listeners.change();assert.equal(entries().length,1);assert.match(status(),/1 \/ 4/);
 assert.equal(all(panel,x=>x.dataset?.activityOverlap==='true').length,1);
 const source=find('Origen de los registros');source.value='iberfit';source.listeners.change();assert.equal(entries().length,0);assert.match(status(),/No hay registros con estos filtros/);assert.equal(date.value,'2026-12-11');
 const reset=all(panel,x=>x.className==='m26-activity-reset')[0];reset.listeners.click();assert.equal(entries().length,4);assert.equal(date.value,'');assert.equal(source.value,'');assert.equal(reset.disabled,true);assert.equal(JSON.stringify(rows),before);
});
test('NG03A no redundant date selector on a single day or empty page',()=>{
 const {document,all}=fixture();for(const records of [[],[imported[0]],confirmed])assert.equal(all(renderActivityJournalPage(document,records),x=>x.tag==='select'&&x.attributes['aria-label']==='Fecha en esta página').length,0);
});
test('NG03A date controls are translated in all supported languages',()=>{
 for(const language of ['en','fr','pt'])for(const phrase of ['Fecha en esta página','Todas las fechas de esta página'])assert.notEqual(iberfitSurfaceTranslate(phrase,{language}),phrase);
});
