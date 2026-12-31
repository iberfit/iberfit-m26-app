-- M44 private row parity for the Auth and Storage relations already in the
-- source census. Execute inside the exported MVCC transaction; on restore
-- execute before any session purge. Return ONLY aggregate digests, never rows.
SET TIME ZONE 'UTC';
SET DateStyle TO 'ISO, YMD';
SET IntervalStyle TO 'iso_8601';
SET bytea_output TO 'hex';
SET extra_float_digits TO 3;
WITH row_hashes AS (
  SELECT 'auth_users' AS category, count(*) AS rows,
    encode(sha256(convert_to(COALESCE(string_agg(row_hash, '' ORDER BY row_hash COLLATE "C"), ''), 'UTF8')), 'hex') AS sha256
  FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex') AS row_hash FROM auth.users AS t) AS hashed
  UNION ALL
  SELECT 'auth_identities' AS category, count(*) AS rows,
    encode(sha256(convert_to(COALESCE(string_agg(row_hash, '' ORDER BY row_hash COLLATE "C"), ''), 'UTF8')), 'hex') AS sha256
  FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex') AS row_hash FROM auth.identities AS t) AS hashed
  UNION ALL
  SELECT 'auth_sessions' AS category, count(*) AS rows,
    encode(sha256(convert_to(COALESCE(string_agg(row_hash, '' ORDER BY row_hash COLLATE "C"), ''), 'UTF8')), 'hex') AS sha256
  FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex') AS row_hash FROM auth.sessions AS t) AS hashed
  UNION ALL
  SELECT 'auth_refresh_tokens' AS category, count(*) AS rows,
    encode(sha256(convert_to(COALESCE(string_agg(row_hash, '' ORDER BY row_hash COLLATE "C"), ''), 'UTF8')), 'hex') AS sha256
  FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex') AS row_hash FROM auth.refresh_tokens AS t) AS hashed
  UNION ALL
  SELECT 'auth_mfa_factors' AS category, count(*) AS rows,
    encode(sha256(convert_to(COALESCE(string_agg(row_hash, '' ORDER BY row_hash COLLATE "C"), ''), 'UTF8')), 'hex') AS sha256
  FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex') AS row_hash FROM auth.mfa_factors AS t) AS hashed
  UNION ALL
  SELECT 'auth_webauthn_credentials' AS category, count(*) AS rows,
    encode(sha256(convert_to(COALESCE(string_agg(row_hash, '' ORDER BY row_hash COLLATE "C"), ''), 'UTF8')), 'hex') AS sha256
  FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex') AS row_hash FROM auth.webauthn_credentials AS t) AS hashed
  UNION ALL
  SELECT 'auth_oauth_clients' AS category, count(*) AS rows,
    encode(sha256(convert_to(COALESCE(string_agg(row_hash, '' ORDER BY row_hash COLLATE "C"), ''), 'UTF8')), 'hex') AS sha256
  FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex') AS row_hash FROM auth.oauth_clients AS t) AS hashed
  UNION ALL
  SELECT 'auth_sso_providers' AS category, count(*) AS rows,
    encode(sha256(convert_to(COALESCE(string_agg(row_hash, '' ORDER BY row_hash COLLATE "C"), ''), 'UTF8')), 'hex') AS sha256
  FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex') AS row_hash FROM auth.sso_providers AS t) AS hashed
  UNION ALL
  SELECT 'auth_saml_providers' AS category, count(*) AS rows,
    encode(sha256(convert_to(COALESCE(string_agg(row_hash, '' ORDER BY row_hash COLLATE "C"), ''), 'UTF8')), 'hex') AS sha256
  FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex') AS row_hash FROM auth.saml_providers AS t) AS hashed
  UNION ALL
  SELECT 'auth_custom_oauth_providers' AS category, count(*) AS rows,
    encode(sha256(convert_to(COALESCE(string_agg(row_hash, '' ORDER BY row_hash COLLATE "C"), ''), 'UTF8')), 'hex') AS sha256
  FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex') AS row_hash FROM auth.custom_oauth_providers AS t) AS hashed
  UNION ALL
  SELECT 'storage_buckets' AS category, count(*) AS rows,
    encode(sha256(convert_to(COALESCE(string_agg(row_hash, '' ORDER BY row_hash COLLATE "C"), ''), 'UTF8')), 'hex') AS sha256
  FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex') AS row_hash FROM storage.buckets AS t) AS hashed
  UNION ALL
  SELECT 'storage_objects' AS category, count(*) AS rows,
    encode(sha256(convert_to(COALESCE(string_agg(row_hash, '' ORDER BY row_hash COLLATE "C"), ''), 'UTF8')), 'hex') AS sha256
  FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text, 'UTF8')), 'hex') AS row_hash FROM storage.objects AS t) AS hashed
)
SELECT json_build_object(
  'schema', 'iberfit.m44.auth-storage-row-commitment.v1',
  'tables', json_object_agg(category, json_build_object('rows', rows, 'sha256', sha256) ORDER BY category COLLATE "C")
)
FROM row_hashes;
