import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {connected360ActivityDateCursor,connected360ActivityDatePage,connected360ActivityPageParams,connected360ActivityPage,connected360WorkoutHistory} from '../src/m26/wearables/v46-production-summary.js';
import {renderActivityHistoryDateSearch,renderActivityJournalPage} from '../src/m26/wearables/controller.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const now=new Date('2026-12-12T14:00:00Z');
const seek=day=>connected360ActivityDateCursor(day,{now});
const id='00000000-0000-0000-0000-000000000000';
const dto=(rows,nextCursor=null)=>({ok:true,schema:'iberfit.connected360.activity-page.v1',provider:'health_connect',exerciseEvidence:rows,nextCursor});
const row=(num,start,end,sport='running')=>({id:'10000000-0000-0000-0000-'+String(num).padStart(12,'0'),sport,startedAt:start,endedAt:end,authorizationState:'current',linkedToTraining:false,distanceMeters:3000,heartRateSamples:1,avgBpm:140});
const day='2026-10-12',cursor=seek(day);
const older=row(1,'2026-10-11T13:00:00.000000Z','2026-10-11T13:30:00.000000Z');
const recent=row(2,'2026-10-13T02:59:59.999999Z','2026-10-13T03:30:00.000000Z');
const selected=row(3,'2026-10-12T11:00:00.000000Z','2026-10-12T11:30:00.000000Z','cycling');
function dom(){
 const document={createElement(tag){return {tag,childNodes:[],dataset:{},listeners:{},attributes:{},textContent:'',value:'',isConnected:true,append(...nodes){this.childNodes.push(...nodes);},replaceChildren(...nodes){this.childNodes=nodes;},setAttribute(k,v){this.attributes[k]=v;},addEventListener(type,fn){this.listeners[type]=fn;}};},createTextNode(text){return {textContent:text,childNodes:[]};}};
 const all=(node,predicate)=>[...(predicate(node)?[node]:[]),...(node.childNodes||[]).flatMap(x=>all(x,predicate))];
 return {document,all};
}
test('NG03C full history seeks directly to any selected Santiago date, not a stored row or local page',()=>{
 assert.deepEqual(cursor,{id,startedAt:'2026-10-13T03:00:00.000000Z'});
 assert.deepEqual(connected360ActivityPageParams(cursor),{p_before_id:id,p_before_started_at:cursor.startedAt});
 assert.equal(seek('2025-01-03').startedAt,'2025-01-04T03:00:00.000000Z');
 assert.equal(seek('2026-07-10').startedAt,'2026-07-11T04:00:00.000000Z');
 assert.equal(seek('2026-09-05').startedAt,'2026-09-06T04:00:00.000000Z','skipped local midnight');
 assert.equal(seek('2026-04-04').startedAt,'2026-04-05T04:00:00.000000Z','repeated local evening');
 assert.equal(seek('2026-12-12').startedAt,'2026-12-13T03:00:00.000000Z');
 for(const bad of ['2026-12-13','2026-02-30','2026-1-1',' 2026-10-12',null,42,'9999-12-31'])assert.throws(()=>seek(bad),/M26_ACTIVITY_DATE/);
});
test('NG03C existing transport validator excludes every next-day tie and retains the last microsecond of the selected day',()=>{
 const nextDay=row(4,cursor.startedAt,'2026-10-13T03:30:00.000000Z');
 assert.throws(()=>connected360ActivityPage(dto([nextDay]),{cursor,now}),/M26_V48_ACTIVITY/);
 const page=connected360ActivityPage(dto([recent,selected,older]),{cursor,now});
 assert.deepEqual(page.rows.map(x=>x.dayKey),[day,day,'2026-10-11']);
 assert.deepEqual(connected360ActivityDatePage(page,day),{matchingCount:2,nextCursor:null});
 assert.deepEqual(connected360ActivityDatePage(page),{matchingCount:3,nextCursor:null});
});
test('NG03C next date page continues only within the selected day, even with more than twenty workouts',()=>{
 const rows=Array.from({length:20},(_,i)=>row(i+10,`2026-10-12T12:${String(59-i).padStart(2,'0')}:00.000000Z`,'2026-10-12T13:30:00.000000Z'));
 const nextCursor={id:rows.at(-1).id,startedAt:rows.at(-1).startedAt};
 const page=connected360ActivityPage(dto(rows,nextCursor),{cursor,now});
 assert.deepEqual(connected360ActivityDatePage(page,day),{matchingCount:20,nextCursor});
 const nextPage=connected360ActivityPage(dto([selected,older]),{cursor:nextCursor,now});
 assert.deepEqual(connected360ActivityDatePage(nextPage,day),{matchingCount:1,nextCursor:null});
 assert.deepEqual(connected360ActivityDatePage(connected360ActivityPage(dto([older]),{cursor,now}),day),{matchingCount:0,nextCursor:null});
 assert.deepEqual(connected360ActivityDatePage(connected360ActivityPage(dto([]),{cursor,now}),day),{matchingCount:0,nextCursor:null});
});
test('NG03C inconsistent page dates and unexpected newer records cannot be presented as the selected day',()=>{
 const page=connected360ActivityPage(dto([recent,selected,older]),{cursor,now});
 assert.throws(()=>connected360ActivityDatePage({...page,rows:[{...page.rows[0],dayKey:'2026-10-11'}]},day),/M26_ACTIVITY_DATE_PAGE/);
 assert.throws(()=>connected360ActivityDatePage(page,'2026-10-11'),/M26_ACTIVITY_DATE_PAGE/);
 assert.throws(()=>connected360ActivityDatePage(page,'2026-02-30'),/M26_ACTIVITY_DATE_PAGE/);
});
test('NG03C fixed date journal keeps sport filter but local reset never widens date',()=>{
 const {document,all}=dom();const page=connected360ActivityPage(dto([recent,selected,older]),{cursor,now});
 const allDates=renderActivityJournalPage(document,page.rows,null,{allowDateFilter:false});
 assert.equal(all(allDates,x=>x.tag==='select'&&x.attributes['aria-label']==='Fecha en esta página').length,0);
 assert.equal(all(allDates,x=>x.className==='m26-activity-entry').length,3);
 const view=renderActivityJournalPage(document,page.rows,cursor.startedAt,{day});
 const entries=()=>all(view,x=>x.className==='m26-activity-entry');
 assert.equal(entries().length,2);assert.equal(all(view,x=>x.tag==='select'&&x.attributes['aria-label']==='Fecha en esta página').length,0);
 const sport=all(view,x=>x.tag==='select'&&x.attributes['aria-label']==='Filtrar actividades visibles')[0];
 sport.value='Carrera';sport.listeners.change();assert.equal(entries().length,1);
 const reset=all(view,x=>x.className==='m26-activity-reset')[0];reset.listeners.click();assert.equal(entries().length,2);assert.equal(reset.disabled,true);
});
test('NG03C full history date search is explicit, gated, single flight and returns to all dates',async()=>{
 const {document,all}=dom();let active=true,release;const calls=[];
 const form=renderActivityHistoryDateSearch(document,{day,now,active:()=>active,onSearch:(target,date)=>{calls.push({target,date});return new Promise(resolve=>{release=resolve;});}});
 const input=all(form,x=>x.tag==='input')[0],search=all(form,x=>x.tag==='button'&&x.type==='submit')[0],allDates=all(form,x=>x.textContent==='Todas las fechas')[0];
 assert.equal(calls.length,0);assert.equal(input.max,'2026-12-12');
 const submit=()=>form.listeners.submit({preventDefault(){}});
 input.value='2026-02-30';submit();assert.equal(calls.length,0);
 active=false;input.value='2026-09-05';submit();assert.equal(calls.length,0);
 active=true;submit();submit();allDates.listeners.click();assert.equal(calls.length,1);assert.equal(search.disabled,true);assert.equal(calls[0].target.startedAt,'2026-09-06T04:00:00.000000Z');
 release();await new Promise(setImmediate);assert.equal(search.disabled,false);allDates.listeners.click();assert.deepEqual(calls[1],{target:null,date:''});release();await new Promise(setImmediate);
 form.isConnected=false;submit();assert.equal(calls.length,2);
});
test('NG03C both existing RPCs accept a seek boundary without reading another owner, and UI keeps selected date in paging and retries',()=>{
 for(const file of ['connected360_v48_owner_activity_history_v1.sql','connected360_v55_apple_owner_history_v1.sql']){
  const sql=readFileSync(new URL('../supabase/release-procedures/'+file,import.meta.url),'utf8');
  assert.match(sql,/w\.owner_user_id=v_owner AND w\.client_id=v_client/);
  assert.match(sql,/\(w\.observed_started_at,w\.id\)<\(p_before_started_at,p_before_id\)/);
  assert.match(sql,/ORDER BY w\.observed_started_at DESC,w\.id DESC LIMIT 21/);
 }
 const ctl=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
 assert.match(ctl,/response\.activityHistoryAvailable===true[\s\S]*?renderActivityHistoryDateSearch\(document/);
 assert.match(ctl,/renderActivityPage\(scoped\.nextCursor,\[\.\.\.previousCursors,cursor\],day\)/);
 assert.match(ctl,/renderActivityPage\(cursor,previousCursors,day\)/);
 assert.match(ctl,/load\(next,\[\],source,date\)/);
 assert.match(ctl,/load\(failedRead\.target,failedRead\.history,failedRead\.source,failedRead\.day\)/);
});
test('NG03C new history controls and feedback are localized in the three non-Spanish languages',()=>{
 for(const language of ['en','fr','pt'])for(const phrase of ['Busca en el historial importado de esta fuente.','Fecha del historial completo','Buscar por fecha','Todas las fechas','Selecciona una fecha válida que no sea futura.','Actividad importada en la fecha elegida','No hay más registros importados para la fecha elegida.'])assert.notEqual(iberfitSurfaceTranslate(phrase,{language}),phrase,`${language}: ${phrase}`);
});
