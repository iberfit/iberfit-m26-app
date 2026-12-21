-- Record the historical activation boundary even if the current flags are later turned off.
ALTER TABLE iberfit_capture_authority.activation
 ADD COLUMN ever_opened boolean NOT NULL DEFAULT false;
CREATE FUNCTION iberfit_capture_authority.remember_activation() RETURNS trigger
 LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $body$
BEGIN
 NEW.ever_opened := OLD.ever_opened OR NEW.ever_opened OR NEW.enabled OR NEW.legacy_fenced;
 RETURN NEW;
END $body$;
CREATE TRIGGER remember_activation BEFORE UPDATE ON iberfit_capture_authority.activation
 FOR EACH ROW EXECUTE FUNCTION iberfit_capture_authority.remember_activation();
REVOKE ALL ON FUNCTION iberfit_capture_authority.remember_activation() FROM PUBLIC,anon,authenticated,service_role,iberfit_capture_worker;
DO $post$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM iberfit_capture_authority.activation WHERE singleton AND NOT enabled AND NOT legacy_fenced AND NOT ever_opened)
 OR EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='iberfit_capture_worker'
   AND (rolcanlogin OR rolinherit OR rolsuper OR rolcreaterole OR rolcreatedb OR rolreplication OR rolbypassrls))
 OR EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='iberfit_capture_login')
 OR EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m JOIN pg_catalog.pg_roles r ON r.oid=m.roleid OR r.oid=m.member
   WHERE r.rolname='iberfit_capture_worker' AND NOT (m.roleid=r.oid AND m.member=current_user::regrole
     AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option))
 OR EXISTS (SELECT 1 FROM pg_catalog.pg_namespace n CROSS JOIN (VALUES ('anon'),('authenticated'),('service_role')) a(role_name)
   WHERE n.nspname IN ('iberfit_capture_authority','iberfit_capture_broker')
   AND pg_catalog.has_schema_privilege(a.role_name,n.oid,'USAGE,CREATE'))
 OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
   CROSS JOIN (VALUES ('anon'),('authenticated'),('service_role')) a(role_name)
   WHERE n.nspname IN ('iberfit_capture_authority','iberfit_capture_broker') AND pg_catalog.has_function_privilege(a.role_name,p.oid,'EXECUTE'))
 OR EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   CROSS JOIN (VALUES ('anon'),('authenticated'),('service_role'),('iberfit_capture_worker')) a(role_name)
   WHERE n.nspname IN ('iberfit_capture_authority','iberfit_capture_broker') AND c.relkind='r'
   AND (NOT c.relrowsecurity OR pg_catalog.has_table_privilege(a.role_name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')))
 OR (SELECT count(*) FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
   WHERE n.nspname IN ('iberfit_capture_authority','iberfit_capture_broker') AND pg_catalog.has_function_privilege('iberfit_capture_worker',p.oid,'EXECUTE'))<>5
 THEN RAISE EXCEPTION 'CAPTURE_INSTALL_ISOLATION_FAILED'; END IF;
END $post$;
