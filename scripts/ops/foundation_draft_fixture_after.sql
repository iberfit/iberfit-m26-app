SET LOCAL ROLE authenticated;
DO $after$
DECLARE ca uuid:='00000000-0000-4000-8000-000000000101'; cb uuid:='00000000-0000-4000-8000-000000000102';
 actor text; t uuid; payload jsonb; r jsonb; previous_id text;
BEGIN
 PERFORM set_config('iberfit.fixture_assurance','verified',true);
 -- Two clients and an assigned coach each can create, read, update and
 -- delete only their own draft. Identical client ID is not identical owner.
 FOR actor,t IN SELECT * FROM (VALUES ('00000000-0000-4000-8000-000000000011',ca),
 ('00000000-0000-4000-8000-000000000012',cb),('00000000-0000-4000-8000-000000000021',ca)) v LOOP
  PERFORM set_config('request.jwt.claim.sub',actor,true);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('app_metadata',jsonb_build_object('iberfit_client_id',CASE WHEN t=ca THEN cb ELSE ca END))::text,true);
  IF (public.m26_draft_get_v431(t)->>'found')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FOUNDATION_DRAFT_EMPTY_OR_OWNER_SCOPE'; END IF;
  payload:=jsonb_build_object('clientId',t,'draft',jsonb_build_object('note','synthetic'), 'revision',2);
  r:=public.m26_draft_upsert_v431(payload);
  previous_id:=r->>'id';
  IF (r->>'saved')::boolean IS DISTINCT FROM true OR previous_id IS NULL THEN RAISE EXCEPTION 'FOUNDATION_DRAFT_CREATE'; END IF;
  r:=public.m26_draft_get_v431(t);
  IF (r->>'found')::boolean IS DISTINCT FROM true OR r->>'id' IS DISTINCT FROM previous_id OR r->'draft' IS DISTINCT FROM payload->'draft' THEN RAISE EXCEPTION 'FOUNDATION_DRAFT_READ'; END IF;
  r:=public.m26_draft_upsert_v431(payload||jsonb_build_object('draft',jsonb_build_object('note','changed'),'revision',3));
  IF r->>'id' IS DISTINCT FROM previous_id OR r->>'clientRevision' IS DISTINCT FROM '3' THEN RAISE EXCEPTION 'FOUNDATION_DRAFT_UPDATE'; END IF;
  r:=public.m26_draft_get_v431(t);
  IF r->'draft'->>'note' IS DISTINCT FROM 'changed' THEN RAISE EXCEPTION 'FOUNDATION_DRAFT_UPDATE_READ'; END IF;
 END LOOP;
 -- Wrong-client, missing mapping, admin without explicit assignment,
 -- revoked assignment; all RPCs now return the same explicit scope error.
 FOR actor,t IN SELECT * FROM (VALUES ('00000000-0000-4000-8000-000000000011',cb),
 ('00000000-0000-4000-8000-000000000012',ca),('00000000-0000-4000-8000-000000000021',cb),
 ('00000000-0000-4000-8000-000000000031',ca),('00000000-0000-4000-8000-000000000041',ca)) v LOOP
  PERFORM set_config('request.jwt.claim.sub',actor,true);
  PERFORM public.fixture_expect_failure(format('SELECT public.m26_draft_get_v431(%L::uuid)',t),'M26_RC431_CLIENT_SCOPE_FORBIDDEN');
  PERFORM public.fixture_expect_failure(format('SELECT public.m26_draft_delete_v431(%L::uuid)',t),'M26_RC431_CLIENT_SCOPE_FORBIDDEN');
  PERFORM public.fixture_expect_failure(format('SELECT public.m26_draft_upsert_v431(%L::jsonb)',jsonb_build_object('clientId',t,'draft','{}'::jsonb)),'M26_RC431_CLIENT_SCOPE_FORBIDDEN');
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000021',true);
 PERFORM set_config('iberfit.fixture_assurance','expired',true);
 PERFORM public.fixture_expect_failure(format('SELECT public.m26_draft_get_v431(%L::uuid)',ca),'IBERFIT_PRIVILEGED_WEBAUTHN_REQUIRED');
 PERFORM public.fixture_expect_failure(format('SELECT public.m26_draft_delete_v431(%L::uuid)',ca),'IBERFIT_PRIVILEGED_WEBAUTHN_REQUIRED');
 PERFORM public.fixture_expect_failure(format('SELECT public.m26_draft_upsert_v431(%L::jsonb)',jsonb_build_object('clientId',ca,'draft','{}'::jsonb)),'IBERFIT_PRIVILEGED_WEBAUTHN_REQUIRED');
 PERFORM set_config('request.jwt.claim.sub','',true);
 PERFORM public.fixture_expect_failure(format('SELECT public.m26_draft_get_v431(%L::uuid)',ca),'AUTH_REQUIRED');
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000011',true);
 PERFORM public.fixture_expect_failure(format('SELECT public.m26_draft_get_v431(%L::uuid,NULL)',ca),'M26_RC431_DRAFT_QUERY_INVALID');
 PERFORM public.fixture_expect_failure(format('SELECT public.m26_draft_delete_v431(%L::uuid,NULL)',ca),'M26_RC431_DRAFT_QUERY_INVALID');
 PERFORM public.fixture_expect_failure('SELECT public.m26_draft_upsert_v431(NULL)','M26_RC431_PAYLOAD_INVALID');
 PERFORM public.fixture_expect_failure(format('SELECT public.m26_draft_upsert_v431(%L::jsonb)',jsonb_build_object('clientId',ca)),'M26_RC431_DRAFT_INVALID');
 PERFORM public.fixture_expect_failure(format('SELECT public.m26_draft_upsert_v431(%L::jsonb)',jsonb_build_object('clientId',ca,'draft','{"unsafe":true}'::jsonb)),'M26_RC431_DRAFT_INVALID');
 -- Delete own draft; coach's distinct owner row survives client's deletion.
 FOR actor,t IN SELECT * FROM (VALUES ('00000000-0000-4000-8000-000000000011',ca),
 ('00000000-0000-4000-8000-000000000012',cb),('00000000-0000-4000-8000-000000000021',ca)) v LOOP
  PERFORM set_config('request.jwt.claim.sub',actor,true);
  PERFORM set_config('iberfit.fixture_assurance','verified',true);
  IF (public.m26_draft_get_v431(t)->>'found')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'FOUNDATION_DRAFT_DELETE_PRECONDITION'; END IF;
  r:=public.m26_draft_delete_v431(t);
  IF (r->>'deleted')::boolean IS DISTINCT FROM true THEN RAISE EXCEPTION 'FOUNDATION_DRAFT_DELETE'; END IF;
  IF (public.m26_draft_get_v431(t)->>'found')::boolean IS DISTINCT FROM false THEN RAISE EXCEPTION 'FOUNDATION_DRAFT_DELETE_READ'; END IF;
 END LOOP;
END $after$;
SET LOCAL ROLE postgres;
DO $check$ BEGIN
 IF EXISTS(SELECT 1 FROM public.m26_session_drafts_v431) THEN RAISE EXCEPTION 'FOUNDATION_DRAFT_UNEXPECTED_ROWS'; END IF;
END $check$;
