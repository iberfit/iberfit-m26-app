function routeTransitionQa(stage,detail={}){
  try{
    const events=globalThis.__IBERFIT_ADMIN_ROUTE_DIAG__?.events;
    if(!Array.isArray(events))return;
    events.push(Object.freeze({type:'route-transition',stage:String(stage||''),...detail}));
  }catch{}
}

export function routeViewTransitionsEnabled({documentLike=globalThis.document,windowLike=documentLike?.defaultView||globalThis.window}={}){
  if(typeof documentLike?.startViewTransition!=='function'||documentLike.visibilityState==='hidden')return false;
  try{
    const reducedMotion=windowLike?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches===true;
    const coarsePointer=windowLike?.matchMedia?.('(pointer: coarse)')?.matches===true;
    const touchPoints=Number(windowLike?.navigator?.maxTouchPoints||0);
    // Route changes are functional; View Transitions are decorative. On touch/coarse
    // devices navigate synchronously so Safari/iOS can never defer the route update.
    return !reducedMotion&&!coarsePointer&&touchPoints<=0;
  }catch{
    return false;
  }
}

function boundViewTransition(transition,{windowLike=globalThis.window,maxDurationMs=450,ensureUpdate=()=>{}}={}){
  if(!transition)return null;
  const timeoutMs=Math.max(120,Math.min(Number(maxDurationMs)||450,1_500));
  const setTimer=windowLike?.setTimeout?.bind?.(windowLike)||globalThis.setTimeout?.bind?.(globalThis);
  const clearTimer=windowLike?.clearTimeout?.bind?.(windowLike)||globalThis.clearTimeout?.bind?.(globalThis);
  let timer=null;
  const clear=()=>{
    if(timer!==null&&typeof clearTimer==='function')clearTimer(timer);
    timer=null;
  };
  const recover=()=>{
    clear();
    // Skip the decoration before the fallback commit. Native callbacks can
    // still arrive later; the caller's once-only wrapper fences them.
    try{transition.skipTransition?.();}catch{}
    ensureUpdate();
  };
  if(typeof setTimer==='function')timer=setTimer(recover,timeoutMs);
  else recover();
  // All three native promises can reject when the animation is superseded.
  // A settled transition without a callback must not swallow navigation.
  if(transition.ready&&typeof transition.ready.then==='function')
    Promise.resolve(transition.ready).catch(()=>{});
  if(transition.updateCallbackDone&&typeof transition.updateCallbackDone.then==='function')
    Promise.resolve(transition.updateCallbackDone).catch(()=>{});
  if(transition.finished&&typeof transition.finished.then==='function')
    Promise.resolve(transition.finished).then(()=>{clear();ensureUpdate();},()=>{clear();ensureUpdate();});
  return transition;
}

export function runRouteViewTransition(update,{documentLike=globalThis.document,windowLike=documentLike?.defaultView||globalThis.window,maxDurationMs=450,forceSync=false}={}){
  if(typeof update!=='function')throw new TypeError('M26_ROUTE_VIEW_TRANSITION_UPDATE_REQUIRED');
  // Coach operation takes priority over optional animation: never defer a
  // real route commit behind an unsettled native ViewTransition callback.
  const enabled=forceSync!==true&&routeViewTransitionsEnabled({documentLike,windowLike});
  // Optional diagnostics must not access a failing media-query API.
  let touchPoints=0,coarsePointer=false;
  try{
    touchPoints=Number(windowLike?.navigator?.maxTouchPoints||0);
    coarsePointer=windowLike?.matchMedia?.('(pointer: coarse)')?.matches===true;
  }catch{}
  routeTransitionQa('entry',{enabled,touchPoints,coarsePointer});
  if(!enabled){
    routeTransitionQa('sync-before');
    update();
    routeTransitionQa('sync-after');
    return null;
  }

  let invoked=false;
  let result;
  const wrappedUpdate=()=>{
    if(invoked)return result;
    invoked=true;
    routeTransitionQa('async-before');
    result=update();
    routeTransitionQa('async-after');
    return result;
  };
  const ensureUpdate=()=>{
    if(!invoked)wrappedUpdate();
  };

  let transition;
  try{
    transition=documentLike.startViewTransition(wrappedUpdate)||null;
  }catch{
    routeTransitionQa('transition-error',{invoked});
    ensureUpdate();
    return null;
  }
  if(!transition){ensureUpdate();return null;}
  return boundViewTransition(transition,{windowLike,maxDurationMs,ensureUpdate});
}

export const __routeViewTransitionInternals=Object.freeze({boundViewTransition});
