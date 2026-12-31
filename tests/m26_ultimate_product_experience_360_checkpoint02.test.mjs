import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {IBERFIT_MOTION_MODES,resolveIberfitMotionMode,readIberfitExperiencePreferences,updateIberfitExperiencePreference,clearIberfitExperiencePreferences,normalizeIberfitExperiencePreferences} from '../src/m26/ui/preferences.js';
import {animateM26Node} from '../src/m26/motion/motion-controller.js';
import {iberfitShellTranslate} from '../src/m26/ui/i18n-shell.js';
import {renderMotionPreferenceControl} from '../src/m26/ui/motion-preference-ui.js';
import {observedMetricPoints,observationAt,observationIndexForDate} from '../src/m26/data-experience/observation-explorer.js';
import {renderLongitudinalDataExperience,applyEvolutionPeriodSelection} from '../src/m26/data-experience/longitudinal-ui.js';
import {activityTimelineSelection,renderActivityTimeline} from '../src/m26/activities/activity-timeline-ui.js';
import {signatureActivityWindow} from '../src/m26/activities/signature-sport-insights.js';
import {executionOccurrenceOverview,executionResultForStep,skippedSetForStep} from '../src/m26/workflows/session-execution.js';
import {renderLiveExecutionOverview} from '../src/m26/workflows/session-ui.js';

