import {FREE_ACTIVITY_SYNC_PURPOSE,FREE_ACTIVITY_SYNC_LIMIT} from './free-activity-history-sync.js';

// Local candidate. No listeners, network, persistent cursor, permission prompts
// or timers are installed here. A future certified host owns lifecycle events.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const EVENTS=new Set(['opened','online','archived','foreground','authorized','unlocked','retry','background','offline','locked','revoked','account-changed']);
const STOP=new Set(['background','offline','locked','revoked','account-changed']);
const validOwner=x=>x?.role==='client'&&UUID.test(x.ownerId||'')&&UUID.test(x.clientId||'');
const same=(a,b)=>validOwner(b)&&a.ownerId===b.ownerId&&a.clientId===b.clientId;
const validCursor=c=>c===null||(c&&Object.keys(c).length===2&&Number.isSafeInteger(c.endedAt)&&c.endedAt>=0&&c.endedAt<=8640000000000000&&UUID.test(c.activityId||''));
const advances=(a,b)=>!a||b.endedAt<a.endedAt||(b.endedAt===a.endedAt&&b.activityId>a.activityId);
const nativeCursor=c=>typeof c==='string'&&/^athletic-catalog-v1-[0-9a-f]{64}-[0-9a-f]{64}$/u.test(c);
const errorCode=e=>['CONFLICT','RECEIPT','CONSENT_CHANGED','OWNER_CHANGED','TIMEOUT','NATIVE_AUTHORITY_CHANGED','NATIVE_PAGE'].find(k=>e?.message===`M26_FREE_HISTORY_SYNC_${k}`)||'UNCONFIRMED';

/** Event-driven, bounded, single-flight reconciliation. A successful receipt
 * counts only under the original live owner and consent revision. A lost ack
 * or invalid receipt restarts inspection from the head. No archive mutations.
 * When a sweep exceeds its page budget, resume the in-memory cursor on the
 * next eligible event; an archive event during a sweep requests a fresh head
 * pass so a newly inserted activity cannot be missed. Never persist this cursor.
 */
