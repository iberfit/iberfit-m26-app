import test from 'node:test';
import assert from 'node:assert/strict';
import * as summary from '../src/m26/wearables/v46-production-summary.js';
import {renderActivityJournalPage,renderProductionWorkoutDays} from '../src/m26/wearables/controller.js';
const now=new Date('2026-12-08T12:00:00Z');
const base={sport:'running',startedAt:'2026-12-07T11:00:00.000000Z',endedAt:'2026-12-07T11:30:00.000000Z',distanceMeters:5000,linkedToTraining:false,authorizationState:'current'};
const android=(...rows)=>summary.connected360WorkoutHistory({ok:true,provider:'health_connect',exerciseEvidence:rows},{now});
const page=(rows,nextCursor=null)=>({ok:true,schema:'iberfit.connected360.activity-page.v1',provider:'health_connect',exerciseEvidence:rows,nextCursor});
const id='00000000-0000-4000-8000-000000000001';
const overlap=rows=>summary.connected360ActivityOverlapRows(rows);
function fixture(){
 const document={createElement(tag){return {tag,childNodes:[],dataset:{},listeners:{},textContent:'',value:'',append(...nodes){this.childNodes.push(...nodes);},replaceChildren(...nodes){this.childNodes=nodes;},setAttribute(){},addEventListener(type,fn){this.listeners[type]=fn;}};},createTextNode(text){return {textContent:text,childNodes:[]};}};
 const all=(node,predicate)=>[...(predicate(node)?[node]:[]),...(node.childNodes||[]).flatMap(x=>all(x,predicate))];
 return {document,all};
}
test('strict positive intersection marks the imported records without modifying or combining them',()=>{
 const rows=android(base,{...base,sport:'cycling',startedAt:'2026-12-07T11:15:00.000000Z',endedAt:'2026-12-07T11:45:00.000000Z'},{...base,startedAt:'2026-12-07T11:45:00.000000Z',endedAt:'2026-12-07T12:00:00.000000Z'});
 const before=JSON.stringify(rows);const marked=overlap(rows);
 assert.deepEqual(marked,rows.slice(1));assert.ok(Object.isFrozen(marked));assert.equal(JSON.stringify(rows),before);
});
test('same start from different providers, midnight crossing and retained records remain separate',()=>{
 const a=android({...base,startedAt:'2026-12-07T02:55:00.000000Z',endedAt:'2026-12-07T03:10:00.000000Z',authorizationState:'retained'})[0];
 const b=summary.connected360AppleActivityPage({ok:true,schema:'iberfit.connected360.apple.activity-page.v1',provider:'apple_health',exerciseEvidence:[{id,sport:'running',startedAt:'2026-12-07T03:00:00.000000Z',endedAt:'2026-12-07T03:20:00.000000Z',activeSeconds:900,distanceMeters:2000,authorizationState:'current',linkedToTraining:false}],nextCursor:null},{now}).rows[0];
 assert.notEqual(a.dayKey,b.dayKey);assert.deepEqual(overlap([b,a]),[b,a]);
});
test('no inference from completion time, unknown origin, missing duration, invalid dates or over-limit input',()=>{
 const row=android(base)[0];
 for(const invalid of [{...row,source:'iberfit'},{...row,provider:'other'},{...row,measurements:{}},{...row,measurements:{elapsedSeconds:0}},{...row,measurements:{elapsedSeconds:86401}},{...row,dayKey:'2026-02-30'},{...row,orderAt:NaN}])assert.deepEqual(overlap([row,invalid]),[]);
 assert.deepEqual(overlap([row,row]),[]);assert.deepEqual(overlap(Array(31).fill(row)),[]);
});
test('real shared chronology identifies overlap while keeping metrics and origins intact',()=>{
 const {document,all}=fixture();const rows=android(base,{...base,sport:'cycling'});
 const groups=renderProductionWorkoutDays(document,rows);
 const entries=groups.flatMap(g=>all(g,x=>x.className==='m26-activity-entry'));
 assert.equal(entries.length,2);assert.ok(entries.every(e=>all(e,x=>x.dataset?.activityOverlap==='true').length===1));
 assert.equal(groups.flatMap(g=>all(g,x=>x.className==='m26-activity-metrics')).length,2);
});
test('journal keeps a page-bounded overlap notice even when a filter hides the other activity',()=>{
 const {document,all}=fixture();const journal=renderActivityJournalPage(document,android(base,{...base,sport:'cycling'}));
 const notice=all(journal,x=>x.dataset?.activityOverlapNotice==='true');assert.equal(notice.length,1);
 const filter=all(journal,x=>x.tag==='select')[0];filter.value='Carrera';filter.listeners.change();
 assert.equal(all(journal,x=>x.className==='m26-activity-entry').length,1);assert.equal(all(journal,x=>x.dataset?.activityOverlapNotice==='true').length,1);
 assert.equal(all(journal,x=>x.dataset?.activityOverlap==='true').length,1);
});
test('an anchor record moved to an earlier timestamp cannot appear again on the next page',()=>{
 const cursor={id,startedAt:base.startedAt};const row={...base,id,startedAt:'2026-12-07T10:00:00.000000Z',endedAt:'2026-12-07T10:30:00.000000Z'};
 assert.throws(()=>summary.connected360ActivityPage(page([row]),{now,cursor}),/M26_V48_ACTIVITY_PAGE_INVALID/u);
 const appleRow={id,sport:'running',startedAt:row.startedAt,endedAt:row.endedAt,activeSeconds:1200,distanceMeters:5000,authorizationState:'current',linkedToTraining:false};
 assert.throws(()=>summary.connected360AppleActivityPage({ok:true,schema:'iberfit.connected360.apple.activity-page.v1',provider:'apple_health',exerciseEvidence:[appleRow],nextCursor:null},{now,cursor}),/M26_V55_APPLE_HISTORY_INVALID/u);
});

test('filtering by provider keeps individual overlap context, without marking unrelated rows',()=>{
 const {document,all}=fixture();
 const h=android(base,{...base,startedAt:'2026-12-07T08:00:00.000000Z',endedAt:'2026-12-07T08:30:00.000000Z'});
 const a=summary.connected360AppleActivityPage({ok:true,schema:'iberfit.connected360.apple.activity-page.v1',provider:'apple_health',exerciseEvidence:[{id,sport:'running',startedAt:'2026-12-07T11:05:00.000000Z',endedAt:'2026-12-07T11:25:00.000000Z',activeSeconds:900,distanceMeters:2000,authorizationState:'current',linkedToTraining:false}],nextCursor:null},{now}).rows[0];
 const rows=[h[0],a,h[1]];const before=JSON.stringify(rows);
 const journal=renderActivityJournalPage(document,rows);
 const origin=all(journal,x=>x.tag==='select')[0];
 const entries=()=>all(journal,x=>x.className==='m26-activity-entry');
 const marked=()=>entries().map(e=>all(e,x=>x.dataset?.activityOverlap==='true').length);
 assert.deepEqual(marked(),[1,1,0]);
 origin.value='health_connect';origin.listeners.change();assert.deepEqual(marked(),[1,0]);
 origin.value='apple_health';origin.listeners.change();assert.deepEqual(marked(),[1]);
 const reset=all(journal,x=>x.className==='m26-activity-reset')[0];reset.listeners.click();assert.deepEqual(marked(),[1,1,0]);
 assert.equal(JSON.stringify(rows),before);
});
