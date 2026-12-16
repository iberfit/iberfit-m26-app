// Loopback-only synthetic QA server. Not an Edge Function or production Auth.
// Optional signed-session authority; legacy fixture leases remain for comparison.
import {createServer} from 'node:http';
import {createQaSignedSessionAuthority} from './connected-live360-signed-session.mjs';
import {randomBytes} from 'node:crypto';
const MAX=64*1024;
const methods=Object.freeze({inspect:'inspect',commit:'commit',coach:'readCoach','coach-overview':'readCoachOverview',grant:'grant','set-grant':'setGrant'});
const statusFor=e=>{const msg=e?.message||'';if(msg.endsWith('_FORBIDDEN'))return 403;if(msg.endsWith('_CONFLICT')||msg.endsWith('_STALE_GRANT'))return 409;if(/M26_FREE_(HISTORY_REFERENCE|COACH_HISTORY)_/.test(msg))return 400;return 500;};
export async function startLocalHistoryHttp({reference,actors,signed=false,clock,ttl}={}){
  if(!reference||!Array.isArray(actors)||!actors.length)throw Error('QA_CONFIG');
  const authority=signed?createQaSignedSessionAuthority({actors,clock,ttl}):null;
  const leases=new Map();const tokens=actors.map(actor=>{if(authority)return authority.issue(actor.userId);const token=randomBytes(32).toString('hex');leases.set(token,Object.freeze({...actor}));return token;});
  const authenticate=token=>authority?authority.authenticate(token):leases.get(token);
  const calls={inspect:0,commit:0,coach:0,'coach-overview':0,grant:0,'set-grant':0};
  const send=(res,status,body)=>{if(res.destroyed)return;res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(body));};
  let base;
  const server=createServer(async(req,res)=>{
    try{
      if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!==new URL(base).host||req.headers.origin!==undefined){send(res,403,{error:'FORBIDDEN'});return;}
      const method=req.url?.slice(1);if(req.method!=='POST'||!Object.hasOwn(methods,method)){send(res,404,{error:'NOT_FOUND'});return;}
      const auth=req.headers.authorization||'';const token=auth.startsWith('Bearer ')?auth.slice(7):'';const actor=authenticate(token);if(!actor){send(res,401,{error:'AUTH_REQUIRED'});return;}
      if(req.headers['content-type']!=='application/json'){send(res,415,{error:'INVALID_TYPE'});return;}
      if(Number(req.headers['content-length'])>MAX){send(res,413,{error:'TOO_LARGE'});return;}
      const chunks=[];let bytes=0;for await(const chunk of req){bytes+=chunk.length;if(bytes>MAX){send(res,413,{error:'TOO_LARGE'});return;}chunks.push(chunk);}
      // Recheck lease after body reception, before touching the database.
      if(authenticate(token)!==actor){send(res,401,{error:'AUTH_REQUIRED'});return;}
      let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{send(res,400,{error:'INVALID_JSON'});return;}
      calls[method]++;const value=reference[methods[method]](actor,body);send(res,200,value);
    }catch(error){const code=statusFor(error);send(res,code,{error:code===403?'FORBIDDEN':code===409?'CONFLICT':code===400?'INVALID_REQUEST':'INTERNAL_ERROR'});}
  });
  server.requestTimeout=10000;server.headersTimeout=5000;server.maxHeadersCount=20;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});base=`http://127.0.0.1:${server.address().port}`;
  async function call(token,method,body,{signal}={}){
    if(!Object.hasOwn(methods,method))throw Error('QA_METHOD');
    const response=await fetch(`${base}/${method}`,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body),signal,redirect:'error',cache:'no-store'});
    if(!response.ok)throw Error(`QA_HTTP_${response.status}`);return response.json();
  }
  return Object.freeze({base,tokens:Object.freeze(tokens),call,counters:()=>({...calls}),retire:token=>authority?authority.retire(token):leases.delete(token),renew:token=>{if(!authority)throw Error('QA_AUTH_MODE');return authority.renew(token);},revokeUser:userId=>{if(!authority)throw Error('QA_AUTH_MODE');authority.revokeUser(userId);},close:async()=>{authority?.close();leases.clear();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}});
}
