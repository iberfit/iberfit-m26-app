-- CP25 REVIEW ONLY; apply only after CP18/21/22/24 review scripts to disposable QA.
-- Existing PHONE and WATCH reservations share the same exclusive client lock,
-- original activity identity and proof columns. No new table or permissions.
BEGIN;
ALTER TABLE iberfit_capture_authority.reservations
 DROP CONSTRAINT completion_proof_all_or_none,
 ADD CONSTRAINT completion_proof_all_or_none CHECK (
   (completion_grant_sha IS NULL AND completion_record_sha IS NULL AND completion_terminal_sha IS NULL)
   OR (closed_at IS NOT NULL AND capture_side IN ('PHONE','WATCH') AND recovery_kind IS NULL
       AND completion_grant_sha IS NOT NULL AND completion_grant_sha ~ '^[0-9a-f]{64}$'
       AND completion_record_sha IS NOT NULL AND completion_record_sha ~ '^[0-9a-f]{64}$'
       AND completion_terminal_sha IS NOT NULL AND completion_terminal_sha ~ '^[0-9a-f]{64}$')
 );
CREATE OR REPLACE FUNCTION iberfit_capture_authority.lock_finished(
 p_project text,p_activity uuid,p_device text,p_nonce text,p_grant text,p_record_sha text,p_terminal text
) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE r iberfit_capture_authority.reservations%ROWTYPE;
 actual_grant text; g text; t text; terminal text;
BEGIN
 IF p_project IS NULL OR p_activity IS NULL OR p_device IS NULL OR p_nonce IS NULL
 OR p_grant IS NULL OR length(p_grant)>768
 OR p_record_sha IS NULL OR p_record_sha !~ '^[0-9a-f]{64}$'
 OR p_terminal IS NULL OR length(p_terminal)>4096
 THEN RAISE EXCEPTION 'CAPTURE_COMPLETION_INVALID'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_project||'|'||p_activity::text,72120));
 PERFORM pg_advisory_xact_lock(hashtextextended(p_project||'|'||p_device||'|'||p_nonce,72121));
 SELECT * INTO r FROM iberfit_capture_authority.reservations
 WHERE project=p_project AND activity_id=p_activity FOR UPDATE;
 IF NOT FOUND OR r.capture_side NOT IN ('PHONE','WATCH') OR r.device IS DISTINCT FROM p_device OR r.nonce IS DISTINCT FROM p_nonce
 THEN RAISE EXCEPTION 'CAPTURE_COMPLETION_CONFLICT'; END IF;
 actual_grant:=concat_ws('|','IBERFIT_EXCLUSIVE_CAPTURE_V1',r.project,r.account_id,r.client_id,r.session_id,r.device,r.capture_side,r.activity_id,r.sport,r.nonce,r.fence,r.issued_ms,r.expires_ms);
 IF actual_grant IS DISTINCT FROM p_grant THEN RAISE EXCEPTION 'CAPTURE_COMPLETION_CONFLICT'; END IF;
 g:=encode(sha256(convert_to(actual_grant,'UTF8')),'hex');
 terminal:=concat_ws('|','IBERFIT_'||r.capture_side||'_TERMINAL_V1',g,p_record_sha,'STOPPED_RETIRED_FINISHED');
 IF terminal IS DISTINCT FROM p_terminal THEN RAISE EXCEPTION 'CAPTURE_COMPLETION_CONFLICT'; END IF;
 t:=encode(sha256(convert_to(terminal,'UTF8')),'hex');
 IF EXISTS(SELECT 1 FROM iberfit_capture_authority.unstarted_tombstones
 WHERE project=p_project AND (activity_id=p_activity OR (device=p_device AND nonce=p_nonce)))
 OR r.recovery_kind IS NOT NULL THEN RAISE EXCEPTION 'CAPTURE_COMPLETION_CONFLICT'; END IF;
 IF r.closed_at IS NULL THEN RETURN NULL; END IF;
 IF ROW(r.completion_grant_sha,r.completion_record_sha,r.completion_terminal_sha)
 IS DISTINCT FROM ROW(g,p_record_sha,t) THEN RAISE EXCEPTION 'CAPTURE_COMPLETION_CONFLICT'; END IF;
 RETURN concat_ws('|','IBERFIT_CANONICAL_IMPORT_V1',g,p_record_sha,t,'COMMITTED_CLOSED');
END $$;
-- close_finished continues to call lock_finished in the same transaction.
REVOKE ALL ON FUNCTION iberfit_capture_authority.lock_finished(text,uuid,text,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
