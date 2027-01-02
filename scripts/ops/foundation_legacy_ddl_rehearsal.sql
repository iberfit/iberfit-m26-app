-- Synthetic PostgreSQL 17 only. Never run against a hosted or restored customer database.
-- This fixture tests privilege semantics, not IBERFIT production-role policies.
BEGIN;
DO $guard$
BEGIN
 IF current_database()<>'iberfit_foundation_acl_rehearsal'
    OR current_setting('iberfit.foundation_fixture',true) IS DISTINCT FROM 'true'
    OR current_setting('server_version_num')::integer<170000 THEN
   RAISE EXCEPTION 'FOUNDATION_ACL_FIXTURE_ISOLATION_REQUIRED';
 END IF;
END
$guard$;
CREATE ROLE foundation_fixture_anon NOLOGIN;
CREATE ROLE foundation_fixture_auth NOLOGIN;
GRANT USAGE ON SCHEMA public TO foundation_fixture_anon,foundation_fixture_auth;
CREATE TABLE public.foundation_fixture_clients(
  id integer PRIMARY KEY, client_actor text NOT NULL, coach_actor text NOT NULL, admin_actor text NOT NULL);
CREATE TABLE public.foundation_fixture_sessions(
  id integer PRIMARY KEY, client_id integer NOT NULL REFERENCES public.foundation_fixture_clients(id),
  content text NOT NULL, revision integer NOT NULL DEFAULT 0);
INSERT INTO public.foundation_fixture_clients VALUES (1,'client-a','coach-a','admin-a'),(2,'client-b','coach-b','admin-b');
INSERT INTO public.foundation_fixture_sessions VALUES (1,1,'synthetic-a',0),(2,2,'synthetic-b',0);
CREATE FUNCTION public.foundation_fixture_revision() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $fn$
BEGIN NEW.revision:=OLD.revision+1; RETURN NEW; END
$fn$;
CREATE TRIGGER foundation_existing_revision BEFORE UPDATE ON public.foundation_fixture_sessions
FOR EACH ROW EXECUTE FUNCTION public.foundation_fixture_revision();
ALTER TABLE public.foundation_fixture_clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.foundation_fixture_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY foundation_client_scope ON public.foundation_fixture_clients
FOR SELECT TO foundation_fixture_auth
USING(current_setting('iberfit.fixture_actor',true) IN(client_actor,coach_actor,admin_actor));
CREATE POLICY foundation_session_scope ON public.foundation_fixture_sessions
FOR ALL TO foundation_fixture_auth
USING(EXISTS(SELECT 1 FROM public.foundation_fixture_clients c WHERE c.id=client_id))
WITH CHECK(EXISTS(SELECT 1 FROM public.foundation_fixture_clients c WHERE c.id=client_id));
GRANT SELECT,REFERENCES,TRIGGER,MAINTAIN ON public.foundation_fixture_clients TO foundation_fixture_auth;
GRANT SELECT,INSERT,UPDATE,DELETE,REFERENCES,TRIGGER,MAINTAIN ON public.foundation_fixture_sessions TO foundation_fixture_anon,foundation_fixture_auth;
GRANT EXECUTE ON FUNCTION public.foundation_fixture_revision() TO foundation_fixture_auth;

-- Baseline must actually contain each targeted privilege.
DO $before$
BEGIN
 IF NOT has_table_privilege('foundation_fixture_auth','public.foundation_fixture_sessions','TRIGGER')
 OR NOT has_table_privilege('foundation_fixture_auth','public.foundation_fixture_sessions','REFERENCES')
 OR NOT has_table_privilege('foundation_fixture_auth','public.foundation_fixture_sessions','MAINTAIN')
 OR NOT has_table_privilege('foundation_fixture_anon','public.foundation_fixture_sessions','TRIGGER') THEN
   RAISE EXCEPTION 'FOUNDATION_FIXTURE_INCOMPLETE';
 END IF;
END
$before$;
SET LOCAL ROLE foundation_fixture_auth;
SELECT set_config('iberfit.fixture_actor','client-a',true);
DO $before_rls$
BEGIN
 IF (SELECT count(*) FROM public.foundation_fixture_sessions)<>1
    OR EXISTS(SELECT 1 FROM public.foundation_fixture_sessions WHERE client_id=2) THEN
    RAISE EXCEPTION 'FOUNDATION_FIXTURE_BASE_RLS';
 END IF;
END
$before_rls$;
RESET ROLE;

