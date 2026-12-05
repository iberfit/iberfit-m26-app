-- QA ONLY. Exact reverse of the goal sanitizer dependency pin.
DO $qa_rollback$
DECLARE v_before text; v_after text;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.iberfit_system_settings WHERE key='environment' AND value#>>'{}'='QA') THEN RAISE EXCEPTION 'QA_GOAL_PIN_ENVIRONMENT'; END IF;
 v_before:=pg_get_functiondef('public.iberfit_bootstrap_v26()'::regprocedure);
 IF md5(v_before)<>'6f2277c81250fd251288a5883d685d4e' THEN RAISE EXCEPTION 'QA_GOAL_PIN_ROLLBACK_DRIFT'; END IF;
 v_after:=replace(v_before,$new$and (md5(pg_get_functiondef('public.iberfit_m43_client_safe_plan_v2(jsonb)'::regprocedure))='56ee5426a2a83ea3ad00fd863f65e007' OR (md5(pg_get_functiondef('public.iberfit_m43_client_safe_plan_v2(jsonb)'::regprocedure))='1dcefdd36d0e44912cffc21e61eac28b' AND md5(pg_get_functiondef('private.iberfit_gx_goal_definition_v1(jsonb,date)'::regprocedure))='165e9e01382a8ecebcdf0731d492f730'))$new$,$old$and md5(pg_get_functiondef('public.iberfit_m43_client_safe_plan_v2(jsonb)'::regprocedure))='56ee5426a2a83ea3ad00fd863f65e007'$old$);
 IF md5(v_after)<>'e460264e965db3688709101bc30e10fa' THEN RAISE EXCEPTION 'QA_GOAL_PIN_ROLLBACK_SOURCE'; END IF;
 EXECUTE v_after;
 IF md5(pg_get_functiondef('public.iberfit_bootstrap_v26()'::regprocedure))<>'e460264e965db3688709101bc30e10fa' THEN RAISE EXCEPTION 'QA_GOAL_PIN_ROLLBACK_VERIFY'; END IF;
END $qa_rollback$;
