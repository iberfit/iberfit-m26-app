import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sensorySpringProgress,sensoryMotionFrames} from '../src/m26/motion/sensory-physics.js';
import {animateM26Node,createM26MotionController,M26_LOCAL_SELECTION_SELECTOR} from '../src/m26/motion/motion-controller.js';
import {IBERFIT_DESIGN_TOKENS as tokens} from '../src/m26/design/tokens.generated.js';
import {buildPeriodizationSnapshot,renderPeriodizationBoard} from '../src/m26/planning/periodization-workbench.js';
import {periodizationExplorerProjection,periodizationWindow,renderPeriodizationExplorer} from '../src/m26/planning/periodization-explorer.js';
import {reportPageAtViewport,installEvolutionReportPageNavigation} from '../src/m26/workflows/evolution-report-document.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';

test('physical spring is bounded, calibrated and has exact settled endpoints',()=>{
  const values=Array.from({length:1001},(_,i)=>sensorySpringProgress(i/1000));
  assert.equal(values[0],0);assert.equal(values.at(-1),1);
  assert.ok(Math.max(...values)<=1+tokens.motion.spring.maxOvershoot);
  assert.ok(Math.max(...values)>1);
  assert.ok(values.every(x=>Number.isFinite(x)&&x>=0));
  for(const v of [NaN,Infinity,-1])assert.equal(sensorySpringProgress(v),0);
  for(const preset of ['feedback','set','reorder','status']){
    const frames=sensoryMotionFrames(preset);
    assert.equal(frames,sensoryMotionFrames(preset));assert.ok(Object.isFrozen(frames));
    assert.equal(frames.length,tokens.motion.spring.samples);
    assert.equal(frames[0].offset,0);assert.equal(frames.at(-1).offset,1);
    assert.ok(['scale(1)','translateY(0px)'].includes(frames.at(-1).transform));
    assert.equal(frames.at(-1).opacity,1);
    for(const f of frames){assert.ok(Object.isFrozen(f));assert.deepEqual(Object.keys(f),['offset','transform','opacity']);assert.ok(f.opacity>=0&&f.opacity<=1);}
  }
  assert.equal(sensoryMotionFrames('__proto__'),null);
  assert.equal(sensoryMotionFrames('filter'),null);
});

test('expressive motion uses sampled compositor frames while quiet and operational remain independent',()=>{
  const calls=[];
  const node={dataset:{},isConnected:true,mode:'expressive',closest(s){return s==='[data-m26-motion]'?{dataset:{m26Motion:this.mode}}:null;},animate(frames,options){calls.push({frames,options});return{finished:new Promise(()=>{}),cancel(){}};}};
  assert.equal(animateM26Node(node,'set',{reduced:false}).animated,true);
  assert.equal(calls[0].frames.length,tokens.motion.spring.samples);
  assert.equal(calls[0].options.easing,'linear');assert.equal(calls[0].options.fill,'none');
  node.mode='operational';animateM26Node(node,'set',{reduced:false});
  assert.equal(calls[1].options.duration,110);assert.equal(calls[1].frames.length,3);
  node.mode='quiet';assert.equal(animateM26Node(node,'set',{reduced:false}).animated,false);
  node.mode='expressive';assert.equal(animateM26Node(node,'set',{reduced:true}).animated,false);
  assert.equal(calls.length,2);
});

