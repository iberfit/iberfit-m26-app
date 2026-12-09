# EX43 — Dated preparation write candidate (NO-GO)

This directory is intentionally outside migrations and release procedures. The
exact reviewed `pg_get_functiondef` capture in `u31-reviewed-definition.sql.txt`
matched QA and PROD MD5 `6e63f97899c94d94192c23e669cfd347` at inspection. It was
reconstructed from the tracked historical source and the current catalog line
fingerprints plus 16 differing lines; the full fingerprint matched exactly.
It is a source snapshot, not an installation script. Never apply the snapshot to
a changed database or use it to replace newer server code.

`node scripts/ex43_stage_dated_preparation.mjs docs/product/ex43/u31-reviewed-definition.sql.txt`
returns a JSON envelope with a staged definition and exact rollback source,
not an executable migration. The generator rejects other fingerprints or anchor
counts. It inserts EX42's unchanged SQL core into progress and completion
*after* the existing authorization, locks, receipt checks, revision checks and
execution identity checks. It takes the frozen queue from the locked occurrence,
not from submitted data. The same candidate body flows into the existing domain
and typed mirror CAS writes. Legacy commands without the field keep the old
body; explicit invalid content is rejected. No new endpoint, grant or storage.
Changes after persisted effective/omitted work or in a paused execution are
conservatively rejected; this is not a full authoritative cursor rule. A whole
body limit of 1 MiB applies to candidates with the new field, before the existing
completion normalization. Review normalized feedback size and worst-case CPU.

## Hard activation gates

- The generated PL/pgSQL has not been installed, compiled, or executed; Node tests
  validate source transformation, not transactions. Obtain a fresh definition,
  verify fingerprints, privileges, dependencies and DDL/rollback in an isolated
  environment with no real client data. Do not use this JSON as a release script.
- QA and PROD have a U72 body-merge anchor; that observation alone does not
  certify pause/resume, legacy writes, mixed clients, idempotent retries or RLS.
- Ordinary M37/RC29 must derive a trusted queue from the immutable server source,
  not the caller's progressSnapshot or patch. Review all legacy patch/merge
  paths, locks, typed mirrors, completion, and authoritative cursor/position.
- U60 private reader uses a closed projection and the JS client has a closed
  allowlist. Add version negotiation, authorization and validation before
  returning preparationResults, and verify no leakage through bootstrap or
  general history. Old clients must not fail reading new executions. Do not
  remove EX40/EX41 transport barriers until both paths and fresh readback pass.
- Rehearse progress, completion, pause/resume, retries, lost ACK, stale revision,
  actor/client mismatch, malformed or omitted data, altered frozen source,
  post-work correction, concurrent edits, rollback, redaction and physical E2E.

No remote DDL/DML or user data was accessed. The reviewed definition is retained
for reproducible staging, not a claim that the integration is certified.
