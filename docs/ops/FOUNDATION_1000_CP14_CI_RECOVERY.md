# Foundation & Reliability 1000 — CP14 / 2027-01-01

Parent: 78ffa20d48dbab83461a5880514a2fc8ad0a9cb8; PR #1594 DRAFT.

## Remote evidence CP13
- 11 successful workflows, two failed (M26 CI and M44 Encrypted Offsite),
  one expected draft policy rejection and one skipped Admin Interaction Matrix.
- Both PG17 synthetic role/ACL jobs in run 53058853354 passed.
- CI run 53058853292 failed at repository-hygiene on two files, before full
  Node regression. The unchanged scanner's credential regex reproduces
  both findings on the parent, not on the corrected candidate.
- M44 run 53058853289 failed with Docker exit 125 before the first
  passwordless global role export. The database service was healthy.
  Original Docker stderr was redirected and discarded, so the precise
  underlying Docker/registry error is not known. The initial psql heredoc
  also lacked Docker -i, which could discard its SQL input.
- Sonar analysis of CP13 closed 11 of the 12 prior findings; YAML S2068
  remained open on the whole synthetic run block.

## Corrections
- Move networkless synthetic ACL orchestration into an executable Bash
  runner invoked by the workflow, with explicit synthetic-only and numeric
  run identity guards; keep generated masked 256-bit credentials and
  network-none/no ports proof. No hardcoded credential or scanner exception.
  Negative fixtures reference test variables rather than literal credentials.
  All existing isolation, fixture and rollback assertions are retained.
- M44 global role and binary dump steps bind the exact Actions service ID,
  verify its expected image and healthy state, use docker exec -i and stream
  private output to a 0700 temporary directory with umask 077. No second
  client image or host network for these two steps. Explicit setup failure;
  existing sanitized error classifications and archive validator retained.
  Binary restore verifies both exact selected row contents and cardinality.
- Shared snapshot helper still uses postgres:17-alpine; check cache and
  bound image acquisition attempts to 3 with explicit infrastructure failure.
- Production-backup workflow section is byte-identical to CP13. No
  production/QA data, privileges, migration, backup execution or deploy.

## Evidence
- Local Foundation/M44 regression: 328/328 PASS.
- Original repository hygiene scanner on local candidate: PASS, no findings.
  Partial local checkout; full repository CI still required.
- Bash syntax checks for the modified workflow blocks and standalone runner:
  PASS. No local Docker or PG17 service available; remote runtime proof
  remains mandatory. Sonar recertification pending.
- Full restored catalog, authenticated HTTP/write/Storage coverage, persistent
  external custody, complete platform recovery and measured RTO/RPO remain open.