-- Only target existing direct grants. No CASCADE, no blanket DML revocation.
REVOKE REFERENCES,TRIGGER,MAINTAIN ON public.foundation_fixture_clients FROM foundation_fixture_auth RESTRICT;
REVOKE REFERENCES,TRIGGER,MAINTAIN ON public.foundation_fixture_sessions FROM foundation_fixture_anon,foundation_fixture_auth RESTRICT;
DO $after$
DECLARE r text; privilege text;
BEGIN
 FOREACH r IN ARRAY ARRAY['foundation_fixture_anon','foundation_fixture_auth'] LOOP
   FOREACH privilege IN ARRAY ARRAY['REFERENCES','TRIGGER','MAINTAIN'] LOOP
     IF has_table_privilege(r,'public.foundation_fixture_sessions',privilege)
       OR has_table_privilege(r,'public.foundation_fixture_clients',privilege) THEN
       RAISE EXCEPTION 'FOUNDATION_FIXTURE_GRANT_REMAINED';
     END IF;
   END LOOP;
   FOREACH privilege IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE'] LOOP
     IF NOT has_table_privilege(r,'public.foundation_fixture_sessions',privilege) THEN
       RAISE EXCEPTION 'FOUNDATION_FIXTURE_DML_GRANT_LOST';
     END IF;
   END LOOP;
 END LOOP;
END
$after$;
SET LOCAL ROLE foundation_fixture_auth;
DO $roles$
DECLARE actor text; affected integer;
BEGIN
 FOREACH actor IN ARRAY ARRAY['client-a','coach-a','admin-a'] LOOP
   PERFORM set_config('iberfit.fixture_actor',actor,true);
   IF (SELECT count(*) FROM public.foundation_fixture_sessions)<>1
      OR EXISTS(SELECT 1 FROM public.foundation_fixture_sessions WHERE client_id=2) THEN
      RAISE EXCEPTION 'FOUNDATION_FIXTURE_TENANT_READ_FAILED';
   END IF;
   UPDATE public.foundation_fixture_sessions SET content=actor WHERE client_id=2;
   GET DIAGNOSTICS affected=ROW_COUNT;
   IF affected<>0 THEN RAISE EXCEPTION 'FOUNDATION_FIXTURE_TENANT_WRITE_FAILED'; END IF;
   BEGIN
     UPDATE public.foundation_fixture_sessions SET client_id=2 WHERE id=1;
     RAISE EXCEPTION 'FOUNDATION_FIXTURE_REASSIGNMENT_ALLOWED';
   EXCEPTION WHEN insufficient_privilege THEN NULL;
   END;
 END LOOP;
 PERFORM set_config('iberfit.fixture_actor','client-b',true);
 IF (SELECT count(*) FROM public.foundation_fixture_sessions)<>1 OR
    EXISTS(SELECT 1 FROM public.foundation_fixture_sessions WHERE client_id=1) THEN
   RAISE EXCEPTION 'FOUNDATION_FIXTURE_REVERSE_ISOLATION_FAILED';
 END IF;
 PERFORM set_config('iberfit.fixture_actor','coach-a',true);
 UPDATE public.foundation_fixture_sessions SET content='updated' WHERE id=1;
 IF (SELECT revision FROM public.foundation_fixture_sessions WHERE id=1)<>1 THEN
   RAISE EXCEPTION 'FOUNDATION_FIXTURE_EXISTING_TRIGGER_FAILED';
 END IF;
 INSERT INTO public.foundation_fixture_sessions(id,client_id,content) VALUES(3,1,'new');
 DELETE FROM public.foundation_fixture_sessions WHERE id=3;
 BEGIN
   EXECUTE 'CREATE TRIGGER foundation_forbidden BEFORE UPDATE ON public.foundation_fixture_sessions FOR EACH ROW EXECUTE FUNCTION public.foundation_fixture_revision()';
   RAISE EXCEPTION 'FOUNDATION_FIXTURE_NEW_TRIGGER_ALLOWED';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
END
$roles$;
RESET ROLE;
SET LOCAL ROLE foundation_fixture_anon;
DO $anon$
BEGIN
 IF (SELECT count(*) FROM public.foundation_fixture_sessions)<>0 THEN
   RAISE EXCEPTION 'FOUNDATION_FIXTURE_ANON_ACCESS';
 END IF;
END
$anon$;
RESET ROLE;
DO $integrity$
BEGIN
 BEGIN
   INSERT INTO public.foundation_fixture_sessions(id,client_id,content) VALUES(4,999,'bad-fk');
   RAISE EXCEPTION 'FOUNDATION_FIXTURE_EXISTING_FK_FAILED';
 EXCEPTION WHEN foreign_key_violation THEN NULL;
 END;
 IF (SELECT count(*) FROM public.foundation_fixture_sessions)<>2 OR
    NOT EXISTS(SELECT 1 FROM public.foundation_fixture_sessions WHERE id=2 AND content='synthetic-b' AND revision=0) THEN
   RAISE EXCEPTION 'FOUNDATION_FIXTURE_OTHER_TENANT_CHANGED';
 END IF;
END
$integrity$;
SELECT 'FOUNDATION_ACL_DML_RLS_EXISTING_TRIGGER_FK_SYNTHETIC_PASS' AS evidence;
ROLLBACK;
