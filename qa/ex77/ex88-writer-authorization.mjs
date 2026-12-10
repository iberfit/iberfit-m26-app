// EX88: attest public entry points and the actual effective EXECUTE privileges.
const lit=s=>"'"+String(s).replaceAll("'","''")+"'";
const signature=x=>x.schema+'.'+x.name+'('+x.args.split(', ').filter(Boolean).map(a=>a.slice(a.indexOf(' ')+1)).join(',')+')';
export function installWriterGateway(catalog,{sha,assertSql,definitionMatches}){
 if(catalog.gateways.length!==2||catalog.acl.length!==19)throw Error('EX88_CATALOG_INCOMPLETE');
 const pins={'iberfit_occurrence_api_u60_v1':'b778ac33a807b4aa038614013f9f84b3e15a56c835104aa6ad870660aec177a1','iberfit_occurrence_api_v1':'3f02c5827f3d6708ae3a5f0e3a9fd6d44ed744e486412b823cdb693fb1467819'};
 const definitions=[...catalog.gateways].sort((a,b)=>a.name==='iberfit_occurrence_api_v1'?-1:1).map(x=>{
  if(sha(x.definition)!==pins[x.name]||x.sha256!==pins[x.name])throw Error('EX88_GATEWAY_SOURCE_DRIFT');
  return 'DO $ex88$ BEGIN EXECUTE ('+lit(JSON.stringify({definition:x.definition}))+"::jsonb->>'definition'); END $ex88$;"+assertSql(definitionMatches(signature(x),x.definition),'EX88_GATEWAY_PIN_'+x.name);
 }).join('\n');
 const acl=catalog.acl.map(x=>{
  const fn=signature(x);
  let sql='REVOKE ALL ON FUNCTION '+fn+' FROM PUBLIC,anon,authenticated,service_role;';
  for(const [role,field] of [['anon','anon'],['authenticated','authenticated'],['service_role','service']])if(x[field])sql+='GRANT EXECUTE ON FUNCTION '+fn+' TO '+role+';';
  return sql+assertSql([['anon','anon'],['authenticated','authenticated'],['service_role','service']].map(([role,field])=>'has_function_privilege('+lit(role)+','+lit(fn)+",'EXECUTE')="+x[field]).join(' AND '),'EX88_ACL_'+x.name);
 }).join('\n');
 return definitions+acl;
}
