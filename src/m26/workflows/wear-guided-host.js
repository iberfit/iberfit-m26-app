import {scopeOf,sameScope,uid} from './guided-journal.js';
import {normalizeGuidedInput} from './wear-guided-stage.js';
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const deny=()=>({status:'UNAVAILABLE'});
// Private authenticated host boundary. peer is supplied by the verified native
// channel, never by JSON. One instance per execution. No remote commit endpoint.
export function createGuidedHost({bridge,journal,authority,elapsedMs}={}){
 if(!['issue','submit','inspect','revoke'].every(k=>typeof bridge?.[k]==='function')||typeof journal?.pending!=='function'||typeof authority!=='function'||typeof elapsedMs!=='function')throw Error('DEPENDENCIES');
 const scope=scopeOf(journal.scope);let offer=null,busy=false,generation=0;
 function revoke(){generation++;offer=null;bridge.revoke();}
 function lease(peer){const a=authority();if(!a||a.peer!==peer||!sameScope(a,scope))throw Error('AUTH');return {binding:uid(a.bindingId),generation};}
 function check(peer,l){const n=lease(peer);if(n.binding!==l.binding||n.generation!==l.generation)throw Error('AUTH');}
 function time(){const n=elapsedMs();if(!Number.isSafeInteger(n)||n<0)throw Error('CLOCK');return n;}
 async function receive(peer,raw){
  if(typeof raw!=='string'||raw.length>4096||new TextEncoder().encode(raw).length>4096||busy)return deny();
  let m,l;try{m=JSON.parse(raw);if(!exact(m,['version','requestId','kind','body'])||m.version!==1) return deny();uid(m.requestId);l=lease(peer);}catch{return deny();}
  busy=true;
  try{
   let value;
   if(m.kind==='OFFER'&&exact(m.body,[])){
    offer=null;const p=await journal.pending();check(peer,l);
    if(p)value={pendingOperationId:p.intent.operationId};
    else {const start=time();const o=await bridge.issue();check(peer,l);if(o&&sameScope(o.scope,scope)&&o.ttlMs===15000&&time()-start>=0&&time()-start<15000){offer={o,start,l,peer};value={offer:o};}else value={offer:null};}
   }else if(m.kind==='SUBMIT'){
    const a=offer;if(!a||a.peer!==peer||a.l.binding!==l.binding||a.l.generation!==l.generation||time()<a.start||time()-a.start>=15000)return deny();
    if(!m.body||m.body.token!==a.o.token||!a.o.actions.includes(m.body.action)||Object.hasOwn(m.body,'intentHash'))return deny();
    normalizeGuidedInput(m.body,a.o.profile);offer=null;check(peer,l);
    value=await bridge.submit(m.body);check(peer,l);
   }else if(m.kind==='INSPECT'&&exact(m.body,['operationId'])){
    uid(m.body.operationId);value=await bridge.inspect(m.body.operationId);check(peer,l);
   }else return deny();
   check(peer,l);return {status:'OK',version:1,requestId:m.requestId,kind:m.kind,scope,value};
  }catch{return deny();}finally{busy=false;}
 }
 return Object.freeze({receive,revoke});
}
