import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  M26_MOTION_SCHEMA_VERSION,
  M26_MOTION_PRESETS,
  prefersReducedMotion,
  motionIntentForSessionAction,
  animateM26Node,
  cancelM26NodeAnimation,
  createM26MotionController,
} from '../src/m26/motion/motion-controller.js';

const read=(path)=>fs.readFileSync(path,'utf8').replace(/\r\n/g,'\n');

test('RC61.1 motion foundation exposes one canonical schema and bounded presets',()=>{
  assert.equal(M26_MOTION_SCHEMA_VERSION,'iberfit.motion.v1');
  assert.deepEqual(
    Object.keys(M26_MOTION_PRESETS),
    ['feedback','set','reorder','filter','status','entrance'],
  );
  for(const preset of Object.values(M26_MOTION_PRESETS)){
    assert.ok(preset.duration>=0&&preset.duration<=320);
    assert.ok(Array.isArray(preset.keyframes));
    assert.ok(preset.keyframes.length>=2);
  }
});

test('RC61.1 prefers reduced motion is authoritative and never calls WAAPI',()=>{
  let calls=0;
  const node={dataset:{},animate(){calls++;return {};}};
  const result=animateM26Node(node,'set',{reduced:true});
  assert.equal(result.animated,false);
  assert.equal(result.reason,'reduced_motion');
  assert.equal(calls,0);
  assert.equal(node.dataset.motionState,'reduced');
  assert.equal(prefersReducedMotion({matchMedia:()=>({matches:true})}),true);
});

test('RC61.1 WAAPI is used only when available and motion is permitted',()=>{
  let options=null;
  const node={
    dataset:{},
    animate(frames,input){
      options={frames,input};
      return {finished:Promise.resolve()};
    },
  };
  const result=animateM26Node(node,'feedback',{reduced:false});
  assert.equal(result.animated,true);
  assert.equal(result.reason,'waapi');
  assert.equal(options.input.duration,M26_MOTION_PRESETS.feedback.duration);
  assert.equal(options.frames.length,2);
});

test('RC61.1 session intents cover save set reorder and completion without business decisions',()=>{
  assert.equal(motionIntentForSessionAction('save-draft'),'feedback');
  assert.equal(motionIntentForSessionAction('complete-set'),'set');
  assert.equal(motionIntentForSessionAction('move-up'),'reorder');
  assert.equal(motionIntentForSessionAction('finish'),'set');
  assert.equal(motionIntentForSessionAction('unknown'),null);
});

test('RC61.1 controller observes filter status sync and empty transitions',()=>{
  const source=read('src/m26/motion/motion-controller.js');
  assert.match(source,/data-client-search/u);
  assert.match(source,/data-client-filter/u);
  assert.match(source,/m26-action-state\.is-success/u);
  assert.match(source,/m26-action-state\.is-error/u);
  assert.match(source,/m26-sync-banner/u);
  assert.match(source,/m26-empty-copy/u);
  assert.match(source,/MutationObserver/u);
});

test('RC61.1 application owns motion lifecycle instead of global side effects',()=>{
  const app=read('src/m26/app/application.js');
  assert.match(app,/createM26MotionController/u);
  assert.match(app,/motion=createM26MotionController\(\{root\}\)/u);
  assert.match(app,/\{name:'motion',controller:motion\}/u);
  assert.match(app,/motion\?\.destroy/u);
});

test('RC61.1 CSS globally fails safe under prefers-reduced-motion',()=>{
  const css=read('src/m26/design/primitives.css');
  assert.match(css,/IBERFIT RC61\.1 · Motion Foundation/u);
  assert.match(css,/@media \(prefers-reduced-motion: reduce\)/u);
  assert.match(css,/animation-duration: 0\.01ms !important/u);
  assert.match(css,/transition-duration: 0\.01ms !important/u);
  assert.match(css,/scroll-behavior: auto !important/u);
});

