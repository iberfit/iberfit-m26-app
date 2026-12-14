import test from 'node:test';
import assert from 'node:assert/strict';
import {createIriCountdown} from '../src/m26/workflows/iri-countdown.js';
import {createWorkflowController} from '../src/m26/app/workflow-controller.js';

function fixture(durationSeconds=60){
  let time=0,current=true,done=0;const callbacks=[],ticks=[],canceled=[];
  const clock=createIriCountdown({durationSeconds,now:()=>time,schedule:fn=>{callbacks.push(fn);return callbacks.length-1;},cancel:id=>canceled.push(id),isCurrent:()=>current,onSecond:(n,options)=>ticks.push([n,options.announce]),onComplete:()=>done++});
  return {clock,callbacks,ticks,canceled,advance:ms=>{time+=ms;},invalidate:()=>{current=false;},completed:()=>done};
}
for(const duration of [60,180])test(`IRI ${duration}s follows elapsed time even when browser skips ticks`,()=>{
  const f=fixture(duration);assert.equal(f.clock.start(),true);assert.equal(f.clock.start(),false);
  f.advance((duration-4)*1000+250);f.callbacks[0]();assert.deepEqual(f.ticks,[[4,true]]);
  f.advance(4000);f.callbacks[0]();assert.deepEqual(f.ticks,[[4,true],[0,true]]);assert.equal(f.completed(),1);assert.equal(f.clock.running,false);assert.equal(f.clock.remainingSeconds,0);assert.equal(f.clock.completed,true);assert.deepEqual(f.canceled,[0]);
  f.callbacks[0]();assert.equal(f.completed(),1);assert.equal(f.clock.start(),false);
});
test('pause captures fractional elapsed time and a queued callback cannot affect the resumed clock',()=>{
  const f=fixture();f.clock.start();f.advance(15750);assert.equal(f.clock.pause(),true);assert.equal(f.clock.remainingSeconds,45);assert.deepEqual(f.ticks,[[45,false]]);
  f.advance(200000);f.callbacks[0]();assert.equal(f.clock.remainingSeconds,45);f.clock.start();f.advance(44249);f.callbacks[0]();assert.equal(f.completed(),0);f.callbacks[1]();assert.equal(f.clock.remainingSeconds,1);f.advance(1);f.callbacks[1]();assert.equal(f.completed(),1);assert.equal(f.clock.remainingSeconds,0);
});
test('pause after elapsed deadline completes rather than leaving a paused zero timer',()=>{
  const f=fixture();f.clock.start();f.advance(61000);assert.equal(f.clock.pause(),false);assert.equal(f.completed(),1);assert.equal(f.clock.completed,true);
});
test('invalidated or retired clock cannot deliver a late completion',()=>{
  const f=fixture();f.clock.start();f.invalidate();f.advance(61000);f.callbacks[0]();assert.equal(f.completed(),0);assert.equal(f.clock.retired,true);assert.deepEqual(f.ticks,[]);assert.equal(f.clock.start(),false);
  const g=fixture();g.clock.start();g.clock.stop();g.advance(61000);g.callbacks[0]();assert.equal(g.completed(),0);assert.deepEqual(g.canceled,[0]);
});
test('duplicate callbacks do not repaint the same second and skipped warning seconds are not replayed',()=>{
  const f=fixture();f.clock.start();f.advance(57250);f.callbacks[0]();f.callbacks[0]();f.advance(250);f.callbacks[0]();f.advance(1500);f.callbacks[0]();f.advance(1000);f.callbacks[0]();assert.deepEqual(f.ticks,[[3,true],[1,true],[0,true]]);assert.equal(f.completed(),1);
});
test('actual workflow click handler keeps zero, starts a new protocol and retires stale callbacks',async t=>{
  let time=0;const callbacks=[],listeners=new Map(),status={textContent:'',dataset:{}};
  const previous=Object.getOwnPropertyDescriptor(globalThis,'performance'),oldSet=globalThis.setInterval,oldClear=globalThis.clearInterval;
  Object.defineProperty(globalThis,'performance',{configurable:true,value:{now:()=>time}});globalThis.setInterval=fn=>{callbacks.push(fn);return callbacks.length;};globalThis.clearInterval=()=>{};
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'performance',previous);else delete globalThis.performance;globalThis.setInterval=oldSet;globalThis.clearInterval=oldClear;});
  const root={addEventListener:(k,fn)=>listeners.set(k,fn),removeEventListener:k=>listeners.delete(k),querySelector:s=>s==='[data-workflow-status="iri"]'?status:null,querySelectorAll:()=>[]};
  const controller=createWorkflowController({root,store:{getState:()=>({collections:{}})},commandBus:{execute(){throw Error('timer must not write');}}});controller.mount();t.after(()=>controller.destroy());await Promise.resolve();
  const protocol={value:'1msts-standard'},skip={checked:false},node={textContent:'00:00'},form={isConnected:true,elements:{namedItem:k=>k==='cardioProtocol'?protocol:k==='cardioSkipped'?skip:null},querySelector:()=>node};
  const click=async action=>{const button={closest:()=>form,getAttribute:()=>action};await listeners.get('click')({target:{closest:s=>s==='[data-iri-timer-action]'?button:null},preventDefault(){}});};
  await click('start');assert.equal(node.textContent,'01:00');time=59500;callbacks[0]();assert.equal(node.textContent,'00:01');time=60000;callbacks[0]();assert.equal(node.textContent,'00:00');assert.match(status.textContent,/60 segundos completados/);
  await click('start');assert.equal(node.textContent,'01:00');protocol.value='ymca-3min-standard';await click('start');assert.equal(node.textContent,'03:00');time+=60000;callbacks[1]();assert.equal(node.textContent,'03:00');callbacks[2]();assert.equal(node.textContent,'02:00');
  await click('reset');assert.equal(node.textContent,'03:00');time+=180000;callbacks[2]();assert.match(status.textContent,/reiniciado/);skip.checked=true;await click('start');assert.equal(callbacks.length,3);
});
