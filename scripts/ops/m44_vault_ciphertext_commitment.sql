-- Private Vault ciphertext commitment; never query the decrypted view.
SET TIME ZONE 'UTC';
SET DateStyle TO 'ISO, YMD';
SET bytea_output TO 'hex';
WITH row_hashes AS (
  SELECT encode(sha256(convert_to(to_jsonb(v)::text, 'UTF8')), 'hex') AS row_hash
  FROM vault.secrets AS v
)
SELECT json_build_object(
  'schema', 'iberfit.m44.vault-ciphertext-commitment.v1',
  'rows', count(*),
  'sha256', encode(sha256(convert_to(
    COALESCE(string_agg(row_hash, '' ORDER BY row_hash COLLATE "C"), ''), 'UTF8')), 'hex')
)
FROM row_hashes;
