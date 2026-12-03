import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=readFileSync(new URL('../src/m26/shell/shell-controller.js',import.meta.url),'utf8');

test('deferred navigation rejects changed owner, role, route, selection, ticket and controller generation',()=>{
  const start=source.indexOf('      const version=generation;\n      const ownerId=');
  const end=source.indexOf('      const commitRoute=',start);
  assert.ok(start>=0&&end>start);
  const current={identity:{id:'a',role:'coach'},activeArea:'hoy',selectedClientId:'client-a'};
  const runtime=runInNewContext(`let generation=1,touchRouteTicket=1,unsubscribe=true,ticket=1;
    ${source.slice(start,end)}
    ({intentStillCurrent,supersede:()=>touchRouteTicket++,remount:()=>generation++,destroy:()=>{unsubscribe=false;},reset:()=>{touchRouteTicket=1;generation=1;unsubscribe=true;}})`,{
      current,store:{getWorkspaceScopeSnapshot:()=>latest},
    });
  let latest=structuredClone(current);
  assert.equal(runtime.intentStillCurrent(),true);
  for(const next of [
    {...current,selectedClientId:'client-b'},
    {...current,activeArea:'agenda'},
    {...current,identity:{id:'b',role:'coach'}},
    {...current,identity:{id:'a',role:'admin'}},
  ]){
    latest=next;
    assert.equal(runtime.intentStillCurrent(),false);
  }
  latest=current;
  runtime.supersede();
  assert.equal(runtime.intentStillCurrent(),false);
  runtime.reset();runtime.remount();
  assert.equal(runtime.intentStillCurrent(),false);
  runtime.reset();runtime.destroy();
  assert.equal(runtime.intentStillCurrent(),false);
  const block=source.slice(source.indexOf('    if (areaButton) {'),source.indexOf('    const actionButton = event.target.closest'));
  assert.ok(block.indexOf('const ticket=++touchRouteTicket;')<block.indexOf('if(String(current.activeArea'));
  assert.match(block,/\(\)=>\{\s*\/\/ Native desktop[^\n]*\n\s*if\(!intentStillCurrent\(\)\)return;/u);
  for(const fn of ['switchClient','openCoachAction','openClientArea','dispatchRoleChoice']){
    assert.match(source.slice(source.indexOf('function '+fn+'(')),/^[^\n]*\n\s*touchRouteTicket\+=1;/u);
  }
});
test('outside pointer end releases only the matching gesture, and window blur retires pointer only',()=>{
  const start=source.indexOf('  function sameInteractionPointer(');
  const mid=source.indexOf('  function onPointerRelease(',start);
  const begin=source.indexOf('  function onOutsidePointerEnd(',mid);
  const end=source.indexOf('  function onFocusIn(',begin);
  assert.ok(start>=0&&mid>start&&begin>mid&&end>begin);
  let releases=0;
  const inside={};
  const runtime=runInNewContext(`let interactionPointerTarget={},interactionPointerId=7;
    ${source.slice(start,mid)}
    ${source.slice(begin,end)}
    ({onOutsidePointerEnd,onWindowBlur})`,{
      root:{contains:target=>target===inside},releasePointerInteraction:()=>{releases++;},
    });
  runtime.onOutsidePointerEnd({target:inside,pointerId:7});
  runtime.onOutsidePointerEnd({target:{},pointerId:8});
  runtime.onOutsidePointerEnd({target:{},pointerId:7,isPrimary:false});
  assert.equal(releases,0);
  runtime.onOutsidePointerEnd({target:{},pointerId:7});
  runtime.onWindowBlur();
  assert.equal(releases,2);
  assert.doesNotMatch(source.slice(begin,end),/releaseFormInteraction/u);
  for(const event of ['pointerup','pointercancel']){
    assert.ok(source.includes("addEventListener?.('"+event+"',onOutsidePointerEnd,{capture:true,passive:true})"));
    assert.ok(source.includes("removeEventListener?.('"+event+"',onOutsidePointerEnd,true)"));
  }
});
test('deferred localization focus cannot run after navigation or steal a newly chosen control',()=>{
  const start=source.indexOf('  function restoreControlContinuity(');
  const end=source.indexOf('  function rerenderPreservingControl(',start);
  let focused=0;
  const body={},other={},replacement={focus:()=>{focused++;}};
  const tasks=[];
  const doc={activeElement:body,body};
  const runtime=runInNewContext(`let generation=1,touchRouteTicket=1,unsubscribe=true;
    ${source.slice(start,end)}
    ({restoreControlContinuity,navigate:()=>touchRouteTicket++})`,{
      root:{ownerDocument:doc},adaptiveWindow:{requestAnimationFrame:fn=>tasks.push(fn)},
      queueMicrotask:fn=>tasks.push(fn),findContinuityControl:()=>replacement,
    });
  const flush=()=>{while(tasks.length)tasks.shift()();};
  runtime.restoreControlContinuity({kind:'locale'},{defer:true});
  doc.activeElement=other;flush();assert.equal(focused,0);
  doc.activeElement=body;
  runtime.restoreControlContinuity({kind:'locale'},{defer:true});
  runtime.navigate();flush();assert.equal(focused,0);
  runtime.restoreControlContinuity({kind:'locale'},{defer:true});
  flush();assert.equal(focused,1);
});

test('late language-settled event cannot reopen settings after a newer route or control selection',()=>{
  const start=source.indexOf('  function onI18nSwitchSettled(');
  const end=source.indexOf('  function syncAdaptiveLayout(',start);
  assert.ok(start>=0&&end>start);
  const body={},other={},replacement={};
  const doc={activeElement:body,body};
  let restores=0;
  const runtime=runInNewContext(
    'let generation=1,touchRouteTicket=1,unsubscribe=true,pendingI18nContinuitySnapshot=null;\n'+
    source.slice(start,end)+
    '({onI18nSwitchSettled,arm:()=>{pendingI18nContinuitySnapshot={snapshot:{kind:"locale"},version:generation,ticket:touchRouteTicket,before:root.ownerDocument.activeElement};},navigate:()=>touchRouteTicket++})',{
      root:{ownerDocument:doc},findContinuityControl:()=>replacement,
      restoreControlContinuity:()=>{restores++;},
    });
  runtime.arm();runtime.navigate();runtime.onI18nSwitchSettled();assert.equal(restores,0);
  runtime.arm();doc.activeElement=other;runtime.onI18nSwitchSettled();assert.equal(restores,0);
  doc.activeElement=body;runtime.arm();runtime.onI18nSwitchSettled();assert.equal(restores,1);
  runtime.onI18nSwitchSettled();assert.equal(restores,1);
});

test('command palette interaction holds same-scope refresh but retires across workspace changes',()=>{
  const start=source.indexOf('  function commandWorkspaceKey(');
  const end=source.indexOf('  function touchTextEntry(',start);
  assert.ok(start>=0&&end>start);
  const scope={identity:{id:'coach-a',role:'coach'},activeArea:'clientes',selectedClientId:'client-a'};
  let latest=structuredClone(scope),closed=0,blurred=0,released=0;
  const active={blur(){blurred++;}},pointer={};
  const palette={hidden:false,contains:node=>node===active||node===pointer};
  const runtime=runInNewContext(
    'let commandPaletteScope=null,interactionPointerTarget=pointer;'+source.slice(start,end)+
    '({onCommandPaletteOpened,commandPaletteInteractionActive})',{
      store:{getWorkspaceScopeSnapshot:()=>latest},
      root:{querySelector:()=>palette,ownerDocument:{activeElement:active}},
      pointer,
      closeCoachCommandPalette:()=>{closed++;palette.hidden=true;},
      releasePointerInteraction:()=>{released++;},
    });
  runtime.onCommandPaletteOpened();
  assert.equal(runtime.commandPaletteInteractionActive(),true);
  latest={...scope,selectedClientId:'client-b'};
  assert.equal(runtime.commandPaletteInteractionActive(),false);
  assert.equal(closed,1);assert.equal(blurred,1);assert.equal(released,1);
  assert.equal(runtime.commandPaletteInteractionActive(),false);
});
