import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {intervalClockConfig,startIntervalClock,intervalClockView,intervalClockElapsed,settleIntervalClock,pauseIntervalClock,resumeIntervalClock,markIntervalRecovery,intervalTimeText} from '../src/m26/workflows/interval-clock.js';
import {renderIntervalClock,createIntervalClockSurface} from '../src/m26/workflows/interval-clock-ui.js';
import {renderGuidedExecution} from '../src/m26/workflows/session-ui.js';
import {createExecution,startExecution,recordSet,beginRest} from '../src/m26/workflows/session-execution.js';
import {assertSessionExecutionActionBoundary} from '../src/m26/workflows/session-controller.js';
import {auditInteractiveMarkup,assertActionAllowed} from '../src/m26/ui/interactive-audit.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const start=(mode='emom',rounds=3,at=1000,patch={})=>startIntervalClock({mode,rounds,workSeconds:30,restSeconds:15,...patch},at);
test('EMOM windows anchored to start, not to previous tick, marker or render',()=>{
 let s=start();let v=intervalClockView(s,1000);
 assert.equal(v.round,1);assert.equal(v.remainingSeconds,60);assert.equal(v.phase,'window');
 v=intervalClockView(s,60999);assert.equal(v.remainingSeconds,1);assert.equal(v.round,1);
 v=intervalClockView(s,61000);assert.equal(v.round,2);assert.equal(v.remainingSeconds,60);assert.equal(v.elapsedWindows,1);
 v=intervalClockView(s,138200);assert.equal(v.round,3);assert.equal(v.remainingSeconds,43);
 v=intervalClockView(s,181000);assert.equal(v.status,'finished');assert.equal(v.remainingSeconds,0);assert.equal(v.elapsedWindows,3);assert.equal(v.progress,100);
 assert.equal(settleIntervalClock(s,999999).elapsedMs,180000);
 assert.equal(s.status,'running');assert.equal(s.elapsedMs,0);
});
test('manual EMOM recovery only affects presentation of one minute, never starts another',()=>{
 let s=start();
 s=markIntervalRecovery(s,25000);
 let v=intervalClockView(s,25000);assert.equal(v.phase,'recovery');assert.equal(v.remainingSeconds,36);assert.equal(v.round,1);
 assert.equal(v.canMarkRecovery,false);
 assert.equal(markIntervalRecovery(s,30000),s);
 v=intervalClockView(s,61000);assert.equal(v.round,2);assert.equal(v.phase,'window');assert.equal(v.canMarkRecovery,true);
 assert.equal(intervalClockView(s,181000).status,'finished');
});
test('Tabata consists of eight exact 20/10 cycles including final recovery',()=>{
 const s=start('tabata',99,0);
 assert.equal(s.config.rounds,8);assert.equal(s.config.totalMs,240000);
 for(let n=0;n<8;n++){
  assert.equal(intervalClockView(s,n*30000).phase,'work');
  assert.equal(intervalClockView(s,n*30000+20000).phase,'recovery');
  assert.equal(intervalClockView(s,n*30000+29999).remainingSeconds,1);
 }
 assert.equal(intervalClockView(s,240000).status,'finished');
 assert.equal(markIntervalRecovery(s,1000),s);
});
test('custom work/rest supports zero recovery without phantom phase or phantom window',()=>{
 const s=start('custom',3,0,{workSeconds:12,restSeconds:0});
 assert.equal(s.config.totalMs,36000);
 assert.equal(intervalClockView(s,12000).round,2);assert.equal(intervalClockView(s,12000).phase,'work');
 assert.equal(intervalClockView(s,36000).status,'finished');
});
test('pause freeze and explicit resume preserve exact partial window and recovery marker',()=>{
 let s=start('emom',3,500);
 s=markIntervalRecovery(s,20500);
 s=pauseIntervalClock(s,30500,'suspended');
 assert.equal(intervalClockView(s,990000).remainingSeconds,30);
 assert.equal(intervalClockView(s,990000).phase,'recovery');
 assert.equal(intervalClockView(s,990000).suspendReason,'suspended');
 s=resumeIntervalClock(s,990000);
 assert.equal(intervalClockView(s,1019999).round,1);
 assert.equal(intervalClockView(s,1020000).round,2);
 assert.equal(intervalClockView(s,1020000).phase,'window');
 assert.equal(intervalClockElapsed(s,100),30000);
});
test('malformed and excessively long configs rejected rather than coerced into workouts',()=>{
 for(const input of [
  {},{mode:'unknown',rounds:3},{mode:'emom',rounds:0},{mode:'emom',rounds:61},
  {mode:'emom',rounds:'1e1'},{mode:'emom',rounds:true},{mode:'emom',rounds:NaN},
  {mode:'custom',rounds:2,workSeconds:4,restSeconds:10},
  {mode:'custom',rounds:60,workSeconds:600,restSeconds:600},
  {mode:'custom',rounds:2,workSeconds:30,restSeconds:-1},
  {mode:'custom',rounds:2,workSeconds:30,restSeconds:null},
 ]){assert.equal(intervalClockConfig(input),null);assert.throws(()=>startIntervalClock(input,0),/INVALID_CONFIG/);}
 assert.equal(intervalClockConfig({mode:'emom',rounds:'60'}).totalMs,3600000);
 assert.equal(intervalClockConfig({mode:'custom',rounds:6,workSeconds:600,restSeconds:600}).totalMs,7200000);
 assert.equal(intervalTimeText(7200),'120:00');
 for(const n of [undefined,null,-1,1.5,Infinity,'garbage'])assert.equal(intervalTimeText(n),'—');
 assert.throws(()=>startIntervalClock({mode:'emom',rounds:2},NaN),/INVALID_TIME/);
});
const session={id:'s-a',clientId:'c-a',status:'published',title:'Fuerza',deliveryModality:'guiada_en_app',deliveryOwnership:'client_autonomous',blocks:[{type:'exercise',id:'b1',exerciseId:'squat',sets:3,reps:'10',restSeconds:60,targetRpe:7,targetRir:3}]};
const actor={role:'coach',userId:'coach-a'};
const exercise={id:'squat',name_es:'Sentadilla',pattern:'squat',cues:[]};
const catalog={get:id=>id===exercise.id?exercise:null,has:id=>id===exercise.id,search:()=>[exercise]};
function setup(){const execution=createExecution({session,clientId:session.clientId,executionId:'x-a'});startExecution(execution,{actor});return {actor,session,execution,catalog,commandBus:{execute(){throw Error('CLOCK_MUST_NOT_SEND_COMMAND');}}};}
function fakePanel(execution){
 const attrs={'data-session-interval-panel':JSON.stringify([execution.clientId,execution.sessionId,execution.id])};
 const nodes=new Map();
 const panel={open:false,hidden:true,attrs,queries:0,querySelector(sel){this.queries++;return nodes.get(sel)||null;},getAttribute(k){return attrs[k]??null;},setAttribute(k,v){attrs[k]=v;},closest(sel){return sel==='[data-session-interval-panel]'?this:null;}};
 const mk=(selector,attribute,value)=>{
  const n={value:'',textContent:'',hidden:false,disabled:false,attribute,valueAttribute:value,getAttribute(k){return k===this.attribute?this.valueAttribute:null;},closest(sel){return sel==='[data-session-interval-panel]'?panel:null;},focus(){this.focused=true;}};
  nodes.set(selector,n);return n;
 };
 for(const key of ['mode','rounds','workSeconds','restSeconds'])mk('[data-interval-field="'+key+'"]','data-interval-field',key);
 for(const key of ['start','pause','resume','recovery','stop'])mk('[data-interval-action="interval-'+key+'"]','data-interval-action','interval-'+key);
 for(const key of ['config','custom','plan','summary','display','state','phase','round','time','total','progress','error'])mk('[data-interval-'+key+']');
 nodes.set('[data-interval-action]:not([hidden]):not(:disabled)',nodes.get('[data-interval-action="interval-resume"]'));
 return panel;
}
function fixture(context=setup()){
 let now=100,panel=fakePanel(context.execution),auth=true;
 const root={ownerDocument:{activeElement:null},querySelector:sel=>sel==='[data-session-interval-panel]'?panel:null,contains:n=>Boolean(n&&(!n.closest||n.closest('[data-session-interval-panel]')===panel))};
 const ui=createIntervalClockSurface({root,authorize:()=>auth,now:()=>now});
 return {context,root,ui,get panel(){return panel;},at(value){now=value;},deny(){auth=false;},replace(x=context.execution){panel=fakePanel(x);},detach(){panel=null;},field(key,value){const n=panel.querySelector('[data-interval-field="'+key+'"]');n.value=value;return ui.updateField(n,context);},click(key){return ui.activate(panel.querySelector('[data-interval-action="interval-'+key+'"]'),context);},read(key){return panel.querySelector('[data-interval-'+key+']');},open(){panel.open=true;ui.toggle(panel,context);}};
}
test('surface restores configuration and collapsed state on shell repaint without touching execution',()=>{
 const f=fixture(),before=structuredClone(f.context.execution);
 assert.equal(f.ui.sync(f.context),true);assert.equal(f.panel.hidden,false);
 f.open();f.field('rounds','4');assert.equal(f.read('plan').textContent,'04:00');
 assert.equal(f.click('start'),true);assert.equal(f.read('time').textContent,'01:00');
 f.at(70100);f.ui.sync(f.context);assert.equal(f.read('round').textContent,'2 / 4');assert.equal(f.read('time').textContent,'00:50');
 f.panel.open=false;f.ui.toggle(f.panel,f.context);f.replace();
 f.ui.sync(f.context);assert.equal(f.panel.open,false);assert.equal(f.read('time').textContent,'00:50');
 f.open();f.click('recovery');assert.equal(f.read('phase').textContent,'Recuperación');
 assert.deepEqual(f.context.execution,before);
});
test('hide route, pause canonical session, resume and explicit clock stop are independent and safe',()=>{
 const f=fixture(),before=structuredClone(f.context.execution);f.ui.sync(f.context);f.open();f.click('start');
 f.at(20100);f.ui.suspend();f.at(100000);f.ui.sync(f.context);
 assert.equal(f.read('state').textContent,'Reloj pausado al salir de la pantalla');assert.equal(f.read('time').textContent,'00:40');
 f.click('resume');f.at(115000);f.detach();f.ui.sync(f.context);f.at(400000);f.replace();f.ui.sync(f.context);
 assert.equal(f.read('state').textContent,'Reloj pausado al salir de la pantalla');assert.equal(f.read('time').textContent,'00:25');
 f.context.execution.status='paused';f.ui.sync(f.context);assert.equal(f.panel.hidden,true);
 f.context.execution.status='active';f.ui.sync(f.context);f.open();f.click('stop');
 assert.equal(f.read('display').hidden,true);assert.equal(f.read('config').hidden,false);
 assert.deepEqual(f.context.execution,before);
});
test('surface prevents stale DOM, unauthorized role, mismatched owner and changed execution from reusing timer',()=>{
 const f=fixture();f.ui.sync(f.context);f.open();f.click('start');
 const old=f.panel.querySelector('[data-interval-action="interval-start"]');
 f.context.actor={...actor,userId:'coach-b'};f.replace();f.ui.sync(f.context);
 assert.equal(f.read('display').hidden,true);assert.equal(f.ui.activate(old,f.context),false);
 f.context.actor={role:'admin',userId:'admin'};assert.equal(f.ui.sync(f.context),false);assert.equal(f.panel.hidden,true);
 f.context.actor={role:'client',userId:'client-user',clientId:'other'};assert.equal(f.ui.sync(f.context),false);
 f.context.actor=actor;f.ui.sync(f.context);f.open();f.click('start');f.deny();assert.equal(f.ui.sync(f.context),false);
 assert.equal(f.panel.hidden,true);
});
test('invalid input prevents start; tabata fixes its timing and custom options restore',()=>{
 const f=fixture();f.ui.sync(f.context);f.open();
 f.field('mode','custom');f.field('rounds','60');f.field('workSeconds','600');f.field('restSeconds','600');
 assert.equal(f.panel.querySelector('[data-interval-action="interval-start"]').disabled,true);
 assert.equal(f.read('error').hidden,false);assert.equal(f.click('start'),false);
 f.field('mode','tabata');assert.equal(f.read('plan').textContent,'04:00');
 assert.equal(f.panel.querySelector('[data-interval-field="rounds"]').disabled,true);
 assert.equal(f.read('custom').hidden,true);assert.equal(f.click('start'),true);
 assert.equal(f.read('time').textContent,'00:20');assert.equal(f.read('phase').textContent,'Trabajo');
 f.at(20100);f.ui.sync(f.context);assert.equal(f.read('time').textContent,'00:10');assert.equal(f.read('phase').textContent,'Recuperación');
 f.at(240100);f.ui.sync(f.context);assert.equal(f.read('phase').textContent,'Tiempo completado');
 assert.equal(f.read('config').hidden,false);
});
test('rendered accessory remains hidden until scoped controller active; live actions and canonical rest untouched',()=>{
 const c=setup(),before=structuredClone(c.execution);
 for(const role of ['coach','client']){
  const html=renderGuidedExecution({...c,role});
  assert.match(html,/data-session-interval-panel=.* hidden>/);
  assert.match(html,/data-interval-action="interval-start"/);
  assert.match(html,/data-interval-time role="timer" aria-live="off"/);
  assert.match(html,/data-session-action="complete-set"/);
  assert.doesNotMatch(html,/data-session-action="interval/);
 }
 assert.deepEqual(c.execution,before);
 recordSet(c.execution,session,{reps:10,load:'40 kg',rpe:7,actor});beginRest(c.execution,60,{actor});
 const rest=renderGuidedExecution({...c,role:'coach'});
 assert.match(rest,/data-session-rest-countdown-value/);assert.match(rest,/data-session-action="rest-minus"/);assert.match(rest,/data-session-action="rest-plus"/);
 assert.match(rest,/data-session-interval-panel/);assert.equal(renderIntervalClock({...c.execution,status:'paused'}),'');
});
test('scope uses existing authorization boundary and surface text in EN, FR, PT',()=>{
 const c=setup();const command=readFileSync(new URL('../src/m26/workflows/session-controller.js',import.meta.url),'utf8');
 assert.match(command,/authorize:context=>assertSessionExecutionActionBoundary\(\{\.\.\.context,action:'complete-set'\}\)/);
 assert.match(command,/safeInterval\(\(\)=>intervalClock.sync\(context\)\)/);
 assert.match(command,/safeInterval\(\(\)=>intervalClock.suspend\(\)\);persistLifecycleContext\(\)/);
 assert.equal(assertSessionExecutionActionBoundary({...c,action:'complete-set'}),true);
 for(const [language,expected] of [['en','Interval clock'],['fr','Chronomètre d’intervalles'],['pt','Relógio de intervalos']])assert.equal(iberfitSurfaceTranslate('Reloj de intervalos',{language}),expected);
});
test('the pacing module has no storage/network/extra interval and PWA includes both files',()=>{
 const ui=readFileSync(new URL('../src/m26/workflows/interval-clock-ui.js',import.meta.url),'utf8');
 assert.doesNotMatch(ui,/\b(?:fetch|setInterval|localStorage|sessionStorage|commandBus|dispatchSessionAction)\s*\(/);
 const css=readFileSync(new URL('../src/m26/design/role-surfaces.css',import.meta.url),'utf8');
 assert.match(css,/m26-interval-actions>button:not\(\[hidden\]\)\{min-block-size:44px/);
 assert.match(css,/prefers-reduced-motion:reduce\)\{\.m26-interval-clock-display/);
 const sw=readFileSync(new URL('../public/m26/sw.js',import.meta.url),'utf8');
 assert.ok(sw.includes('"/src/m26/workflows/interval-clock.js"'));assert.ok(sw.includes('"/src/m26/workflows/interval-clock-ui.js"'));
});

test('interactive audit registers every timer control and rest preset with no admin access',()=>{
 const c=setup();
 recordSet(c.execution,session,{reps:10,load:'40 kg',rpe:7,actor});beginRest(c.execution,60,{actor});
 for(const role of ['coach','client']){
  assert.deepEqual(auditInteractiveMarkup(renderGuidedExecution({...c,role})).errors,[]);
  for(const action of ['interval-start','interval-pause','interval-resume','interval-recovery','interval-stop','rest-target'])assert.equal(assertActionAllowed(action,role),true);
 }
 for(const action of ['interval-start','interval-pause','interval-resume','interval-recovery','interval-stop','rest-target'])assert.equal(assertActionAllowed(action,'admin'),false);
});

test('idle and paused surfaces do not rescan their controls on the canonical one-second tick',()=>{
 const f=fixture();f.ui.sync(f.context);let count=f.panel.queries;
 f.at(11100);f.ui.sync(f.context);f.at(12100);f.ui.sync(f.context);
 assert.equal(f.panel.queries,count);
 f.open();f.click('start');f.click('pause');count=f.panel.queries;
 f.at(31000);f.ui.sync(f.context);f.at(41000);f.ui.sync(f.context);
 assert.equal(f.panel.queries,count);
});