test('local selection produces an effect only after actual selection, and no remote write is acknowledged on click',async()=>{
  const listeners=new Map(),calls=[],frames=[];
  const scope={requestAnimationFrame:fn=>frames.push(fn),matchMedia:()=>({matches:false,addEventListener(){},removeEventListener(){}})};
  const root={dataset:{},addEventListener:(n,fn)=>listeners.set(n,fn),removeEventListener:n=>listeners.delete(n),contains:()=>true,querySelectorAll:()=>[],querySelector:()=>null};
  const mk=(local=true)=>({pressed:'false',dataset:{},isConnected:true,disabled:false,matches:s=>local&&s===M26_LOCAL_SELECTION_SELECTOR,closest(s){if(s===M26_LOCAL_SELECTION_SELECTOR&&local)return this;if(!local&&s==='[data-session-action]')return this;if(s==='[data-m26-motion]')return{dataset:{m26Motion:'expressive'}};return null;},getAttribute(n){return n==='aria-pressed'?this.pressed:n==='data-session-action'?'publish':null;},animate(_,options){calls.push(options);return{finished:new Promise(()=>{}),cancel(){}};}});
  const controller=createM26MotionController({root,scope});controller.mount();
  const flush=async()=>{await Promise.resolve();while(frames.length)frames.shift()();};
  let target=mk();listeners.get('click')({target});await flush();assert.equal(calls.length,0);
  listeners.get('click')({target});target.pressed='true';await flush();assert.equal(calls.length,1);
  listeners.get('click')({target});await flush();assert.equal(calls.length,1);
  target=mk();target.disabled=true;listeners.get('click')({target});target.pressed='true';await flush();assert.equal(calls.length,1);
  target=mk(false);listeners.get('click')({target});await flush();assert.equal(calls.length,1);
  controller.destroy?.();controller.unmount?.();
});

const cycle={id:'cycle',clientId:'c1',name:'Ciclo',startDate:'2026-01-01',endDate:'2026-12-31',weeklyFrequency:3};
const execution=(id,completedAt)=>({id,clientId:'c1',status:'completed',syncStatus:'clean',completedAt,results:{one:{reps:10,load:'20 kg'}},feedback:{sessionRpe:7}});
const snapshot=()=>buildPeriodizationSnapshot({collections:{appointments:[],sessionExecutions:[execution('x1','2026-07-02T15:00:00Z'),execution('x2','2026-07-03T15:00:00Z'),execution('x3','2026-07-04T15:00:00Z')]}},'c1',{cycle,now:new Date('2026-07-05T15:00:00Z')});
test('planning exploration keeps a consistent comparison scale and never treats future evidence as measured zeros',()=>{
  const snap=snapshot(),before=JSON.stringify(snap);
  const p=periodizationExplorerProjection(snap,{professional:true});
  assert.equal(p.weeks.length,53);assert.equal(p.max,3);assert.ok(Object.isFrozen(p.weeks));
  assert.ok(p.weeks.filter(w=>w.phase==='future').every(w=>w.completed===null&&w.rpe===null&&w.strengthVolume===null));
  assert.ok(p.weeks.some(w=>w.completed===0&&w.phase==='elapsed'));
  const first=periodizationWindow(p,-99),last=periodizationWindow(p,99,53),middle=periodizationWindow(p);
  assert.deepEqual(first.weeks.map(w=>w.index),[1,2,3,4,5,6,7,8]);
  assert.deepEqual(last.weeks.map(w=>w.index),[46,47,48,49,50,51,52,53]);
  assert.equal(last.selected,53);assert.equal(last.next,false);assert.equal(first.previous,false);
  assert.equal(first.max,last.max);assert.equal(last.max,middle.max);
  assert.equal(middle.selected,snap.currentWeek);assert.equal(JSON.stringify(snap),before);
  assert.equal(periodizationExplorerProjection({...snap,weeks:[{...snap.weeks[0],start:'<img src=x>'}]}),null);
});
test('planning client and compact projections omit professional metrics, including their encoded DOM payload',()=>{
  const snap=snapshot();
  const p=periodizationExplorerProjection(snap);
  for(const w of p.weeks)assert.deepEqual(Object.keys(w),['index','start','end','phase','completed','scheduled']);
  for(const opts of [{role:'client'},{role:'coach',compact:true}]){
    const html=renderPeriodizationBoard(snap,opts);
    assert.doesNotMatch(html,/strengthVolume|rpeSamples|sesiones con RPE|Volumen registrado/);
    assert.match(html,/data-m28-week-nav/);
    assert.equal((html.match(/data-m28-week-record=/g)||[]).length,53);
  }
  const html=renderPeriodizationExplorer(snap,{professional:true});
  assert.match(html,/strengthVolume/);assert.match(html,/data-m28-week-reading aria-live="polite" hidden/);
  assert.match(html,/data-m28-chart-week/);
  for(const key of ['Explorar semanas del ciclo','Semanas anteriores','Semanas siguientes','Volver a semana de referencia'])for(const language of ['en','fr','pt'])if(key==='Semanas anteriores'&&language==='pt')assert.equal(iberfitSurfaceTranslate(key,{language}),key);else assert.notEqual(iberfitSurfaceTranslate(key,{language}),key);
});

