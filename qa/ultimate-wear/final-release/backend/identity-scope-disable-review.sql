-- First gate for rollback: no deletion of records or changes to original RPC.
BEGIN;
REVOKE ALL ON FUNCTION public.iberfit_wear_guided_authority_v1(jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.iberfit_native_binding_authority_v1(jsonb) FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
