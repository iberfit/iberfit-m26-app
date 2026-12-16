// Synthetic, loopback-only session authority. No production JWT keys, login,
// hosted Auth or RLS. Roles are resolved from a server-controlled registry,
// not from claims supplied by the browser. Tokens are never logged/persisted.
import {generateKeyPairSync,randomUUID,sign,verify} from 'node:crypto';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const b64=x=>Buffer.from(x).toString('base64url');
function decode(x){if(typeof x!=='string'||!/^[A-Za-z0-9_-]+$/u.test(x))throw Error('QA_TOKEN');const v=Buffer.from(x,'base64url');if(b64(v)!==x)throw Error('QA_TOKEN');return v;}
const encode=x=>b64(JSON.stringify(x));
export function createQaSignedSessionAuthority({actors,clock=()=>Math.floor(Date.now()/1000),ttl=300}={}){
  if(!Array.isArray(actors)||!actors.length||typeof clock!=='function'||!Number.isInteger(ttl)||ttl<1||ttl>900)throw Error('QA_AUTH_CONFIG');
  const {privateKey,publicKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'});
  const issuer='urn:iberfit:cl360:qa:'+randomUUID(),audience='iberfit-cl360-loopback',kid=randomUUID();
  const registry=new Map(),sessions=new Map();let closed=false;
  for(const a of actors){if(a?.verified!==true||!UUID.test(a.userId)||!['client','coach'].includes(a.role)||!/^[a-z0-9]{20}$/u.test(a.projectRef)||registry.has(a.userId))throw Error('QA_AUTH_CONFIG');registry.set(a.userId,Object.freeze({...a}));}
  function now(){const n=clock();if(!Number.isSafeInteger(n)||n<0||n>Number.MAX_SAFE_INTEGER-900)throw Error('QA_AUTH_CLOCK');return n;}
  function tokenFor(s){const t=now();const input=encode({alg:'ES256',typ:'JWT',kid})+'.'+encode({iss:issuer,aud:audience,sub:s.userId,sid:s.sid,jti:s.jti,iat:t,exp:t+ttl});return input+'.'+b64(sign('sha256',Buffer.from(input),{key:privateKey,dsaEncoding:'ieee-p1363'}));}
  function issue(userId){if(closed||!registry.has(userId))throw Error('QA_AUTH_REQUIRED');const s={userId,sid:randomUUID(),jti:randomUUID()};sessions.set(s.sid,s);return tokenFor(s);}
  function validated(token){try{
    if(closed||typeof token!=='string'||token.length>4096)return null;
    const parts=token.split('.');if(parts.length!==3)return null;const [h,p,sig]=parts;const header=JSON.parse(decode(h));const signature=decode(sig);
    if(!exact(header,['alg','typ','kid'])||header.alg!=='ES256'||header.typ!=='JWT'||header.kid!==kid||signature.length!==64||!verify('sha256',Buffer.from(h+'.'+p),{key:publicKey,dsaEncoding:'ieee-p1363'},signature))return null;
    const c=JSON.parse(decode(p)),t=now();if(!exact(c,['iss','aud','sub','sid','jti','iat','exp'])||c.iss!==issuer||c.aud!==audience||![c.sub,c.sid,c.jti].every(x=>typeof x==='string'&&UUID.test(x))||!Number.isSafeInteger(c.iat)||!Number.isSafeInteger(c.exp)||c.iat>t||c.exp<=t||c.exp-c.iat!==ttl)return null;
    const live=sessions.get(c.sid),actor=registry.get(c.sub);if(!live||!actor||live.userId!==c.sub||live.jti!==c.jti)return null;return {live,actor};
  }catch{return null;}}
  const authenticate=token=>validated(token)?.actor??null;
  // Renewal is deliberately possible only before expiry with the old valid
  // credential. This models rotation, NOT hosted refresh-token semantics.
  function renew(token){const v=validated(token);if(!v)throw Error('QA_AUTH_REQUIRED');const next={...v.live,jti:randomUUID()};const replacement=tokenFor(next);sessions.set(next.sid,next);return replacement;}
  function retire(token){const v=validated(token);return v?sessions.delete(v.live.sid):false;}
  function revokeUser(userId){registry.delete(userId);for(const [sid,s] of sessions)if(s.userId===userId)sessions.delete(sid);}
  return Object.freeze({issue,authenticate,renew,retire,revokeUser,close(){closed=true;registry.clear();sessions.clear();}});
}
