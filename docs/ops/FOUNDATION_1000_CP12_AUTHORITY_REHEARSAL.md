# Foundation & Reliability 1000 — CP12 / 2026-12-31

Status: draft candidate, not deployed. Previous CP11: 13 executable workflows
passed including exact PostgreSQL 17 source/ACL/policy fixture. Admin Matrix
skipped and draft Canary policy deliberately blocked merge.

## Actual QA observation

The SHA-bound `foundation_identity_qa_readonly_probe.sql` was executed against
QA in a read-only transaction, with existing distinct client profiles, an
assigned coach, an unassigned client, and admin. It checks stale claims,
cross-user visibility, no-actor behavior, and effective anonymous execution.
Two client cases passed, including one real positive document case. No user IDs,
tokens, contents or evidence payloads with PII are retained. No HTTP session,
write, positive Storage object or training-session case is certified by this
probe. The original role is restored and the transaction rolled back.

## Dependency scope

The read-only dependency inventory directly observes PostgreSQL catalog
dependencies for the **three changed** identity routines: 14 policy edges
across 10 relations, same digest in QA and production. This is narrower than
CP11's wider nine-routine policy inventory. Source-based lexical candidates
(not a complete call graph): production 63, QA 102; 42 unchanged, 21 with
different function definition or execution metadata, 39 QA-only. Zero
anonymous-executable candidates in either environment. Dependency candidates
include bootstrap, drafts, external IRI reports, telemetry and wearables.
The exact signatures and source digests are retained without source bodies
or user records in the observation. No assumption that differences are defects
or that QA-only functions should be installed. Dynamic SQL, indirect calls,
Edge/HTTP paths and role-specific behavior still need impact review.

## Combined restored-catalog rehearsal candidate

`node scripts/ops/foundation_identity_authority_contract.mjs --generate-full-restored-rehearsal`
generates a psql script intended **only** for a separate disposable PostgreSQL
17 database named `iberfit_foundation_full_rehearsal`, restored with full
original owner, role, ACL, data and policy parity on a network-isolated host.
Requires a Unix socket, current role postgres, explicit session marker
`iberfit.foundation_isolated_restore=true`, and restored PRODUCTION environment.
No hosted connection, secrets or deployment commands are accepted or generated.

Exact baseline comparison over all nine identity routines and full relation,
role, bucket and policy inventory is mandatory before any DDL. The candidate
applies only the three hash-verified QA routine definitions and 103 narrow
RESTRICT revokes (309 privileges) on 52 tables. It then requires exact target
routine metadata plus full access-inventory equality against the expected
narrow removal: all non-targeted ACLs, columns, RLS policies, view hashes,
buckets and roles unchanged. It rolls back the entire transaction and verifies
the original catalog again in a read-only transaction before emitting PASS.
SQL has no COMMIT, no schema reload, no data writes. The full restored
catalog rehearsal has **not** been executed; only generation/contract tests
have been run. The restricted first-stage M44 restore (`--no-owner --no-acl`)
is not a valid input and must fail closed. This is a rehearsal, not a
production migration or a certification of business behavior.

## Release blockers

- Rehearse on a genuinely isolated full-catalog restoration with matching
  exact source inventory; investigate any drift instead of weakening guards.
- Review 21 divergent and 39 QA-only routine candidates; prove relevant
  bootstrap, drafts, IRI, telemetry, wearable and Edge paths without regression.
- Validate real HTTP authentication/session behavior and write paths with
  isolated disposable accounts; positive Storage/training cases.
- External persistent custody, full platform restoration and measured RTO/RPO.
- No merge or production rollout inferred from QA evidence or local tests.
