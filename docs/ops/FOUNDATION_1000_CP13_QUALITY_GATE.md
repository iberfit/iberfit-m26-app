# Foundation & Reliability 1000 — CP13 / 2026-12-31

Candidate only, PR #1594 DRAFT. Parent: cc26c476cd36dc27d5809dc039c837a5ced68994.
No hosted database writes, migrations, Canary merge or production deployment.

## Quality gate remediation

The PR Sonar report showed reliability D and security C (analysis revision
598add4342e9f07d6ebccaa6323d2143d9b0ebbe86f2af143218333f95eb045b).
Its twelve findings included implicit sort ordering, a literal synthetic
credential, Number.NaN preference, and historical Edge provenance findings.
The parent already uses a SHA-256 integrity boundary followed by Git object
provenance through a fixed executable and sanitized path, so it is not
rewritten in this checkpoint. New Sonar analysis is required for closure.

- Explicit UTF-16 code-unit comparison in the three authority inventory
  modules preserves the historical canonical order independent of locale.
  Mixed-case and underscore ordering is protected by regression tests.
- The offline synthetic ACL workflow generates a 256-bit random per-run
  fixture nonce, masks it and passes it only as environment variables.
  The drill rejects legacy, malformed, mismatched or absent credentials,
  retains localhost/database/actor/workspace guards, and requires the
  generated credential to match the container initialization credential.
  No repository or production secret is consumed.
- Use Number.NaN without changing timestamp rejection or recovery gate logic.

## Local evidence

326/326 tests passed for foundation_*, m26_m44_offsite_recovery_readiness
and m44_* suites on the exact parent files plus this patch. Missing files
from the partial checkout were recovered from the exact parent and verified
against Git blob identities before the final run. POSIX shell syntax passed.
Both generated SQL artifacts retained exactly the pre-patch SHA-256:

- Isolated fixture: 591b395ed61f7b2e7f0055ef4fc6da095ae5f9b8dbb0411db20d42a32066cf43
- Full restored rehearsal candidate: 6c0ebea47ecb0f5f8a4ab34eae063a001335ed1f00b24d6182fbbbddd000ea39

This is not a fresh PG17 execution; exact-candidate CI, including the
networkless PostgreSQL drill, and Sonar quality gate must be inspected.
CP12 release blockers remain: full isolated restored catalog, targeted
dependency and authenticated HTTP/write/Storage behavior, persistent
external custody, complete platform recovery, measured RTO/RPO, final gates.
