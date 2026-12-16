// QA-only orchestration for a complete local vertical. No production data,
// network beyond loopback, hosted Auth or browser IndexedDB is implied.
import {DatabaseSync} from 'node:sqlite';
import {randomUUID,webcrypto} from 'node:crypto';
import {createInterface} from 'node:readline';
import {createOccurrenceOwnerKeyVault} from '../src/m26/workflows/occurrence-owner-key.js';
import {createFreeActivityRecovery} from '../src/m26/activities/free-activity-recovery.js';
import {initReferenceSchema,createHistoryReference} from './connected-live360-history-reference.mjs';
import {startLocalHistoryHttp} from './connected-live360-local-http.mjs';
export const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export const projectRef='abcdefghijklmnopqrst';
export const clientA=Object.freeze({role:'client',ownerId:id(1),clientId:id(2)}),clientB=Object.freeze({role:'client',ownerId:id(5),clientId:id(6)});
export const actorFor=identity=>({verified:true,role:identity.role,userId:identity.ownerId,projectRef});
export const coachActor=Object.freeze({verified:true,role:'coach',userId:id(4),projectRef});
export function initVerticalFixtures(db){initReferenceSchema(db);for(const c of [clientA,clientB]){db.prepare('INSERT OR IGNORE INTO ref_client VALUES(?,?,1)').run(c.clientId,c.ownerId);db.prepare('INSERT OR IGNORE INTO ref_upload_grant VALUES(?,?,1,0)').run(c.clientId,c.ownerId);}db.prepare('INSERT OR IGNORE INTO ref_assignment VALUES(?,?,?,?,1)').run(id(3),clientA.clientId,clientA.ownerId,coachActor.userId);db.prepare('INSERT OR IGNORE INTO ref_coach_grant VALUES(?,?,?,?,1,0)').run(id(3),clientA.clientId,clientA.ownerId,coachActor.userId);}
// Disk-backed transactional ciphertext adapter for testing the actual recovery
// repository. All values here are encrypted envelope strings, never plaintext.
export function createQaCiphertextStore(db){
  db.exec('CREATE TABLE IF NOT EXISTS encrypted_kv(k TEXT PRIMARY KEY, v TEXT NOT NULL)');
  const read=db.prepare('SELECT v FROM encrypted_kv WHERE k=?'),write=db.prepare('INSERT INTO encrypted_kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v'),remove=db.prepare('DELETE FROM encrypted_kv WHERE k=?');
  const get=k=>read.get(k)?.v;
  const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}};
  const entries=prefix=>db.prepare('SELECT k,v FROM encrypted_kv ORDER BY k').all().filter(r=>r.k.startsWith(prefix||'')).map(r=>[r.k,r.v]);
  const check=v=>{if(typeof v!=='string'||typeof JSON.parse(v)?.ciphertext!=='string')throw Error('QA_ONLY_CIPHERTEXT');};
  return Object.freeze({async get(k){return get(k);},async keys(p){return entries(p).map(r=>r[0]);},async entries(p){return entries(p);},
    async setIfEqual(k,expected,v){check(v);return tx(()=>{if(get(k)!==expected)return false;write.run(k,v);return true;});},
    async setIfEqualGuarded(k,expected,v,g,ge){check(v);return tx(()=>{if(k===g||get(k)!==expected||get(g)!==ge)return false;write.run(k,v);return true;});},
    async removeIfEqual(k,expected){return tx(()=>{if(get(k)===undefined||get(k)!==expected)return false;remove.run(k);return true;});},
    async moveIfEqual(from,to,expected){return tx(()=>{if(from===to||get(from)===undefined||get(from)!==expected||get(to)!==undefined)return false;write.run(to,expected);remove.run(from);return true;});}});
}
export async function createVerticalHost({serverDb,deviceDb,clock=Date.now}={}){
  initVerticalFixtures(serverDb);const storage=createQaCiphertextStore(deviceDb),reference=createHistoryReference({db:serverDb,projectRef,clock});
  const http=await startLocalHistoryHttp({reference,actors:[actorFor(clientA),actorFor(clientB),coachActor],signed:true});
  const actors={a:clientA,b:clientB},tokens={a:http.tokens[0],b:http.tokens[1],coach:http.tokens[2]};
  const sessions=new Map();let failMove=false,loseCommit=false;
  const wrapStorage={...storage,async moveIfEqual(...args){if(failMove){failMove=false;throw Error('QA_DISK');}return storage.moveIfEqual(...args);}};
  function getSession(key){const s=sessions.get(key);if(!s)throw Error('QA_RECOVERY_SESSION');return s;}
  function handle(s,h){s.handle=h;s.tag=h?randomUUID():null;return h?{checkpoint:h.checkpoint,tag:s.tag}:null;}
  function retire(key){const s=sessions.get(key);if(s){sessions.delete(key);s.active=false;s.repo.destroy();s.vault.destroy();}}
  async function command(op,arg={}){
    if(op==='open'){
      const identity=actors[arg.actor];if(!identity)throw Error('QA_ACTOR');const key=randomUUID();const s={active:true,handle:null,tag:null};
      s.vault=createOccurrenceOwnerKeyVault({ownerId:identity.ownerId,projectRef,cryptoImpl:webcrypto});s.repo=createFreeActivityRecovery({identity,getIdentity:()=>s.active?identity:null,projectRef,storage:wrapStorage,keyVault:s.vault,cryptoImpl:webcrypto});sessions.set(key,s);
      try{await s.vault.unlock(arg.phrase);const h=await s.repo.load();return {session:key,record:handle(s,h)};}catch(e){retire(key);throw e;}
    }
    if(op==='retire'){retire(arg.session);return true;}
    if(op==='save'||op==='archive'||op==='discard'||op==='history'){
      const s=getSession(arg.session);if(op==='history')return s.repo.history();if(arg.tag!==s.tag)throw Error('QA_STALE_HANDLE');
      if(op==='save')return handle(s,await s.repo.save(arg.checkpoint,s.handle));
      const result=op==='archive'?await s.repo.archive(s.handle):await s.repo.discard(s.handle,{confirmed:true});if(result)handle(s,null);return result;
    }
    if(op==='digest')return Array.from(new Uint8Array(await webcrypto.subtle.digest('SHA-256',new Uint8Array(arg.bytes))));
    if(op==='http'){
      const token=tokens[arg.actor];if(!token)throw Error('QA_ACTOR');const result=await http.call(token,arg.method,arg.body);
      if(arg.method==='commit'&&loseCommit){loseCommit=false;throw Error('QA_LOST_ACK');}return result;
    }
    if(op==='probe')return {rows:serverDb.prepare('SELECT count(*) n FROM ref_history').get().n,ciphertextCount:(await storage.entries()).length,ciphertextOnly:(await storage.entries()).every(([,v])=>typeof JSON.parse(v).ciphertext==='string'&&!v.includes('private-exercise')),calls:http.counters()};
    if(op==='fail-move'){failMove=true;return true;}
    if(op==='lose-commit'){loseCommit=true;return true;}
    throw Error('QA_COMMAND');
  }
  return Object.freeze({command,http,storage,async close(){for(const key of sessions.keys())retire(key);await http.close();}});
}
// Controlled line protocol for the local Playwright bridge. No input or tokens
// are logged. Responses contain synthetic fixture records only.
if(process.argv[1]?.endsWith('connected-live360-vertical-host.mjs')){
  const serverDb=new DatabaseSync(process.argv[2]),deviceDb=new DatabaseSync(process.argv[3]);
  const host=await createVerticalHost({serverDb,deviceDb,clock:()=>1700000000000+86400000});
  try{for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){try{const {op,arg}=JSON.parse(line);const value=await host.command(op,arg);console.log(JSON.stringify({ok:true,value}));}catch(error){console.log(JSON.stringify({ok:false,error:String(error?.message||'QA_ERROR').slice(0,120)}));}}}finally{await host.close();serverDb.close();deviceDb.close();}
}
