-- CP22 REVIEW ONLY. Requires CP18 + CP21 draft schema, real canonical
-- history/identity integration, role and RLS reconciliation, disposable QA.
-- No new exercise/history table. Retain exact recovery evidence on original
-- reservation; do not count as a completed athletic activity.
BEGIN;
ALTER TABLE iberfit_capture_authority.reservations
 ADD COLUMN recovery_kind text,
 ADD COLUMN recovery_checkpoint text,
 ADD COLUMN recovery_grant_sig text,
 ADD COLUMN recovery_terminal_sig text,
 ADD COLUMN recovery_receipt text,
 ADD CONSTRAINT bound_recovery_all_or_none CHECK (
  (recovery_kind IS NULL AND recovery_checkpoint IS NULL AND recovery_grant_sig IS NULL
   AND recovery_terminal_sig IS NULL AND recovery_receipt IS NULL)
  OR (closed_at IS NOT NULL AND capture_side='WATCH'
   AND recovery_kind IS NOT NULL AND recovery_kind IN ('NO_CHECKPOINT','INTERRUPTED_CHECKPOINT','UNVERIFIED_END')
   AND recovery_checkpoint IS NOT NULL AND (pg_catalog.octet_length(recovery_checkpoint) BETWEEN 1 AND 1024 AND recovery_checkpoint ~ '^[A-Za-z0-9_-]+$')
   AND recovery_grant_sig IS NOT NULL AND recovery_grant_sig ~ '^[A-Za-z0-9_-]{1,100}$'
   AND recovery_terminal_sig IS NOT NULL AND recovery_terminal_sig ~ '^[A-Za-z0-9_-]{1,100}$'
   AND recovery_receipt IS NOT NULL AND length(recovery_receipt) <= 512)
 );
-- No privileges added. Existing private RLS and privilege restrictions remain.
-- Caller MUST verify trusted issuer/device signatures and canonical journal
-- codec, independent auth/consent and exact claim before this call. In the same
-- transaction lock actual canonical identity and reject any completed record;
-- connect non-completion archival to canonical history/readback. Do not sign
-- until commit (and exact readback) succeeds.
CREATE FUNCTION iberfit_capture_authority.close_bound_recovery(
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
 IF NOT FOUND OR r.capture_side<>'WATCH' OR r.device IS DISTINCT FROM p_device OR r.nonce IS DISTINCT FROM p_nonce
 THEN RAISE EXCEPTION 'CAPTURE_RECOVERY_CONFLICT'; END IF;
 actual_grant:=concat_ws('|','IBERFIT_EXCLUSIVE_CAPTURE_V1',r.project,r.account_id,r.client_id,r.session_id,r.device,r.capture_side,r.activity_id,r.sport,r.nonce,r.fence,r.issued_ms,r.expires_ms);
 IF actual_grant IS DISTINCT FROM p_grant THEN RAISE EXCEPTION 'CAPTURE_RECOVERY_CONFLICT'; END IF;
 g:=encode(sha256(convert_to(actual_grant,'UTF8')),'hex');
 j:=encode(sha256(convert_to(p_checkpoint,'UTF8')),'hex');
 expected_terminal:=concat_ws('|','IBERFIT_WATCH_BOUND_RECOVERY_V1',g,j,p_kind,'IDLE_FENCE_RETIRED');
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
REVOKE ALL ON FUNCTION iberfit_capture_authority.close_bound_recovery(text,uuid,text,text,text,text,text,text,text,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
