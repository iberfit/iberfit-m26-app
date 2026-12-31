-- Only generated into a fresh, networkless PG17 database, never a hosted target.
BEGIN;
DO $guard$
BEGIN
 IF current_database()<>'iberfit_foundation_identity_rehearsal'
 OR current_setting('iberfit.foundation_fixture',true) IS DISTINCT FROM 'true'
 OR current_setting('server_version_num')::integer<170000
 OR EXISTS(SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname IN('private','auth','storage'))
 OR to_regclass('public.user_profiles') IS NOT NULL THEN
   RAISE EXCEPTION 'FOUNDATION_IDENTITY_ISOLATION_REQUIRED';
 END IF;
 IF to_regrole('postgres') IS NULL THEN RAISE EXCEPTION 'FOUNDATION_IDENTITY_OWNER_MISSING'; END IF;
 IF to_regrole('anon') IS NULL THEN CREATE ROLE anon NOLOGIN; END IF;
 IF to_regrole('authenticated') IS NULL THEN CREATE ROLE authenticated NOLOGIN; END IF;
 IF to_regrole('service_role') IS NULL THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END
$guard$;
SET LOCAL ROLE postgres;
SET LOCAL search_path TO public,pg_catalog;
CREATE SCHEMA private;
CREATE SCHEMA auth;
CREATE SCHEMA storage;
GRANT USAGE ON SCHEMA public,auth,storage TO anon,authenticated,service_role;
GRANT USAGE ON SCHEMA private TO authenticated,service_role;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)
$$;
CREATE TYPE public.iberfit_role AS ENUM ('client','coach','admin');
CREATE TYPE public.publication_status AS ENUM ('borrador','publicado');
CREATE TABLE public.user_profiles(user_id uuid PRIMARY KEY,role public.iberfit_role NOT NULL,client_id uuid);
CREATE TABLE public.client_assignments(client_id uuid NOT NULL,coach_user_id uuid NOT NULL,active boolean NOT NULL);
CREATE TABLE public.m26_canary_clients_v26(client_id uuid PRIMARY KEY,active boolean NOT NULL);
CREATE TABLE public.clients(id uuid PRIMARY KEY);
CREATE TABLE public.client_app_profiles(id integer PRIMARY KEY,client_id uuid,created_by uuid,status public.publication_status);
CREATE TABLE public.documents(id integer PRIMARY KEY,client_id uuid,status public.publication_status,audience text,storage_path text);
CREATE TABLE public.m26_training_sessions_v43(id integer PRIMARY KEY,client_id uuid,created_by uuid,status text);
CREATE TABLE public.appointments(id integer PRIMARY KEY,client_id uuid);
CREATE TABLE public.coach_private_notes_v26(id integer PRIMARY KEY,client_id uuid);
CREATE TABLE public.command_events_v26(id integer PRIMARY KEY,client_id uuid,entity_type text);
CREATE TABLE storage.objects(id integer PRIMARY KEY,bucket_id text,name text);
-- Wholly synthetic UUIDs, status and content; no customer records or real JWTs.
INSERT INTO public.user_profiles VALUES
 ('00000000-0000-4000-8000-000000000011','client','00000000-0000-4000-8000-000000000101'),
 ('00000000-0000-4000-8000-000000000012','client','00000000-0000-4000-8000-000000000102'),
 ('00000000-0000-4000-8000-000000000021','coach',NULL),
 ('00000000-0000-4000-8000-000000000022','coach',NULL),
 ('00000000-0000-4000-8000-000000000031','admin',NULL);
INSERT INTO public.client_assignments VALUES
 ('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000021',true),
 ('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000021',false),
 ('00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000022',true);
INSERT INTO public.m26_canary_clients_v26 VALUES
 ('00000000-0000-4000-8000-000000000101',true),
 ('00000000-0000-4000-8000-000000000102',true),
 ('00000000-0000-4000-8000-000000000103',false);
INSERT INTO public.clients VALUES
 ('00000000-0000-4000-8000-000000000101'),('00000000-0000-4000-8000-000000000102'),('00000000-0000-4000-8000-000000000103');
INSERT INTO public.client_app_profiles VALUES
 (1,'00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000021','publicado'),
 (2,'00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000022','publicado'),
 (3,'00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000021','borrador');
INSERT INTO public.documents VALUES
 (1,'00000000-0000-4000-8000-000000000101','publicado','cliente','00000000-0000-4000-8000-000000000101/published.pdf'),
 (2,'00000000-0000-4000-8000-000000000102','publicado','cliente','00000000-0000-4000-8000-000000000102/published.pdf'),
 (3,'00000000-0000-4000-8000-000000000101','borrador','cliente','00000000-0000-4000-8000-000000000101/draft.pdf'),
 (4,'00000000-0000-4000-8000-000000000101','publicado','coach','00000000-0000-4000-8000-000000000101/private.pdf');
INSERT INTO public.m26_training_sessions_v43 VALUES
 (1,'00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000011','confirmed'),
 (2,'00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000012','confirmed'),
 (3,'00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000021','draft');
INSERT INTO public.appointments VALUES (1,'00000000-0000-4000-8000-000000000101'),(2,'00000000-0000-4000-8000-000000000102'),(3,'00000000-0000-4000-8000-000000000103');
INSERT INTO public.coach_private_notes_v26 VALUES (1,'00000000-0000-4000-8000-000000000101'),(2,'00000000-0000-4000-8000-000000000102');
INSERT INTO public.command_events_v26 VALUES
 (1,'00000000-0000-4000-8000-000000000101','session'),(2,'00000000-0000-4000-8000-000000000102','session'),
 (3,'00000000-0000-4000-8000-000000000101','private_note'),(4,'00000000-0000-4000-8000-000000000101','intelligence');
INSERT INTO storage.objects VALUES
 (1,'iberfit-documents-private','00000000-0000-4000-8000-000000000101/published.pdf'),
 (2,'iberfit-documents-private','00000000-0000-4000-8000-000000000102/published.pdf'),
 (3,'iberfit-documents-private','00000000-0000-4000-8000-000000000101/draft.pdf'),
 (4,'iberfit-documents-private','00000000-0000-4000-8000-000000000101/private.pdf');
