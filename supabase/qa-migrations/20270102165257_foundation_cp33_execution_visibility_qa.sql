DO $cp33$
DECLARE
 i regprocedure := 'public.iberfit_bootstrap_v26_rc29()'::regprocedure;
 o regprocedure := 'public.iberfit_bootstrap_v26()'::regprocedure;
 idef text; odef text; ci text; co text;
 imeta jsonb; ometa jsonb; postmeta jsonb;
 ia text := $cp33_anchor$NOT (e.entity_id=ANY(v_keep_completed_executions))
          AND lower(coalesce(e.status,e.body->>'status',''))
            IN ('completado','completada','completed')
          AND jsonb_typeof(e.body)='object'
          AND e.body->>'id'=e.entity_id::text
          AND e.body->>'clientId'=e.client_id::text
          AND e.body->>'revision'=e.revision::text
          AND lower(coalesce(e.body->>'visibleToClient','true')) NOT IN ('false','0','no')
          AND lower(btrim(coalesce(e.body->>'clientVisibilityLevel',''))) NOT IN ('hidden','oculta','oculto','private')
          AND lower(btrim(coalesce(e.body->>'client_visibility_level',''))) NOT IN ('hidden','oculta','oculto','private')
          AND lower(btrim(coalesce(e.body->>'visibilityLevel',''))) NOT IN ('hidden','oculta','oculto','private')
          AND lower(btrim(coalesce(e.body->>'visibility_level',''))) NOT IN ('hidden','oculta','oculto','private')
          AND lower(btrim(coalesce(e.body->>'visible_to_client',''))) NOT IN ('false','0','no')
          AND lower(btrim(coalesce(e.body->>'clientVisible',''))) NOT IN ('false','0','no')
          AND lower(btrim(coalesce(e.body->>'client_visible',''))) NOT IN ('false','0','no')
          AND EXISTS (
            SELECT 1 FROM public.domain_entities_v26 source_session
            WHERE source_session.client_id=e.client_id
              AND source_session.entity_type='session'
              AND source_session.entity_id=(CASE
                WHEN e.body->>'sessionId' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                THEN (e.body->>'sessionId')::uuid ELSE NULL::uuid END)
              AND lower(coalesce(source_session.status,source_session.body->>'status',''))
                IN ('disponible','completado','completada','completed','cancelada','cancelado','cancelled')
              AND lower(btrim(coalesce(source_session.body->>'clientVisibilityLevel',''))) NOT IN ('hidden','oculta','oculto','private')
              AND lower(btrim(coalesce(source_session.body->>'client_visibility_level',''))) NOT IN ('hidden','oculta','oculto','private')
              AND lower(btrim(coalesce(source_session.body->>'visibilityLevel',''))) NOT IN ('hidden','oculta','oculto','private')
              AND lower(btrim(coalesce(source_session.body->>'visibility_level',''))) NOT IN ('hidden','oculta','oculto','private')
              AND lower(btrim(coalesce(source_session.body->>'visibleToClient',''))) NOT IN ('false','0','no')
              AND lower(btrim(coalesce(source_session.body->>'visible_to_client',''))) NOT IN ('false','0','no')
              AND lower(btrim(coalesce(source_session.body->>'clientVisible',''))) NOT IN ('false','0','no')
              AND lower(btrim(coalesce(source_session.body->>'client_visible',''))) NOT IN ('false','0','no')
          )$cp33_anchor$;
 ib text := $cp33_anchor$EXISTS (SELECT 1 FROM jsonb_to_record(CASE WHEN jsonb_typeof(e.body)='object' THEN e.body ELSE '{}'::jsonb END) AS eb("status" text,"id" text,"clientId" text,"revision" text,"visibleToClient" text,"clientVisibilityLevel" text,"client_visibility_level" text,"visibilityLevel" text,"visibility_level" text,"visible_to_client" text,"clientVisible" text,"client_visible" text,"sessionId" text) WHERE NOT (e.entity_id=ANY(v_keep_completed_executions))
          AND lower(coalesce(e.status,eb."status",''))
            IN ('completado','completada','completed')
          AND jsonb_typeof(e.body)='object'
          AND eb."id"=e.entity_id::text
          AND eb."clientId"=e.client_id::text
          AND eb."revision"=e.revision::text
          AND lower(coalesce(eb."visibleToClient",'true')) NOT IN ('false','0','no')
          AND lower(btrim(coalesce(eb."clientVisibilityLevel",''))) NOT IN ('hidden','oculta','oculto','private')
          AND lower(btrim(coalesce(eb."client_visibility_level",''))) NOT IN ('hidden','oculta','oculto','private')
          AND lower(btrim(coalesce(eb."visibilityLevel",''))) NOT IN ('hidden','oculta','oculto','private')
          AND lower(btrim(coalesce(eb."visibility_level",''))) NOT IN ('hidden','oculta','oculto','private')
          AND lower(btrim(coalesce(eb."visible_to_client",''))) NOT IN ('false','0','no')
          AND lower(btrim(coalesce(eb."clientVisible",''))) NOT IN ('false','0','no')
          AND lower(btrim(coalesce(eb."client_visible",''))) NOT IN ('false','0','no')
          AND EXISTS (
            SELECT 1 FROM public.domain_entities_v26 source_session CROSS JOIN LATERAL jsonb_to_record(CASE WHEN jsonb_typeof(source_session.body)='object' THEN source_session.body ELSE '{}'::jsonb END) AS sb("status" text,"clientVisibilityLevel" text,"client_visibility_level" text,"visibilityLevel" text,"visibility_level" text,"visibleToClient" text,"visible_to_client" text,"clientVisible" text,"client_visible" text)
            WHERE source_session.client_id=e.client_id
              AND source_session.entity_type='session'
              AND source_session.entity_id=(CASE
                WHEN eb."sessionId" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                THEN (eb."sessionId")::uuid ELSE NULL::uuid END)
              AND lower(coalesce(source_session.status,sb."status",''))
                IN ('disponible','completado','completada','completed','cancelada','cancelado','cancelled')
              AND lower(btrim(coalesce(sb."clientVisibilityLevel",''))) NOT IN ('hidden','oculta','oculto','private')
              AND lower(btrim(coalesce(sb."client_visibility_level",''))) NOT IN ('hidden','oculta','oculto','private')
              AND lower(btrim(coalesce(sb."visibilityLevel",''))) NOT IN ('hidden','oculta','oculto','private')
              AND lower(btrim(coalesce(sb."visibility_level",''))) NOT IN ('hidden','oculta','oculto','private')
              AND lower(btrim(coalesce(sb."visibleToClient",''))) NOT IN ('false','0','no')
              AND lower(btrim(coalesce(sb."visible_to_client",''))) NOT IN ('false','0','no')
              AND lower(btrim(coalesce(sb."clientVisible",''))) NOT IN ('false','0','no')
              AND lower(btrim(coalesce(sb."client_visible",''))) NOT IN ('false','0','no')
          ))$cp33_anchor$;
 oa text := $cp33_anchor$'2dd44be13127df848e335c33febfd183')$cp33_anchor$;
 ob text := $cp33_anchor$'2dd44be13127df848e335c33febfd183','48add02f080826ed9efc76ef330228ac')$cp33_anchor$;
 actor uuid; actor_email text; idx integer := 0;
 emails text[] := ARRAY['qa.rc74.client-a@iberfit.cl','qa.rc74.client-b@iberfit.cl'];
 snapshots jsonb[] := ARRAY[]::jsonb[];
 actual jsonb;
 original_sub text := current_setting('request.jwt.claim.sub',true);
 original_claims text := current_setting('request.jwt.claims',true);
