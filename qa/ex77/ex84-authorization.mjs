// Source-only captures. Execute only inside the existing disposable PostgreSQL runner.
const quote=s=>"'"+String(s).replaceAll("'","''")+"'";
const identifier=s=>'"'+s.replaceAll('"','""')+'"';
const signature=x=>x.schema+'.'+x.name+'('+x.args.split(', ').filter(Boolean).map(a=>a.slice(a.indexOf(' ')+1)).join(',')+')';
export function buildAuthorizationCatalog(catalog,{variant,sha,assertSql,definitionMatches}){
 const entries=catalog[variant==='prod-hardened'?'prod':variant];
 if(!entries||entries.length!==9||catalog.tables.length!==10)throw Error('EX84_CATALOG_INCOMPLETE');
 const ordered=[...entries].sort((a,b)=>(a.schema==='private'?0:1)-(b.schema==='private'?0:1)||(['iberfit_current_role_v26','iberfit_can_access_client_v26','iberfit_canary_enabled_v26'].indexOf(a.name)+1)-(['iberfit_current_role_v26','iberfit_can_access_client_v26','iberfit_canary_enabled_v26'].indexOf(b.name)+1));
 // SQL-language function bodies require their dependencies to exist at creation.
 // private.is_assigned_coach follows private.iberfit_role in captured alphabetical order.
 const definitions=ordered.map(x=>{
  if(sha(x.definition)!==x.sha256)throw Error('EX84_SOURCE_DRIFT:'+x.name);
  return 'DO $ex84$ BEGIN EXECUTE ('+quote(JSON.stringify({definition:x.definition}))+"::jsonb->>'definition'); END $ex84$;"+'REVOKE ALL ON FUNCTION '+signature(x)+' FROM PUBLIC,anon,authenticated,service_role;'+(x.authenticated?'GRANT EXECUTE ON FUNCTION '+signature(x)+' TO authenticated;':'')+(x.anon?'GRANT EXECUTE ON FUNCTION '+signature(x)+' TO anon;':'')+(x.name==='iberfit_canary_enabled_v26'?'GRANT EXECUTE ON FUNCTION '+signature(x)+' TO service_role;':'');
 }).join('\n');
 const attest=entries.map(x=>assertSql(definitionMatches(signature(x),x.definition)+" AND has_function_privilege('anon',"+quote(signature(x))+",'EXECUTE')="+x.anon+" AND has_function_privilege('authenticated',"+quote(signature(x))+",'EXECUTE')="+x.authenticated,'EX84_CATALOG_PIN_'+x.schema+'_'+x.name)).join('\n');
 const policies=catalog.tables.map(t=>{
  const table='public.'+identifier(t.relname);
  let s='ALTER TABLE '+table+(t.rls?' ENABLE':' DISABLE')+' ROW LEVEL SECURITY;ALTER TABLE '+table+(t.force_rls?' FORCE':' NO FORCE')+' ROW LEVEL SECURITY;REVOKE ALL ON '+table+' FROM PUBLIC,anon,authenticated;';
  for(const role of ['anon','authenticated']){
   const ops=['SELECT','INSERT','UPDATE','DELETE'].filter((_,i)=>t.acl[role][i]);
   if(ops.length)s+='GRANT '+ops.join(',')+' ON '+table+' TO '+role+';';
  }
  for(const p of t.policies)s+='CREATE POLICY '+identifier(p.name)+' ON '+table+' AS '+p.permissive+' FOR '+p.cmd+' TO '+p.roles.map(identifier).join(',')+(p.using?' USING ('+p.using+')':'')+(p.check?' WITH CHECK ('+p.check+')':'')+';';
  return s;
 }).join('\n');
 return definitions+attest+policies+"SELECT set_config('ex84.variant',"+quote(variant)+",true);";
}
