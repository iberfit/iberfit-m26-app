-- Metadata only. No user rows, function bodies, credentials or ACL text.
-- Lexical matches are review candidates, not a complete call graph.
WITH roots AS (
 SELECT p.oid FROM pg_catalog.pg_proc p
 JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 WHERE (n.nspname,p.proname,pg_catalog.pg_get_function_identity_arguments(p.oid)) IN
 (('private','iberfit_client_id',''),('private','is_assigned_coach','target_client uuid'),
  ('public','iberfit_canary_enabled_v26','p_client_id uuid'))
), policy_refs AS (
 SELECT DISTINCT n.nspname AS schema,c.relname AS relation,p.polname AS policy
 FROM pg_catalog.pg_depend d JOIN pg_catalog.pg_policy p ON d.classid='pg_policy'::regclass AND d.objid=p.oid
 JOIN pg_catalog.pg_class c ON c.oid=p.polrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE d.refclassid='pg_proc'::regclass AND d.refobjid IN (SELECT oid FROM roots)
), candidates AS (
 SELECT n.nspname AS schema,p.proname AS name,
 pg_catalog.pg_get_function_identity_arguments(p.oid) AS args,
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(p.oid),'UTF8')),'hex') AS sha,
 pg_catalog.pg_get_userbyid(p.proowner) AS owner,
 p.prosecdef AS definer,p.provolatile::text AS volatility,l.lanname AS language,
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(coalesce(
  (SELECT jsonb_agg(jsonb_build_array(grantor,grantee,privilege_type,is_grantable)
    ORDER BY grantor,grantee,privilege_type,is_grantable)
   FROM (SELECT pg_catalog.pg_get_userbyid(x.grantor) AS grantor,
     CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(x.grantee) END AS grantee,
     x.privilege_type,x.is_grantable
     FROM pg_catalog.aclexplode(coalesce(p.proacl,pg_catalog.acldefault('f',p.proowner))) x) grants
  ),'[]'::jsonb)::text,'UTF8')),'hex') AS acl_sha,
 pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE') AS anon,
 pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated,
 pg_catalog.has_function_privilege('service_role',p.oid,'EXECUTE') AS service_role,
 p.prosrc ~* '\miberfit_client_id\M[[:space:]]*\(' AS client_call_hint,
 p.prosrc ~* '\mis_assigned_coach\M[[:space:]]*\(' AS assignment_call_hint,
 p.prosrc ~* '\miberfit_canary_enabled_v26\M[[:space:]]*\(' AS canary_call_hint,
 p.prosrc ~* '\m(INSERT|UPDATE|DELETE|TRUNCATE|MERGE|EXECUTE|CALL)\M' AS mutation_or_dynamic_hint,
 p.prosrc ~* '\m(auth[[:space:]]*\.[[:space:]]*jwt|user_metadata|app_metadata|request\.jwt)\M' AS jwt_hint
 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
 JOIN pg_catalog.pg_language l ON l.oid=p.prolang
 WHERE n.nspname IN ('public','private') AND p.prokind='f' AND p.oid NOT IN (SELECT oid FROM roots)
 AND p.prosrc ~* '\m(iberfit_client_id|is_assigned_coach|iberfit_canary_enabled_v26)\M'
)
SELECT jsonb_build_object('version',1,'roots',(SELECT count(*) FROM roots),
 'policy_edges',(SELECT count(*) FROM policy_refs),
 'policy_digest',(SELECT pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
  coalesce(jsonb_agg(to_jsonb(p) ORDER BY schema,relation,policy),'[]'::jsonb)::text,'UTF8')),'hex') FROM policy_refs p),
 'routines',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY schema,name,args),'[]'::jsonb) FROM candidates r)
) AS inventory;
