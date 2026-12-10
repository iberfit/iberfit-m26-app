-- Synthetic profiles only. Install the real authorization helpers and RLS after this fixture.
CREATE TYPE public.iberfit_role AS ENUM ('client','coach','admin');
CREATE TABLE public.user_profiles(user_id uuid PRIMARY KEY,role public.iberfit_role,client_id uuid);
CREATE TABLE public.client_assignments(client_id uuid,coach_user_id uuid,active boolean,PRIMARY KEY(client_id,coach_user_id));
CREATE TABLE public.m26_canary_clients_v26(client_id uuid PRIMARY KEY,active boolean);
CREATE TABLE public.iberfit_system_settings(key text PRIMARY KEY,value jsonb);
INSERT INTO public.iberfit_system_settings VALUES('environment','"PRODUCTION"'::jsonb);
CREATE OR REPLACE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('ex84.jwt',true),''),'{}')::jsonb $$;
GRANT USAGE ON SCHEMA public,private,auth TO authenticated,anon,service_role;
GRANT EXECUTE ON FUNCTION auth.uid(),auth.jwt() TO authenticated,anon,service_role;
DROP FUNCTION public.iberfit_current_role_v26();
DROP FUNCTION public.iberfit_can_access_client_v26(uuid);
DROP FUNCTION public.iberfit_canary_enabled_v26(uuid);
INSERT INTO public.user_profiles VALUES
 ('50000000-0000-4000-8000-000000000083','client','10000000-0000-4000-8000-000000000083'),
 ('50000000-0000-4000-8000-000000000084','client','10000000-0000-4000-8000-000000000084'),
 ('50000000-0000-4000-8000-000000000088','coach',NULL),
 ('50000000-0000-4000-8000-000000000089','coach',NULL),
 ('50000000-0000-4000-8000-000000000090','admin',NULL);
INSERT INTO public.client_assignments VALUES
 ('10000000-0000-4000-8000-000000000084','50000000-0000-4000-8000-000000000088',true);
INSERT INTO public.m26_canary_clients_v26 VALUES
 ('10000000-0000-4000-8000-000000000083',true),('10000000-0000-4000-8000-000000000084',true);
GRANT EXECUTE ON FUNCTION public.ex81_assert(boolean,text) TO authenticated,anon;
CREATE FUNCTION public.ex88_command(p_case text) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO '' AS $$
DECLARE c uuid:='10000000-0000-4000-8000-000000000083'; c2 uuid:='10000000-0000-4000-8000-000000000084';
 s uuid:='20000000-0000-4000-8000-000000000081'; s2 uuid:='20000000-0000-4000-8000-000000000083';
 e uuid:='40000000-0000-4000-8000-000000000083'; e2 uuid:='40000000-0000-4000-8000-000000000084';
 o uuid:='30000000-0000-4000-8000-000000000083';
 observed jsonb:='[{"blockId":"b83","exerciseId":"squat","number":1,"reps":10,"load":"20 kg"}]';
 q jsonb; feedback jsonb:='{"sessionRpe":7,"comment":"synthetic","pain":false}';
 effective jsonb:='{"b83:squat:1":{"reps":10,"load":"40 kg"}}';
BEGIN
 CASE p_case
 WHEN 'ordinary-start' THEN RETURN jsonb_build_object('clientId',c,'entityId',s,'entityType','session','baseRevision',2,'type','SESION_INICIAR','operationId','60000000-0000-4000-8000-000000000881','payload',jsonb_build_object('executionId',e,'preparationWriteVersion',1));
 WHEN 'ordinary-progress' THEN RETURN jsonb_build_object('clientId',c,'entityId',e,'entityType','session_execution','baseRevision',1,'type','EJECUCION_GUARDAR_PROGRESO','operationId','60000000-0000-4000-8000-000000000882','payload',jsonb_build_object('preparationWriteVersion',1,'preparationResults',observed,'progressSnapshot',jsonb_build_object('results','{}'::jsonb,'skippedSets','{}'::jsonb)));
 WHEN 'ordinary-foreign' THEN RETURN jsonb_build_object('clientId',c2,'entityId',s2,'entityType','session','baseRevision',2,'type','SESION_INICIAR','operationId','60000000-0000-4000-8000-000000000883','payload',jsonb_build_object('executionId','40000000-0000-4000-8000-000000000089','preparationWriteVersion',1));
 WHEN 'dated-start' THEN RETURN jsonb_build_object('clientId',c2,'entityId',o,'baseRevision',1,'type','OCURRENCIA_INICIAR','operationId','60000000-0000-4000-8000-000000000884','payload',jsonb_build_object('executionId',e2));
 WHEN 'dated-progress' THEN RETURN jsonb_build_object('clientId',c2,'entityId',o,'baseRevision',2,'type','OCURRENCIA_GUARDAR_PROGRESO','operationId','60000000-0000-4000-8000-000000000885','payload',jsonb_build_object('executionId',e2,'executionBaseRevision',1,'results','{}'::jsonb,'skippedSets','{}'::jsonb,'preparationResults',observed));
 WHEN 'dated-close' THEN RETURN jsonb_build_object('clientId',c2,'entityId',o,'baseRevision',2,'type','OCURRENCIA_COMPLETAR','operationId','60000000-0000-4000-8000-000000000886','payload',jsonb_build_object('executionId',e2,'executionBaseRevision',2,'results',effective,'skippedSets','{}'::jsonb,'feedback',feedback));
 ELSE RAISE EXCEPTION 'EX88_UNKNOWN_CASE';
 END CASE;
END;
$$;
GRANT EXECUTE ON FUNCTION public.ex88_command(text) TO authenticated,anon;
