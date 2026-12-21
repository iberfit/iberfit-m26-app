WITH expected(signature,definition_hash,acl,auth_exec,anon_exec) AS (VALUES
 ('private.cl360_gateway_v1(text,jsonb)','67c40dc3768600b58c94882b26c9cdf62fde1a984bcacfc4cf00c85351ab41f2','{postgres=X/postgres}',false,false),
 ('private.iberfit_u60_occurrence_detail_v1(uuid,uuid)','9cbfe7e2281131ec83679dea64fe13aa5da4c2bac75a7cbaaa2e69ce086af772','{postgres=X/postgres}',false,false),
 ('public.iberfit_free_activity_v1(text,jsonb)','fe467283165cc9ecf2cc4a4d6ae9bc6801ee4df9b216a32a2d48964437707db8','{postgres=X/postgres}',false,false),
 ('public.iberfit_occurrence_detail_v1(uuid,uuid)','de773104fd9a7e66c80dfc1622c17d8b7569e266fd8e8a6777afc8456ebbd3ca','{postgres=X/postgres,authenticated=X/postgres}',true,false)
)
SELECT expected.signature,coalesce(
 pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.pg_get_functiondef(p.oid),'UTF8')),'hex')=expected.definition_hash
 AND p.proacl::text=expected.acl
 AND pg_catalog.has_function_privilege('authenticated',p.oid,'EXECUTE')=expected.auth_exec
 AND pg_catalog.has_function_privilege('anon',p.oid,'EXECUTE')=expected.anon_exec,false) AS exact_match
FROM expected LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(expected.signature)
ORDER BY expected.signature;
