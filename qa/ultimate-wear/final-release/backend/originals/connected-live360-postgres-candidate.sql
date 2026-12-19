-- REVIEW CANDIDATE, NOT A MIGRATION. Apply only to isolated QA after SQL gates.
-- No grants to API roles, no activation, no changes to existing tables.
BEGIN;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)) THEN RAISE EXCEPTION 'CL360_GATEWAY_OWNER_INVALID'; END IF;
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA' THEN RAISE EXCEPTION 'CL360_QA_ONLY'; END IF;
END $$;
CREATE TABLE private.cl360_release_v1 (
  singleton boolean PRIMARY KEY CHECK(singleton), enabled boolean NOT NULL DEFAULT false,
  project_ref text NOT NULL CHECK(project_ref ~ '^[a-z0-9]{20}$'),
  qa_client_id uuid REFERENCES public.clients(id) ON DELETE CASCADE, CHECK(NOT enabled OR qa_client_id IS NOT NULL)
);
INSERT INTO private.cl360_release_v1 (singleton,enabled,project_ref) VALUES (true,false,'gjztkdwfmunnzhtvxrsu');
CREATE TABLE private.cl360_grant_v1 (
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  -- The zero UUID is a reserved namespace for the upload grant, never a coach assignment.
  assignment_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000',
  coach_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  assignment_revision integer,
  allowed boolean NOT NULL DEFAULT false, revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(owner_id,client_id,assignment_id),
  CHECK((assignment_id='00000000-0000-0000-0000-000000000000' AND coach_id IS NULL AND assignment_revision IS NULL)
     OR (assignment_id<>'00000000-0000-0000-0000-000000000000' AND coach_id IS NOT NULL AND assignment_revision IS NOT NULL))
);
CREATE INDEX cl360_grant_client_v1 ON private.cl360_grant_v1(client_id);
CREATE INDEX cl360_grant_coach_v1 ON private.cl360_grant_v1(coach_id) WHERE coach_id IS NOT NULL;
CREATE TABLE private.cl360_history_v1 (
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  activity_id uuid NOT NULL, digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),
  sport text NOT NULL CHECK(sport IN ('strength','running','walking','cycling','swimming','hiit','mobility','other')),
  ended_at bigint NOT NULL CHECK(ended_at>=0), active_ms bigint NOT NULL CHECK(active_ms BETWEEN 0 AND 86400000),
  distance_m numeric CHECK(distance_m BETWEEN 0 AND 3100000), gps_partial boolean NOT NULL,
  summary jsonb NOT NULL CHECK(jsonb_typeof(summary)='object' AND octet_length(summary::text)<=4096),
  received_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(owner_id,client_id,activity_id)
);
CREATE INDEX cl360_history_page_v1 ON private.cl360_history_v1(owner_id,client_id,ended_at DESC,activity_id);
CREATE INDEX cl360_history_client_v1 ON private.cl360_history_v1(client_id);
ALTER TABLE private.cl360_release_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.cl360_grant_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.cl360_history_v1 ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.cl360_release_v1 FORCE ROW LEVEL SECURITY;
ALTER TABLE private.cl360_grant_v1 FORCE ROW LEVEL SECURITY;
ALTER TABLE private.cl360_history_v1 FORCE ROW LEVEL SECURITY;
REVOKE ALL ON private.cl360_release_v1,private.cl360_grant_v1,private.cl360_history_v1 FROM PUBLIC,anon,authenticated,service_role;
-- Exact JSON keys; no silent truncation or unvalidated extra health data.
CREATE FUNCTION private.cl360_exact_v1(v jsonb, keys text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
 SELECT CASE WHEN pg_catalog.jsonb_typeof(v)='object' THEN
   (SELECT pg_catalog.count(*)=pg_catalog.cardinality(keys) FROM pg_catalog.jsonb_object_keys(v)) AND v ?& keys ELSE false END
$$;
CREATE FUNCTION private.cl360_num_v1(v jsonb, lo numeric, hi numeric, places integer) RETURNS text
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE n numeric;
BEGIN
 IF pg_catalog.jsonb_typeof(v) IS DISTINCT FROM 'number' THEN RAISE EXCEPTION 'CL360_INVALID_NUMBER' USING ERRCODE='22023'; END IF;
 n:=v::text::numeric;
 IF n<lo OR n>hi OR n<>pg_catalog.round(n,places) THEN RAISE EXCEPTION 'CL360_INVALID_NUMBER' USING ERRCODE='22023'; END IF;
 RETURN pg_catalog.trim_scale(n)::text;
END $$;
-- Rebuild the JS v1 canonical serialization, not jsonb::text (which reorders keys).
CREATE FUNCTION private.cl360_canonical_v1(s jsonb,c uuid,a uuid) RETURNS text
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $$
DECLARE sport text; st text; en text; act text; dist text; partial text; hr text:='null'; strength text:='null';
 h jsonb; x jsonb; counts jsonb; cnt integer; mn integer; mx integer; total integer:=0; k text; v text; parts text:='';
 sets integer; loaded integer; vol text;
BEGIN
 IF NOT private.cl360_exact_v1(s,ARRAY['schema','activityId','clientId','origin','sport','startedAt','endedAt','activeMs','distanceMeters','gpsPartial','heartRate','strength'])
 OR s->'schema' IS DISTINCT FROM '"iberfit.free-activity.owner-summary.v1"'::jsonb OR s->'activityId' IS DISTINCT FROM pg_catalog.to_jsonb(a::text)
 OR s->'clientId' IS DISTINCT FROM pg_catalog.to_jsonb(c::text) OR s->'origin' IS DISTINCT FROM '"self-recorded"'::jsonb
 OR pg_catalog.jsonb_typeof(s->'sport') IS DISTINCT FROM 'string' OR (s->>'sport') NOT IN ('strength','running','walking','cycling','swimming','hiit','mobility','other')
 OR pg_catalog.jsonb_typeof(s->'gpsPartial') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'CL360_INVALID_SUMMARY' USING ERRCODE='22023'; END IF;
 sport:=s->>'sport'; st:=private.cl360_num_v1(s->'startedAt',0,8640000000000000,0); en:=private.cl360_num_v1(s->'endedAt',st::numeric,8640000000000000,0);
 act:=private.cl360_num_v1(s->'activeMs',0,86400000,0); partial:=(s->'gpsPartial')::text;
 dist:=CASE WHEN s->'distanceMeters'='null'::jsonb THEN 'null' ELSE private.cl360_num_v1(s->'distanceMeters',0,3100000,2) END;
 IF sport NOT IN ('running','walking','cycling') AND (dist<>'null' OR partial<>'false') THEN RAISE EXCEPTION 'CL360_INVALID_GPS' USING ERRCODE='22023'; END IF;
 h:=s->'heartRate';
 IF h<>'null'::jsonb THEN
  IF NOT private.cl360_exact_v1(h,ARRAY['sampleCount','meanBpm','minBpm','maxBpm','sourceCounts']) THEN RAISE EXCEPTION 'CL360_INVALID_PULSE' USING ERRCODE='22023'; END IF;
  cnt:=private.cl360_num_v1(h->'sampleCount',1,200000,0)::integer; mn:=private.cl360_num_v1(h->'minBpm',25,240,0)::integer; mx:=private.cl360_num_v1(h->'maxBpm',mn,240,0)::integer;
  counts:=h->'sourceCounts';
  IF pg_catalog.jsonb_typeof(counts) IS DISTINCT FROM 'object' OR EXISTS(SELECT 1 FROM pg_catalog.jsonb_object_keys(counts) j(key) WHERE key NOT IN ('apple_health','ble_direct','wear_os_health_services')) THEN RAISE EXCEPTION 'CL360_INVALID_PULSE' USING ERRCODE='22023'; END IF;
  FOREACH k IN ARRAY ARRAY['apple_health','ble_direct','wear_os_health_services'] LOOP
   IF counts ? k THEN v:=private.cl360_num_v1(counts->k,1,cnt,0); total:=total+v::integer; parts:=parts||CASE WHEN parts='' THEN '' ELSE ',' END||'"'||k||'":'||v; END IF;
  END LOOP;
  IF total<>cnt THEN RAISE EXCEPTION 'CL360_INVALID_PULSE' USING ERRCODE='22023'; END IF;
  hr:='{"sampleCount":'||cnt||',"meanBpm":'||private.cl360_num_v1(h->'meanBpm',mn,mx,2)||',"minBpm":'||mn||',"maxBpm":'||mx||',"sourceCounts":{'||parts||'}}';
 END IF;
 x:=s->'strength';
 IF sport='strength' THEN
  IF NOT private.cl360_exact_v1(x,ARRAY['exerciseCount','setCount','repetitions','loadedSetCount','recordedVolumeKg']) THEN RAISE EXCEPTION 'CL360_INVALID_STRENGTH' USING ERRCODE='22023'; END IF;
  sets:=private.cl360_num_v1(x->'setCount',0,500,0)::integer; loaded:=private.cl360_num_v1(x->'loadedSetCount',0,sets,0)::integer;
  IF loaded=0 THEN IF x->'recordedVolumeKg'<>'null'::jsonb THEN RAISE EXCEPTION 'CL360_INVALID_STRENGTH' USING ERRCODE='22023'; END IF; vol:='null'; ELSE vol:=private.cl360_num_v1(x->'recordedVolumeKg',0,loaded*200000,2); END IF;
  strength:='{"exerciseCount":'||private.cl360_num_v1(x->'exerciseCount',CASE WHEN sets=0 THEN 0 ELSE 1 END,sets,0)||',"setCount":'||sets||',"repetitions":'||private.cl360_num_v1(x->'repetitions',sets,sets*200,0)||',"loadedSetCount":'||loaded||',"recordedVolumeKg":'||vol||'}';
 ELSIF x<>'null'::jsonb THEN RAISE EXCEPTION 'CL360_INVALID_STRENGTH' USING ERRCODE='22023'; END IF;
 RETURN '{"schema":"iberfit.free-activity.owner-summary.v1","activityId":"'||a||'","clientId":"'||c||'","origin":"self-recorded","sport":"'||sport||'","startedAt":'||st||',"endedAt":'||en||',"activeMs":'||act||',"distanceMeters":'||dist||',"gpsPartial":'||partial||',"heartRate":'||hr||',"strength":'||strength||'}';
END $$;
-- Keep authority in canonical relations. Locking the actual access/profile and
-- assignment rows serializes revocation with every history operation.
CREATE FUNCTION private.cl360_gateway_v1(op text,r jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); role_name text; session_claim text; session_uuid uuid;
 c uuid; owner_id_v uuid; assignment uuid:='00000000-0000-0000-0000-000000000000'; coach uuid; ar integer;
 grant_row private.cl360_grant_v1%rowtype; release_row private.cl360_release_v1%rowtype;
 purpose text; expected integer; allowed boolean; rev integer; item jsonb; aid uuid; d text; canonical text; existing text; existing_summary jsonb; result jsonb:='[]'::jsonb; seen uuid[]:=ARRAY[]::uuid[]; outcome text;
 cursor_ms bigint; cursor_id uuid; lim integer; row_count integer; page_rows jsonb; next_cursor jsonb; overview jsonb; now_ms bigint;
BEGIN
 IF op IS NULL OR op NOT IN ('grant','set-grant','inspect','commit','coach-history','recipients','native-binding-authority') THEN RAISE EXCEPTION 'CL360_INVALID_OPERATION' USING ERRCODE='22023'; END IF;
 IF actor IS NULL OR coalesce(auth.jwt()->>'is_anonymous','false')<>'false' THEN RAISE EXCEPTION 'CL360_AUTH_REQUIRED' USING ERRCODE='42501'; END IF;
 -- Pin the current actor role before evaluating privileged assurance.
 SELECT p.role::text INTO role_name FROM public.user_profiles p WHERE p.user_id=actor FOR SHARE;
 IF NOT FOUND OR role_name NOT IN ('client','coach') THEN RAISE EXCEPTION 'CL360_FORBIDDEN' USING ERRCODE='42501'; END IF;
 PERFORM public.iberfit_require_privileged_assurance_v65d();
 SELECT * INTO release_row FROM private.cl360_release_v1 WHERE singleton FOR SHARE;
 IF NOT FOUND OR NOT release_row.enabled OR public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA' THEN RAISE EXCEPTION 'CL360_RELEASE_CLOSED' USING ERRCODE='42501'; END IF;
 IF pg_catalog.jsonb_typeof(r) IS DISTINCT FROM 'object' OR pg_catalog.octet_length(r::text)>45000 OR pg_catalog.jsonb_typeof(r->'clientId') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'CL360_INVALID_REQUEST' USING ERRCODE='22023'; END IF;
 c:=(r->>'clientId')::uuid;
 IF c IS DISTINCT FROM release_row.qa_client_id THEN RAISE EXCEPTION 'CL360_QA_SCOPE_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.m26_canary_clients_v26 q WHERE q.client_id=c AND q.active FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CL360_QA_SCOPE_REQUIRED' USING ERRCODE='42501'; END IF;
 -- Active canonical access is required both for the client and a coach reader.
 BEGIN
 SELECT a.auth_user_id INTO STRICT owner_id_v FROM public.client_access_v26 a JOIN public.user_profiles p ON p.user_id=a.auth_user_id AND p.client_id=a.client_id AND p.role::text='client'
 WHERE a.client_id=c AND a.status='activo' AND a.auth_user_id IS NOT NULL FOR SHARE OF a,p;
 EXCEPTION WHEN NO_DATA_FOUND OR TOO_MANY_ROWS THEN RAISE EXCEPTION 'CL360_FORBIDDEN' USING ERRCODE='42501'; END;
 IF (role_name='client' AND (actor<>owner_id_v OR public.iberfit_client_id() IS DISTINCT FROM c)) OR role_name NOT IN ('client','coach') THEN RAISE EXCEPTION 'CL360_FORBIDDEN' USING ERRCODE='42501'; END IF;
 -- Require a real session rather than only a not-yet-expired JWT. No user metadata is trusted.
 session_claim:=auth.jwt()->>'session_id';
 IF session_claim IS NULL OR session_claim !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RAISE EXCEPTION 'CL360_SESSION_REQUIRED' USING ERRCODE='42501'; END IF;
 session_uuid:=session_claim::uuid;
 -- Use the canonical UUID primary key (no cast on the indexed column).
 -- Recheck expiry after acquiring the row lock, not at transaction start.
 PERFORM 1 FROM auth.sessions s WHERE s.id=session_uuid AND s.user_id=actor FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CL360_SESSION_REQUIRED' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM auth.sessions s WHERE s.id=session_uuid AND s.user_id=actor AND (s.not_after IS NULL OR s.not_after>pg_catalog.clock_timestamp());
 IF NOT FOUND THEN RAISE EXCEPTION 'CL360_SESSION_REQUIRED' USING ERRCODE='42501'; END IF;
 -- Authorization receipt for a separate server-side signer. The native
 -- challenge is random and single-use on Android; this is not a bearer grant.
 IF op='native-binding-authority' THEN
  IF role_name<>'client' OR NOT private.cl360_exact_v1(r,ARRAY['clientId','challenge']) OR pg_catalog.jsonb_typeof(r->'challenge') IS DISTINCT FROM 'string' OR (r->>'challenge') !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'CL360_FORBIDDEN' USING ERRCODE='42501'; END IF;
  RETURN pg_catalog.jsonb_build_object('schema','iberfit.native-binding-authority.v1','projectRef',release_row.project_ref,'ownerId',owner_id_v,'clientId',c,'sessionId',auth.jwt()->>'session_id','challenge',r->>'challenge');
 END IF;
 -- Discovery contains only current canonical assignments. No access is
 -- granted by discovery; grant/coach-history recheck all locks and revisions.
 IF op='recipients' THEN
  IF NOT private.cl360_exact_v1(r,ARRAY['clientId']) THEN RAISE EXCEPTION 'CL360_INVALID_REQUEST' USING ERRCODE='22023'; END IF;
  IF role_name='coach' AND NOT public.is_assigned_coach(c) THEN RAISE EXCEPTION 'CL360_FORBIDDEN' USING ERRCODE='42501'; END IF;
  SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('assignmentId',x.id,'coachId',x.coach_user_id,'displayName',x.display_name) ORDER BY x.id),'[]'::jsonb) INTO result
  FROM (SELECT a.id,a.coach_user_id,p.display_name,count(*) OVER(PARTITION BY a.coach_user_id) AS matches
    FROM public.iberfit_coach_client_assignments a JOIN public.user_profiles p ON p.user_id=a.coach_user_id AND p.role::text='coach'
    WHERE a.client_id=c::text AND a.status='active' AND a.starts_at<=(pg_catalog.now() AT TIME ZONE 'America/Santiago')::date AND (a.ends_at IS NULL OR a.ends_at>=(pg_catalog.now() AT TIME ZONE 'America/Santiago')::date)
      AND (role_name='client' OR a.coach_user_id=actor)
      AND EXISTS(SELECT 1 FROM public.client_assignments ca WHERE ca.client_id=c AND ca.coach_user_id=a.coach_user_id AND ca.active)) x
  WHERE x.matches=1;
  IF pg_catalog.jsonb_array_length(result)>20 THEN RAISE EXCEPTION 'CL360_RECIPIENT_LIMIT' USING ERRCODE='42501'; END IF;
  RETURN pg_catalog.jsonb_build_object('clientId',c,'recipients',result);
 END IF;
 purpose:=CASE WHEN op IN ('inspect','commit') THEN 'free-activity-owner-sync-v1' ELSE r->>'purpose' END;
 IF purpose='coaching-free-activity-summary-v1' THEN
  assignment:=(r->>'assignmentId')::uuid;
  IF assignment IS NULL OR assignment='00000000-0000-0000-0000-000000000000' THEN RAISE EXCEPTION 'CL360_FORBIDDEN' USING ERRCODE='42501'; END IF;
  SELECT a.coach_user_id,a.revision INTO coach,ar FROM public.iberfit_coach_client_assignments a
  WHERE a.id=assignment AND a.client_id=c::text AND a.status='active' AND a.starts_at<=(pg_catalog.now() AT TIME ZONE 'America/Santiago')::date AND (a.ends_at IS NULL OR a.ends_at>=(pg_catalog.now() AT TIME ZONE 'America/Santiago')::date) FOR SHARE;
  IF NOT FOUND OR (role_name='coach' AND (actor<>coach OR NOT public.is_assigned_coach(c))) THEN RAISE EXCEPTION 'CL360_FORBIDDEN' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.client_assignments a WHERE a.client_id=c AND a.coach_user_id=coach AND a.active FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CL360_FORBIDDEN' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.user_profiles p WHERE p.user_id=coach AND p.role::text='coach' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CL360_FORBIDDEN' USING ERRCODE='42501'; END IF;
 ELSIF purpose IS DISTINCT FROM 'free-activity-owner-sync-v1' OR role_name<>'client' THEN RAISE EXCEPTION 'CL360_FORBIDDEN' USING ERRCODE='42501'; END IF;
 -- One transaction lock for consent, reconciliation and read. A stale revision
 -- never re-enables a permission. An assignment change invalidates sharing.
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cl360:'||owner_id_v||':'||c,0));
 SELECT * INTO grant_row FROM private.cl360_grant_v1 g WHERE g.owner_id=owner_id_v AND g.client_id=c AND g.assignment_id=assignment;
 rev:=coalesce(grant_row.revision,1); allowed:=coalesce(grant_row.allowed,false) AND grant_row.coach_id IS NOT DISTINCT FROM coach AND grant_row.assignment_revision IS NOT DISTINCT FROM ar;
 -- A changed assignment cannot inherit a previous consent or a stale CAS.
 IF grant_row.owner_id IS NOT NULL AND (grant_row.coach_id IS DISTINCT FROM coach OR grant_row.assignment_revision IS DISTINCT FROM ar) THEN
  IF rev=2147483647 THEN RAISE EXCEPTION 'CL360_REVISION_EXHAUSTED' USING ERRCODE='40001'; END IF;
  rev:=rev+1; allowed:=false;
 END IF;
 IF op IN ('grant','set-grant') THEN
  IF NOT private.cl360_exact_v1(r,CASE WHEN coach IS NULL THEN ARRAY['clientId','purpose'] ELSE ARRAY['clientId','purpose','assignmentId'] END || CASE WHEN op='set-grant' THEN ARRAY['expectedRevision','allowed'] || CASE WHEN coach IS NULL THEN ARRAY[]::text[] ELSE ARRAY['expectedCoachId','expectedAssignmentRevision'] END ELSE ARRAY[]::text[] END) THEN RAISE EXCEPTION 'CL360_INVALID_REQUEST' USING ERRCODE='22023'; END IF;
  IF op='set-grant' THEN
   IF role_name<>'client' OR pg_catalog.jsonb_typeof(r->'allowed') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'CL360_FORBIDDEN' USING ERRCODE='42501'; END IF;
   IF coach IS NOT NULL AND (r->>'expectedCoachId' IS DISTINCT FROM coach::text OR private.cl360_num_v1(r->'expectedAssignmentRevision',1,2147483647,0)::integer IS DISTINCT FROM ar) THEN RAISE EXCEPTION 'CL360_STALE_RECIPIENT' USING ERRCODE='40001'; END IF;
   expected:=private.cl360_num_v1(r->'expectedRevision',1,2147483647,0)::integer;
   IF expected<>rev THEN RAISE EXCEPTION 'CL360_STALE_GRANT' USING ERRCODE='40001'; END IF;
   IF allowed IS DISTINCT FROM (r->>'allowed')::boolean OR (grant_row.owner_id IS NOT NULL AND (grant_row.coach_id IS DISTINCT FROM coach OR grant_row.assignment_revision IS DISTINCT FROM ar)) THEN
    IF rev=2147483647 THEN RAISE EXCEPTION 'CL360_REVISION_EXHAUSTED' USING ERRCODE='40001'; END IF;
    allowed:=(r->>'allowed')::boolean; rev:=rev+1;
    INSERT INTO private.cl360_grant_v1(owner_id,client_id,assignment_id,coach_id,assignment_revision,allowed,revision) VALUES(owner_id_v,c,assignment,coach,ar,allowed,rev)
    ON CONFLICT(owner_id,client_id,assignment_id) DO UPDATE SET allowed=excluded.allowed,revision=excluded.revision,coach_id=excluded.coach_id,assignment_revision=excluded.assignment_revision,updated_at=pg_catalog.now();
   END IF;
  END IF;
  RETURN pg_catalog.jsonb_build_object('purpose',purpose,'clientId',c,'allowed',allowed,'revision',rev)||CASE WHEN coach IS NULL THEN pg_catalog.jsonb_build_object('ownerId',owner_id_v) ELSE pg_catalog.jsonb_build_object('assignmentId',assignment,'coachId',coach,'assignmentRevision',ar) END;
 END IF;
 IF NOT allowed OR private.cl360_num_v1(r->'consentRevision',1,2147483647,0)::integer<>rev THEN RAISE EXCEPTION 'CL360_CONSENT_REQUIRED' USING ERRCODE='42501'; END IF;
 IF op IN ('inspect','commit') THEN
  IF role_name<>'client' OR NOT private.cl360_exact_v1(r,ARRAY['clientId','consentRevision','items']) OR pg_catalog.jsonb_typeof(r->'items') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'CL360_INVALID_REQUEST' USING ERRCODE='22023'; END IF;
  IF pg_catalog.jsonb_array_length(r->'items') NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION 'CL360_INVALID_REQUEST' USING ERRCODE='22023'; END IF;
  FOR item IN SELECT value FROM pg_catalog.jsonb_array_elements(r->'items') LOOP
   IF NOT private.cl360_exact_v1(item,CASE WHEN op='commit' THEN ARRAY['activityId','digest','summary'] ELSE ARRAY['activityId','digest'] END) OR pg_catalog.jsonb_typeof(item->'activityId') IS DISTINCT FROM 'string' OR pg_catalog.jsonb_typeof(item->'digest') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'CL360_INVALID_REQUEST' USING ERRCODE='22023'; END IF;
   aid:=(item->>'activityId')::uuid; d:=item->>'digest';
   IF aid=ANY(seen) OR d !~ '^[0-9a-f]{64}$' OR (aid::text<>item->>'activityId' OR aid::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') THEN RAISE EXCEPTION 'CL360_INVALID_REQUEST' USING ERRCODE='22023'; END IF; seen:=pg_catalog.array_append(seen,aid);
   SELECT h.digest,h.summary INTO existing,existing_summary FROM private.cl360_history_v1 h WHERE h.owner_id=owner_id_v AND h.client_id=c AND h.activity_id=aid;
   IF op='inspect' THEN outcome:=CASE WHEN existing IS NULL THEN 'missing' WHEN existing=d THEN 'present' ELSE 'conflict' END;
   ELSE
    canonical:=private.cl360_canonical_v1(item->'summary',c,aid);
    IF d<>pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('["IBERFIT|free-activity-owner-summary|v1","'||release_row.project_ref||'","'||owner_id_v||'",'||canonical||']','UTF8')),'hex') THEN RAISE EXCEPTION 'CL360_DIGEST_MISMATCH' USING ERRCODE='22023'; END IF;
    IF existing IS NOT NULL THEN IF existing<>d OR existing_summary IS DISTINCT FROM item->'summary' THEN RAISE EXCEPTION 'CL360_CONFLICT' USING ERRCODE='23505'; END IF; outcome:='present';
    ELSE INSERT INTO private.cl360_history_v1(owner_id,client_id,activity_id,digest,sport,ended_at,active_ms,distance_m,gps_partial,summary) VALUES(owner_id_v,c,aid,d,item->'summary'->>'sport',(item->'summary'->>'endedAt')::bigint,(item->'summary'->>'activeMs')::bigint,(item->'summary'->>'distanceMeters')::numeric,(item->'summary'->>'gpsPartial')::boolean,item->'summary'); outcome:='stored'; END IF;
   END IF;
   result:=result||pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('activityId',aid,'digest',d,'status',outcome));
  END LOOP;
  RETURN pg_catalog.jsonb_build_object('schema','iberfit.free-activity.'||op||'-receipt.v1','ownerId',owner_id_v,'clientId',c,'consentRevision',rev,'items',result);
 END IF;
 IF op<>'coach-history' OR role_name<>'coach' OR coach IS NULL OR NOT private.cl360_exact_v1(r,ARRAY['clientId','assignmentId','purpose','consentRevision','cursor','limit']) THEN RAISE EXCEPTION 'CL360_FORBIDDEN' USING ERRCODE='42501'; END IF;
 lim:=private.cl360_num_v1(r->'limit',1,10,0)::integer;
 IF r->'cursor'<>'null'::jsonb THEN
  IF NOT private.cl360_exact_v1(r->'cursor',ARRAY['endedAt','activityId']) THEN RAISE EXCEPTION 'CL360_INVALID_CURSOR' USING ERRCODE='22023'; END IF;
  cursor_ms:=private.cl360_num_v1(r->'cursor'->'endedAt',0,8640000000000000,0)::bigint; cursor_id:=(r->'cursor'->>'activityId')::uuid; IF cursor_id IS NULL THEN RAISE EXCEPTION 'CL360_INVALID_CURSOR' USING ERRCODE='22023'; END IF;
 END IF;
 WITH q AS (SELECT h.*,pg_catalog.row_number() OVER(ORDER BY h.ended_at DESC,h.activity_id) rn FROM private.cl360_history_v1 h WHERE h.owner_id=owner_id_v AND h.client_id=c AND (cursor_ms IS NULL OR h.ended_at<cursor_ms OR (h.ended_at=cursor_ms AND h.activity_id>cursor_id)) ORDER BY h.ended_at DESC,h.activity_id LIMIT lim+1)
 SELECT pg_catalog.count(*),coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('activityId',q.activity_id,'origin','self-recorded','sport',q.sport,'endedAt',q.ended_at,'activeMs',q.active_ms,'distanceMeters',q.distance_m,'gpsPartial',q.gps_partial) ORDER BY q.rn) FILTER(WHERE q.rn<=lim),'[]'::jsonb),
 (pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('endedAt',q.ended_at,'activityId',q.activity_id)) FILTER(WHERE q.rn=lim))->0 INTO row_count,page_rows,next_cursor FROM q;
 IF row_count<=lim THEN next_cursor:=NULL; END IF;
 IF cursor_ms IS NULL THEN now_ms:=pg_catalog.floor(EXTRACT(epoch FROM pg_catalog.now())*1000)::bigint;
 SELECT pg_catalog.jsonb_build_object('fromMs',now_ms-2419200000,'toMs',now_ms,'sports',coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('sport',q.sport,'count',q.n,'activeMs',q.ms) ORDER BY q.sport),'[]'::jsonb)) INTO overview FROM (SELECT h.sport,pg_catalog.count(*) n,pg_catalog.sum(h.active_ms) ms FROM private.cl360_history_v1 h WHERE h.owner_id=owner_id_v AND h.client_id=c AND h.ended_at BETWEEN now_ms-2419200000 AND now_ms GROUP BY h.sport) q;
 END IF;
 RETURN pg_catalog.jsonb_build_object('schema','iberfit.free-activity.coach-summary-page.v2','coachId',actor,'clientId',c,'assignmentId',assignment,'purpose',purpose,'consentRevision',rev,'rows',page_rows,'nextCursor',next_cursor,'overview',overview);
END $$;
REVOKE ALL ON FUNCTION private.cl360_exact_v1(jsonb,text[]),private.cl360_num_v1(jsonb,numeric,numeric,integer),private.cl360_canonical_v1(jsonb,uuid,uuid),private.cl360_gateway_v1(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
-- Public invoker wrapper. No executable grant until QA certification of exact SQL.
CREATE FUNCTION public.iberfit_free_activity_v1(p_operation text,p_request jsonb) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$ SELECT private.cl360_gateway_v1(p_operation,p_request) $$;
REVOKE ALL ON FUNCTION public.iberfit_free_activity_v1(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
