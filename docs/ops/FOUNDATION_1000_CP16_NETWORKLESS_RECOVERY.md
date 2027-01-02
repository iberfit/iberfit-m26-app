# Foundation & Reliability 1000 — CP16 / 2027-01-01

## CP15 evidence

Exact CP15 head 5f7b07aa2783352fb40d540e7e833be34441465f completed
15 PR workflows: 13 passed, Admin Matrix skipped, and Canary policy blocked
the draft. M44 run 53148684390 job 164582877674 emitted
`IBERFIT_M44_SAME_SNAPSHOT_CATALOG_STORAGE_AND_POLICY_ACL_DRIFT_PASS`,
two catalog parity-only results, and both same-count substitution rejection
markers. The protected production-backup job was skipped. These are actual
PostgreSQL 17 synthetic results, not real customer-data recovery.

Sonar reported two YAML S2068 findings for fixed fixture credentials within
newly changed inline steps, plus four shell S7688 findings. CP16 addresses
their source without suppressions or changes to the security gate.

## CP16 isolation

- Remove the GitHub Actions PostgreSQL service with host-published port 5432.
  Start a run/attempt-bound Supabase PostgreSQL 17.6.1.147 container with
  `--network none`, no ports and a newly generated 256-bit fixture credential.
- Before retrieving even that disposable credential, verify exact Docker
  identity, image, run label, network mode, absence of port mappings and
  running state. Mask the credential before use. No GitHub repository secret.
- The first role/export and binary-restore drills execute clients in that
  verified container. Binary backup encryption uses fresh independent random
  entropy rather than a fixed synthetic passphrase.
- The real MVCC, census, catalog, ACL and Storage comparison still uses the
  same shared backup implementation. Synthetic mode requires an exact
  source URI and verified fixture, using client containers in that fixture's
  network namespace; loopback only. Production mode keeps the original
  host route and does not accept arbitrary alternate networks.
- Always-run cleanup checks the run label, image, network and exact ID
  before removing the fixture; refuses ambiguous or foreign containers.
  Bounded image preparation and readiness checks fail closed.
- Convert the four shell conditionals in the separate ACL runner to Bash
  double-bracket syntax; behavior and test assertions are preserved.

## Evidence boundaries

Local mock tests exercise wrong image, ID, role ownership label, network,
published port, stopped state, malformed credential, unsafe URI, cleanup
ambiguity and missing/foreign containers. Local test execution does not
replace the actual Docker/PG17 run. The new workflow must run green on the
exact candidate. The protected production job and archive format are
unchanged. No actual hosted connection, production snapshot, deployment or
merge was performed here.

Outstanding: Sonar reanalysis, full real restored-catalog authority rehearsal,
persistent independent custody, real platform recovery (Auth/Vault/Edge)
and measured end-to-end RTO/RPO. Keep the PR DRAFT.
