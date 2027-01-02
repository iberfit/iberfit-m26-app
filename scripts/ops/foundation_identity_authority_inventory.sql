-- Scoped metadata only: exact 9-routine authorization chain; no body/claim/user rows.
WITH routines AS (
 SELECT n.nspname AS schema,p.proname AS name,pg_catalog.pg_get_function_identity_arguments(p.oid) AS args,
   pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(p.oid),'UTF8')),'hex') AS sha,
   pg_catalog.pg_get_userbyid(p.proowner) AS owner,p.prosecdef AS definer,p.provolatile::text AS volatility,
   p.proconfig AS configuration,
   ARRAY(SELECT a::text FROM unnest(p.proacl) a ORDER BY a::text) AS acl,
   jsonb_build_object('anon',pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE'),
     'authenticated',pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE'),
     'service_role',pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE')) AS grants
 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 WHERE p.prokind='f' AND (
    (n.nspname='private' AND p.proname IN('iberfit_client_id','iberfit_role','is_assigned_coach'))
    OR (n.nspname='public' AND p.proname IN('iberfit_client_id','iberfit_role','is_assigned_coach',
       'iberfit_current_role_v26','iberfit_can_access_client_v26','iberfit_canary_enabled_v26')))
)
SELECT jsonb_build_object('version',1,'count',count(*),'routines',coalesce(jsonb_agg(to_jsonb(routines) ORDER BY schema,name,args),'[]'::jsonb)) AS inventory
FROM routines;
