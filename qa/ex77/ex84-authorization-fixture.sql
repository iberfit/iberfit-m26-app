-- EX84: synthetic principal data; actual policy predicates and helper definitions installed by runner.
CREATE TYPE public.iberfit_role AS ENUM ('client','coach','admin');
CREATE TABLE public.user_profiles(user_id uuid PRIMARY KEY,role public.iberfit_role,client_id uuid);
CREATE TABLE public.client_assignments(client_id uuid,coach_user_id uuid,active boolean,PRIMARY KEY(client_id,coach_user_id));
CREATE TABLE public.m26_canary_clients_v26(client_id uuid PRIMARY KEY,active boolean);
CREATE TABLE public.command_operation_identities_v26(operation_id uuid PRIMARY KEY,client_id uuid);
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('ex84.jwt',true),''),'{}')::jsonb $$;
GRANT USAGE ON SCHEMA public,private,auth TO authenticated,anon;
GRANT EXECUTE ON FUNCTION auth.uid(),auth.jwt() TO authenticated,anon;
DROP FUNCTION public.iberfit_current_role_v26();
DROP FUNCTION public.iberfit_can_access_client_v26(uuid);
DROP FUNCTION public.iberfit_canary_enabled_v26(uuid);
INSERT INTO public.user_profiles VALUES
 ('50000000-0000-4000-8000-000000000084','client','10000000-0000-4000-8000-000000000084'),
 ('50000000-0000-4000-8000-000000000085','coach',NULL),
 ('50000000-0000-4000-8000-000000000086','admin',NULL),
 ('50000000-0000-4000-8000-000000000087','coach',NULL);
INSERT INTO public.client_assignments VALUES
 ('10000000-0000-4000-8000-000000000084','50000000-0000-4000-8000-000000000085',true),
 ('10000000-0000-4000-8000-000000000085','50000000-0000-4000-8000-000000000085',false);
INSERT INTO public.m26_canary_clients_v26 VALUES
 ('10000000-0000-4000-8000-000000000084',true),('10000000-0000-4000-8000-000000000085',true);
INSERT INTO public.session_executions(id,client_id,session_id,revision,execution_status,summary) VALUES
 ('40000000-0000-4000-8000-000000000084','10000000-0000-4000-8000-000000000084','20000000-0000-4000-8000-000000000084',1,'activa','{"preparationResults":[{"reps":10}]}'),
 ('40000000-0000-4000-8000-000000000085','10000000-0000-4000-8000-000000000085','20000000-0000-4000-8000-000000000085',1,'activa','{"preparationResults":[{"reps":20}]}');
INSERT INTO public.sessions(id,client_id,status,revision,title) VALUES
 ('20000000-0000-4000-8000-000000000084','10000000-0000-4000-8000-000000000084','publicado',2,'synthetic A'),
 ('20000000-0000-4000-8000-000000000085','10000000-0000-4000-8000-000000000085','publicado',2,'synthetic B');
INSERT INTO public.command_receipts_v26(operation_id,client_id,entity_type,response) VALUES
 ('60000000-0000-4000-8000-000000000084','10000000-0000-4000-8000-000000000084','session_execution','{"kind":"ack"}'),
 ('60000000-0000-4000-8000-000000000085','10000000-0000-4000-8000-000000000085','session_execution','{"kind":"ack"}');
CREATE FUNCTION public.ex84_assert(boolean,text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF $1 IS NOT TRUE THEN RAISE EXCEPTION 'EX84_ASSERT: %',$2; END IF; END;
$$;

GRANT EXECUTE ON FUNCTION public.ex84_assert(boolean,text) TO authenticated,anon;

CREATE TABLE public.iberfit_system_settings(key text PRIMARY KEY,value jsonb);
INSERT INTO public.iberfit_system_settings VALUES('environment','"PRODUCTION"'::jsonb);
