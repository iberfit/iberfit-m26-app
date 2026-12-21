// Adapt the tested CP26 transaction protocol to the private SQL broker.
// No free SQL submitted by the app, no arbitrary operation name, no table ACL.
const map=new Map([
 ['SELECT iberfit_capture_authority.canonical_context($1::jsonb) AS authority',['context',[0]]],
 ['SELECT iberfit_capture_authority.legacy_exclusive($1::jsonb) AS ok',['legacy',[0]]],
 ['SELECT iberfit_capture_authority.canonical_read($1::jsonb) AS saved',['read',[0]]],
 ['SELECT iberfit_capture_authority.canonical_write($1::jsonb,$2::jsonb,$3,$4::jsonb) AS ok',['write',[0,1,3]]],
 ['SELECT iberfit_capture_authority.canonical_recovery_read($1::jsonb) AS saved',['recovery-read',[0]]],
 ['SELECT iberfit_capture_authority.reserve($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS grant',['reserve',[]]],
 ['SELECT iberfit_capture_authority.lock_finished($1,$2,$3,$4,$5,$6,$7) AS receipt',['lock',[]]],
 ['SELECT iberfit_capture_authority.close_finished($1,$2,$3,$4,$5,$6,$7) AS receipt',['close',[]]],
 ['SELECT iberfit_capture_authority.cancel_unstarted_bilateral($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS receipt',['cancel',[]]],
 ['SELECT iberfit_capture_authority.close_bound_recovery($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS receipt',['recover',[]]]
]);
const bind="SELECT pg_catalog.set_config('request.jwt.claims',$1,true),pg_catalog.set_config('request.jwt.claim.sub',$2,true),pg_catalog.set_config('request.jwt.claim.role','authenticated',true)";
const registry=new Set([
 'SELECT iberfit_capture_broker.enrollment_challenge($1::jsonb,$2,$3) AS challenge',
 'SELECT iberfit_capture_broker.enrollment_finish($1::jsonb,$2,$3,$4) AS enrolled',
 'SELECT iberfit_capture_broker.revoke_device($1::uuid,$2) AS revoked',
 'SELECT iberfit_capture_broker.owner_history($1::jsonb,$2) AS history'
]);
const check=(v)=>{if(!v)throw Error('CAPTURE_SQL_DENIED')};
export function createNarrowPool(pool){
 check(typeof pool?.connect==='function');
 return Object.freeze({async connect(){
   const raw=await pool.connect();let open=false,retired=false,bound=false,tainted=false;
   return Object.freeze({
     async query(sql,args=[]){
       check(!retired&&Array.isArray(args));
       if(sql==='BEGIN'){
         check(!open&&!tainted&&args.length===0);open=true;
         try{
           await raw.query('BEGIN');
           // Fixed role and real transaction (no statement pooling). A
           // credential with broader privilege is not an acceptable runtime.
           await raw.query('SET LOCAL ROLE iberfit_capture_worker');
           const r=await raw.query("SELECT current_user = 'iberfit_capture_worker' AND session_user <> current_user AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=session_user AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)) AND NOT pg_catalog.pg_has_role(session_user,'postgres','MEMBER') AND NOT pg_catalog.pg_has_role(session_user,'service_role','MEMBER') AS safe");
           check(r.rows?.length===1&&r.rows[0].safe===true);
           await raw.query("SET LOCAL statement_timeout = '5000ms'");
           await raw.query("SET LOCAL lock_timeout = '2000ms'");
           await raw.query("SET LOCAL idle_in_transaction_session_timeout = '15000ms'");
           return {};
         }catch(e){tainted=true;throw e}
       }
       if(sql==='ROLLBACK'){check(args.length===0);try{return await raw.query(sql)}finally{open=false;bound=false;tainted=true}}
       check(open&&!tainted);
       if(sql==='COMMIT'){check(bound&&args.length===0);try{const v=await raw.query(sql);open=false;bound=false;return v}catch(e){tainted=true;throw e}}
       if(sql===bind){check(!bound&&args.length===2);const v=await raw.query(sql,args);bound=true;return v}
       check(bound);
       if(registry.has(sql))return raw.query(sql,args);
       check(map.has(sql));
       const [op,jsonIndices]=map.get(sql);
       const v=args.map((x,i)=>jsonIndices.includes(i)?JSON.parse(x):x);
       const q=await raw.query('SELECT iberfit_capture_broker.capture_call($1,$2::jsonb) AS result',[op,JSON.stringify(v)]);
       check(q.rows?.length===1&&q.rows[0].result&&typeof q.rows[0].result==='object'&&!Array.isArray(q.rows[0].result));
       return {rows:[q.rows[0].result]};
     },release(discard=false){if(retired)return;retired=true;raw.release(discard||open||tainted)}
   });
 }});
}
