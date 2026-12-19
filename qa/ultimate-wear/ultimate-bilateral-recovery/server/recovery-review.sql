-- CP26 REVIEW ONLY, after CP18/21/22/24/25. No public grants.
BEGIN;
ALTER TABLE iberfit_capture_authority.unstarted_tombstones
 ADD COLUMN capture_side text NOT NULL DEFAULT 'WATCH' CHECK (capture_side IN ('PHONE','WATCH'));
CREATE FUNCTION iberfit_capture_authority.cancel_unstarted_bilateral(
 p_project text,p_account uuid,p_client uuid,p_session uuid,p_device text,
 p_side text,p_activity uuid,p_sport text,p_nonce text,p_request_digest text
) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE r iberfit_capture_authority.reservations%ROWTYPE;
 t iberfit_capture_authority.unstarted_tombstones%ROWTYPE;
BEGIN
 IF p_project IS NULL OR p_account IS NULL OR p_client IS NULL OR p_session IS NULL OR p_device IS NULL OR p_activity IS NULL OR p_sport IS NULL OR p_nonce IS NULL OR p_side IS NULL OR p_side NOT IN ('PHONE','WATCH') OR p_request_digest IS NULL OR p_request_digest !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'CAPTURE_CANCEL_INVALID'; END IF;
 IF p_request_digest IS DISTINCT FROM encode(sha256(convert_to(concat_ws('|','IBERFIT_CAPTURE_REQUEST_V1',p_project,p_account,p_client,p_session,p_device,p_side,p_activity,p_sport,p_nonce),'UTF8')),'hex') THEN RAISE EXCEPTION 'CAPTURE_CANCEL_INVALID'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_project||'|'||p_activity::text, 72120));
 PERFORM pg_advisory_xact_lock(hashtextextended(p_project||'|'||p_device||'|'||p_nonce, 72121));
 SELECT * INTO t FROM iberfit_capture_authority.unstarted_tombstones
 WHERE project=p_project AND activity_id=p_activity;
 IF FOUND THEN
   IF ROW(t.account_id,t.client_id,t.session_id,t.device,t.capture_side,t.sport,t.nonce,t.request_digest)
      IS DISTINCT FROM ROW(p_account,p_client,p_session,p_device,p_side,p_sport,p_nonce,p_request_digest)
   THEN RAISE EXCEPTION 'CAPTURE_CANCEL_CONFLICT'; END IF;
   RETURN 'IBERFIT_CAPTURE_CANCEL_V1|'||t.request_digest||'|TOMBSTONE_COMMITTED';
 END IF;
 SELECT * INTO r FROM iberfit_capture_authority.reservations
 WHERE project=p_project AND activity_id=p_activity FOR UPDATE;
 IF FOUND THEN
   IF r.closed_at IS NOT NULL OR
      ROW(r.account_id,r.client_id,r.session_id,r.device,r.capture_side,r.sport,r.nonce)
      IS DISTINCT FROM ROW(p_account,p_client,p_session,p_device,p_side,p_sport,p_nonce)
   THEN RAISE EXCEPTION 'CAPTURE_CANCEL_CONFLICT'; END IF;
   UPDATE iberfit_capture_authority.reservations SET closed_at=clock_timestamp()
     WHERE fence=r.fence AND closed_at IS NULL;
   IF NOT FOUND THEN RAISE EXCEPTION 'CAPTURE_CANCEL_CONFLICT'; END IF;
 ELSE
   IF EXISTS(SELECT 1 FROM iberfit_capture_authority.reservations
      WHERE project=p_project AND device=p_device AND nonce=p_nonce)
   THEN RAISE EXCEPTION 'CAPTURE_CANCEL_CONFLICT'; END IF;
 END IF;
 -- If insertion fails, the reservation update rolls back as well.
 INSERT INTO iberfit_capture_authority.unstarted_tombstones
 (project,account_id,client_id,session_id,device,capture_side,activity_id,sport,nonce,request_digest)
 VALUES(p_project,p_account,p_client,p_session,p_device,p_side,p_activity,p_sport,p_nonce,p_request_digest);
 RETURN 'IBERFIT_CAPTURE_CANCEL_V1|'||p_request_digest||'|TOMBSTONE_COMMITTED';
