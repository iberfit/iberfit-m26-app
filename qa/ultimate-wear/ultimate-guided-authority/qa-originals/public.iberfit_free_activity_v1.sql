CREATE OR REPLACE FUNCTION public.iberfit_free_activity_v1(p_operation text, p_request jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ SELECT private.cl360_gateway_v1(p_operation,p_request) $function$
