-- QA-only rollback of the narrow consent/read route. No consent or history rows deleted.
BEGIN;
DO $guard$ BEGIN
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA'
 OR NOT EXISTS(SELECT 1 FROM iberfit_capture_authority.activation WHERE singleton AND NOT enabled AND NOT ever_opened)
 THEN RAISE EXCEPTION 'WEAR_CONSENT_ROLLBACK_BLOCKED'; END IF;
END $guard$;
DROP FUNCTION public.iberfit_wear_consent_read_v1(text,jsonb) RESTRICT;
COMMIT;
