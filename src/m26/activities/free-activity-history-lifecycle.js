import {createFreeActivityAutoSync} from './free-activity-auto-sync.js';

// Host adapter for an explicitly supplied, certified authorization/transport.
// Never obtains consent, infers authorization from Health Connect or polls.
// The owner remains immutable; a new account must create a new adapter.
// Only a successful partial sweep can request another bounded foreground batch.
const CONTINUATION_DELAY_MS=1000;
const MAX_CONTINUATIONS=8;
export function createFreeActivityHistoryLifecycle({identity,getIdentity,getAuthorization,subscribeAuthorization,isUnlocked,isSurfaceVisible,createSync,onStatus=()=>{},scope=globalThis,clock=Date.now,nativeHistoryEnabled=false}={}){
  if(![getIdentity,getAuthorization,subscribeAuthorization,isUnlocked,isSurfaceVisible,createSync,onStatus,clock].every(f=>typeof f==='function')||!scope?.document?.addEventListener||!scope?.addEventListener)throw Error('M26_FREE_LIFECYCLE_CONFIG');
  let disposed=false,pageActive=true,unsubscribe=null,continuation=null,continued=0;
  const safe=(fn,fallback)=>()=>{try{return fn();}catch{return fallback;}};
  const foreground=safe(()=>pageActive&&scope.document.visibilityState==='visible'&&isSurfaceVisible(),false);
  function cancelContinuation(){
    const prior=continuation;continuation=null;
    if(prior!==null)scope.clearTimeout(prior.handle);
  }
  function scheduleContinuation(status){
    if(status.state!=='pending'||status.more!==true||continued>=MAX_CONTINUATIONS||continuation!==null||!foreground()||scope.navigator?.onLine!==true||typeof scope.setTimeout!=='function'||typeof scope.clearTimeout!=='function')return;
    const ticket={handle:null};continuation=ticket;
    try{ticket.handle=scope.setTimeout(()=>{
      if(disposed||continuation!==ticket)return;
      continuation=null;continued++;
      void dispatch('retry',true);
    },CONTINUATION_DELAY_MS);}catch{continuation=null;}
  }
  const auto=createFreeActivityAutoSync({identity,getIdentity:safe(getIdentity,null),getAuthorization:safe(getAuthorization,null),isUnlocked:safe(isUnlocked,false),isForeground:foreground,isOnline:()=>scope.navigator?.onLine===true,createSync,nativeHistoryEnabled,onStatus:s=>{if(!disposed){if(s.state==='pending')scheduleContinuation(s);else cancelContinuation();onStatus(s);}},clock});
  const dispatch=(event,automatic=false)=>{if(disposed)return Promise.resolve(auto.getStatus());try{if(!automatic){cancelContinuation();continued=0;}return auto.trigger(event).catch(()=>auto.getStatus());}catch{return Promise.resolve(auto.getStatus());}};
  const online=()=>void dispatch('online');
  const offline=()=>void dispatch('offline');
  const visibility=()=>void dispatch(foreground()?'foreground':'background');
  const hide=()=>{pageActive=false;void dispatch('background');};
  const show=()=>{pageActive=true;visibility();};
  function destroy(){if(disposed)return;disposed=true;cancelContinuation();scope.removeEventListener('online',online);scope.removeEventListener('offline',offline);scope.removeEventListener('pagehide',hide);scope.removeEventListener('pageshow',show);scope.document.removeEventListener('visibilitychange',visibility);try{if(typeof unsubscribe==='function')unsubscribe();}finally{auto.destroy();}}
  try{
    scope.addEventListener('online',online);scope.addEventListener('offline',offline);scope.addEventListener('pagehide',hide);scope.addEventListener('pageshow',show);scope.document.addEventListener('visibilitychange',visibility);
    // Source emits only after updating its authoritative consent snapshot.
    unsubscribe=subscribeAuthorization(()=>void dispatch('authorized'));
    if(typeof unsubscribe!=='function')throw Error('M26_FREE_LIFECYCLE_SUBSCRIPTION');
  }catch(error){destroy();throw error;}
  return Object.freeze({unlocked:()=>dispatch('unlocked'),archived:()=>dispatch('archived'),surfaceChanged:()=>dispatch(foreground()?'foreground':'background'),retry:()=>dispatch('retry'),getStatus:auto.getStatus,destroy});
}
