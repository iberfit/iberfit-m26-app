-- Synthetic adapters only: no hosted identities, secrets, data or bus.
ALTER TABLE public.reports ADD COLUMN source_type text,ADD COLUMN source_id uuid,ADD COLUMN summary text;
CREATE TABLE public.domain_entities_v26(entity_type text,entity_id uuid,client_id uuid,status text,revision bigint,body jsonb,PRIMARY KEY(entity_type,entity_id));
CREATE TABLE public.domain_events_v26(operation_id uuid PRIMARY KEY,command_type text,entity_type text,entity_id uuid,client_id uuid,actor_user_id uuid,actor_role text,phase text,from_status text,to_status text,base_revision bigint,remote_revision bigint,details jsonb);
CREATE TABLE public.iberfit_evolution_report_issuances_v1(id uuid PRIMARY KEY,client_id uuid,source_snapshot jsonb);
CREATE TABLE public.session_executions(id uuid PRIMARY KEY,client_id uuid,execution_status text,summary jsonb,remote_confirmed_at timestamptz,local_closed_at timestamptz);
CREATE TABLE public.m26_client_measurements_v43(id uuid PRIMARY KEY,client_id uuid REFERENCES public.clients,metric text,revision integer,source text,notes text,measured_at timestamptz,created_at timestamptz,value numeric,unit text,metadata jsonb);
CREATE FUNCTION public.iberfit_canary_enabled_v26(c uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS(SELECT 1 FROM public.clients WHERE id=c) $$;
CREATE FUNCTION public.iberfit_privileged_assurance_context_v65d() RETURNS jsonb LANGUAGE sql STABLE AS $$
 SELECT jsonb_build_object('iberfitAssurance',CASE WHEN current_setting('gx_test.assured',true)='yes' THEN 'verified' ELSE 'unverified' END,'assuranceMethod','webauthn','privileged',true,'origin','https://m26-canary.iberfit.cl','verifiedAt',now(),'expiresAt',now()+interval '1 hour')
$$;
CREATE FUNCTION private.iberfit_training_service_status_at_v1(org uuid,c uuid,t timestamptz) RETURNS text LANGUAGE sql STABLE AS $$ SELECT CASE WHEN public.is_assigned_coach(c) THEN 'active' ELSE 'inactive' END $$;
CREATE FUNCTION public.iberfit_persist_entity_v26(t text,i uuid,c uuid,s text,r integer,b jsonb) RETURNS void LANGUAGE sql AS $$ INSERT INTO public.domain_entities_v26 VALUES(t,i,c,s,r,b) $$;
CREATE FUNCTION public.iberfit_m44_prepare_evolution_report_issue_impl_v1(i uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('clientId',client_id,'sourceSnapshot',content) FROM public.reports WHERE id=i $$;
CREATE FUNCTION public.iberfit_m44_authorize_evolution_report_pdf_impl_v1(i uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('synthetic',true) FROM public.iberfit_evolution_report_issuances_v1 WHERE id=i $$;
REVOKE ALL ON FUNCTION public.iberfit_persist_entity_v26(text,uuid,uuid,text,integer,jsonb),public.iberfit_m44_prepare_evolution_report_issue_impl_v1(uuid),public.iberfit_m44_authorize_evolution_report_pdf_impl_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY gx_synthetic_owner_read ON public.reports FOR SELECT TO authenticated USING (client_id=public.iberfit_client_id() AND status='publicado' AND audience='cliente');
GRANT SELECT ON public.reports,public.user_profiles TO authenticated;
GRANT USAGE ON SCHEMA gx_test,auth TO authenticated,anon;
