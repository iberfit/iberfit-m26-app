import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../src/m26/shell/shell-controller.js',import.meta.url),'utf8');
const body=source.match(/  function reconcileRouteRender\(area\)\{[\s\S]*?(?=\n  function markClientSwitchBusy\()/u)?.[0];
assert.ok(body,'production navigation functions must exist');
const make=vm.runInNewContext(`(function(root,store,readShellSnapshot,renderedArea,renderNow,markQaShellStage,queueMicrotask){
 let generation=1,touchRouteTicket=0,unsubscribe=()=>{},queuedState=null,needsFreshState=false,lastMarkup='',cancelPendingCoachActionFocus=null;
 ${body}
 return {reconcileRouteRender,focusMain,focusCoachActionTarget,scheduleCoachActionTargetFocus,
 next(){touchRouteTicket++},destroy(){generation++;cancelPendingCoachActionFocus?.();unsubscribe=null},remount(){generation++;unsubscribe=()=>{}}};
})`);
function setup({reduced=false,missing=false,role='coach'}={}){
 const pending=[],listeners=new Set(),calls=[];let area='expediente';let drawn='hoy';let reads=0;
 const main={scrollTop:17,focus:opts=>calls.push(['main',opts.preventScroll])};
 const target={scrollIntoView:opts=>calls.push(['scroll',opts.behavior]),focus:()=>calls.push(['target'])};
 const root={ownerDocument:{scrollingElement:{scrollTop:20},defaultView:{matchMedia:()=>({matches:reduced})}},querySelector:sel=>sel==='#m26-main'?main:missing?null:target,addEventListener:(_,fn)=>listeners.add(fn),removeEventListener:(_,fn)=>listeners.delete(fn)};
 const controller=make(root,{getNavigationSnapshot:()=>({activeArea:area,identity:{role}})},()=>{reads++;return {activeArea:area}},()=>drawn,()=>{calls.push(['render']);drawn=area},()=>{},fn=>pending.push(fn));
 return {controller,calls,main,root,listeners,reads:()=>reads,changeArea:x=>area=x,flush(){while(pending.length)pending.shift()()},render(){for(const fn of [...listeners])fn()}};
}
test('latest navigation owns main focus and stale microtasks cannot reset scroll',()=>{const f=setup();f.controller.focusMain();f.controller.next();f.controller.focusMain();f.flush();assert.deepEqual(f.calls,[['main',true]]);assert.equal(f.main.scrollTop,0);assert.equal(f.root.ownerDocument.scrollingElement.scrollTop,0)});
test('stale reconciliation never clones a snapshot or forces a render',()=>{const f=setup();f.controller.reconcileRouteRender('expediente');f.controller.next();f.flush();assert.equal(f.reads(),0);assert.deepEqual(f.calls,[])});
test('current reconciliation still renders once and skips already drawn route',()=>{const f=setup();f.controller.reconcileRouteRender('expediente');f.flush();f.controller.reconcileRouteRender('expediente');f.flush();assert.equal(f.reads(),1);assert.deepEqual(f.calls,[['render']])});
test('destroy and remount fence old main focus and route work',()=>{const f=setup();f.controller.focusMain();f.controller.reconcileRouteRender('expediente');f.controller.destroy();f.controller.remount();f.flush();assert.equal(f.reads(),0);assert.deepEqual(f.calls,[])});
test('a later Coach focus request cancels the prior event listener',()=>{const f=setup();const cancel=f.controller.scheduleCoachActionTargetFocus('action-outcome');f.controller.next();f.controller.scheduleCoachActionTargetFocus('next-session-preparation');assert.equal(f.listeners.size,1);cancel();assert.equal(f.listeners.size,1);f.render();assert.deepEqual(f.calls,[['scroll','smooth'],['target']]);assert.equal(f.listeners.size,0)});
test('obsolete Coach target cannot move focus on a later render',()=>{const f=setup();f.controller.scheduleCoachActionTargetFocus('action-outcome');f.controller.next();f.render();assert.deepEqual(f.calls,[]);assert.equal(f.listeners.size,0)});
test('destroy removes pending Coach focus listener and no callback survives remount',()=>{const f=setup();f.controller.scheduleCoachActionTargetFocus('action-outcome');f.controller.destroy();assert.equal(f.listeners.size,0);f.controller.remount();f.render();assert.deepEqual(f.calls,[])});
test('reduced motion uses instant scroll; unknown focus destinations are rejected',()=>{const f=setup({reduced:true});assert.equal(f.controller.focusCoachActionTarget('invalid'),false);assert.equal(f.controller.focusCoachActionTarget('action-outcome'),true);assert.deepEqual(f.calls,[['scroll','instant'],['target']])});
test('missing current Coach target retains fallback to main; client main focus unchanged',()=>{const f=setup({missing:true});f.controller.scheduleCoachActionTargetFocus('action-outcome');f.render();f.flush();assert.deepEqual(f.calls,[['main',true]]);const c=setup({role:'client'});c.controller.focusMain();c.flush();assert.deepEqual(c.calls,[['main',false]])});
test('production lifecycle includes cancellation and an initialized pending handle',()=>{assert.match(source,/let cancelPendingCoachActionFocus=null;/);assert.match(source,/pendingI18nContinuitySnapshot=null;\s*cancelPendingCoachActionFocus\?\.\(\);\s*clearInteractionReleaseTimer\(\);/)});
