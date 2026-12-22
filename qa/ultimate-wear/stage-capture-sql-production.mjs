// Offline production candidate. Never connects, provisions a login or opens capture.
// Same canonical engine and nine reviewed authority units as QA, atomically installed.
import {createHash} from 'node:crypto';
import {lstatSync,readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {QA_REF,PRODUCTION_REF} from './stage-capture-broker-qa.mjs';
import {SQL_UNITS,unwrapSqlUnit} from './stage-capture-sql-qa.mjs';
const HERE=fileURLToPath(new URL('./',import.meta.url));
const BASE='final-release/backend/originals/connected-live360-postgres-candidate.sql';
const GATEWAY='ultimate-guided-authority/qa-originals/private.cl360_gateway_v1.sql';
const HASH='67c40dc3768600b58c94882b26c9cdf62fde1a984bcacfc4cf00c85351ab41f2';
const digest=x=>createHash('sha256').update(x).digest('hex');
function replaceExact(s,a,b,n=1){
 if(s.split(a).length!==n+1)throw Error('CAPTURE_PRODUCTION_SOURCE_DRIFT');
 return s.split(a).join(b);
}
function read(root,path){
 let p=root;
 for(const part of path.split('/')){p=join(p,part);if(lstatSync(p).isSymbolicLink())throw Error('CAPTURE_SQL_SYMLINK')}
 const st=lstatSync(p);if(!st.isFile()||st.size<1||st.size>1000000)throw Error('CAPTURE_SQL_SOURCE');
 return readFileSync(p,'utf8');
}
function project(s){
 return s.replaceAll("'QA'","'PRODUCTION'").replaceAll(QA_REF,PRODUCTION_REF);
}
export function buildProductionCaptureSql({root=HERE,projectRef}={}){
 if(projectRef!==PRODUCTION_REF)throw Error('CAPTURE_SQL_PRODUCTION_ONLY');
 const sources=new Map(),get=p=>{const s=read(root,p);sources.set(p,digest(s));return s};
 const snapshot=get(GATEWAY);
 if(digest(snapshot)!==HASH)throw Error('CAPTURE_PRODUCTION_GATEWAY_DRIFT');
 const qaScope=" IF c IS DISTINCT FROM release_row.qa_client_id THEN RAISE EXCEPTION 'CL360_QA_SCOPE_REQUIRED' USING ERRCODE='42501'; END IF;\n PERFORM 1 FROM public.m26_canary_clients_v26 q WHERE q.client_id=c AND q.active FOR SHARE;\n IF NOT FOUND THEN RAISE EXCEPTION 'CL360_QA_SCOPE_REQUIRED' USING ERRCODE='42501'; END IF;";
 // Real client owner/access, signed session, assignment, consent and existing locks
 // remain in the original gateway. Canary admission is not a production identity.
 let gateway=replaceExact(project(snapshot),qaScope,' -- Production owner/access checks below are mandatory for every operation.');
 gateway=replaceExact(gateway,'OR NOT release_row.enabled OR','OR NOT release_row.enabled OR release_row.project_ref IS DISTINCT FROM '+JSON.stringify(PRODUCTION_REF).replaceAll('"',"'")+' OR');
 const base=unwrapSqlUnit(get(BASE)),start='CREATE FUNCTION private.cl360_gateway_v1(op text,r jsonb) RETURNS jsonb',end='REVOKE ALL ON FUNCTION private.cl360_exact_v1';
 if(base.split(start).length!==2||base.split(end).length!==2||base.indexOf(start)>=base.indexOf(end))throw Error('CAPTURE_PRODUCTION_BASE_DRIFT');
 let foundation=project(base.slice(0,base.indexOf(start))+gateway.trimEnd()+';\n'+base.slice(base.indexOf(end)));
 foundation=replaceExact(foundation,"qa_client_id uuid REFERENCES public.clients(id) ON DELETE CASCADE, CHECK(NOT enabled OR qa_client_id IS NOT NULL)","CONSTRAINT cl360_production_closed CHECK(NOT enabled)");
 foundation=replaceExact(foundation,"project_ref text NOT NULL CHECK(project_ref ~ '^[a-z0-9]{20}$')","project_ref text NOT NULL CHECK(project_ref='"+PRODUCTION_REF+"')");
 foundation=replaceExact(foundation,"'CL360_QA_ONLY'","'CL360_PRODUCTION_ONLY'");
 const gatewayHash=digest(gateway);
 const units=SQL_UNITS.map(path=>{
  let sql=project(unwrapSqlUnit(get(path)));
  if(path==='final-release/autonomy/server/capture-canonical-review.sql')sql=replaceExact(sql,HASH,gatewayHash);
  return '-- '+path+'\n'+sql;
 });
 const before=project(get('capture-sql/install-guard.sql'));
 const after=get('capture-sql/install-check.sql');
 // Install the exact history admission fence in the same closed transaction.
 const history=replaceExact(project(unwrapSqlUnit(get('final-release/autonomy/server/history-admission-fence-qa.sql'))),HASH,gatewayHash);
 let exclusive=project(unwrapSqlUnit(get('final-release/autonomy/server/exclusive-outdoor-history-fence-qa.sql')));
 exclusive=replaceExact(exclusive,' AND c.qa_client_id=NEW.client_id',' AND EXISTS(SELECT 1 FROM iberfit_capture_authority.activation a WHERE a.singleton AND a.enabled AND a.legacy_fenced)');
 const consent=replaceExact(project(unwrapSqlUnit(get('final-release/backend/consent-read-scope-qa.sql'))),HASH,gatewayHash);
 let fence=unwrapSqlUnit(get('final-release/autonomy/server/production-server-fence.sql'));
 const canonical=units.find(x=>x.startsWith('-- final-release/autonomy/server/capture-canonical-review.sql'));
 const checked=[
  [history,'lock_history_admission',true],[history,'assert_history_admission',true],[history,'guard_reservation_history',true],
  [exclusive,'assert_exclusive_outdoor_history',true],[canonical,'assert_canonical_completion',true],
  [fence,'assert_active_production_fence',true]
 ];
 const fingerprints=checked.map(([source,name,definer])=>{
  const start=source.indexOf('CREATE FUNCTION iberfit_capture_authority.'+name+'()');
  if(start<0)throw Error('CAPTURE_PRODUCTION_FENCE_DRIFT');
  const body=source.slice(start).match(/AS (\$[a-z]*\$)([\s\S]*?)\1;/);
  if(!body)throw Error('CAPTURE_PRODUCTION_FENCE_DRIFT');
  return "('iberfit_capture_authority."+name+"()','"+digest(body[2])+"',"+definer+")";
 }).join(',\n');
 fence=replaceExact(replaceExact(fence,'__GATEWAY_HASH__',gatewayHash),'__BODY_HASHES__',fingerprints);
 // Reuse the narrow identity-only wrapper, never expose the original broad
 // gateway or the legacy offline signer. Guided occurrence remains separate.
 const identitySource=get('final-release/backend/identity-scope-review.sql');
 const identityStart='CREATE FUNCTION public.iberfit_native_binding_authority_v1(p_request jsonb)';
 const identityEnd='-- One transaction, same authenticated bearer';
 if(identitySource.split(identityStart).length!==2||identitySource.split(identityEnd).length!==2||identitySource.indexOf(identityStart)>=identitySource.indexOf(identityEnd))throw Error('CAPTURE_PRODUCTION_IDENTITY_DRIFT');
 const identity=project(identitySource.slice(identitySource.indexOf(identityStart),identitySource.indexOf(identityEnd)))+
  'REVOKE ALL ON FUNCTION public.iberfit_native_binding_authority_v1(jsonb) FROM PUBLIC,anon,authenticated,service_role;\n'+
  'GRANT EXECUTE ON FUNCTION public.iberfit_native_binding_authority_v1(jsonb) TO authenticated;';
 const fenceSql=[history,exclusive,consent,fence,identity].join('\n\n');

 const lock=`
-- This is a closed foundation, not authorization to activate. A future reviewed
-- migration must prove the production legacy fence and explicitly replace this check.
ALTER TABLE iberfit_capture_authority.activation
 ADD CONSTRAINT capture_production_closed CHECK(NOT enabled AND NOT legacy_fenced AND NOT ever_opened);
DO $verify$
BEGIN
 IF NOT iberfit_capture_authority.production_server_fence_ready()
 OR EXISTS(SELECT 1 FROM private.cl360_release_v1 WHERE enabled OR project_ref<>'${PRODUCTION_REF}')
 OR (SELECT count(*) FROM private.cl360_release_v1)<>1
 OR NOT pg_catalog.has_function_privilege('authenticated','public.iberfit_native_binding_authority_v1(jsonb)','EXECUTE')
 OR pg_catalog.has_function_privilege('anon','public.iberfit_native_binding_authority_v1(jsonb)','EXECUTE')
 OR pg_catalog.has_function_privilege('service_role','public.iberfit_native_binding_authority_v1(jsonb)','EXECUTE')
 OR EXISTS(SELECT 1 FROM private.cl360_history_v1)
 OR EXISTS(SELECT 1 FROM private.cl360_grant_v1)
 OR EXISTS(SELECT 1 FROM pg_catalog.pg_class c CROSS JOIN (VALUES ('anon'),('authenticated'),('service_role'),('iberfit_capture_worker')) a(role_name)
   WHERE c.oid IN ('private.cl360_release_v1'::regclass,'private.cl360_history_v1'::regclass,'private.cl360_grant_v1'::regclass)
   AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity OR pg_catalog.has_table_privilege(a.role_name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')))
 OR EXISTS(SELECT 1 FROM (VALUES ('anon'),('authenticated'),('service_role'),('iberfit_capture_worker')) a(role_name)
   WHERE pg_catalog.has_function_privilege(a.role_name,'public.iberfit_free_activity_v1(text,jsonb)','EXECUTE')
      OR pg_catalog.has_function_privilege(a.role_name,'private.cl360_gateway_v1(text,jsonb)','EXECUTE'))
 THEN RAISE EXCEPTION 'CAPTURE_PRODUCTION_FOUNDATION_ISOLATION'; END IF;
END $verify$;
`;
 const install='BEGIN;\n'+before+'\n'+foundation+'\n'+units.join('\n\n')+'\n'+after+'\n'+fenceSql+'\n'+lock+'\nCOMMIT;\n';
 let rollback=project(get('capture-sql/rollback-preuse.sql'));
 rollback=replaceExact(rollback,'DROP TRIGGER canonical_completion_at_commit',`LOCK TABLE private.cl360_release_v1,private.cl360_grant_v1,private.cl360_history_v1 IN ACCESS EXCLUSIVE MODE;
DO $foundation$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM private.cl360_release_v1 WHERE singleton AND NOT enabled AND project_ref='${PRODUCTION_REF}')
 OR EXISTS(SELECT 1 FROM private.cl360_history_v1) OR EXISTS(SELECT 1 FROM private.cl360_grant_v1)
 THEN RAISE EXCEPTION 'CAPTURE_PRODUCTION_FOUNDATION_USED_FORWARD_ONLY'; END IF;
END $foundation$;
DROP TRIGGER capture_active_server_fence_at_reserve ON iberfit_capture_authority.reservations;
DROP TRIGGER capture_outdoor_exclusive_at_commit ON private.cl360_history_v1;
DROP TRIGGER capture_history_admission_at_commit ON private.cl360_history_v1;
DROP TRIGGER capture_history_admission_lock ON private.cl360_history_v1;
DROP TRIGGER capture_reservation_history_guard ON iberfit_capture_authority.reservations;
DROP FUNCTION public.iberfit_wear_consent_read_v1(text,jsonb),public.iberfit_native_binding_authority_v1(jsonb) RESTRICT;
DROP FUNCTION iberfit_capture_authority.assert_active_production_fence(),iberfit_capture_authority.assert_exclusive_outdoor_history(),iberfit_capture_authority.assert_history_admission(),iberfit_capture_authority.lock_history_admission(),iberfit_capture_authority.guard_reservation_history() RESTRICT;
-- legacy_exclusive is removed by the original rollback unit below.
DROP TRIGGER canonical_completion_at_commit`);
 rollback=replaceExact(rollback,'iberfit_capture_authority.legacy_exclusive(jsonb),','iberfit_capture_authority.legacy_exclusive(jsonb),\n iberfit_capture_authority.production_server_fence_ready(),');
 rollback=replaceExact(rollback,'DROP ROLE iberfit_capture_worker;','DROP ROLE iberfit_capture_worker;\nDROP FUNCTION public.iberfit_free_activity_v1(text,jsonb) RESTRICT;\nDROP FUNCTION private.cl360_gateway_v1(text,jsonb),private.cl360_canonical_v1(jsonb,uuid,uuid),private.cl360_num_v1(jsonb,numeric,numeric,integer),private.cl360_exact_v1(jsonb,text[]) RESTRICT;\nDROP TABLE private.cl360_release_v1,private.cl360_grant_v1,private.cl360_history_v1 RESTRICT;');
 if(install.includes(QA_REF)||install.includes('qa_client_id')||install.includes('m26_canary_clients_v26')||install.includes("'QA'"))throw Error('CAPTURE_PRODUCTION_QA_SCOPE_LEAK');
 return {install,rollback,manifest:{schema:'iberfit.capture.production-sql-stage.v1',projectRef,activationPerformed:false,installSha256:digest(install),rollbackSha256:digest(rollback),gatewayHash,sources:Object.fromEntries(sources)}};
}
export function stageProductionCaptureSql(options={}){
 const {install,rollback,manifest}=buildProductionCaptureSql(options);
 const dir=mkdtempSync(join(tmpdir(),'iberfit-capture-sql-production-'));
 try{
  for(const [name,bytes] of [['install-disabled.sql',install],['rollback-preuse.sql',rollback],['manifest.json',JSON.stringify(manifest,null,2)+'\n']])writeFileSync(join(dir,name),bytes,{flag:'wx',mode:0o600});
  return dir;
 }catch(e){rmSync(dir,{recursive:true,force:true});throw e}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.length!==4||process.argv[2]!=='--project-ref')throw Error('CAPTURE_SQL_USAGE');
 console.log(stageProductionCaptureSql({projectRef:process.argv[3]}));
}