test('motion is role-aware and explicit user preference never becomes an unvalidated CSS value',()=>{
  assert.deepEqual(IBERFIT_MOTION_MODES,['auto','expressive','operational','quiet']);
  assert.equal(resolveIberfitMotionMode('client'),'expressive');
  for(const role of ['coach','admin','unknown'])assert.equal(resolveIberfitMotionMode(role),'operational');
  assert.equal(resolveIberfitMotionMode('coach','expressive'),'expressive');
  assert.equal(resolveIberfitMotionMode('client','quiet'),'quiet');
  assert.equal(resolveIberfitMotionMode('client','"><script>'),'expressive');
  assert.equal(normalizeIberfitExperiencePreferences({motionMode:{}}).motionMode,'auto');
});
test('actor-scoped settings migrate existing preferences without leaking to another actor',()=>{
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const data=new Map();
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)}});
  try{
    updateIberfitExperiencePreference('actor-a','social.sharingEnabled',true);
    updateIberfitExperiencePreference('actor-a','notifications.sessionReminders',true);
    updateIberfitExperiencePreference('actor-a','motionMode','quiet');
    const a=readIberfitExperiencePreferences('actor-a'),b=readIberfitExperiencePreferences('actor-b');
    assert.equal(a.motionMode,'quiet');assert.equal(a.social.sharingEnabled,true);assert.equal(a.notifications.sessionReminders,true);
    assert.equal(b.motionMode,'auto');assert.equal(b.social.sharingEnabled,false);
    updateIberfitExperiencePreference('actor-a','social.audience','coach');
    assert.equal(readIberfitExperiencePreferences('actor-a').motionMode,'quiet');
    assert.throws(()=>updateIberfitExperiencePreference('actor-a','motionMode','bad'),/M26_MOTION_MODE_UNSUPPORTED/);
    assert.throws(()=>updateIberfitExperiencePreference('','motionMode','quiet'),/SCOPE_REQUIRED/);
    clearIberfitExperiencePreferences('actor-a');
    assert.equal(readIberfitExperiencePreferences('actor-a').motionMode,'auto');
  }finally{if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor);else delete globalThis.localStorage;}
});
test('motion selection affects WAAPI and system reduction remains decisive',()=>{
  const durations=[];let cancelled=0;
  const node={dataset:{},isConnected:true,mode:'expressive',closest(selector){return selector==='[data-m26-motion]'?{dataset:{m26Motion:this.mode}}:null;},animate(_,options){durations.push(options.duration);return{finished:new Promise(()=>{}),cancel(){cancelled++;}};}};
  assert.equal(animateM26Node(node,'feedback',{reduced:false}).animated,true);
  node.mode='operational';assert.equal(animateM26Node(node,'feedback',{reduced:false}).animated,true);
  node.mode='quiet';assert.equal(animateM26Node(node,'feedback',{reduced:false}).animated,false);
  node.mode='expressive';assert.equal(animateM26Node(node,'feedback',{reduced:true}).animated,false);
  assert.deepEqual(durations,[180,110]);assert.equal(cancelled,2);
});
test('all role motion controls use real preference path and route sync fence',()=>{
  const shell=readFileSync('src/m26/shell/shell-render.js','utf8');
  const controller=readFileSync('src/m26/shell/shell-controller.js','utf8');
  assert.match(renderMotionPreferenceControl("quiet"),/data-m26-preference="motionMode"/);
  assert.match(renderMotionPreferenceControl("quiet"),/value="quiet" selected/);
  assert.match(shell,/renderMotionPreferenceControl\(motion/);
  assert.match(readFileSync("src/m26/modules/route-render.js","utf8"),/renderMotionPreferenceControl\(preferences.motionMode/);
  assert.match(readFileSync("src/m26/admin/route-render.js","utf8"),/renderMotionPreferenceControl\(vm.experiencePreferences/);
  assert.match(shell,/readIberfitExperiencePreferences\(vm.identity.id\)/);
  assert.match(shell,/data-m26-motion="\x24\{resolveIberfitMotionMode/);
  assert.match(controller,/getSessionActorSnapshot/);
  assert.match(controller,/forceSync:.*resolveIberfitMotionMode/);
  for(const language of ['es','en','fr','pt'])for(const key of ['title','copy',...IBERFIT_MOTION_MODES])assert.notEqual(iberfitShellTranslate('settings.motion.'+key,{language}), 'settings.motion.'+key);
});
test('point exploration accepts real zero, excludes missing/NaN/impossible dates and ambiguous duplicate dates',()=>{
  const points=[{date:'2026-12-30',value:0,quality:'measured'},{date:'2026-12-29',value:null},{date:'2026-12-28',value:NaN},{date:'2026-02-30',value:3},{date:'2026-12-26',value:2},{date:'2026-12-26',value:4},{date:'2026-12-27',value:2},{date:'2026-12-31',value:9}];
  const observed=observedMetricPoints(points,{startDate:'2026-12-25',endDate:'2026-12-30'});
  assert.deepEqual(observed.map(x=>[x.date,x.value]),[['2026-12-27',2],['2026-12-30',0]]);
  assert.equal(observationAt(observed).point.value,0);
  assert.equal(observationAt(observed,-2).index,0);
  assert.equal(observationAt(observed,99).index,1);
  assert.equal(observationAt([],0),null);
  assert.equal(observationIndexForDate(observed,'2026-12-27'),0);
  assert.equal(observationIndexForDate(observed,'2026-12-29'),1);
  assert.equal(points.length,8);
});
test('longitudinal renderer exposes truthful compact keyboard controls and retains chart/table',()=>{
  const metric={label:'Pasos',unit:'pasos',points:[{date:'2026-12-20',value:100,quality:'confirmed'},{date:'2026-12-27',value:0,quality:'confirmed'}],daysWithData:2,startDate:'2026-12-03',endDate:'2026-12-30',average:50,latest:0,latestDate:'2026-12-27',comparable:true};
  const window={metrics:{steps:metric}};
  const aggregate={windows:{d7:window,d28:window,d90:window,d365:window}};
  const html=renderLongitudinalDataExperience(aggregate,{role:'client'});
  assert.match(html,/type="range" min="0" max="1" step="1" value="1"/);
  assert.match(html,/data-m26-observation-value>0 pasos/);
  assert.match(html,/data-m26-observation-date datetime="2026-12-27"/);
  assert.match(html,/m26-echart/);assert.match(html,/data-m26-period-table/);
  const empty=renderLongitudinalDataExperience({windows:{d28:{metrics:{steps:{...metric,points:[]}}},d90:window}});
  assert.match(empty,/data-m26-observation-explorer hidden/);
});
test('period change updates observation selector only with the chosen authorized window',()=>{
  const point={date:'2026-12-30',value:0,quality:'measured'};
  const nodes=new Map();
  const stub=()=>({textContent:'',attributes:{},setAttribute(k,v){this.attributes[k]=String(v);},getAttribute(k){return this.attributes[k]??null;}});
  for(const selector of ['[data-m26-observation-value]','[data-m26-observation-date]','[data-m26-observation-quality]','[data-m26-observation-position]'])nodes.set(selector,stub());
  const slider={...stub(),closest:()=>host,value:'0'};
  const host={hidden:false,querySelector:sel=>sel==='[data-m26-observation-slider]'?slider:nodes.get(sel)};
  const chart={...stub(),cloneNode(){return this;},updateSeries:()=>true,removeAttribute(){},getAttribute:k=>k==='data-unit'?'pasos':null};
  const payload={7:{points:[point],daysWithData:1,startDate:'2026-12-24',endDate:'2026-12-30'},28:{points:[]}};
  const card={dataset:{m26CurrentPeriod:'28'},querySelector:s=>s==='m26-echart'?chart:s==='[data-m26-observation-explorer]'?host:null,getAttribute:()=>JSON.stringify(payload)};
  assert.equal(applyEvolutionPeriodSelection([card],7),7);
  assert.equal(slider.max,'0');assert.equal(slider.disabled,true);assert.equal(host.hidden,false);
  assert.equal(nodes.get('[data-m26-observation-value]').textContent,'0 pasos');
  assert.equal(nodes.get('[data-m26-observation-date]').attributes.datetime,'2026-12-30');
  applyEvolutionPeriodSelection([card],28);assert.equal(host.hidden,true);
});
test('timeline selected interval reflects only deduplicated visible own archive records',()=>{
  const now=Date.parse('2026-12-30T18:00:00Z'),start=Date.parse('2026-12-25T12:00:00Z');
  const row={provider:'iberfit',origin:'own',sport:'walking',start,end:start+600000,activeSeconds:600};
  const window=signatureActivityWindow([row,{...row,origin:'external',provider:'other'}],{now,days:7});
  const selected=activityTimelineSelection(window);
  assert.equal(selected.bucket.sessions,1);
  assert.equal(selected.bucket.activeSeconds,600);
  const html=renderActivityTimeline(window,'2026-12-30');
  assert.equal((html.match(/aria-pressed="true"/g)||[]).length,1);
  assert.match(html,/No hay registros propios en este intervalo/);
  assert.match(html,/Sin medición/);
  assert.match(html,/data-free-bucket="2026-12-25"/);
});
test('live queue overview preserves canonical legacy occurrence ownership, skip and conflict states',()=>{
  const queue=[{blockId:'A',exerciseId:'x',sets:2},{blockId:'B',exerciseId:'x',sets:3},{blockId:'G',exerciseId:'y',sets:1,groupType:'biserie'}];
  const x={queue,index:1,results:{'x:1':{reps:10},'B:x:1':{reps:8},'x:3':{reps:6},'y:1':{reps:1}},skippedSets:{'A:x:2':{reason:'skip'},'B:x:1':{reason:'contradiction'}}};
  const before=JSON.stringify(x);
  const rows=executionOccurrenceOverview(x);
  for(const [index,item] of queue.entries()){
    let recorded=0,skipped=0,conflicted=0;
    for(let n=1;n<=item.sets;n++){
      const r=executionResultForStep(x,item,n),o=skippedSetForStep(x,item,n);
      if(r&&o)conflicted++;else if(r)recorded++;else if(o)skipped++;
    }
    assert.deepEqual([rows[index].recorded,rows[index].skipped,rows[index].conflicted],[recorded,skipped,conflicted]);
    assert.equal(rows[index].pending+recorded+skipped+conflicted,item.sets);
  }
  assert.equal(rows[0].recorded,1);assert.equal(rows[0].skipped,1);
  assert.equal(rows[1].recorded,1);assert.equal(rows[1].conflicted,1);assert.equal(rows[1].pending,1);
  assert.equal(rows[1].current,true);
  assert.equal(JSON.stringify(x),before);
  assert.equal(executionOccurrenceOverview({...x,queue:[queue[0],queue[0]]}),null);
  const markup=renderLiveExecutionOverview(x,new Map([['x',{name_es:'Press'}],['y',{name_es:'Remo'}]]));
  assert.match(markup,/1 en conflicto/);
  assert.match(markup,/aria-current="step"/);
  assert.doesNotMatch(markup,/data-session-action=/);
});

test('production Connected360 timeline shares the native date filter, updates source counts and retains page scope',async()=>{
  const {connected360WorkoutHistory,connected360RecentTrainingRows}=await import('../src/m26/wearables/v46-production-summary.js');
  const {renderActivityJournalPage}=await import('../src/m26/wearables/controller.js');
  const now=new Date('2026-12-12T13:00:00Z');
  const imported=connected360WorkoutHistory({ok:true,provider:'health_connect',exerciseEvidence:[
    {sport:'running',startedAt:'2026-12-12T02:50:00Z',endedAt:'2026-12-12T03:20:00Z',distanceMeters:3000,authorizationState:'current'},
    {sport:'cycling',startedAt:'2026-12-12T03:00:00Z',endedAt:'2026-12-12T03:30:00Z',distanceMeters:3000,authorizationState:'current'},
  ]},{now});
  const confirmed=connected360RecentTrainingRows([{title:'Fuerza',completedAt:'2026-12-12T09:00:00Z'}],{now});
  const rows=Object.freeze([...confirmed,...imported]),before=JSON.stringify(rows);
  const document={createElement(tag){return {tag,childNodes:[],dataset:{},listeners:{},attributes:{},textContent:'',value:'',append(...nodes){this.childNodes.push(...nodes);},replaceChildren(...nodes){this.childNodes=nodes;},setAttribute(k,v){this.attributes[k]=v;},addEventListener(type,fn){this.listeners[type]=fn;}};},createTextNode(text){return {textContent:text,childNodes:[]};}};
  const all=(node,predicate)=>[...(predicate(node)?[node]:[]),...(node.childNodes||[]).flatMap(x=>all(x,predicate))];
  const panel=renderActivityJournalPage(document,rows);
  const buttons=all(panel,x=>Object.hasOwn(x.dataset||{},'activityPageDay'));
  const date=all(panel,x=>x.tag==='select'&&x.attributes['aria-label']==='Fecha en esta página')[0];
  const source=all(panel,x=>x.tag==='select'&&x.attributes['aria-label']==='Origen de los registros')[0];
  const day11=buttons.find(x=>x.dataset.activityPageDay==='2026-12-11');
  const entries=()=>all(panel,x=>x.className==='m26-activity-entry');
  assert.ok(day11);
  day11.listeners.click();assert.equal(date.value,'2026-12-11');assert.equal(entries().length,1);
  assert.equal(day11.attributes['aria-pressed'],'true');
  source.value='iberfit';source.listeners.change();assert.equal(entries().length,0);assert.equal(day11.childNodes[1].textContent,'0');
  date.value='2026-12-12';date.listeners.change();assert.equal(entries().length,1);
  assert.equal(day11.attributes['aria-pressed'],'false');
  assert.equal(JSON.stringify(rows),before);
  assert.equal(all(renderActivityJournalPage(document,rows,null,{allowDateFilter:false}),x=>Object.hasOwn(x.dataset||{},'activityPageDay')).length,0);
});
