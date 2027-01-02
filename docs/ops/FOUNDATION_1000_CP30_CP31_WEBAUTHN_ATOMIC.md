# Foundation CP30–CP31 — WebAuthn atomic finalization

Status: review candidate only. Not an authorization to merge, deploy, apply SQL,
export production data or rotate any key.

## Evidence
- CP29 45cb6b1bfd5b632e808051f37fe9ff9dfa54ce8a: 15/15 workflows successful.
- CP30 9d4734979553c91b96d960230ac7ff399b84ff57: M44 run 53300683137,
  job 165065863236 emitted
  `CP30_PG17_ATOMIC_ENROLLMENT_AUTHENTICATION_ACL_AND_ROLLBACK_VERIFIED`.
  Real PostgreSQL 17, networkless synthetic service; no hosted data used.
- Read-only catalog checks of QA and PROD: matching required Auth and WebAuthn
  columns, RLS enabled on all inspected tables, matching credential and assurance
  constraints, postgres has required SELECT/UPDATE/INSERT rights and BYPASSRLS;
  none of the four candidate RPCs exists in either hosted database. No application
  rows, token material or credentials queried.
- CP31 candidate Edge calls the two service-only finalizers after real local
  ceremony validation/consumption and verifies the returned outcome. There is
  no direct credential/assurance write fallback. Missing RPC is explicitly 503.
  Isolated database evidence and Edge doubles are separate; neither proves a
  hosted end-to-end deployment.

## Exact SQL artifacts
- Candidate SHA-256: `4c3c1ad5d9eab84723622470a4a024a7684bc975cecab9f4b6a367eca1f3f283`.
- Rollback SHA-256: `85c4a4dceaee2a56d28e432d58f79be6817dcb80134c6ea7f44031ab2aab4d30`.

## Release sequence (not executed)
1. Require full PR CI, Canary Policy, and Device Experience Gate. Verify SQL
   source and exact approved Edge bundle, and repeat metadata/privilege preflight.
2. Review versioned source `scripts/ops/cp30/webauthn_atomic_candidate.sql` as an
   additive database release procedure. It is deliberately NOT an automatic
   Supabase migration. Use the existing approved backend activation process:
   install only the exact reviewed function definitions in QA first, verify
   service-only grants and private helpers, then deploy the exact candidate Edge.
   Never deploy candidate Edge before the RPCs are present and verified.
3. Certify synthetic QA WebAuthn enrollment/re-authentication by role and RP,
   concurrent initial enrollment, stale and zero counter, session revocation,
   expired assurance, recovery and rollback. Require no real customer data.
4. Separate explicit PROD release authority and current evidence required.
   Do not bypass missing RPC or switch to non-atomic writes.
5. Rollback order: restore and verify the exact prior Edge bundle first; only
   when no caller depends on the functions may the reviewed rollback SQL remove
   those functions. Rollback does not delete credentials or assurance rows.

## Device gate — unresolved
CP30 Device Experience Gate run 53300683121, tablet synthetic Client: canonical
bootstrap response 5,785 ms, primary-ready 6,602 ms after login setup start,
interactive-ready 10,071 ms after setup start; original 10 s shell assertion
failed. Canary Policy Gate correctly refused integration. QA-only aggregate
pg_stat_statements snapshot for the exact canonical RPC name (not raw queries):
14,244 cumulative calls across nine statement shapes, weighted mean 2,211.6 ms,
maximum 10,720.3 ms. These are cumulative database statistics, not p95 or
end-to-end device timings. This corroborates a long-tail backend risk; do not
increase the SLA or claim a performance fix solely because a retry passes.