export function createFreeActivityAutoSync({identity,getIdentity,getAuthorization,isOnline,isUnlocked,isForeground,createSync,onStatus=()=>{},clock=Date.now,maxPages=3,passiveIntervalMs=30000,nativeHistoryEnabled=false}={}){
  if(typeof nativeHistoryEnabled!=='boolean'||!validOwner(identity)||![getIdentity,getAuthorization,isOnline,isUnlocked,isForeground,createSync,onStatus,clock].every(f=>typeof f==='function')||!Number.isInteger(maxPages)||maxPages<1||maxPages>5||!Number.isInteger(passiveIntervalMs)||passiveIntervalMs<1000||passiveIntervalMs>300000)throw Error('M26_FREE_AUTO_CONFIG');
  const owner=Object.freeze({...identity});
  let retired=false,generation=0,flight=null,engine=null,cursor=null,revision=null,headPending=false,lastPassive=-Infinity;
  // Independent cursors: web dates and native opaque catalog keys are not interchangeable.
  let nativeAfter=null,nativeDone=false,webDone=false,preferNative=false,nativeRetained=0;
  const resetSweep=()=>{cursor=null;nativeAfter=null;nativeDone=false;webDone=false;preferNative=false;nativeRetained=0;};
  const unfinished=()=>nativeHistoryEnabled?(webDone||nativeDone||cursor!==null||nativeAfter!==null):Boolean(cursor);
  const nativeFields=()=>nativeHistoryEnabled?{nativeRetained}:{};
  let status=Object.freeze({state:'idle',confirmed:0,uploaded:0,more:false});
  function emit(state,fields={}){status=Object.freeze({state,confirmed:0,uploaded:0,more:false,...fields});try{onStatus(status);}catch{}return status;}
  function scope(){
    try{
    if(retired||!same(owner,getIdentity()))return {reason:'owner'};
    const g=getAuthorization();
    if(g?.purpose!==FREE_ACTIVITY_SYNC_PURPOSE||g.allowed!==true||g.ownerId!==owner.ownerId||g.clientId!==owner.clientId||!Number.isSafeInteger(g.revision)||g.revision<1||g.revision>2147483647)return {reason:'consent'};
    if(!isUnlocked())return {reason:'locked'};
    if(!isOnline())return {reason:'offline'};
    if(!isForeground())return {reason:'background'};
    return {revision:g.revision};
    }catch{return {reason:'authority-unavailable'};}
  }
  function cancel(reason){generation++;const prior=engine;engine=null;resetSweep();revision=null;headPending=false;lastPassive=-Infinity;flight=null;try{prior?.destroy();}catch{}return emit('paused',{reason});}
  function current(epoch,rev){const s=scope();return epoch===generation&&!s.reason&&s.revision===rev;}
  function resultValid(r,prior){return r&&Number.isInteger(r.confirmed)&&r.confirmed>=0&&r.confirmed<=FREE_ACTIVITY_SYNC_LIMIT&&Number.isInteger(r.uploaded)&&r.uploaded>=0&&r.uploaded<=r.confirmed&&validCursor(r.nextCursor)&&(r.nextCursor===null||(r.confirmed===FREE_ACTIVITY_SYNC_LIMIT&&advances(prior,r.nextCursor)));}
  function nativeResultValid(r,prior){
    if(!r||!Number.isInteger(r.confirmed)||r.confirmed<0||!Number.isInteger(r.uploaded)||r.uploaded<0||r.uploaded>r.confirmed||!Array.isArray(r.retained)||r.confirmed+r.retained.length>FREE_ACTIVITY_SYNC_LIMIT)return false;
    const ids=new Set();for(const item of r.retained){if(typeof item?.activityId!=='string'||!UUID.test(item.activityId)||ids.has(item.activityId)||!['pending-record','missing-end','unknown-pulse-source'].includes(item.reason))return false;ids.add(item.activityId);}
    return r.next===null||(nativeCursor(r.next)&&(!prior||r.next>prior)&&r.confirmed+r.retained.length===FREE_ACTIVITY_SYNC_LIMIT);
  }
  function trigger(event){
    if(!EVENTS.has(event))throw Error('M26_FREE_AUTO_EVENT');
    if(retired)return Promise.resolve(status);
    if(STOP.has(event))return Promise.resolve(cancel(event));
    const s=scope();if(s.reason)return Promise.resolve(cancel(s.reason));
    if(revision!==null&&revision!==s.revision){cancel('consent-changed');if(retired)return Promise.resolve(status);const fresh=scope();if(fresh.reason)return Promise.resolve(cancel(fresh.reason));if(fresh.revision!==s.revision)return Promise.resolve(cancel('scope-changed'));}
    if(flight){if(event==='archived')headPending=true;return flight;}
    const passive=['opened','foreground'].includes(event);
    const now=clock();if(!Number.isFinite(now))throw Error('M26_FREE_AUTO_CLOCK');
    if(passive&&now>=lastPassive&&now-lastPassive<passiveIntervalMs&&!unfinished()&&!headPending&&['confirmed','retained'].includes(status.state))return Promise.resolve(status);
    lastPassive=now;revision=s.revision;
    // If the previous sweep is unfinished, finish it before rescanning head.
    if(unfinished()&&event==='archived')headPending=true;
    const epoch=++generation;
    const run=Promise.resolve().then(async()=>{
      let confirmed=0,uploaded=0;
      try{
        if(!current(epoch,s.revision))return epoch===generation?cancel('scope-changed'):status;
        const instance=createSync();if(!instance||typeof instance.syncPage!=='function'||typeof instance.destroy!=='function'||nativeHistoryEnabled&&typeof instance.syncNativePage!=='function'){try{instance?.destroy?.();}catch{}throw Error('M26_FREE_AUTO_CONFIG');}
        if(!current(epoch,s.revision)){instance.destroy();return epoch===generation?cancel('scope-changed'):status;}
        engine=instance;
        emit('syncing');
        for(let i=0;i<maxPages;i++){
          if(!current(epoch,s.revision))return epoch===generation?cancel('scope-changed'):status;
          if(nativeHistoryEnabled){
            // Alternate sources within the same shared page budget. A large
            // web archive cannot starve native history, even at maxPages=1.
            const useNative=!nativeDone&&(webDone||preferNative);
            if(useNative){
              const prior=nativeAfter,receipt=await engine.syncNativePage({after:prior,limit:FREE_ACTIVITY_SYNC_LIMIT});
              if(!current(epoch,s.revision))return epoch===generation?cancel('scope-changed'):status;
              if(!nativeResultValid(receipt,prior))throw Error('M26_FREE_HISTORY_SYNC_RECEIPT');
              confirmed+=receipt.confirmed;uploaded+=receipt.uploaded;nativeRetained+=receipt.retained.length;
              nativeAfter=receipt.next;nativeDone=nativeAfter===null;preferNative=false;
            }else{
              const prior=cursor,receipt=await engine.syncPage({cursor:prior,limit:FREE_ACTIVITY_SYNC_LIMIT});
              if(!current(epoch,s.revision))return epoch===generation?cancel('scope-changed'):status;
              if(!resultValid(receipt,prior))throw Error('M26_FREE_HISTORY_SYNC_RECEIPT');
              confirmed+=receipt.confirmed;uploaded+=receipt.uploaded;cursor=receipt.nextCursor===null?null:Object.freeze({...receipt.nextCursor});
              webDone=cursor===null;preferNative=true;
            }
            if(webDone&&nativeDone){if(!headPending)break;resetSweep();headPending=false;}
            continue;
          }
          const prior=cursor;if(!prior)headPending=false;const receipt=await engine.syncPage({cursor:prior,limit:FREE_ACTIVITY_SYNC_LIMIT});
          if(!current(epoch,s.revision))return epoch===generation?cancel('scope-changed'):status;
          if(!resultValid(receipt,prior))throw Error('M26_FREE_HISTORY_SYNC_RECEIPT');
          confirmed+=receipt.confirmed;uploaded+=receipt.uploaded;cursor=receipt.nextCursor===null?null:Object.freeze({...receipt.nextCursor});
          if(!cursor&&!headPending)break;
        }
        const more=nativeHistoryEnabled?!(webDone&&nativeDone)||headPending:Boolean(cursor||headPending);
        const fields=nativeFields();
        if(nativeHistoryEnabled&&!more)resetSweep();
        // A pending head-only pass will start at null on the next event.
        // Release the completed flight before notifying observers. An archive
        // event raised by a terminal observer must get its own sweep.
        const priorEngine=engine;engine=null;flight=null;try{priorEngine?.destroy();}catch{}
        if(!current(epoch,s.revision))return epoch===generation?cancel('scope-changed'):status;
        return emit(more?'pending':fields.nativeRetained?'retained':'confirmed',{confirmed,uploaded,more,...fields});
      }catch(error){
        if(epoch!==generation)return status;
        if(!current(epoch,s.revision))return cancel('scope-changed');
        const fields=nativeFields();resetSweep();headPending=false;lastPassive=-Infinity;
        const priorEngine=engine;engine=null;flight=null;try{priorEngine?.destroy();}catch{}
        if(!current(epoch,s.revision))return epoch===generation?cancel('scope-changed'):status;
        return emit('unconfirmed',{reason:errorCode(error),confirmed,uploaded,more:true,...fields});
      }finally{
        if(epoch===generation){const prior=engine;engine=null;flight=null;try{prior?.destroy();}catch{}}
      }
    });
    flight=run;return run;
  }
  return Object.freeze({trigger,getStatus:()=>status,destroy(){if(!retired){retired=true;cancel('retired');}}});
}
