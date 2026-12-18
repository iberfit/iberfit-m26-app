-- CP24 REVIEW ONLY. Requires CP18 + CP21 + CP22 drafts and real canonical
-- history transaction, verified identity, keys, consent and DB role.
-- The new columns describe final proof, not a second activity/history table.
BEGIN;
ALTER TABLE iberfit_capture_authority.reservations
 ADD COLUMN completion_grant_sha text,
 ADD COLUMN completion_record_sha text,
 ADD COLUMN completion_terminal_sha text,
 ADD CONSTRAINT completion_proof_all_or_none CHECK (
   (completion_grant_sha IS NULL AND completion_record_sha IS NULL AND completion_terminal_sha IS NULL)
   OR (closed_at IS NOT NULL AND capture_side='WATCH' AND recovery_kind IS NULL
       AND completion_grant_sha IS NOT NULL AND completion_grant_sha ~ '^[0-9a-f]{64}$'
       AND completion_record_sha IS NOT NULL AND completion_record_sha ~ '^[0-9a-f]{64}$'
       AND completion_terminal_sha IS NOT NULL AND completion_terminal_sha ~ '^[0-9a-f]{64}$')
 );
-- Same lock order as CP21/22. NULL receipt = unresolved; exact receipt =
-- already completed; any other closed state fails, including recovery.
CREATE FUNCTION iberfit_capture_authority.lock_finished(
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
 IF NOT FOUND OR r.capture_side<>'WATCH' OR r.device IS DISTINCT FROM p_device OR r.nonce IS DISTINCT FROM p_nonce
 THEN RAISE EXCEPTION 'CAPTURE_COMPLETION_CONFLICT'; END IF;
 actual_grant:=concat_ws('|','IBERFIT_EXCLUSIVE_CAPTURE_V1',r.project,r.account_id,r.client_id,r.session_id,r.device,r.capture_side,r.activity_id,r.sport,r.nonce,r.fence,r.issued_ms,r.expires_ms);
 IF actual_grant IS DISTINCT FROM p_grant THEN RAISE EXCEPTION 'CAPTURE_COMPLETION_CONFLICT'; END IF;
 g:=encode(sha256(convert_to(actual_grant,'UTF8')),'hex');
 terminal:=concat_ws('|','IBERFIT_WATCH_TERMINAL_V1',g,p_record_sha,'STOPPED_RETIRED_FINISHED');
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
-- INTERNAL ONLY. Caller MUST hold canonical row/identity lock in the same
-- transaction, verify device/issuer and read back original row/provenance.
-- This routine alone cannot verify the canonical row in an unknown schema.
CREATE FUNCTION iberfit_capture_authority.close_finished(
 p_project text,p_activity uuid,p_device text,p_nonce text,p_grant text,p_record_sha text,p_terminal text
) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE receipt text; g text; t text; r iberfit_capture_authority.reservations%ROWTYPE;
BEGIN
 receipt:=iberfit_capture_authority.lock_finished(p_project,p_activity,p_device,p_nonce,p_grant,p_record_sha,p_terminal);
 IF receipt IS NOT NULL THEN RETURN receipt; END IF;
 g:=encode(sha256(convert_to(p_grant,'UTF8')),'hex');
 t:=encode(sha256(convert_to(p_terminal,'UTF8')),'hex');
 UPDATE iberfit_capture_authority.reservations
 SET completion_grant_sha=g,completion_record_sha=p_record_sha,completion_terminal_sha=t,closed_at=clock_timestamp()
 WHERE project=p_project AND activity_id=p_activity AND closed_at IS NULL
 RETURNING * INTO r;
 IF NOT FOUND OR ROW(r.completion_grant_sha,r.completion_record_sha,r.completion_terminal_sha)
 IS DISTINCT FROM ROW(g,p_record_sha,t) THEN RAISE EXCEPTION 'CAPTURE_COMPLETION_CONFLICT'; END IF;
 RETURN concat_ws('|','IBERFIT_CANONICAL_IMPORT_V1',g,p_record_sha,t,'COMMITTED_CLOSED');
END $$;
REVOKE ALL ON FUNCTION iberfit_capture_authority.lock_finished(text,uuid,text,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION iberfit_capture_authority.close_finished(text,uuid,text,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
