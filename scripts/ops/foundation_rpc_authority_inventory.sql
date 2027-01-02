with inventory as (
  select p.proname as name, pg_get_function_identity_arguments(p.oid) as args,
    p.provolatile as volatility,
    has_function_privilege('anon',p.oid,'EXECUTE') as anon,
    has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated,
    has_function_privilege('service_role',p.oid,'EXECUTE') as service_role,
    exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE') as public_execute,
    owner.rolname as owner,
    owner.rolbypassrls or owner.rolsuper as owner_bypasses_rls,
    (select c from unnest(p.proconfig) c where c like 'search_path=%') as search_path,
    encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') as definition_sha256
  from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace join pg_catalog.pg_roles owner on owner.oid=p.proowner
  where n.nspname='public' and p.prosecdef and p.prokind='f'
)
select jsonb_build_object('version',1,'count',count(*),
  'schema_usage',jsonb_build_object('anon',has_schema_privilege('anon','public','USAGE'),
      'authenticated',has_schema_privilege('authenticated','public','USAGE'),
      'service_role',has_schema_privilege('service_role','public','USAGE')),
  'functions',coalesce(jsonb_agg(to_jsonb(inventory) order by name,args),'[]'::jsonb)) as inventory
from inventory;
