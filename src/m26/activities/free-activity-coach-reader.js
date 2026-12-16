import {FREE_ACTIVITY_COACH_PURPOSE,freeActivityCoachHistoryRequest,verifyFreeActivityCoachHistory} from './free-activity-coach-history.js';

// Demand-only, ephemeral Coach reader. Host supplies current certified consent,
// session lease and selected expediente. Server still authorizes EVERY read.
// No persisted cache, no polling, no inferred authorization from wearable grants.
const empty=Object.freeze([]);
const state=(status,rows=empty,more=false,overview=null)=>Object.freeze({status,rows,more,...(overview?{overview}:{})});
const same=(a,b)=>Boolean(a&&b&&a.coachId===b.coachId&&a.lease===b.lease&&a.clientId===b.clientId&&a.assignmentId===b.assignmentId&&a.consentRevision===b.consentRevision);
export function createFreeActivityCoachReader({getScope,subscribeScope,read,onState=()=>{},timeoutMs=10000,displayTtlMs=300000,includeOverview=false}={}){
  if(![getScope,subscribeScope,read,onState].every(f=>typeof f==='function')||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000||!Number.isInteger(displayTtlMs)||displayTtlMs<1||displayTtlMs>300000)throw Error('M26_FREE_COACH_READER_CONFIG');
  let disposed=false,current=null,epoch=0,controller=null,cancel=null,cursor=null,view=state('idle'),unsubscribe=null,expiry=null;
  function scope(){try{const s=getScope();if(s?.role!=='coach'||s.area!=='expediente'||s.purpose!==FREE_ACTIVITY_COACH_PURPOSE||s.allowed!==true||!s.lease||typeof s.coachId!=='string'||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(s.coachId)))return null;const r=freeActivityCoachHistoryRequest(s);return Object.freeze({coachId:s.coachId,lease:s.lease,clientId:r.clientId,assignmentId:r.assignmentId,consentRevision:r.consentRevision});}catch{return null;}}
  function publish(next){view=next;if(!disposed)onState(next);return next;}
  function clear(status='idle'){epoch++;clearTimeout(expiry);expiry=null;cancel?.();controller?.abort();cancel=null;controller=null;current=null;cursor=null;return publish(state(status));}
  // An authority notification is an explicit invalidation even if a host
  // accidentally reuses its lease. Never retain previously returned rows.
  const invalidate=()=>{if(!disposed)clear(scope()?'idle':'unavailable');};
  async function load(next=false){
    if(disposed)return view;
    const s=scope();if(!s)return clear('unavailable');
    if(controller)return view;
    if(next&&(!same(s,current)||!cursor||view.status!=='ready'))return clear('idle');
    const request=freeActivityCoachHistoryRequest({...s,cursor:next?cursor:null});
    clearTimeout(expiry);expiry=null;const token=++epoch;current=s;cursor=null;const ctrl=new AbortController();controller=ctrl;
    const check=()=>!disposed&&token===epoch&&!ctrl.signal.aborted&&same(s,scope());
    let timer;const deadline=new Promise((_,reject)=>{cancel=()=>{ctrl.abort();reject(Error('CANCELLED'));};timer=setTimeout(()=>{ctrl.abort();reject(Error('TIMEOUT'));},timeoutMs);});
    try{
      publish(state('loading'));
      const raw=await Promise.race([Promise.resolve().then(()=>{if(!check())throw Error('STALE');return read(request,{signal:ctrl.signal,stillCurrent:check});}),deadline]);
      if(!check()){if(!disposed&&token===epoch)clear('unavailable');return view;}
      const page=verifyFreeActivityCoachHistory(raw,{request,coachId:s.coachId,includeOverview});
      if(!check()){if(!disposed&&token===epoch)clear('unavailable');return view;}
      cursor=page.nextCursor;expiry=setTimeout(()=>{if(!disposed&&token===epoch)clear('expired');},displayTtlMs);expiry?.unref?.();publish(state(page.rows.length?'ready':'empty',page.rows,Boolean(cursor),page.overview));return view;
    }catch{if(!disposed&&token===epoch){const authorized=same(s,scope());clear(authorized?'error':'unavailable');}return view;}
    finally{clearTimeout(timer);if(token===epoch){cancel=null;controller=null;}}
  }
  try{unsubscribe=subscribeScope(invalidate);if(typeof unsubscribe!=='function')throw Error('M26_FREE_COACH_READER_SUBSCRIPTION');}catch(e){disposed=true;clear();throw e;}
  return Object.freeze({open:()=>load(),next:()=>load(true),invalidate,close:()=>{if(!disposed)clear();},getState:()=>view,destroy(){if(disposed)return;disposed=true;clear();unsubscribe();}});
}
