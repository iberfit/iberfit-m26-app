import {IBERFIT_DESIGN_TOKENS} from '../design/tokens.generated.js';
import {sensoryMotionFrames} from './sensory-physics.js';
export const M26_MOTION_SCHEMA_VERSION='iberfit.motion.v1';

export const M26_MOTION_PRESETS=Object.freeze({
  feedback:Object.freeze({
    duration:180,
    easing:'cubic-bezier(0.16, 1, 0.3, 1)',
    keyframes:Object.freeze([
      Object.freeze({opacity:.72,transform:'scale(.985)'}),
      Object.freeze({opacity:1,transform:'scale(1)'}),
    ]),
  }),
  set:Object.freeze({
    duration:220,
    easing:'cubic-bezier(0.16, 1, 0.3, 1)',
    keyframes:Object.freeze([
      Object.freeze({transform:'scale(.985)',opacity:.78}),
      Object.freeze({transform:'scale(1.015)',opacity:1}),
      Object.freeze({transform:'scale(1)',opacity:1}),
    ]),
  }),
  reorder:Object.freeze({
    duration:180,
    easing:'cubic-bezier(0.16, 1, 0.3, 1)',
    keyframes:Object.freeze([
      Object.freeze({transform:'translateY(6px)',opacity:.78}),
      Object.freeze({transform:'translateY(0)',opacity:1}),
    ]),
  }),
  filter:Object.freeze({
    duration:140,
    easing:'ease',
    keyframes:Object.freeze([
      Object.freeze({opacity:.96}),
      Object.freeze({opacity:1}),
    ]),
  }),
  status:Object.freeze({
    duration:200,
    easing:'cubic-bezier(0.16, 1, 0.3, 1)',
    keyframes:Object.freeze([
      Object.freeze({opacity:1,transform:'translateY(2px)'}),
      Object.freeze({opacity:1,transform:'translateY(0)'}),
    ]),
  }),
  entrance:Object.freeze({
    duration:180,
    easing:'cubic-bezier(0.16, 1, 0.3, 1)',
    keyframes:Object.freeze([
      Object.freeze({opacity:0}),
      Object.freeze({opacity:1}),
    ]),
  }),
});

// Explicitly local view controls only. Never reuse this as a receipt for a
// remote write, completion, permission grant, or preference persistence.
export const M26_LOCAL_SELECTION_SELECTOR=[
  '[data-week-day-select][aria-pressed]',
  '[data-anatomy-select-region][aria-pressed]',
  '[data-anatomy-view][aria-pressed]',
  '[data-free-bucket][aria-pressed]',
  '[data-activity-page-day][aria-pressed]',
  '[data-m28-week-select][aria-pressed]',
].join(',');

const SESSION_ACTION_INTENTS=Object.freeze({
  'save-draft':'feedback',
  'save-template':'feedback',
  'load-template':'feedback',
  'publish':'feedback',
  'complete-set':'set',
  'finish':'set',
  'next':'reorder',
  'previous':'reorder',
  'move-up':'reorder',
  'move-down':'reorder',
  'add-exercise':'reorder',
  'duplicate-block':'reorder',
  'remove-block':'reorder',
  'add-group':'reorder',
  'close-group':'reorder',
});

function text(value,max=160){
  return String(value??'').trim().slice(0,max);
}

