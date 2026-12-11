import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {hasTrainingService} from '../src/m26/domain/training-service.js';
const contextual=readFileSync(new URL('../src/m26/onboarding/client-contextual-guide.js',import.meta.url),'utf8');
const invitation=readFileSync(new URL('../src/m26/onboarding/client-wearable-invitation.js',import.meta.url),'utf8');
// Extract exactly the production suppression function, with no replacement implementation.
const suppression=contextual.match(/function clientGuideSuppressed\(root\)\{[\s\S]*?\n\}/u)?.[0];
assert.ok(suppression,'production suppression helper must exist');
const isSuppressed=vm.runInNewContext(`(${suppression})`);
const competing=contextual.match(/function clientGuideCompetingSurface\(doc\)\{[\s\S]*?\n\}/u)?.[0];
assert.ok(competing);
const isCompeting=vm.runInNewContext(`(${competing})`);
const root={hasAttribute:()=>false,querySelector:()=>null};
test('HX03 existing live/welcome suppression remains intact',()=>{
  assert.equal(isSuppressed(root),false);
  assert.equal(isSuppressed({...root,hasAttribute:()=>true}),true);
  assert.equal(isSuppressed({...root,querySelector:()=>({})}),true);
});
test('HX03 other open help/consent and modal surfaces suppress contextual tips',()=>{
  for(const selector of ['[data-m26-guided-tour]','[data-m26-connected360-invitation]','[data-guidance-popover]','dialog[open]']){
    assert.equal(isCompeting({querySelector:s=>s.includes(selector)?{}:null}),true,selector);
  }
});
test('HX03 automatic tip never scrolls; explicit assistance retains scrolling',()=>{
  const eligible=contextual.match(/function eligibleTip\(ctx,current,\{force=false\}=\{\}\)\{[\s\S]*?\n  \}/u)?.[0]||'';
  const show=contextual.match(/function show\(ctx,tip,\{force=false\}=\{\}\)\{[\s\S]*?\n  \}/u)?.[0]||'';
  assert.match(eligible,/if\(!force&&!isVisibleInViewport\(node,scope\)\)continue;/u);
  assert.match(show,/if\(!force&&!isVisibleInViewport\(node,scope\)\)return false;/u);
  assert.match(show,/if\(force&&!isVisibleInViewport\(node,scope\)\)\{\s*try\{node.scrollIntoView/u);
  assert.match(show,/clientGuideSuppressed\(root\)\|\|clientGuideCompetingSurface\(doc\)/u);
});
test('HX03 invitation honours existing service access without persisting an opt-out',()=>{
  for(const status of ['none','ended'])assert.equal(hasTrainingService({trainingServiceStatus:status}),false);
  for(const status of ['active','paused'])assert.equal(hasTrainingService({trainingServiceStatus:status}),true);
  const render=invitation.match(/function render\(\)\{[\s\S]*?\n  \}/u)?.[0]||'';
  const boundary=render.indexOf('if(recordForOwner&&!hasTrainingService(recordForOwner)){close();return;}');
  const write=render.indexOf('write(ctx.key,');
  assert.ok(boundary>=0&&write>boundary,'no service-dependent opt-out before canonical boundary');
  assert.match(render,/snapshot\.collections\.clients\.find\(item=>clean\(item\?\.id\)===owner\)/u);
  assert.match(invitation,/\[data-m26-client-context-guide\],\[data-guidance-popover\]/u);
});

test('HX03 eligibility picks a visible tip without moving the viewport, and manual help can reach an offscreen target',()=>{
  const code=contextual.match(/function eligibleTip\(ctx,current,\{force=false\}=\{\}\)\{[\s\S]*?\n  \}/u)?.[0];
  const offscreen={id:'offscreen'},visible={id:'visible'};
  const a={id:'a'},b={id:'b'};
  const scope={};
  const evaluate=vm.runInNewContext(`(${code})`,{
    root,scope,stateWithLegacy:()=>({}),clientContextualGuideTipsForArea:()=>[a,b],
    target:(_root,tip)=>tip.id==='a'?offscreen:visible,
    isVisibleInViewport:node=>node===visible,
    tipAvailableInState:()=>true,
  });
  assert.equal(evaluate({},'hoy').id,'b');
  assert.equal(evaluate({},'hoy',{force:true}).id,'a');
});

test('HX03 display rechecks visibility and competing surfaces before touching the UI',()=>{
  const code=contextual.match(/function show\(ctx,tip,\{force=false\}=\{\}\)\{[\s\S]*?\n  \}/u)?.[0];
  let renders=0;
  for(const [visible,competing] of [[false,false],[true,true]]){
    const evaluate=vm.runInNewContext(`(${code})`,{
      root,doc:{},scope:{},target:()=>({}),clientGuideSuppressed:()=>false,
      clientGuideCompetingSurface:()=>competing,isVisibleInViewport:()=>visible,
      stateWithLegacy:()=>{renders++;throw Error('must not touch state or UI');},
    });
    assert.equal(evaluate({},{}),false);
  }
  assert.equal(renders,0);
});