test('report page lookup is bounded and uses logarithmic viewport geometry reads',()=>{
  let reads=0;const top=i=>{reads++;return i*1000-35000;};
  assert.equal(reportPageAtViewport(100,top,130),35);assert.ok(reads<=8);
  assert.equal(reportPageAtViewport(100,i=>i*1000+100,0),0);
  assert.equal(reportPageAtViewport(100,i=>i*1000-200000,200),99);
  assert.equal(reportPageAtViewport(0,()=>{throw Error('must not read');},0),0);
});
test('report preview navigation only scrolls actual existing pages; printing and publication remain separate',()=>{
  const element=()=>({listeners:{},hidden:true,value:'',disabled:false,addEventListener(k,fn){this.listeners[k]=fn;},replaceChildren(...children){this.children=children;},focus(){this.focused=true;}});
  const wrap=element(),select=element(),previous=element(),next=element();
  wrap.querySelector=s=>({'[data-m44-page-select]':select,'[data-m44-page-previous]':previous,'[data-m44-page-next]':next}[s]);
  const toolbar={getBoundingClientRect:()=>({bottom:100,height:100})};
  const frames=[],events={},scroll=[];
  const popup={scrollY:0,requestAnimationFrame(fn){frames.push(fn);return frames.length;},scrollTo(o){this.scrollY=o.top;scroll.push(o);},addEventListener(k,fn){events[k]=fn;},removeEventListener(k){delete events[k];},cancelAnimationFrame(){}};
  const sheets=Array.from({length:5},(_,i)=>({getBoundingClientRect:()=>({top:132+i*1100-popup.scrollY}),querySelector:()=>({textContent:'Parte '+i})}));
  const doc={querySelector:s=>s==='.m44-toolbar'?toolbar:wrap,querySelectorAll:()=>sheets,createElement:()=>element()};
  assert.equal(installEvolutionReportPageNavigation(doc,popup),true);
  assert.equal(wrap.hidden,false);assert.equal(select.children.length,5);
  assert.equal(select.children[0].textContent,'1 / 5 · Portada');assert.equal(previous.disabled,true);
  select.value='4';select.listeners.change();assert.equal(next.disabled,true);assert.equal(scroll.length,1);assert.equal(scroll[0].behavior,'auto');
  events.scroll();while(frames.length)frames.shift()();assert.equal(select.value,'4');
  previous.listeners.click();assert.equal(select.value,'3');assert.equal(next.disabled,false);
  select.value='999';select.listeners.change();assert.equal(scroll.length,2);
  events.pagehide();assert.equal(events.scroll,undefined);
  const css=readFileSync('public/m26/evolution-report.css','utf8');
  assert.match(css,/@media print\s*\{[\s\S]*?\.m44-toolbar\{display:none!important\}/);
});

test('app shell contains all accumulated new offline modules without mutable configuration or duplicate entries',()=>{
  const sw=readFileSync('public/m26/sw.js','utf8');
  const entries=JSON.parse(sw.match(/^const APP_SHELL=\/\* RC58_GENERATED_APP_SHELL \*\/(.*);$/m)[1]);
  for(const p of ['activities/activity-timeline-ui.js','data-experience/observation-explorer.js','motion/sensory-physics.js','planning/periodization-explorer.js','ui/motion-preference-ui.js'])assert.ok(entries.includes('/src/m26/'+p),p);
  for(const p of ['/m26/runtime-config.js','/m26/runtime-config.example.js','/m26/sw.js','/m26/iberfit-sw.js'])assert.ok(!entries.includes(p));
  assert.equal(new Set(entries).size,entries.length);
  assert.deepEqual(entries,[...entries].sort((a,b)=>a.localeCompare(b,'en')));
});
