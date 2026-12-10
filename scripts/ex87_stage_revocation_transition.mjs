// EX87: offline, source-pinned transition; not a migration or network client.
import {createHash} from 'node:crypto';
const sha=s=>createHash('sha256').update(s).digest('hex');
const lit=s=>"'"+String(s).replaceAll("'","''")+"'";
export const REVOCATION_PINS=Object.freeze([{"id":"private.iberfit_client_id","prod":"271c99fb0ae249f7ae965a723d37658ff37835c06425f8ba4b9e2bd850ab779f","qa":"7654bbe92744940977d5925e1cf29919dd0265edf5ca517924ddc15f5bca9f34"},{"id":"private.is_assigned_coach","prod":"865148c80061a31fd3db95fb99d54abd3332dc15856e3770373e24df80ac85ac","qa":"f61f0baa864efc77c17cf068aa9813396f5a0ecbe1de4a2407e97d8d9e30d85c"},{"id":"public.iberfit_canary_enabled_v26","prod":"d58ebff62a70180fc18a83ccd951c944ead1758490d784e3df287023c2fb1a4b","qa":"63f9ee3b08b98400897f27669eb9ca60c6cdc8137e6992538c26d790c3c738b8"}]);
function signature(x){return x.schema+'.'+x.name+'('+x.args.split(', ').filter(Boolean).map(a=>a.slice(a.indexOf(' ')+1)).join(',')+')';}
export function buildRevocationTransition(catalog,{direction='apply',fixture=false}={}){
 if(!['apply','rollback'].includes(direction))throw Error('EX87_DIRECTION_INVALID');
 const source=direction==='apply'?'prod':'qa',target=direction==='apply'?'qa':'prod';
 const entries=REVOCATION_PINS.map(pin=>{
  const before=catalog[source].find(x=>x.schema+'.'+x.name===pin.id),after=catalog[target].find(x=>x.schema+'.'+x.name===pin.id);
  if(!before||!after||sha(before.definition)!==pin[source]||sha(after.definition)!==pin[target]||signature(before)!==signature(after))throw Error('EX87_SOURCE_DRIFT:'+pin.id);
  return {fn:signature(before),before,after,pin};
 });
 const owner=fixture?'supabase_admin':'postgres';
 const checks=entries.map(({fn,pin})=>`IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure(${lit(fn)}) AND pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(p.oid),'UTF8')),'hex')=${lit(pin[source])} AND pg_catalog.pg_get_userbyid(p.proowner)=${lit(owner)} AND p.prosecdef AND p.provolatile='s' AND p.proconfig=ARRAY['search_path=""'] AND NOT pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') AND pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')=${pin.id==='public.iberfit_canary_enabled_v26'} AND NOT EXISTS(SELECT 1 FROM pg_catalog.aclexplode(COALESCE(p.proacl,pg_catalog.acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')) THEN RAISE EXCEPTION 'EX87_PRECONDITION_FAILED: %',${lit(fn)} USING ERRCODE='42501'; END IF;`).join('\n');
 const fingerprints=entries.map(({fn})=>`(SELECT pg_catalog.jsonb_build_object('oid',p.oid,'owner',p.proowner,'acl',p.proacl::text,'config',p.proconfig,'definer',p.prosecdef,'volatility',p.provolatile,'returnType',p.prorettype,'argTypes',p.proargtypes::text) FROM pg_catalog.pg_proc p WHERE p.oid=pg_catalog.to_regprocedure(${lit(fn)}))`).join(',');
 const changes=entries.map(({after})=>'EXECUTE ('+lit(JSON.stringify({definition:after.definition}))+"::jsonb->>'definition');").join('\n');
 const post=entries.map(({fn,pin})=>`IF pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure(${lit(fn)})),'UTF8')),'hex') IS DISTINCT FROM ${lit(pin[target])} THEN RAISE EXCEPTION 'EX87_TARGET_DRIFT: %',${lit(fn)}; END IF;`).join('\n');
 return `DO $ex87$
 DECLARE v_before jsonb; v_after jsonb;
 BEGIN
  IF (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='environment') IS DISTINCT FROM 'PRODUCTION' OR current_user IS DISTINCT FROM ${lit(owner)} THEN RAISE EXCEPTION 'EX87_WRONG_ENVIRONMENT_OR_OWNER' USING ERRCODE='42501'; END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('iberfit-ex87-revocation-transition',0));
  ${checks}
  v_before:=pg_catalog.jsonb_build_array(${fingerprints});
  ${changes}
  ${post}
  v_after:=pg_catalog.jsonb_build_array(${fingerprints});
  IF v_before IS DISTINCT FROM v_after THEN RAISE EXCEPTION 'EX87_SECURITY_ATTRIBUTES_CHANGED'; END IF;
 END $ex87$;`;
}
