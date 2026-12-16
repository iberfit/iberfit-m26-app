-- Disposable localhost PostgreSQL cluster ONLY. Never execute on hosted QA/PROD.
\set ON_ERROR_STOP on
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE SCHEMA auth;
CREATE SCHEMA private;
-- Match hosted QA: authenticated already has schema USAGE; tables remain private.
GRANT USAGE ON SCHEMA private TO authenticated;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid NOT NULL REFERENCES auth.users(id),not_after timestamptz);
CREATE TABLE public.clients(id uuid PRIMARY KEY);
CREATE TABLE public.user_profiles(user_id uuid PRIMARY KEY REFERENCES auth.users(id),client_id uuid REFERENCES public.clients(id),role text NOT NULL,display_name text NOT NULL DEFAULT 'Coach sintético');
CREATE TABLE public.client_access_v26(client_id uuid REFERENCES public.clients(id),auth_user_id uuid REFERENCES auth.users(id),status text NOT NULL);
CREATE TABLE public.m26_canary_clients_v26(client_id uuid PRIMARY KEY REFERENCES public.clients(id),active boolean NOT NULL);
CREATE TABLE public.iberfit_coach_client_assignments(id uuid PRIMARY KEY,coach_user_id uuid REFERENCES auth.users(id),client_id text,status text,starts_at date,ends_at date,revision integer);
CREATE TABLE public.client_assignments(client_id uuid REFERENCES public.clients(id),coach_user_id uuid REFERENCES auth.users(id),active boolean);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('cl360.actor',true),'')::uuid $$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('cl360.jwt',true),''),'{}')::jsonb $$;
CREATE FUNCTION public.iberfit_environment() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '{"environment":"QA"}'::jsonb $$;
CREATE FUNCTION public.iberfit_role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT role FROM public.user_profiles WHERE user_id=auth.uid() $$;
CREATE FUNCTION public.iberfit_client_id() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT client_id FROM public.user_profiles WHERE user_id=auth.uid() $$;
CREATE FUNCTION public.is_assigned_coach(c uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS(SELECT 1 FROM public.client_assignments WHERE client_id=c AND coach_user_id=auth.uid() AND active) $$;
CREATE FUNCTION public.iberfit_require_privileged_assurance_v65d() RETURNS void LANGUAGE plpgsql STABLE AS $$ BEGIN IF public.iberfit_role()='coach' AND coalesce(auth.jwt()->>'test_assurance','')<>'verified' THEN RAISE EXCEPTION 'FIXTURE_ASSURANCE_REQUIRED' USING ERRCODE='42501'; END IF; END $$;
INSERT INTO auth.users SELECT ('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid FROM generate_series(1,4) i;
INSERT INTO public.clients VALUES ('00000000-0000-4000-8000-000000000010'),('00000000-0000-4000-8000-000000000011');
INSERT INTO public.user_profiles(user_id,client_id,role) VALUES ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000010','client'),('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000011','client'),('00000000-0000-4000-8000-000000000003',null,'coach'),('00000000-0000-4000-8000-000000000004',null,'admin');
INSERT INTO auth.sessions SELECT ('00000000-0000-4000-8000-'||lpad((i+20)::text,12,'0'))::uuid,('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,now()+interval '1 hour' FROM generate_series(1,4) i;
INSERT INTO public.client_access_v26 VALUES ('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000001','activo'),('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000002','activo');
INSERT INTO public.m26_canary_clients_v26 SELECT id,true FROM public.clients;
INSERT INTO public.iberfit_coach_client_assignments VALUES ('00000000-0000-4000-8000-000000000030','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000010','active',current_date-1,null,1);
INSERT INTO public.client_assignments VALUES ('00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000003',true);
