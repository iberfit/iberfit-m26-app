import {randomBytes} from 'node:crypto';
import {captureEnvironment,QA_PROJECT_REF} from '../../autonomy/server/verified-context.mjs';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const exact=(v,ks)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===ks.length&&ks.every(k=>Object.hasOwn(v,k));
const ts=n=>Number.isSafeInteger(n)&&n>=0&&n<=8640000000000000;
const check=x=>{if(!x)throw Error('CAPTURE_OWNER_HISTORY_DENIED')};
export function validOwnerHistoryRequest(x){return exact(x,['client','cursor','limit'])&&typeof x.client==='string'&&uuid.test(x.client)&&Number.isInteger(x.limit)&&x.limit>=1&&x.limit<=10&&(x.cursor===null||exact(x.cursor,['endedAt','activityId'])&&ts(x.cursor.endedAt)&&typeof x.cursor.activityId==='string'&&uuid.test(x.cursor.activityId))}
export function createOwnerHistoryReader({pool,bindVerifiedContext,entropy=()=>randomBytes(32).toString('hex'),projectRef=QA_PROJECT_REF}={}){
 captureEnvironment(projectRef);
 check(typeof pool?.connect==='function'&&typeof bindVerifiedContext==='function');
 return async(input,context)=>{
  check(validOwnerHistoryRequest(input));const req=JSON.parse(JSON.stringify(input));const v=JSON.stringify(req),nonce=entropy();check(typeof nonce==='string'&&/^[a-f0-9]{64}$/.test(nonce));
  const db=await pool.connect();let discard=false;
  try{
   await db.query('BEGIN');await bindVerifiedContext(db,context);
   const q=await db.query('SELECT iberfit_capture_broker.owner_history($1::jsonb,$2) AS history',[v,nonce]);
   check(q.rows?.length===1);const h=q.rows[0].history;
   check(h?.schema==='iberfit.free-activity.owner-history-page.v1'&&h.project===projectRef&&h.client===req.client&&Array.isArray(h.rows)&&h.rows.length<=req.limit);
   await db.query('COMMIT');return h;
  }catch(e){discard=true;try{await db.query('ROLLBACK')}catch{}throw e}finally{db.release(discard)}
 };
}
