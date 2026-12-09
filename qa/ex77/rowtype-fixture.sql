-- EX77: matching QA/PROD column names/types, metadata only. No data, constraints, triggers or real RLS copied.
CREATE SCHEMA IF NOT EXISTS auth;
CREATE SCHEMA IF NOT EXISTS private;
CREATE TYPE public.publication_status AS ENUM ('borrador','revisión','aprobado','publicado','retirado');
CREATE TABLE public.active_execution_locks_v26 (
  client_id uuid,
  session_id uuid,
  execution_id uuid,
  acquired_by uuid,
  acquired_at timestamp with time zone
);
CREATE TABLE public.appointments (
  id uuid,
  client_id uuid,
  session_id uuid,
  appointment_type text,
  title text,
  mode text,
  location text,
  start_at timestamp with time zone,
  end_at timestamp with time zone,
  time_zone text,
  status text,
  revision bigint,
  created_by uuid,
  confirmed_at timestamp with time zone,
  confirmed_by uuid,
  cancelled_at timestamp with time zone,
  cancelled_by uuid,
  cancellation_reason text,
  completed_at timestamp with time zone,
  completed_by uuid,
  payload jsonb,
  created_at timestamp with time zone,
  updated_at timestamp with time zone
);
CREATE TABLE public.command_events_v26 (
  id bigint,
  operation_id uuid,
  command_type text,
  entity_type text,
  entity_id uuid,
  client_id uuid,
  actor_user_id uuid,
  phase text,
  base_revision bigint,
  remote_revision bigint,
  reason text,
  payload_hash text,
  created_at timestamp with time zone
);
CREATE TABLE public.command_receipts_v26 (
  operation_id uuid,
  command_type text,
  entity_type text,
  entity_id uuid,
  client_id uuid,
  actor_user_id uuid,
  base_revision bigint,
  remote_revision bigint,
  response jsonb,
  processed_at timestamp with time zone
);
CREATE TABLE public.domain_command_registry_v26 (
  command_type text,
  entity_type text,
  event_name text,
  allowed_roles text[],
  requires_reason boolean,
  requires_preview boolean,
  snapshot_on_apply boolean,
  conflict_sensitive boolean,
  bootstrap_allowed boolean,
  enabled boolean
);
CREATE TABLE public.domain_entities_v26 (
  entity_type text,
  entity_id uuid,
  client_id uuid,
  status text,
  revision bigint,
  body jsonb,
  source_table text,
  source_revision bigint,
  created_at timestamp with time zone,
  updated_at timestamp with time zone
);
CREATE TABLE public.domain_events_v26 (
  id bigint,
  operation_id uuid,
  command_type text,
  entity_type text,
  entity_id uuid,
  client_id uuid,
  actor_user_id uuid,
  actor_role text,
  phase text,
  from_status text,
  to_status text,
  base_revision bigint,
  remote_revision bigint,
  reason text,
  details jsonb,
  created_at timestamp with time zone
);
CREATE TABLE public.domain_transitions_v26 (
  entity_type text,
  from_status text,
  event_name text,
  to_status text
);
CREATE TABLE public.session_executions (
  id uuid,
  session_id uuid,
  client_id uuid,
  execution_status text,
  close_operation_id uuid,
  local_closed_at timestamp with time zone,
  remote_confirmed_at timestamp with time zone,
  summary jsonb,
  started_by uuid,
  updated_at timestamp with time zone,
  revision bigint,
  occurrence_id uuid
);
CREATE TABLE public.sessions (
  id uuid,
  client_id uuid,
  cycle_id uuid,
  title text,
  execution_type text,
  prescription jsonb,
  status public.publication_status,
  revision bigint,
  published_at timestamp with time zone,
  created_by uuid,
  created_at timestamp with time zone
);
CREATE TABLE public.training_session_occurrences_v1 (
  id uuid,
  client_id uuid,
  session_id uuid,
  appointment_id uuid,
  local_date date,
  local_time time(0) without time zone,
  time_zone text,
  starts_at timestamp with time zone,
  ends_at timestamp with time zone,
  duration_minutes integer,
  prescription_revision bigint,
  prescription_snapshot jsonb,
  status text,
  revision bigint,
  created_operation_id uuid,
  batch_operation_id uuid,
  batch_ordinal smallint,
  start_operation_id uuid,
  close_operation_id uuid,
  execution_id uuid,
  created_at timestamp with time zone,
  updated_at timestamp with time zone
);
-- Synthetic identity providers; only the reviewed reader executes against these.
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('ex77.actor',true),'')::uuid $$;
CREATE FUNCTION public.iberfit_current_role_v26() RETURNS text LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('ex77.role',true),'denied') $$;
CREATE FUNCTION public.iberfit_can_access_client_v26(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT $1::text=coalesce(current_setting('ex77.client',true),'') $$;
CREATE FUNCTION public.iberfit_canary_enabled_v26(uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('ex77.enabled',true),'false')='true' $$;