END $$;
REVOKE ALL ON FUNCTION iberfit_capture_authority.cancel_unstarted_bilateral(text,uuid,uuid,uuid,text,text,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
-- Maintain legacy trusted WATCH function signature, with exact side checks.
CREATE OR REPLACE FUNCTION iberfit_capture_authority.cancel_unstarted(
 p_project text,p_account uuid,p_client uuid,p_session uuid,p_device text,
 p_activity uuid,p_sport text,p_nonce text,p_request_digest text
) RETURNS text LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog AS $$
 SELECT iberfit_capture_authority.cancel_unstarted_bilateral(p_project,p_account,p_client,p_session,p_device,'WATCH',p_activity,p_sport,p_nonce,p_request_digest)
$$;
ALTER TABLE iberfit_capture_authority.reservations
 DROP CONSTRAINT bound_recovery_all_or_none,
 ADD CONSTRAINT bound_recovery_all_or_none CHECK (
  (recovery_kind IS NULL AND recovery_checkpoint IS NULL AND recovery_grant_sig IS NULL
   AND recovery_terminal_sig IS NULL AND recovery_receipt IS NULL)
  OR (closed_at IS NOT NULL AND capture_side IN ('PHONE','WATCH')
   AND recovery_kind IS NOT NULL AND recovery_kind IN ('NO_CHECKPOINT','INTERRUPTED_CHECKPOINT','UNVERIFIED_END')
   AND recovery_checkpoint IS NOT NULL AND (pg_catalog.octet_length(recovery_checkpoint) BETWEEN 1 AND 1024 AND recovery_checkpoint ~ '^[A-Za-z0-9_-]+$')
   AND recovery_grant_sig IS NOT NULL AND recovery_grant_sig ~ '^[A-Za-z0-9_-]{1,100}$'
   AND recovery_terminal_sig IS NOT NULL AND recovery_terminal_sig ~ '^[A-Za-z0-9_-]{1,100}$'
   AND recovery_receipt IS NOT NULL AND length(recovery_receipt) <= 512)
 );
CREATE OR REPLACE FUNCTION iberfit_capture_authority.close_bound_recovery(
 p_project text,p_activity uuid,p_device text,p_nonce text,p_grant text,
 p_grant_sig text,p_checkpoint text,p_kind text,p_terminal text,p_terminal_sig text
) RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE r iberfit_capture_authority.reservations%ROWTYPE;
 actual_grant text; expected_terminal text; expected_receipt text; g text; j text; t text;
BEGIN
 IF p_kind IS NULL OR p_kind NOT IN ('NO_CHECKPOINT','INTERRUPTED_CHECKPOINT','UNVERIFIED_END')
    OR p_checkpoint IS NULL OR (pg_catalog.octet_length(p_checkpoint) NOT BETWEEN 1 AND 1024 OR p_checkpoint !~ '^[A-Za-z0-9_-]+$')
    OR p_grant_sig IS NULL OR p_grant_sig !~ '^[A-Za-z0-9_-]{1,100}$'
    OR p_terminal_sig IS NULL OR p_terminal_sig !~ '^[A-Za-z0-9_-]{1,100}$'
 THEN RAISE EXCEPTION 'CAPTURE_RECOVERY_INVALID'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_project||'|'||p_activity::text,72120));
 PERFORM pg_advisory_xact_lock(hashtextextended(p_project||'|'||p_device||'|'||p_nonce,72121));
 SELECT * INTO r FROM iberfit_capture_authority.reservations
 WHERE project=p_project AND activity_id=p_activity FOR UPDATE;
 IF NOT FOUND OR r.capture_side NOT IN ('PHONE','WATCH') OR r.device IS DISTINCT FROM p_device OR r.nonce IS DISTINCT FROM p_nonce
 THEN RAISE EXCEPTION 'CAPTURE_RECOVERY_CONFLICT'; END IF;
 actual_grant:=concat_ws('|','IBERFIT_EXCLUSIVE_CAPTURE_V1',r.project,r.account_id,r.client_id,r.session_id,r.device,r.capture_side,r.activity_id,r.sport,r.nonce,r.fence,r.issued_ms,r.expires_ms);
 IF actual_grant IS DISTINCT FROM p_grant THEN RAISE EXCEPTION 'CAPTURE_RECOVERY_CONFLICT'; END IF;
 g:=encode(sha256(convert_to(actual_grant,'UTF8')),'hex');
 j:=encode(sha256(convert_to(p_checkpoint,'UTF8')),'hex');
 expected_terminal:=concat_ws('|','IBERFIT_'||r.capture_side||'_BOUND_RECOVERY_V1',g,j,p_kind,'IDLE_FENCE_RETIRED');
 IF expected_terminal IS DISTINCT FROM p_terminal THEN RAISE EXCEPTION 'CAPTURE_RECOVERY_CONFLICT'; END IF;
 t:=encode(sha256(convert_to(expected_terminal,'UTF8')),'hex');
 expected_receipt:=concat_ws('|','IBERFIT_CAPTURE_RECOVERY_V1',g,j,t,p_kind,'ARCHIVED_CLOSED');
 IF r.closed_at IS NOT NULL THEN
  IF ROW(r.recovery_kind,r.recovery_checkpoint,r.recovery_grant_sig,r.recovery_terminal_sig,r.recovery_receipt)
    IS DISTINCT FROM ROW(p_kind,p_checkpoint,p_grant_sig,p_terminal_sig,expected_receipt)
  THEN RAISE EXCEPTION 'CAPTURE_RECOVERY_CONFLICT'; END IF;
  RETURN r.recovery_receipt;
 END IF;
 IF EXISTS(SELECT 1 FROM iberfit_capture_authority.unstarted_tombstones
    WHERE project=p_project AND activity_id=p_activity)
 THEN RAISE EXCEPTION 'CAPTURE_RECOVERY_CONFLICT'; END IF;
 UPDATE iberfit_capture_authority.reservations
 SET recovery_kind=p_kind,recovery_checkpoint=p_checkpoint,recovery_grant_sig=p_grant_sig,
     recovery_terminal_sig=p_terminal_sig,recovery_receipt=expected_receipt,closed_at=clock_timestamp()
 WHERE fence=r.fence AND closed_at IS NULL
 RETURNING * INTO r;
 IF NOT FOUND OR r.recovery_receipt IS DISTINCT FROM expected_receipt THEN RAISE EXCEPTION 'CAPTURE_RECOVERY_CONFLICT'; END IF;
 RETURN r.recovery_receipt;
END $$;
REVOKE ALL ON FUNCTION iberfit_capture_authority.cancel_unstarted(text,uuid,uuid,uuid,text,uuid,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION iberfit_capture_authority.close_bound_recovery(text,uuid,text,text,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
