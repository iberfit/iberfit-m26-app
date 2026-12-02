-- Closed V46/V47 candidate after the cut; no V48+ activation here.
SELECT gx_test.assert((SELECT exercise_oid='public.m26_wearable_exercise_evidence_v46'::regclass::oid AND hr_oid='public.m26_wearable_heart_rate_daily_v46'::regclass::oid AND evidence IS NOT DISTINCT FROM (SELECT jsonb_agg(to_jsonb(e) ORDER BY id) FROM public.m26_wearable_exercise_evidence_v46 e) FROM gx_bridge_before),'QA bridge preserves storage OIDs and rows');
SELECT gx_test.assert((SELECT NOT enabled FROM public.m26_wearable_v46_release_control_prod WHERE id),'QA bridge switch closed');
SELECT gx_test.assert((SELECT count(*)=2 AND bool_and(tgfoid='public.m26_wearable_v46_cleanup_prod_v1()'::regprocedure AND tgenabled='O') FROM pg_trigger WHERE NOT tgisinternal AND tgname LIKE 'm26_wearable_v46_cleanup%'),'one cleanup per event');
SELECT gx_test.assert(to_regprocedure('public.m26_wearable_v46_cleanup_qa_v1()') IS NOT NULL AND to_regprocedure('public.m26_wearable_v46_extend_scopes_explicit_qa_v1(uuid,bigint,text[])') IS NOT NULL AND to_regprocedure('public.m26_wearable_v46_import_explicit_qa_v1(uuid,jsonb)') IS NOT NULL,'legacy definitions preserved');
SELECT gx_test.assert(NOT has_function_privilege('authenticated','public.m26_wearable_v46_extend_scopes_explicit_qa_v1(uuid,bigint,text[])','EXECUTE') AND NOT has_function_privilege('authenticated','public.m26_wearable_v46_import_explicit_qa_v1(uuid,jsonb)','EXECUTE') AND NOT has_function_privilege('service_role','public.m26_wearable_v46_extend_scopes_explicit_qa_v1(uuid,bigint,text[])','EXECUTE') AND NOT has_function_privilege('service_role','public.m26_wearable_v46_import_explicit_qa_v1(uuid,jsonb)','EXECUTE'),'legacy writers suspended');
SELECT gx_test.actor('10000000-0000-4000-8000-000000000001');
SET ROLE authenticated;
SELECT gx_test.expect_error($q$SELECT public.m26_wearable_v46_import_explicit_qa_v1(NULL,'{}'::jsonb)$q$,'42501','legacy writer denied');
SELECT gx_test.expect_error($q$SELECT public.m26_wearable_v46_import_prod_v1(NULL,'{}'::jsonb)$q$,'42501','closed production writer denied');
RESET ROLE;
\echo CONNECTED360_QA_BRIDGE_CLOSED_STORAGE_AND_ROUTE_SUCCESS
