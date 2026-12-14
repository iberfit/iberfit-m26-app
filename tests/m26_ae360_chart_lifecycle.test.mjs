import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

// Use the real element source with a controlled asynchronous engine and DOM
// adapter. Only module URLs are substituted; the production logic is intact.
const source=await readFile(new URL('../src/m26/data-experience/echarts-element.js',import.meta.url),'utf8');
const dataUrl=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const points=n=>[{date:'2026-12-01',value:n}];
let serial=0;
async function fixture(){
  const saved=new Map();
  const set=(key,value)=>{saved.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});};
  const charts=[],intersections=[],resizes=[],frames=[];
  let Element,release,fail;
  const gate=new Promise((resolve,reject)=>{release=resolve;fail=reject;});
  // Avoid unhandled rejection when no import is waiting yet.
  gate.catch(()=>{});
  const engine={init(mount){const chart={mount,options:[],resizeCount:0,disposed:false,setOption(option){this.options.push(option);},resize(){this.resizeCount++;},dispose(){this.disposed=true;},dispatchAction(){}};charts.push(chart);return chart;}};
  class FakeElement{
    attrs=new Map();children=[];textContent='';
    setAttribute(name,value){this.attrs.set(name,String(value));}
    getAttribute(name){return this.attrs.get(name)??null;}
    replaceChildren(...children){this.children=children;this.textContent='';}
  }
  const observer=list=>class{constructor(callback){this.callback=callback;this.disconnected=false;list.push(this);}observe(){}disconnect(){this.disconnected=true;}};
  set('HTMLElement',FakeElement);set('document',{createElement:()=>new FakeElement()});
  set('customElements',{get:()=>null,define:(_name,cls)=>{Element=cls;}});
  set('IntersectionObserver',observer(intersections));set('ResizeObserver',observer(resizes));
  set('requestAnimationFrame',callback=>{frames.push(callback);return frames.length;});set('cancelAnimationFrame',()=>{});
  set('__ae360ChartEngine',{engine,gate});
  const vendor=dataUrl(`const context=globalThis.__ae360ChartEngine;await context.gate;export const init=context.engine.init; // ${++serial}`);
  const adapted=source.replace('../design/tokens.generated.js',new URL('../src/m26/design/tokens.generated.js',import.meta.url).href)
    .replace('../domain/optional-number.js',new URL('../src/m26/domain/optional-number.js',import.meta.url).href)
    .replace('/m26/vendor/echarts-6.1.0.esm.min.js',vendor);
  await import(dataUrl(adapted));
  function make(n=1){const el=new Element();el.setAttribute('data-points',JSON.stringify(points(n)));el.connectedCallback();return el;}
  function restore(){release();for(const [key,descriptor] of saved){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}}
  async function ready(){release();for(let i=0;i<100;i++){await tick();if(charts.length)return;} }
  return {make,charts,intersections,resizes,frames,release,fail,ready,restore};
}
const enter=observer=>observer.callback([{isIntersecting:true}]);
const settle=async condition=>{for(let i=0;i<100;i++){if(condition())return;await tick();}assert.ok(condition(),'async chart did not settle');};

test('period changes during engine import keep one instance and draw only latest observations',async()=>{
  const f=await fixture();try{
    const el=f.make();enter(f.intersections[0]);
    assert.equal(el.updateSeries(points(2),'Segundo periodo'),true);
    assert.equal(el.updateSeries(points(3),'Último periodo'),true);
    await f.ready();assert.equal(el.getAttribute('data-chart-state'),'ready');
    assert.equal(f.charts.length,1);assert.deepEqual(f.charts[0].options.map(o=>o.series[0].data),[[3]]);
    assert.equal(f.charts[0].options[0].aria.label.description,'Último periodo');
  }finally{f.restore();}
});
test('empty selection during engine import does not instantiate obsolete data',async()=>{
  const f=await fixture();try{
    const el=f.make();enter(f.intersections[0]);assert.equal(el.updateSeries([],'Sin registros'),true);
    f.release();await settle(()=>el.getAttribute('data-chart-state')==='empty');assert.equal(f.charts.length,0);
    assert.equal(el.updateSeries(points(4),'Con registros'),false); // existing replacement path
  }finally{f.restore();}
});
test('a stale intersection callback cannot disconnect the new mount observer',async()=>{
  const f=await fixture();try{
    const el=f.make();const old=f.intersections[0];el.disconnectedCallback();el.connectedCallback();
    const current=f.intersections[1];enter(old);assert.equal(current.disconnected,false);
    enter(current);await f.ready();assert.equal(f.charts.length,1);assert.equal(el.getAttribute('data-chart-state'),'ready');
  }finally{f.restore();}
});
test('a stale resize observer and frame cannot enqueue or clear the current resize',async()=>{
  const f=await fixture();try{
    const el=f.make();enter(f.intersections[0]);await f.ready();
    const old=f.resizes[0];old.callback();assert.equal(f.frames.length,1);
    el.disconnectedCallback();assert.equal(f.charts[0].disposed,true);el.connectedCallback();enter(f.intersections[1]);
    await settle(()=>f.charts.length===2);const current=f.resizes[1];
    current.callback();assert.equal(f.frames.length,2);f.frames[0]();current.callback();old.callback();assert.equal(f.frames.length,2);
    f.frames[1]();assert.equal(f.charts[1].resizeCount,1);assert.equal(f.charts[0].resizeCount,0);
    old.callback();assert.equal(f.frames.length,2);
  }finally{f.restore();}
});
test('late import rejection after detach cannot write an unavailable state into new mount',async()=>{
  const f=await fixture();try{
    const el=f.make();enter(f.intersections[0]);el.disconnectedCallback();el.connectedCallback();
    f.fail(new Error('engine unavailable'));for(let i=0;i<20;i++)await tick();
    assert.equal(el.getAttribute('data-chart-state'),'pending');assert.equal(f.intersections[1].disconnected,false);
  }finally{f.restore();}
});
