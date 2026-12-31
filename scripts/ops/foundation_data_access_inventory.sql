-- Read-only metadata only. No user rows, policy expressions or view bodies in output.
WITH relation_rows AS (
  SELECT n.nspname AS schema,c.relname AS name,c.relkind::text AS kind,
    c.relrowsecurity AS rls,c.relforcerowsecurity AS forced,
    pg_catalog.pg_get_userbyid(c.relowner) AS owner,
    coalesce('security_invoker=true'=ANY(c.reloptions),false) AS invoker,
    CASE WHEN c.relkind IN ('v','m') THEN
      pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_viewdef(c.oid),'UTF8')),'hex')
      ELSE NULL END AS view_sha256,
    (SELECT jsonb_object_agg(role, (SELECT coalesce(sum(bit),0) FROM
       (VALUES ('SELECT',1),('INSERT',2),('UPDATE',4),('DELETE',8),
               ('TRUNCATE',16),('REFERENCES',32),('TRIGGER',64),('MAINTAIN',128)) AS p(privilege,bit)
       WHERE pg_catalog.has_table_privilege(role,c.oid,privilege)))
     FROM (VALUES ('anon'),('authenticated'),('service_role')) AS r(role)) AS table_grants,
    (SELECT jsonb_object_agg(role, (SELECT coalesce(sum(bit),0) FROM
       (VALUES ('SELECT',1),('INSERT',2),('UPDATE',4),('REFERENCES',32)) AS p(privilege,bit)
       WHERE pg_catalog.has_any_column_privilege(role,c.oid,privilege)))
     FROM (VALUES ('anon'),('authenticated'),('service_role')) AS r(role)) AS any_column_grants,
    (SELECT jsonb_object_agg(role,jsonb_build_object(
       'direct',coalesce((SELECT sum(DISTINCT CASE x.privilege_type WHEN 'REFERENCES' THEN 32 WHEN 'TRIGGER' THEN 64 WHEN 'MAINTAIN' THEN 128 END)
          FROM pg_catalog.aclexplode(c.relacl) x WHERE x.grantee=pg_catalog.to_regrole(role)::oid
          AND x.privilege_type IN ('REFERENCES','TRIGGER','MAINTAIN')),0),
       'unsafe_grant',EXISTS(SELECT 1 FROM pg_catalog.aclexplode(c.relacl) x
          WHERE x.grantee=pg_catalog.to_regrole(role)::oid AND x.privilege_type IN ('REFERENCES','TRIGGER','MAINTAIN')
            AND (x.is_grantable OR x.grantor<>c.relowner)),
       'column_references',EXISTS(SELECT 1 FROM pg_catalog.pg_attribute a
          CROSS JOIN LATERAL pg_catalog.aclexplode(a.attacl) x
          WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
            AND x.grantee=pg_catalog.to_regrole(role)::oid AND x.privilege_type='REFERENCES')))
      FROM (VALUES ('anon'),('authenticated')) AS r(role)) AS direct_ddl,
    pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(coalesce((
      SELECT jsonb_agg(jsonb_build_array(a.attname,
         (SELECT jsonb_agg(jsonb_build_array(grantor,grantee,privilege_type,is_grantable)
              ORDER BY grantor,grantee,privilege_type,is_grantable)
          FROM (SELECT pg_catalog.pg_get_userbyid(x.grantor) AS grantor,
                       CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(x.grantee) END AS grantee,
                       x.privilege_type,x.is_grantable
                FROM pg_catalog.aclexplode(a.attacl) x) grants))
          ORDER BY a.attnum)
      FROM pg_catalog.pg_attribute a WHERE a.attrelid=c.oid AND a.attnum>0
        AND NOT a.attisdropped AND a.attacl IS NOT NULL
    ),'[]'::jsonb)::text,'UTF8')),'hex') AS column_acl_sha256,
    pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(coalesce((
      SELECT jsonb_agg(jsonb_build_array(grantor,grantee,privilege_type,is_grantable)
        ORDER BY grantor,grantee,privilege_type,is_grantable)
      FROM (SELECT pg_catalog.pg_get_userbyid(x.grantor) AS grantor,
              CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(x.grantee) END AS grantee,
              x.privilege_type,x.is_grantable
            FROM pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) x) grants
    ),'[]'::jsonb)::text,'UTF8')),'hex') AS table_acl_sha256,
    pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(coalesce((
      SELECT jsonb_agg(jsonb_build_array(grantor,grantee,privilege_type,is_grantable)
        ORDER BY grantor,grantee,privilege_type,is_grantable)
      FROM (SELECT pg_catalog.pg_get_userbyid(x.grantor) AS grantor,
              CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(x.grantee) END AS grantee,
              x.privilege_type,x.is_grantable
            FROM pg_catalog.aclexplode(coalesce(c.relacl,pg_catalog.acldefault('r',c.relowner))) x) grants
      WHERE NOT (n.nspname='public' AND grantee IN ('anon','authenticated') AND privilege_type IN ('REFERENCES','TRIGGER','MAINTAIN'))
    ),'[]'::jsonb)::text,'UTF8')),'hex') AS retained_acl_sha256
  FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname IN ('public','auth','storage') AND c.relkind IN ('r','p','v','m','f')
), policy_rows AS (
 SELECT n.nspname AS schema,c.relname AS relation,p.polname AS name,p.polcmd::text AS command,
   p.polpermissive AS permissive,
   EXISTS(SELECT 1 FROM unnest(p.polroles) r WHERE CASE WHEN r=0 THEN true ELSE pg_catalog.pg_has_role('anon',r,'USAGE') END) AS anon,
   EXISTS(SELECT 1 FROM unnest(p.polroles) r WHERE CASE WHEN r=0 THEN true ELSE pg_catalog.pg_has_role('authenticated',r,'USAGE') END) AS authenticated,
   coalesce(pg_catalog.pg_get_expr(p.polqual,p.polrelid),'true')='true' AS using_unconditional,
   coalesce(pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid),pg_catalog.pg_get_expr(p.polqual,p.polrelid),'true')='true' AS check_unconditional,
   (coalesce(pg_catalog.pg_get_expr(p.polqual,p.polrelid),'')||' '||
      coalesce(pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid),'')) ~* 'user_metadata|auth\.role\(' AS legacy_auth_hint,
   pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(jsonb_build_object(
     'roles',(SELECT jsonb_agg(role ORDER BY role) FROM
          (SELECT CASE WHEN r=0 THEN 'PUBLIC' ELSE pg_catalog.pg_get_userbyid(r) END AS role FROM unnest(p.polroles) r) roles),
     'using',pg_catalog.pg_get_expr(p.polqual,p.polrelid),
     'check',pg_catalog.pg_get_expr(p.polwithcheck,p.polrelid)
    )::text,'UTF8')),'hex') AS policy_sha256
 FROM pg_catalog.pg_policy p JOIN pg_catalog.pg_class c ON c.oid=p.polrelid
 JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname IN ('public','auth','storage')
), role_rows AS (
 SELECT r.rolname AS name,r.rolsuper AS superuser,r.rolbypassrls AS bypass_rls,
   r.rolcreaterole AS create_role,r.rolcreatedb AS create_db,r.rolreplication AS replication,
   (SELECT jsonb_object_agg(s,jsonb_build_object('usage',pg_catalog.has_schema_privilege(r.rolname,s,'USAGE'),
       'create',pg_catalog.has_schema_privilege(r.rolname,s,'CREATE')))
       FROM (VALUES ('public'),('auth'),('storage')) schemas(s)) AS schemas
 FROM pg_catalog.pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role')
), bucket_rows AS (
 SELECT id AS name,public,file_size_limit,ARRAY(SELECT DISTINCT v FROM unnest(allowed_mime_types) v ORDER BY v) AS mime_types,
   allowed_mime_types IS NULL AS mime_unrestricted FROM storage.buckets
)
SELECT jsonb_build_object('version',1,
  'counts',jsonb_build_object('relations',(SELECT count(*) FROM relation_rows),'policies',(SELECT count(*) FROM policy_rows),
      'roles',(SELECT count(*) FROM role_rows),'buckets',(SELECT count(*) FROM bucket_rows)),
  'relations',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY schema,name),'[]'::jsonb) FROM relation_rows r),
  'policies',(SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY schema,relation,name),'[]'::jsonb) FROM policy_rows p),
  'roles',(SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY name),'[]'::jsonb) FROM role_rows r),
  'buckets',(SELECT coalesce(jsonb_agg(to_jsonb(b) ORDER BY name),'[]'::jsonb) FROM bucket_rows b)
) AS inventory;
