-- QA only; no activation or credential provisioning.
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SELECT pg_catalog.pg_advisory_xact_lock(761260195);
DO $pre$
BEGIN
 IF public.iberfit_environment()->>'environment' IS DISTINCT FROM 'QA'
 OR current_user IS DISTINCT FROM 'postgres'
 OR pg_catalog.to_regnamespace('iberfit_capture_authority') IS NOT NULL
 OR pg_catalog.to_regnamespace('iberfit_capture_broker') IS NOT NULL
 OR EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname IN ('iberfit_capture_worker','iberfit_capture_login'))
 THEN RAISE EXCEPTION 'CAPTURE_INSTALL_TARGET_DRIFT'; END IF;
END $pre$;
