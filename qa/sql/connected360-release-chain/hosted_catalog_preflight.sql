-- Connected360 hosted catalog-only preflight. No user rows, no DDL, no RPC calls.
-- Classification is structural evidence only; never an installation authorization.
WITH expected_storage(name,columns_md5,constraints_md5,indexes_md5) AS (
 VALUES
 ('m26_wearable_exercise_evidence_v46','f12c6e97904fb4ca628378a9fb2eedf4','2efcce3e32e755a30787f28ef2e98584','4a7634163f1c11a4989a4f59da11f7fe'),
 ('m26_wearable_heart_rate_daily_v46','5ae3f688306b22c4f4c508d2dcb71bf8','ca59ed425bc7433a74e16bfee5e0412b','1ec47c71ae545674586a8fae502af871')
), storage AS (
 SELECT e.name, coalesce(c.relrowsecurity AND c.relforcerowsecurity
 AND NOT has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 AND NOT has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
 AND NOT EXISTS(SELECT 1 FROM pg_policy p WHERE p.polrelid=c.oid)
 AND e.columns_md5=md5((SELECT jsonb_agg(jsonb_build_array(a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull,pg_get_expr(d.adbin,d.adrelid)) ORDER BY a.attnum) FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped)::text)
 AND e.constraints_md5=md5((SELECT jsonb_agg(jsonb_build_array(k.conname,pg_get_constraintdef(k.oid),k.convalidated) ORDER BY k.conname) FROM pg_constraint k WHERE k.conrelid=c.oid)::text)
 AND e.indexes_md5=md5((SELECT jsonb_agg(pg_get_indexdef(i.indexrelid) ORDER BY i.indexrelid::regclass::text) FROM pg_index i WHERE i.indrelid=c.oid)::text),false) AS matches
 FROM expected_storage e LEFT JOIN pg_class c ON c.oid=to_regclass('public.'||e.name)
), expected_functions(signature,definition_md5) AS (
 VALUES
 ('public.m26_wearable_v46_my_summary_prod_v1()','6dbbb0b2fb17b97fb10cdfb4a158dd33'),
 ('public.m26_wearable_v46_cleanup_prod_v1()','28bb4b1e77b2d64e2c579e2eeb50eb23'),
 ('public.m26_wearable_v46_import_prod_v1(uuid,jsonb)','01e380756bb0bb584b95459e16bad689'),
 ('public.m26_wearable_v46_capabilities_prod_v1()','0049ade9c829d330ba8db94381a35666')
), functions AS (
 SELECT e.signature,p.oid IS NOT NULL AS installed,coalesce(md5(pg_get_functiondef(p.oid))=e.definition_md5,false) AS matches
 FROM expected_functions e LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.signature)
), relations AS (
 SELECT n AS name,to_regclass(n) IS NOT NULL AS installed
 FROM unnest(ARRAY['public.m26_wearable_v46_release_control_prod','public.m26_wearable_v46_consents_prod','public.m26_wearable_v47_consents_prod','public.m26_wearable_daily_health_v47']) n
), cleanup AS (
 SELECT t.tgname AS name,t.tgenabled='O' AS enabled,md5(pg_get_functiondef(p.oid)) AS definition_md5
 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
 WHERE NOT t.tgisinternal AND t.tgname LIKE 'm26_wearable_v46_cleanup%'
), qa_surface AS (
 SELECT signature,coalesce(has_function_privilege('authenticated',to_regprocedure(signature),'EXECUTE'),false) AS callable
 FROM unnest(ARRAY['public.m26_wearable_v46_extend_scopes_explicit_qa_v1(uuid,bigint,text[])','public.m26_wearable_v46_import_explicit_qa_v1(uuid,jsonb)']) signature
)
SELECT CASE
 WHEN NOT (SELECT bool_and(matches) FROM storage) THEN 'STOP_STORAGE_DRIFT'
 WHEN (SELECT bool_and(matches) FROM functions)
   AND (SELECT bool_and(installed) FROM relations)
   AND (SELECT count(*) FROM cleanup)=2
   AND (SELECT count(*) FROM cleanup WHERE enabled AND name IN ('m26_wearable_v46_cleanup_on_delete_consent_prod_v1','m26_wearable_v46_cleanup_on_erase_all_prod_v1') AND definition_md5='28bb4b1e77b2d64e2c579e2eeb50eb23')=2
   AND NOT (SELECT bool_or(callable) FROM qa_surface) THEN 'V46_CATALOG_MATCH_ONLY'
 WHEN NOT (SELECT bool_or(installed) FROM functions)
   AND NOT (SELECT bool_or(installed) FROM relations)
   AND (SELECT count(*) FROM cleanup)=2
   AND (SELECT count(*) FROM cleanup WHERE enabled AND name IN ('m26_wearable_v46_cleanup_on_delete_consent_qa_v1','m26_wearable_v46_cleanup_on_erase_all_qa_v1') AND definition_md5='024494d9c2e9ba98e72cc1623b089480')=2
   AND (SELECT bool_and(callable) FROM qa_surface) THEN 'QA_BRIDGE_REQUIRED'
 ELSE 'STOP_UNRECOGNIZED_CATALOG' END AS catalog_state,
 (SELECT jsonb_agg(to_jsonb(s) ORDER BY name) FROM storage s) AS storage,
 (SELECT jsonb_agg(to_jsonb(f) ORDER BY signature) FROM functions f) AS baseline_functions,
 (SELECT jsonb_agg(to_jsonb(r) ORDER BY name) FROM relations r) AS baseline_relations,
 (SELECT jsonb_agg(to_jsonb(c) ORDER BY name) FROM cleanup c) AS cleanup_triggers,
 (SELECT jsonb_agg(to_jsonb(q) ORDER BY signature) FROM qa_surface q) AS qa_surface,
 false AS release_authorized;
