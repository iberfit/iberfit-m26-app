-- LAB ONLY: caller must first remove candidate Edge RPC dependency.
BEGIN;
DROP FUNCTION public.iberfit_webauthn_finalize_authentication_v1(uuid,uuid,text,text,bigint,bigint);
DROP FUNCTION public.iberfit_webauthn_finalize_registration_v1(uuid,uuid,text,text,text,bigint,text[],text,boolean);
DROP FUNCTION public.iberfit_webauthn_commit_assurance_v1(uuid,uuid,text);
DROP FUNCTION public.iberfit_webauthn_lock_session_v1(uuid,uuid,text);
COMMIT;
