-- CP30 LAB CANDIDATE ONLY. Not a production migration or deployment instruction.
-- Trusted Edge has already verified the ceremony and consumed its challenge.
-- The database owns the final authorization and write boundary.
BEGIN;
CREATE FUNCTION public.iberfit_webauthn_lock_session_v1(p_user uuid,p_session uuid,p_rp text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=''
AS $fn$
BEGIN
 IF p_user IS NULL OR p_session IS NULL OR p_rp IS NULL OR p_rp NOT IN
 ('m26-canary.iberfit.cl','app.iberfit.cl','coach.iberfit.cl') THEN RETURN false; END IF;
 -- Stable owner row serializes first enrollment even when no credential exists.
 PERFORM 1 FROM auth.users WHERE id=p_user FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 PERFORM 1 FROM auth.sessions WHERE id=p_session AND user_id=p_user FOR UPDATE;
 RETURN FOUND;
END
$fn$;
REVOKE ALL ON FUNCTION public.iberfit_webauthn_lock_session_v1(uuid,uuid,text) FROM PUBLIC,anon,authenticated,authenticator,service_role;

CREATE FUNCTION public.iberfit_webauthn_commit_assurance_v1(p_user uuid,p_session uuid,p_credential text)
RETURNS timestamptz LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=''
AS $fn$
DECLARE
 v_now timestamptz:=clock_timestamp();
 v_expires timestamptz:=v_now+interval '12 hours';
BEGIN
 INSERT INTO public.iberfit_privileged_assurance_v1(user_id,session_id,credential_id,verified_at,expires_at,revoked_at)
 VALUES(p_user,p_session,p_credential,v_now,v_expires,NULL)
 ON CONFLICT(user_id,session_id) DO UPDATE SET
 credential_id=EXCLUDED.credential_id,verified_at=EXCLUDED.verified_at,expires_at=EXCLUDED.expires_at,revoked_at=NULL;
 RETURN v_expires;
END
$fn$;
REVOKE ALL ON FUNCTION public.iberfit_webauthn_commit_assurance_v1(uuid,uuid,text) FROM PUBLIC,anon,authenticated,authenticator,service_role;

CREATE FUNCTION public.iberfit_webauthn_finalize_registration_v1(
 p_user uuid,p_session uuid,p_rp text,p_credential text,p_public_key text,p_counter bigint,
 p_transports text[],p_device_type text,p_backed_up boolean)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE v_expires timestamptz;
BEGIN
 IF NOT public.iberfit_webauthn_lock_session_v1(p_user,p_session,p_rp) THEN
  RETURN jsonb_build_object('ok',false,'code','M26_AUTH_SESSION_INVALID');
 END IF;
 IF EXISTS(SELECT 1 FROM public.iberfit_webauthn_credentials_v1
  WHERE user_id=p_user AND rp_id=p_rp AND revoked_at IS NULL) THEN
  -- Recheck and lock both rows inside the same transaction as the insert.
  PERFORM 1 FROM public.iberfit_privileged_assurance_v1 a
  JOIN public.iberfit_webauthn_credentials_v1 c ON c.credential_id=a.credential_id
    AND c.user_id=a.user_id AND c.rp_id=p_rp AND c.revoked_at IS NULL
  WHERE a.user_id=p_user AND a.session_id=p_session AND a.revoked_at IS NULL
    AND a.expires_at>clock_timestamp()
  FOR UPDATE OF a,c;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','M26_WEBAUTHN_EXISTING_VERIFICATION_REQUIRED'); END IF;
 END IF;
 INSERT INTO public.iberfit_webauthn_credentials_v1
 (user_id,rp_id,credential_id,public_key_b64,counter,transports,device_type,backed_up,friendly_name)
 VALUES(p_user,p_rp,p_credential,p_public_key,p_counter,p_transports,p_device_type,p_backed_up,'IBERFIT acceso seguro · '||p_rp)
 ON CONFLICT(credential_id) DO NOTHING;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','M26_WEBAUTHN_CREDENTIAL_ALREADY_REGISTERED'); END IF;
 -- An exception here rolls back the credential insert as well.
 v_expires:=public.iberfit_webauthn_commit_assurance_v1(p_user,p_session,p_credential);
 RETURN jsonb_build_object('ok',true,'expiresAt',v_expires);
END
$fn$;
REVOKE ALL ON FUNCTION public.iberfit_webauthn_finalize_registration_v1(uuid,uuid,text,text,text,bigint,text[],text,boolean) FROM PUBLIC,anon,authenticated,authenticator,service_role;
GRANT EXECUTE ON FUNCTION public.iberfit_webauthn_finalize_registration_v1(uuid,uuid,text,text,text,bigint,text[],text,boolean) TO service_role;

CREATE FUNCTION public.iberfit_webauthn_finalize_authentication_v1(
 p_user uuid,p_session uuid,p_rp text,p_credential text,p_expected_counter bigint,p_new_counter bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE v_expires timestamptz;
BEGIN
 IF NOT public.iberfit_webauthn_lock_session_v1(p_user,p_session,p_rp) THEN
  RETURN jsonb_build_object('ok',false,'code','M26_AUTH_SESSION_INVALID');
 END IF;
 IF p_expected_counter IS NULL OR p_new_counter IS NULL OR p_expected_counter<0 OR p_new_counter<p_expected_counter
   OR (p_expected_counter>0 AND p_new_counter=p_expected_counter) THEN
  RETURN jsonb_build_object('ok',false,'code','M26_WEBAUTHN_COUNTER_STALE');
 END IF;
 UPDATE public.iberfit_webauthn_credentials_v1 SET counter=p_new_counter,last_used_at=clock_timestamp()
 WHERE user_id=p_user AND rp_id=p_rp AND credential_id=p_credential AND counter=p_expected_counter AND revoked_at IS NULL;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'code','M26_WEBAUTHN_CREDENTIAL_CHANGED_RETRY'); END IF;
 v_expires:=public.iberfit_webauthn_commit_assurance_v1(p_user,p_session,p_credential);
 RETURN jsonb_build_object('ok',true,'expiresAt',v_expires);
END
$fn$;
REVOKE ALL ON FUNCTION public.iberfit_webauthn_finalize_authentication_v1(uuid,uuid,text,text,bigint,bigint) FROM PUBLIC,anon,authenticated,authenticator,service_role;
GRANT EXECUTE ON FUNCTION public.iberfit_webauthn_finalize_authentication_v1(uuid,uuid,text,text,bigint,bigint) TO service_role;
COMMIT;
