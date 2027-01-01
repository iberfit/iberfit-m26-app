-- Exact draft RPC bodies; minimal synthetic dependencies, no customer data.
BEGIN;
DO $guard$
BEGIN
 IF current_database() IS DISTINCT FROM 'iberfit_foundation_draft_rehearsal'
 OR current_setting('iberfit.foundation_fixture',true) IS DISTINCT FROM 'true'
 OR current_setting('server_version_num')::integer NOT BETWEEN 170000 AND 179999
 OR EXISTS(SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname IN ('auth','private','storage'))
 OR to_regclass('public.m26_session_drafts_v431') IS NOT NULL THEN
  RAISE EXCEPTION 'FOUNDATION_DRAFT_ISOLATION_REQUIRED'; END IF;
 IF to_regrole('anon') IS NULL THEN CREATE ROLE anon NOLOGIN; END IF;
 IF to_regrole('authenticated') IS NULL THEN CREATE ROLE authenticated NOLOGIN; END IF;
 IF to_regrole('service_role') IS NULL THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $guard$;
SET LOCAL ROLE postgres;
SET LOCAL search_path TO public,pg_catalog;
CREATE SCHEMA auth;
GRANT USAGE ON SCHEMA auth,public TO authenticated,anon,service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
CREATE TABLE public.clients(id uuid PRIMARY KEY);
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE TABLE public.fixture_profiles(user_id uuid PRIMARY KEY,client_id uuid,role text NOT NULL);
CREATE TABLE public.fixture_assignments(actor uuid,client_id uuid,active boolean);
CREATE FUNCTION public.iberfit_client_id() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT client_id FROM public.fixture_profiles WHERE user_id=auth.uid() AND role='client'
$$;
CREATE FUNCTION public.is_assigned_coach(uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.fixture_assignments a JOIN public.fixture_profiles p ON p.user_id=a.actor AND p.role='coach' WHERE a.actor=auth.uid() AND a.client_id=$1 AND a.active)
$$;
-- Explicit stand-ins; real assurance context, JSON validation and trigger
-- implementation remain outside this synthetic authorization proof.
CREATE FUNCTION public.iberfit_require_privileged_assurance_v65d() RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
 BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT 1 FROM public.fixture_profiles WHERE user_id=auth.uid() AND role IN ('coach','admin'))
 AND current_setting('iberfit.fixture_assurance',true) IS DISTINCT FROM 'verified' THEN
 RAISE EXCEPTION 'IBERFIT_PRIVILEGED_WEBAUTHN_REQUIRED' USING ERRCODE='42501'; END IF;
 END $$;
CREATE FUNCTION public.m26_json_safe_v43(jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT jsonb_typeof($1)='object' AND NOT ($1 ? 'unsafe')
$$;
CREATE TABLE public.m26_session_drafts_v431(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
 client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
 scope text NOT NULL DEFAULT 'session-builder' CHECK(scope='session-builder'),
 draft_payload jsonb NOT NULL CHECK(public.m26_json_safe_v43(draft_payload)),
 client_revision bigint NOT NULL DEFAULT 0 CHECK(client_revision>=0),
 revision bigint NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(owner_user_id,client_id,scope));
ALTER TABLE public.m26_session_drafts_v431 ENABLE ROW LEVEL SECURITY;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.m26_session_drafts_v431 TO authenticated;
CREATE POLICY m26_session_drafts_read_v431 ON public.m26_session_drafts_v431 FOR SELECT TO authenticated USING
 (owner_user_id=(SELECT auth.uid()) AND (client_id=public.iberfit_client_id() OR public.is_assigned_coach(client_id)));
CREATE POLICY m26_session_drafts_insert_v431 ON public.m26_session_drafts_v431 FOR INSERT TO authenticated WITH CHECK
 (owner_user_id=(SELECT auth.uid()) AND (client_id=public.iberfit_client_id() OR public.is_assigned_coach(client_id)));
CREATE POLICY m26_session_drafts_update_v431 ON public.m26_session_drafts_v431 FOR UPDATE TO authenticated USING
 (owner_user_id=(SELECT auth.uid()) AND (client_id=public.iberfit_client_id() OR public.is_assigned_coach(client_id))) WITH CHECK
 (owner_user_id=(SELECT auth.uid()) AND (client_id=public.iberfit_client_id() OR public.is_assigned_coach(client_id)));
CREATE POLICY m26_session_drafts_delete_v431 ON public.m26_session_drafts_v431 FOR DELETE TO authenticated USING
 (owner_user_id=(SELECT auth.uid()) AND (client_id=public.iberfit_client_id() OR public.is_assigned_coach(client_id)));
INSERT INTO public.clients VALUES ('00000000-0000-4000-8000-000000000101'),('00000000-0000-4000-8000-000000000102');
INSERT INTO auth.users VALUES ('00000000-0000-4000-8000-000000000011'),('00000000-0000-4000-8000-000000000012'),('00000000-0000-4000-8000-000000000021'),('00000000-0000-4000-8000-000000000031'),('00000000-0000-4000-8000-000000000041');
INSERT INTO public.fixture_profiles VALUES
 ('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000101','client'),
 ('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000102','client'),
 ('00000000-0000-4000-8000-000000000021',NULL,'coach'),
 ('00000000-0000-4000-8000-000000000031',NULL,'admin');
INSERT INTO public.fixture_assignments VALUES
 ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000101',true),
 ('00000000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000102',false);
-- Expected-error harness, SECURITY INVOKER, fixture only.
CREATE FUNCTION public.fixture_expect_failure(cmd text,expected text) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
 BEGIN
  BEGIN EXECUTE cmd; RAISE EXCEPTION 'FOUNDATION_DRAFT_EXPECTED_FAILURE_MISSING';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM IS DISTINCT FROM expected THEN RAISE; END IF; END;
 END $$;
GRANT EXECUTE ON FUNCTION public.fixture_expect_failure(text,text) TO authenticated;
