CREATE OR REPLACE FUNCTION public.iberfit_occurrence_detail_v1(p_client_id uuid, p_occurrence_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT private.iberfit_u60_occurrence_detail_v1(p_client_id,p_occurrence_id);
$function$
