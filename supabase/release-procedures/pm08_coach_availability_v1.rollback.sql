-- Disable the new writer without deleting availability, receipts or audit history.
BEGIN;
REVOKE ALL ON FUNCTION public.iberfit_admin_coach_availability_v1(jsonb) FROM PUBLIC, anon, authenticated;
DROP FUNCTION public.iberfit_admin_coach_availability_v1(jsonb);
COMMIT;
