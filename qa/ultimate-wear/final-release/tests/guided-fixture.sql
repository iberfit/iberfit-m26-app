-- Synthetic schema for exact recovered U60 code, not a copy of customer data.
CREATE TABLE public.training_session_occurrences_v1(id uuid PRIMARY KEY,client_id uuid,session_id uuid,appointment_id uuid,local_date date,local_time time,time_zone text,starts_at timestamptz,ends_at timestamptz,duration_minutes integer,status text,revision integer,execution_id uuid,prescription_revision integer,prescription_snapshot jsonb);
CREATE TABLE public.domain_entities_v26(entity_type text,entity_id uuid,client_id uuid,status text,revision integer,body jsonb,PRIMARY KEY(entity_type,entity_id,client_id));
CREATE TABLE public.session_executions(id uuid PRIMARY KEY,client_id uuid,session_id uuid,occurrence_id uuid,revision integer,summary jsonb,execution_status text,remote_confirmed_at timestamptz);
CREATE TABLE public.appointments(id uuid PRIMARY KEY,client_id uuid,session_id uuid,start_at timestamptz,end_at timestamptz,time_zone text,status text);
CREATE FUNCTION public.iberfit_current_role_v26() RETURNS text LANGUAGE sql STABLE AS $$ SELECT CASE public.iberfit_role() WHEN 'client' THEN 'cliente' ELSE public.iberfit_role() END $$;
CREATE FUNCTION public.iberfit_can_access_client_v26(c uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT public.iberfit_client_id()=c OR public.is_assigned_coach(c) $$;
CREATE FUNCTION public.iberfit_canary_enabled_v26(c uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS(SELECT 1 FROM public.m26_canary_clients_v26 WHERE client_id=c AND active) $$;
CREATE FUNCTION public.test_guided_id(i int) RETURNS uuid LANGUAGE sql IMMUTABLE AS $$SELECT ('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid$$;
INSERT INTO public.training_session_occurrences_v1(id,client_id,session_id,status,revision,execution_id,prescription_revision,prescription_snapshot)
VALUES(public.test_guided_id(104),public.test_guided_id(10),public.test_guided_id(105),'en_curso',1,public.test_guided_id(106),1,
 jsonb_build_object('clientId',public.test_guided_id(10),'sessionId',public.test_guided_id(105),'queue',jsonb_build_array('synthetic'),'blocks',jsonb_build_array('synthetic')));
INSERT INTO public.domain_entities_v26 VALUES ('session',public.test_guided_id(105),public.test_guided_id(10),'disponible',1,'{"visibleToClient":true,"deliveryOwnership":"guided_in_app","clientVisibilityLevel":"full","deliveryModality":"guiada_en_app"}');
INSERT INTO public.domain_entities_v26 SELECT 'session_execution',execution_id,client_id,'en_curso',1,jsonb_build_object('occurrenceId',id,'sessionId',session_id,'clientId',client_id,'queue',prescription_snapshot->'queue','sourceSnapshot',prescription_snapshot) FROM public.training_session_occurrences_v1;
INSERT INTO public.session_executions SELECT d.entity_id,d.client_id,o.session_id,o.id,d.revision,d.body,'activa',NULL FROM public.domain_entities_v26 d JOIN public.training_session_occurrences_v1 o ON o.execution_id=d.entity_id;
