-- QA review, after registry-role-review.sql. Bounded owner read of the SAME
-- original immutable canonical history. No second table, no coach/admin access,
-- no raw binary, keys, tokens or sensor coordinates; read-only.
BEGIN;
CREATE FUNCTION iberfit_capture_broker.owner_history(v jsonb,n text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a jsonb; c uuid; owner uuid; lim integer; after_ms bigint; after_id uuid; result jsonb; next_cursor jsonb;
BEGIN
 IF NOT coalesce(private.cl360_exact_v1(v,ARRAY['client','cursor','limit']),false)
 OR pg_catalog.octet_length(v::text)>1024 OR pg_catalog.jsonb_typeof(v->'limit') IS DISTINCT FROM 'number'
 OR (v->>'limit') !~ '^([1-9]|10)$' THEN RAISE EXCEPTION 'CAPTURE_HISTORY_REQUEST'; END IF;
 c:=(v->>'client')::uuid;lim:=(v->>'limit')::integer;
 IF v->'cursor' IS DISTINCT FROM 'null'::jsonb THEN
  IF NOT coalesce(private.cl360_exact_v1(v->'cursor',ARRAY['endedAt','activityId']),false)
   OR pg_catalog.jsonb_typeof(v->'cursor'->'endedAt') IS DISTINCT FROM 'number'
   OR (v->'cursor'->>'endedAt') !~ '^[0-9]{1,16}$'
  THEN RAISE EXCEPTION 'CAPTURE_HISTORY_CURSOR'; END IF;
  after_ms:=(v->'cursor'->>'endedAt')::bigint;after_id:=(v->'cursor'->>'activityId')::uuid;
  IF after_ms NOT BETWEEN 0 AND 8640000000000000 OR after_id IS NULL THEN RAISE EXCEPTION 'CAPTURE_HISTORY_CURSOR'; END IF;
 END IF;
 a:=iberfit_capture_authority.broker_identity(c::text,n,true);owner:=(a->>'ownerId')::uuid;
 -- Entire page is authorized under the same original consent/owner lock.
 WITH candidates AS (
   SELECT h.activity_id,h.digest,h.summary,h.ended_at
   FROM private.cl360_history_v1 h
   WHERE h.owner_id=owner AND h.client_id=c AND
    (after_ms IS NULL OR h.ended_at<after_ms OR (h.ended_at=after_ms AND h.activity_id>after_id))
   ORDER BY h.ended_at DESC,h.activity_id ASC LIMIT lim+1
 ), numbered AS (
   SELECT *,pg_catalog.row_number() OVER(ORDER BY ended_at DESC,activity_id ASC) AS rn FROM candidates
 )
 SELECT coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('activityId',activity_id,'digest',digest,
 'canonical',private.cl360_canonical_v1(summary,c,activity_id)) ORDER BY rn) FILTER(WHERE rn<=lim),'[]'::jsonb),
 CASE WHEN pg_catalog.count(*)>lim THEN (pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('endedAt',ended_at,'activityId',activity_id)) FILTER(WHERE rn=lim))->0 ELSE 'null'::jsonb END
 INTO result,next_cursor FROM numbered;
 RETURN pg_catalog.jsonb_build_object('schema','iberfit.free-activity.owner-history-page.v1','project',a->>'projectRef',
 'account',owner,'client',c,'revision',a->'revision','rows',result,'next',next_cursor);
END $$;
REVOKE ALL ON FUNCTION iberfit_capture_broker.owner_history(jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION iberfit_capture_broker.owner_history(jsonb,text) TO iberfit_capture_worker;
COMMIT;