BEGIN
 
 PERFORM set_config('lock_timeout','2s',true);
 IF (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='environment') IS DISTINCT FROM 'QA'
 OR (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='free_client_completed_execution_details_demand_qa_v1') IS DISTINCT FROM 'true'
 OR (SELECT value#>>'{}' FROM public.iberfit_system_settings WHERE key='free_client_completed_execution_scalar_fast_v1') IS DISTINCT FROM 'true'
 OR md5(pg_get_functiondef('public.iberfit_client_completed_history_page_free_v1(text,timestamptz,jsonb,bigint,text,integer)'::regprocedure)) IS DISTINCT FROM 'a254291ca0e199d176b10aefa8b2fd61'
 OR md5(pg_get_functiondef('public.iberfit_m43_client_safe_execution_v1(jsonb)'::regprocedure)) IS DISTINCT FROM '29f09c54467ac50aaa91bce79ebe5680'
 OR md5(pg_get_functiondef('public.iberfit_m43_client_scalar_fields_v1(jsonb,text[])'::regprocedure)) IS DISTINCT FROM '34df411a2b9ce5b60635d6db84ecd240'
 OR md5(pg_get_functiondef('public.iberfit_bootstrap_v26_pre_v65e()'::regprocedure)) IS DISTINCT FROM '384fc9f71774e79a6aad987ad67a0c9a'
 OR md5(pg_get_functiondef('public.iberfit_bootstrap_v26_pre_person_service_v1()'::regprocedure)) IS DISTINCT FROM 'f7f30204f8e84e1d5c9fe43331b7f0c8'
 THEN RAISE EXCEPTION 'CP33_QA_OR_DEPENDENCY_DRIFT'; END IF;
 idef:=pg_get_functiondef(i); odef:=pg_get_functiondef(o);
 IF md5(idef) IS DISTINCT FROM '2dd44be13127df848e335c33febfd183' OR md5(odef) IS DISTINCT FROM '6f2277c81250fd251288a5883d685d4e'
 THEN RAISE EXCEPTION 'CP33_SOURCE_DRIFT'; END IF;
 IF (length(idef)-length(replace(idef,ia,'')))<>length(ia)
 OR (length(odef)-length(replace(odef,oa,'')))<>length(oa)
 THEN RAISE EXCEPTION 'CP33_ANCHOR_NOT_UNIQUE'; END IF;
 ci:=replace(idef,ia,ib); co:=replace(odef,oa,ob);
 IF md5(ci) IS DISTINCT FROM '48add02f080826ed9efc76ef330228ac' OR md5(co) IS DISTINCT FROM 'dd67aed5b6f057613c31d5679652f814'
 THEN RAISE EXCEPTION 'CP33_CANDIDATE_HASH_MISMATCH'; END IF;
 SELECT to_jsonb(p)-'prosrc' INTO STRICT imeta FROM pg_proc p WHERE oid=i;
 SELECT to_jsonb(p)-'prosrc' INTO STRICT ometa FROM pg_proc p WHERE oid=o;
 FOREACH actor_email IN ARRAY emails LOOP
  SELECT u.id INTO STRICT actor FROM auth.users u WHERE lower(u.email)=actor_email;
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor::text,'role','authenticated')::text,true);
  IF auth.uid() IS DISTINCT FROM actor OR (public.iberfit_current_role_v26() IN ('client','cliente')) IS NOT TRUE
  OR public.iberfit_client_id() IS NULL THEN RAISE EXCEPTION 'CP33_SYNTHETIC_ACTOR_INVALID'; END IF;
  actual:=public.iberfit_bootstrap_v26();
  IF actual IS NULL OR actual#>>'{user,id}' IS DISTINCT FROM actor::text
  THEN RAISE EXCEPTION 'CP33_SYNTHETIC_BASELINE_INVALID'; END IF;
  snapshots:=array_append(snapshots,actual);
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub',coalesce(original_sub,''),true);
 PERFORM set_config('request.jwt.claims',coalesce(original_claims,''),true);
 EXECUTE ci;
 EXECUTE co;
 IF md5(pg_get_functiondef(i)) IS DISTINCT FROM '48add02f080826ed9efc76ef330228ac'
 OR md5(pg_get_functiondef(o)) IS DISTINCT FROM 'dd67aed5b6f057613c31d5679652f814'
 THEN RAISE EXCEPTION 'CP33_POST_DDL_HASH_DRIFT'; END IF;
 SELECT to_jsonb(p)-'prosrc' INTO STRICT postmeta FROM pg_proc p WHERE oid=i;
 IF postmeta IS DISTINCT FROM imeta THEN RAISE EXCEPTION 'CP33_INNER_METADATA_DRIFT'; END IF;
 SELECT to_jsonb(p)-'prosrc' INTO STRICT postmeta FROM pg_proc p WHERE oid=o;
 IF postmeta IS DISTINCT FROM ometa THEN RAISE EXCEPTION 'CP33_OUTER_METADATA_DRIFT'; END IF;
 FOREACH actor_email IN ARRAY emails LOOP
  idx:=idx+1;
  SELECT u.id INTO STRICT actor FROM auth.users u WHERE lower(u.email)=actor_email;
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor::text,'role','authenticated')::text,true);
  actual:=public.iberfit_bootstrap_v26();
  IF actual IS DISTINCT FROM snapshots[idx] THEN RAISE EXCEPTION 'CP33_FULL_BOOTSTRAP_PARITY_FAILED'; END IF;
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub',coalesce(original_sub,''),true);
 PERFORM set_config('request.jwt.claims',coalesce(original_claims,''),true);
 
 RAISE NOTICE 'CP33_EXACT_HASH_METADATA_TWO_SYNTHETIC_CLIENT_PARITY_PASS';
END
$cp33$;