test('RC61.1 does not add Motion or AutoAnimate dependency while WAAPI is sufficient',()=>{
  const pkg=read('package.json');
  const source=read('src/m26/motion/motion-controller.js');
  assert.doesNotMatch(pkg,/"motion"|"@formkit\/auto-animate"/iu);
  assert.doesNotMatch(source,/cdn\.jsdelivr|unpkg|https:\/\//u);
  assert.match(source,/node\.animate/u);
});

test('RC61.1 PWA versions motion and preserves RC60.2B lineage',()=>{
  const sw=read('public/m26/sw.js');
  assert.match(sw,/Historical compatibility markers retained[^\n]*m26-rc61-1[^\n]*m26-rc60-2b/u);
  assert.match(sw,/Historical compatibility markers retained[^\n]*m26-rc61-1[^\n]*m26-rc60-2b/u);
  assert.match(sw,/"\/src\/m26\/motion\/motion-controller\.js"/u);
});

test('RC61.1 preserves durable Motion Foundation closeout and cross-cutting rails',()=>{
  const roadmap=read('docs/ROADMAP_RC58_RC64_PREMIUM.md');
  assert.match(roadmap,/RC61_1=CLOSED_MOTION_FOUNDATION_REDUCED_MOTION/u);
  assert.match(roadmap,/PREMIUM_REPORT_PARITY=REQUIRED_ALL_FORMAL_REPORTS_IRI_LEVEL/u);
  assert.match(roadmap,/RC59_2_HEALTH_CONNECT_PHYSICAL_E2E=PENDING_ANDROID_DEVICE/u);
});

test('SIGNATURE motion safely replaces an animation, handles cancellation rejection and fails soft',async()=>{
  let cancelled=0,resolve;
  const node={dataset:{},animate(){
    let reject;
    const finished=new Promise((ok,no)=>{resolve=ok;reject=no;});
    return {finished,cancel(){cancelled++;reject(new Error('cancelled'));}};
  }};
  assert.equal(animateM26Node(node,'feedback',{reduced:false}).animated,true);
  assert.equal(animateM26Node(node,'set',{reduced:false}).animated,true);
  assert.equal(cancelled,1);
  assert.equal(cancelM26NodeAnimation(node),true);
  assert.equal(cancelled,2);
  await Promise.resolve();
  resolve();
  assert.equal(animateM26Node({animate(){throw Error('runtime');}},'feedback',{reduced:false}).reason,'waapi_failed');
  assert.equal(animateM26Node({hidden:true,animate(){throw Error('hidden');}},'feedback',{reduced:false}).reason,'target_hidden');
  assert.equal(animateM26Node({animate(){throw Error('invalid preset');}},'constructor',{reduced:false}).reason,'waapi_failed');
});

test('SIGNATURE motion never pulses unconfirmed writes, coalesces filters and fences destroyed controllers',async()=>{
  const listeners=new Map(),frames=[];
  let calls=0;
  const node={dataset:{},animate(){calls++;return {finished:Promise.resolve()};}};
  const root={dataset:{},addEventListener(k,fn){listeners.set(k,fn);},removeEventListener(k){listeners.delete(k);},querySelector(){return node;},querySelectorAll(){return [];}};
  const scope={matchMedia:()=>({matches:false}),requestAnimationFrame(fn){frames.push(fn);}};
  const controller=createM26MotionController({root,scope});
  controller.mount();
  const button={getAttribute:k=>k==='data-session-action'?'complete-set':null};
  listeners.get('click')({target:{closest:()=>button}});
  await Promise.resolve();assert.equal(frames.length,0);
  const filter={closest:()=>true};
  listeners.get('input')({target:filter});listeners.get('change')({target:filter});
  await Promise.resolve();assert.equal(frames.length,1);
  frames.shift()();assert.equal(calls,1);
  listeners.get('input')({target:filter});await Promise.resolve();
  controller.destroy();controller.mount();
  frames.shift()();assert.equal(calls,1);
  controller.destroy();
});

test('UX08C background and reduced motion invalidate queued feedback and cancel running animation',async()=>{
 const listeners=new Map(),documentListeners=new Map(),frames=[];
 let calls=0,cancelled=0,preference;
 const node={dataset:{},animate(){calls++;return {finished:new Promise(()=>{}),cancel(){cancelled++;}};}};
 const root={dataset:{},addEventListener(k,f){listeners.set(k,f);},removeEventListener(k){listeners.delete(k);},querySelector(){return node;},querySelectorAll(){return [];}};
 const document={visibilityState:'visible',addEventListener(k,f){documentListeners.set(k,f);},removeEventListener(k){documentListeners.delete(k);}};
 const media={matches:false,addListener(f){preference=f;},removeListener(f){assert.equal(f,preference);preference=null;}};
 const scope={document,matchMedia:()=>media,requestAnimationFrame(f){frames.push(f);}};
 const c=createM26MotionController({root,scope});c.mount();
 const input=()=>listeners.get('input')({target:{closest:()=>true}});
 input();await Promise.resolve();frames.shift()();assert.equal(calls,1);
 input();await Promise.resolve();document.visibilityState='hidden';documentListeners.get('visibilitychange')();assert.equal(cancelled,1);
 frames.shift()();assert.equal(calls,1);
 input();await Promise.resolve();assert.equal(frames.length,0);
 document.visibilityState='visible';documentListeners.get('visibilitychange')();
 input();await Promise.resolve();preference({matches:true});preference({matches:false});
 frames.shift()();assert.equal(calls,1);
 input();await Promise.resolve();frames.shift()();assert.equal(calls,2);
 c.destroy();assert.equal(cancelled,2);assert.equal(preference,null);assert.equal(documentListeners.size,0);
});
test('UX08C status mutation batch visits changed nodes once and avoids rescanning whole workspace',()=>{
 let callback,scans=0,calls=0,cancelled=0;
 const node={nodeType:1,dataset:{},textContent:'Guardado',isConnected:true,matches:s=>s==='.m26-action-state.is-success',getAttribute:()=>null,closest(s){return s.startsWith('.m26-sync-banner')?this:null;},animate(){calls++;return {finished:new Promise(()=>{}),cancel(){cancelled++;}};}};
 const root={nodeType:1,dataset:{},addEventListener(){},removeEventListener(){},contains:n=>n.isConnected!==false,querySelectorAll(){scans++;return [];}};
 const scope={matchMedia:()=>({matches:false}),MutationObserver:class{constructor(f){callback=f;}observe(){}disconnect(){}}};
 const c=createM26MotionController({root,scope});c.mount();assert.equal(scans,1);
 callback([{type:'attributes',target:node,attributeName:'class'},{type:'characterData',target:{parentElement:node}},{type:'attributes',target:root,attributeName:'class'}]);
 assert.equal(calls,1);assert.equal(scans,1);
 callback([{type:'attributes',target:node,attributeName:'class'}]);assert.equal(calls,1);
 node.isConnected=false;callback([{type:'childList',target:root,removedNodes:[node]}]);assert.equal(cancelled,1);assert.equal(scans,1);
 c.destroy();
});

test('AE360 status stays fully legible throughout feedback and filters avoid excessive dimming',()=>{
  assert.ok(M26_MOTION_PRESETS.status.keyframes.every(frame=>frame.opacity===1));
  assert.ok(M26_MOTION_PRESETS.filter.keyframes.every(frame=>frame.opacity>=.95));
});