export function prefersReducedMotion(scope=globalThis){
  try{
    return Boolean(scope?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  }catch{
    return false;
  }
}

export function motionIntentForSessionAction(action){
  return SESSION_ACTION_INTENTS[text(action,80)]||null;
}

// Motion is optional and must never throw into an operational handler.
const activeNodeAnimations=new WeakMap();
export function cancelM26NodeAnimation(node){
  const animation=node&&activeNodeAnimations.get(node);
  if(!animation)return false;
  activeNodeAnimations.delete(node);
  try{animation.cancel?.();}catch{}
  return true;
}
export function animateM26Node(node,presetName='feedback',{
  reduced=prefersReducedMotion(),
}={}){
  const preset=Object.hasOwn(M26_MOTION_PRESETS,presetName)?M26_MOTION_PRESETS[presetName]:M26_MOTION_PRESETS.feedback;
  if(!node){
    return Object.freeze({animated:false,reason:'target_missing',preset:presetName});
  }
  const mode=node.closest?.('[data-m26-motion]')?.dataset?.m26Motion;
  if(reduced||mode==='quiet'){
    cancelM26NodeAnimation(node);
    try{node.dataset.motionState='reduced';}catch{}
    return Object.freeze({animated:false,reason:'reduced_motion',preset:presetName});
  }
  if(node.isConnected===false||node.hidden||node.closest?.('[hidden],[aria-hidden="true"],[inert]')){
    cancelM26NodeAnimation(node);
    return Object.freeze({animated:false,reason:'target_hidden',preset:presetName});
  }
  if(typeof node.animate!=='function'){
    return Object.freeze({animated:false,reason:'waapi_unavailable',preset:presetName});
  }
  cancelM26NodeAnimation(node);
  try{
    // Expressive mode opts into a physically sampled, compositor-friendly
    // spring. Operational mode remains short; existing preset contracts remain.
    const physical=mode==='expressive'?sensoryMotionFrames(presetName):null;
    const animation=node.animate(
      (physical||preset.keyframes).map((frame)=>({...frame})),
      {duration:mode==='operational'?Math.min(preset.duration,IBERFIT_DESIGN_TOKENS.motion.duration.operationalMs):preset.duration,easing:physical?'linear':preset.easing,fill:'none'},
    );
    if(!animation)return Object.freeze({animated:false,reason:'waapi_unavailable',preset:presetName});
    activeNodeAnimations.set(node,animation);
    const clear=()=>{if(activeNodeAnimations.get(node)===animation)activeNodeAnimations.delete(node);};
    // Cancelling WAAPI rejects finished; that is not a product failure.
    Promise.resolve(animation.finished).then(clear,clear);
    return Object.freeze({animated:true,reason:'waapi',preset:presetName,animation});
  }catch{
    return Object.freeze({animated:false,reason:'waapi_failed',preset:presetName});
  }
}

function candidate(root,selector){
  try{return root?.querySelector?.(selector)||null;}catch{return null;}
}

function blockCandidate(root,blockId){
  const id=text(blockId,160);
  if(!id)return null;
  for(const node of root?.querySelectorAll?.('[data-block-id]')||[]){
    if(String(node.getAttribute?.('data-block-id')||'')===id)return node;
  }
  return null;
}

function actionTarget(root,action,button){
  const blockId=button?.getAttribute?.('data-block-id')||null;
  if(blockId){
    const block=blockCandidate(root,blockId);
    if(block)return block;
  }
  if(['save-draft','save-template','load-template','publish'].includes(action)){
    return candidate(root,'.m26-action-state')||button||candidate(root,'.m26-session-builder');
  }
  if(action==='complete-set'||action==='finish'){
    return candidate(root,'[data-session-action="complete-set"]')||
      candidate(root,'.m26-session-timers')||
      candidate(root,'.m26-session-builder');
  }
  return candidate(root,'.m26-session-builder')||button;
}

function queueAfterEvent(scope,callback){
  const schedule=typeof scope?.requestAnimationFrame==='function'
    ?scope.requestAnimationFrame.bind(scope)
    :(fn)=>setTimeout(fn,0);
  queueMicrotask(()=>schedule(callback));
}

function isFilterControl(target){
  return Boolean(
    target?.closest?.(
      '[data-client-search],[data-client-filter],[data-client-sort],[data-session-search]'
    )
  );
}

export const M26_MOTION_STATE_SELECTOR=[
  '.m26-sync-banner',
  '.m26-action-state.is-success',
  '.m26-action-state.is-error',
  '.m26-empty-copy',
  '.m26-skeleton',
  '[data-empty-state]',
  '[data-loading-state]',
].join(',');

function motionStateKind(node){
  if(node?.matches?.('.m26-action-state.is-error'))return {kind:'error',preset:'status'};
  if(node?.matches?.('.m26-action-state.is-success'))return {kind:'success',preset:'status'};
  if(node?.matches?.('.m26-sync-banner'))return {kind:'sync',preset:'status'};
  if(node?.matches?.('.m26-skeleton,[data-loading-state]'))return {kind:'loading',preset:'entrance'};
  if(node?.matches?.('.m26-empty-copy,[data-empty-state]'))return {kind:'empty',preset:'entrance'};
  return null;
}

export function describeM26MotionState(node){
  const descriptor=motionStateKind(node);
  if(!descriptor)return null;
  const copy=String(node?.textContent??'').replace(/\s+/gu,' ').trim().slice(0,240);
  const status=text(node?.getAttribute?.('data-status'),40);
  const busy=text(node?.getAttribute?.('aria-busy'),12);
  const hidden=Boolean(node?.hidden||node?.getAttribute?.('aria-hidden')==='true'||
    node?.closest?.('[hidden],[aria-hidden="true"],[inert]'));
  return Object.freeze({
    ...descriptor,
    visible:!hidden,
    signature:[
      descriptor.kind,
      status,
      busy,
      copy,
      hidden?'hidden':'visible',
    ].join('|'),
  });
}

export function shouldAnimateM26StateTransition(previousSignature,nextState){
  return Boolean(
    nextState?.visible&&
    nextState.signature&&
    nextState.signature!==previousSignature
  );
}

function visitMotionStateNodes(node,visit){
  if(!node||typeof visit!=='function')return;
  if(describeM26MotionState(node))visit(node);
  for(const child of node.querySelectorAll?.(M26_MOTION_STATE_SELECTOR)||[])visit(child);
}

export function createM26MotionController({
  root,
  scope=globalThis,
}={}){
  if(!root?.addEventListener)throw new Error('M26_MOTION_ROOT_REQUIRED');

  let mounted=false;
  let reduced=prefersReducedMotion(scope);
  let observer=null;
  let mediaQuery=null;
  const stateSignatures=new WeakMap();
  const running=new Map();
  const pending=new Map();
  let epoch=0,frameQueued=false;
  const documentLike=scope?.document;
  const isHidden=()=>documentLike?.visibilityState==='hidden';
  function invalidatePending(){
    epoch++;
    frameQueued=false;
    pending.clear();
  }
  function cancelRunning(){
    for(const node of running.keys())cancelM26NodeAnimation(node);
    running.clear();
  }
  function enqueue(key,callback){
    if(!mounted||reduced||isHidden())return;
    pending.set(key,callback);
    if(frameQueued)return;
    frameQueued=true;
    const generation=epoch;
    queueAfterEvent(scope,()=>{
      if(generation!==epoch||!mounted)return;
      frameQueued=false;
      const work=[...pending.values()];
      pending.clear();
      if(!reduced&&!isHidden())for(const task of work)task();
    });
  }

  function markRoot(){
    try{
      root.dataset.motionEngine='waapi';
      root.dataset.reducedMotion=reduced?'true':'false';
    }catch{}
  }

  function animate(node,preset){
    if(!mounted||reduced||isHidden()||!node||node.isConnected===false||root.contains?.(node)===false)return;
    const result=animateM26Node(node,preset,{reduced});
    if(!result.animated)return;
    const animation=result.animation;
    running.set(node,animation);
    const clear=()=>{if(running.get(node)===animation)running.delete(node);};
    Promise.resolve(animation.finished).then(clear,clear);
  }

  function primeMotionStates(){
    visitMotionStateNodes(root,(node)=>{
      const state=describeM26MotionState(node);
      if(state)stateSignatures.set(node,state.signature);
    });
  }

  function animateStatusNode(target){
    if(!target||target.isConnected===false||root.contains?.(target)===false)return;
    const nextState=describeM26MotionState(target);
    if(!nextState){
      stateSignatures.delete(target);
      return;
    }
    const previousSignature=stateSignatures.get(target)||null;
    stateSignatures.set(target,nextState.signature);
    if(shouldAnimateM26StateTransition(previousSignature,nextState)){
      animate(target,nextState.preset);
    }
  }

  function onMutations(records){
    if(!mounted||isHidden())return;
    const targets=new Set(),subtrees=new Set();
    let visibilityChanged=false,removed=false;
    for(const record of records){
      const target=record.target?.nodeType===1?record.target:record.target?.parentElement;
      if(target){
        // Inspect changed state nodes and their closest status ancestor,
        // not the entire workspace for every class mutation.
        targets.add(target);
        const ancestor=target.closest?.(M26_MOTION_STATE_SELECTOR);
        if(ancestor)targets.add(ancestor);
      }
      if(record.type==='attributes'&&['hidden','aria-hidden','inert'].includes(record.attributeName))visibilityChanged=true;
      for(const added of record.addedNodes||[])if(added?.nodeType===1)subtrees.add(added);
      if(record.removedNodes?.length)removed=true;
    }
    if(removed||visibilityChanged){
      for(const node of running.keys()){
        if(node.isConnected===false||root.contains?.(node)===false||node.hidden||node.closest?.('[hidden],[aria-hidden="true"],[inert]')){
          cancelM26NodeAnimation(node);
          running.delete(node);
        }
      }
    }
    for(const subtree of subtrees){
      if(subtree.isConnected===false||root.contains?.(subtree)===false)continue;
      let nested=false;
      for(let parent=subtree.parentElement;parent;parent=parent.parentElement){
        if(subtrees.has(parent)){nested=true;break;}
        if(parent===root)break;
      }
      if(!nested)visitMotionStateNodes(subtree,target=>targets.add(target));
    }
    for(const target of targets)animateStatusNode(target);
  }

  function onClick(event){
    const local=event.target?.closest?.(M26_LOCAL_SELECTION_SELECTOR);
    if(local?.matches?.(M26_LOCAL_SELECTION_SELECTOR)&&local.getAttribute('aria-pressed')==='false'&&!local.disabled&&local.getAttribute('aria-disabled')!=='true'){
      // The synchronous handler first changes genuine UI selection. A queued
      // frame verifies that state and connectivity before acknowledging it.
      enqueue(local,()=>{
        if(local.getAttribute('aria-pressed')==='true')animate(local,'feedback');
      });
    }
    const button=event.target?.closest?.('[data-session-action]');
    if(!button)return;
    const action=text(button.getAttribute?.('data-session-action'),80);
    const intent=motionIntentForSessionAction(action);
    if(!intent||button.disabled||button.getAttribute?.('aria-disabled')==='true'||button.getAttribute?.('aria-busy')==='true')return;
    // Writes and set completion are acknowledged by their actual state
    // transitions, not by a speculative pulse immediately after a tap.
    if(intent==='feedback'||intent==='set')return;
    enqueue('session-action',()=>animate(actionTarget(root,action,button),intent));
  }

  function onFilter(event){
    if(!isFilterControl(event.target))return;
    enqueue('filter',()=>animate(
      candidate(root,'[data-client-grid]')||candidate(root,'.m26-session-builder'),'filter',
    ));
  }

  function onExternalFeedback(event){
    const preset=text(event?.detail?.preset,40)||'feedback';
    const selector=text(event?.detail?.selector,160);
    const node=selector?candidate(root,selector):candidate(root,'.m26-action-state');
    if(node)enqueue(node,()=>animate(node,preset));
  }

  function onPreferenceChange(event){
    reduced=Boolean(event?.matches);
    if(reduced){invalidatePending();cancelRunning();}
    else primeMotionStates();
    markRoot();
  }

  function onVisibilityChange(){
    invalidatePending();
    cancelRunning();
    // Foreground hydration reflects current evidence rather than replaying
    // effects that arrived while the app was out of view.
    if(!isHidden())primeMotionStates();
  }

  return Object.freeze({
    mount(){
      if(mounted)return;
      reduced=prefersReducedMotion(scope);
      epoch++;
      mounted=true;
      markRoot();
      primeMotionStates();
      root.addEventListener('click',onClick,true);
      root.addEventListener('input',onFilter,true);
      root.addEventListener('change',onFilter,true);
      root.addEventListener('m26:motion-feedback',onExternalFeedback);
      documentLike?.addEventListener?.('visibilitychange',onVisibilityChange);
      if(typeof scope?.MutationObserver==='function'){
        observer=new scope.MutationObserver(onMutations);
        observer.observe(root,{
          childList:true,
          subtree:true,
          characterData:true,
          attributes:true,
          attributeFilter:['class','data-status','aria-busy','aria-hidden','hidden','inert'],
        });
      }
      try{
        mediaQuery=scope?.matchMedia?.('(prefers-reduced-motion: reduce)')||null;
        if(typeof mediaQuery?.addEventListener==='function')mediaQuery.addEventListener('change',onPreferenceChange);
        else mediaQuery?.addListener?.(onPreferenceChange);
      }catch{
        mediaQuery=null;
      }
    },
    destroy(){
      if(!mounted)return;
      mounted=false;
      invalidatePending();
      cancelRunning();
      documentLike?.removeEventListener?.('visibilitychange',onVisibilityChange);
      root.removeEventListener('click',onClick,true);
      root.removeEventListener('input',onFilter,true);
      root.removeEventListener('change',onFilter,true);
      root.removeEventListener('m26:motion-feedback',onExternalFeedback);
      observer?.disconnect?.();
      observer=null;
      if(typeof mediaQuery?.removeEventListener==='function')mediaQuery.removeEventListener('change',onPreferenceChange);
      else mediaQuery?.removeListener?.(onPreferenceChange);
      mediaQuery=null;
      try{
        delete root.dataset.motionEngine;
        delete root.dataset.reducedMotion;
      }catch{}
      mounted=false;
    },
    isReduced:()=>reduced,
  });
}