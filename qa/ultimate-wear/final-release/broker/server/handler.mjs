import {Buffer} from 'node:buffer';
import {validOwnerHistoryRequest} from './owner-history.mjs';
// Candidate HTTPS boundary. Browser-only existing Canary auth transport.
// The watch sends signed domain evidence through the paired phone, not bearer.
import {captureEnvironment,QA_PROJECT_REF} from '../../autonomy/server/verified-context.mjs';
const MAX=8192;
const JWT=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const hex=/^[0-9a-f]{64}$/;
const exact=(o,ks)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===ks.length&&ks.every(k=>Object.hasOwn(o,k));
const ascii=(s,max)=>typeof s==='string'&&s.length>0&&s.length<=max&&/^[!-~]+$/.test(s);
const envelope=v=>exact(v,['message','signature'])&&ascii(v.message,768)&&typeof v.signature==='string'&&/^[A-Za-z0-9_-]{11,100}$/.test(v.signature);
const fields=['project','account','client','session','device','side','activity','sport','nonce'];
const request=(r,projectRef)=>exact(r,fields)&&r.project===projectRef&&[r.account,r.client,r.session,r.activity].every(x=>typeof x==='string'&&uuid.test(x))&&typeof r.device==='string'&&hex.test(r.device)&&typeof r.nonce==='string'&&hex.test(r.nonce)&&['PHONE','WATCH'].includes(r.side)&&['RUNNING','WALKING','CYCLING'].includes(r.sport);
const wire=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,1024}$/.test(s);
const validators=projectRef=>Object.freeze({
 reserve:x=>exact(x,['request','duration','proof'])&&request(x.request,projectRef)&&Number.isSafeInteger(x.duration)&&x.duration>=1&&x.duration<=21600000&&envelope(x.proof),
 complete:x=>exact(x,['grant','record','terminal'])&&envelope(x.grant)&&wire(x.record)&&envelope(x.terminal),
 'cancel-unstarted':x=>exact(x,['request','signed'])&&request(x.request,projectRef)&&envelope(x.signed),
 'recover-bound':x=>exact(x,['grant','journal','kind','terminal'])&&envelope(x.grant)&&wire(x.journal)&&['NO_CHECKPOINT','INTERRUPTED_CHECKPOINT','UNVERIFIED_END'].includes(x.kind)&&envelope(x.terminal),
 'enroll-challenge':x=>exact(x,['scope','spki']),
 'enroll-finish':x=>exact(x,['scope','spki','nonce','expires','proof'])&&envelope(x.proof),
 'owner-history':validOwnerHistoryRequest,
 'revoke-device':x=>exact(x,['client','device'])&&typeof x.client==='string'&&uuid.test(x.client)&&typeof x.device==='string'&&hex.test(x.device)
});
const fail=()=>{throw Error('CAPTURE_BODY')};
function response(status,obj,origin,ORIGIN){
 const h={'cache-control':'no-store','content-type':'application/json; charset=utf-8','x-content-type-options':'nosniff','vary':'Origin'};
 if(origin===ORIGIN)Object.assign(h,{'access-control-allow-origin':ORIGIN,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, apikey, content-type','access-control-max-age':'60'});
 return new Response(obj===null?null:JSON.stringify(obj),{status,headers:h});
}
async function read(req,signal){
 const length=req.headers.get('content-length');if(length!==null&&(!/^\d+$/.test(length)||Number(length)>MAX))fail();
 const reader=req.body?.getReader();if(!reader)fail();const abort=()=>{reader.cancel().catch(()=>{})};signal.addEventListener('abort',abort,{once:true});
 try{
  let n=0;const parts=[];
  while(true){const {done,value}=await reader.read();if(signal.aborted)fail();if(done)break;n+=value.byteLength;if(n>MAX)fail();parts.push(Buffer.from(value))}
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(parts)));
 }finally{signal.removeEventListener('abort',abort);abort()}
}
export function createBrokerHandler({enabled=false,enrollmentOnly=false,apiKey,authority,registry,ownerHistory,timeoutMs=12000,maxInFlight=4,projectRef=QA_PROJECT_REF}={}){
 const {origin:ORIGIN}=captureEnvironment(projectRef),validate=validators(projectRef);
 const full=enabled===true&&enrollmentOnly===false, enrollment=enrollmentOnly===true&&enabled===false;
 const ready=(full||enrollment)&&typeof apiKey==='string'&&apiKey.length>0&&apiKey.length<=8192&&
  (!full||['reserve','complete','cancelUnstarted','recoverBound'].every(k=>typeof authority?.[k]==='function'))&&
  ['challenge','enroll','revoke'].every(k=>typeof registry?.[k]==='function');
 if(!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>15000||!Number.isInteger(maxInFlight)||maxInFlight<1||maxInFlight>8)throw Error('CAPTURE_CONFIG');
 const routes=ready?Object.freeze({
  'enroll-challenge':registry.challenge,'enroll-finish':registry.enroll,'revoke-device':registry.revoke,
  ...(full?{reserve:authority.reserve,complete:authority.complete,'cancel-unstarted':authority.cancelUnstarted,'recover-bound':authority.recoverBound,...(typeof ownerHistory==='function'?{'owner-history':ownerHistory}:{})}:{})
 }):null;
 let active=0;
 return async req=>{
  const origin=req.headers.get('origin'),reply=(status,obj)=>response(status,obj,origin,ORIGIN);
  if(origin!==ORIGIN)return reply(403,{code:'CAPTURE_ORIGIN_DENIED'});
  if(!routes)return reply(503,{code:'CAPTURE_UNAVAILABLE'});
  if(req.method==='OPTIONS')return req.headers.get('access-control-request-method')==='POST'?reply(204,null):reply(405,{code:'CAPTURE_METHOD'});
  if(req.method!=='POST')return reply(405,{code:'CAPTURE_METHOD'});
  if(req.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='application/json')return reply(415,{code:'CAPTURE_BODY'});
  const auth=req.headers.get('authorization')??'',token=auth.startsWith('Bearer ')?auth.slice(7):'';
  if(token.length>8192||!JWT.test(token)||req.headers.get('apikey')!==apiKey)return reply(401,{code:'CAPTURE_AUTH_REQUIRED'});
  if(active>=maxInFlight)return reply(429,{code:'CAPTURE_BUSY'});
  active++;
  const ctrl=new AbortController(),abort=()=>ctrl.abort();
  req.signal.addEventListener('abort',abort,{once:true});if(req.signal.aborted)abort();
  let timer;const deadline=new Promise((_,reject)=>{const stop=()=>reject(Error('CAPTURE_TIMEOUT'));if(ctrl.signal.aborted)stop();else ctrl.signal.addEventListener('abort',stop,{once:true});timer=setTimeout(abort,timeoutMs)});
  const work=(async()=>{
    const body=await read(req,ctrl.signal);
    if(!exact(body,['operation','payload'])||typeof body.operation!=='string'||!Object.hasOwn(routes,body.operation)||!validate[body.operation](body.payload)||ctrl.signal.aborted)fail();
    // If timeout races an already dispatched transaction it may have committed:
    // return no proof; caller must retry exactly. The worker slot remains held.
    const result=await routes[body.operation](body.payload,Object.freeze({token}));
    if(ctrl.signal.aborted)throw Error('CAPTURE_TIMEOUT');
    if(['reserve','complete','cancel-unstarted','recover-bound'].includes(body.operation)&&!envelope(result))fail();
    if(result===null||typeof result!=='object'||JSON.stringify(result).length>(body.operation==='owner-history'?16000:4096))fail();
    return result;
  })();
  work.then(()=>active--,()=>active--);
  try{return reply(200,await Promise.race([work,deadline]))}catch{return reply(ctrl.signal.aborted?503:403,{code:ctrl.signal.aborted?'CAPTURE_UNAVAILABLE':'CAPTURE_DENIED'})}
  finally{clearTimeout(timer);req.signal.removeEventListener('abort',abort);abort()}
 };
}
