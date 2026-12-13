import test from 'node:test';
import assert from 'node:assert/strict';
import {createQualityRuntimeObservability} from '../src/m26/quality/runtime-observability.js';

function collector(){
  const observers=new Map();
  class Observer{
    constructor(cb){this.cb=cb;}
    observe({type}){observers.set(type,this);}
    disconnect(){}
    emit(entries){this.cb({getEntries:()=>entries});}
  }
  const api=createQualityRuntimeObservability({scope:{addEventListener(){},removeEventListener(){}},PerformanceObserverImpl:Observer}).start();
  return {api,emit:(...entries)=>observers.get('layout-shift').emit(entries),cls:()=>api.snapshot().metrics.cls};
}
const shift=(startTime,value,hadRecentInput=false)=>({startTime,value,hadRecentInput});

test('NG01 CLS retains largest window, not sum across a long workout',()=>{
  const c=collector();
  c.emit(shift(0,.03),shift(500,.04));c.emit(shift(2000,.02),shift(2300,.01));
  assert.equal(c.cls(),.07);
  c.emit(shift(8000,.09),shift(8500,.02));assert.equal(c.cls(),.11);
});
test('NG01 CLS closes window on exactly one second gap',()=>{
  const c=collector();c.emit(shift(0,.06),shift(1000,.05));assert.equal(c.cls(),.06);
});
test('NG01 CLS closes window at exactly five seconds even with continuous shifts',()=>{
  const c=collector();for(let i=0;i<=10;i++)c.emit(shift(i*500,.01));assert.equal(c.cls(),.1);
});
test('NG01 CLS ignores recent-input shifts without extending the window',()=>{
  const c=collector();c.emit(shift(0,.04),shift(700,.9,true),shift(1200,.03));assert.equal(c.cls(),.04);
});
test('NG01 CLS rejects invalid values and timestamps and stale entries',()=>{
  const c=collector();c.emit(shift(100,.04),shift(50,.8),shift(null,.8),shift(200,'0.9'),shift(200,-1),shift(300,NaN),shift(Infinity,.9),{value:.8});
  assert.equal(c.cls(),.04);c.emit(shift(500,.03));assert.equal(c.cls(),.07);
});
test('NG01 CLS preserves precision and memory-only privacy guarantees',()=>{
  const c=collector();for(let i=0;i<10;i++)c.emit(shift(i*100,.0000004));
  const snapshot=c.api.snapshot();assert.equal(snapshot.metrics.cls,.000004);
  assert.equal(snapshot.transport,'none');assert.equal(snapshot.identityIncluded,false);assert.equal(snapshot.fieldP75Claimed,false);
});
test('NG01 CLS ignores callbacks from a destroyed observer',()=>{
  const c=collector();c.emit(shift(0,.03));c.api.destroy();c.emit(shift(100,.6));assert.equal(c.cls(),.03);
});
