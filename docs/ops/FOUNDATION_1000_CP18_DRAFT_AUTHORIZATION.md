# Foundation & Reliability 1000 — CP18 / 2027-01-01

CP17 exact head 26a792d2f562fec03fef5b5e9c50fe4427cc9acb: 13 executable
workflows succeeded, Admin Matrix skipped and draft policy blocked. CP18
read-only SQL recovered exact three draft definitions per environment:
get, upsert, delete. All six hashes match CP17's actual downstream inventory.
Both environments have identical nine-column relation, eight constraints,
two triggers and four owner-and-tenant RLS policies. All three functions
are SECURITY INVOKER, owner postgres, empty search_path, no anonymous
execute. No live record reads or modifications were needed.

## Candidate correction

For each environment, transform only its exact hash-bound source:
- scope expression must be explicitly TRUE; NULL and FALSE deny with the
  existing M26_RC431_CLIENT_SCOPE_FORBIDDEN error.
- explicit NULL scope on get/delete now gives the existing invalid-query error.
- NULL payload / missing or NULL draft and indeterminate JSON safety use
  explicit validation errors rather than reaching table constraints.
- preserve role assurance gate, owner predicate, default scope behavior,
  conflict/update logic, response shape, existing policy and grants. Do not
  copy QA definitions across environments. No new privileges.

## Executable proofs

The networkless PG17 ACL runner creates a separate empty fixture database.
The generator installs the exact source of each environment, verifies hashes
and metadata, reproduces the original coach-without-mapping wrong-scope
behavior while RLS denies insertion, then installs the candidate and tests:
two clients, assigned coach positive create/read/update/delete; cross-client,
unassigned coach, unmapped actor, admin without explicit scope; missing actor
and expired stand-in assurance; null/unsafe payload and scope; owner isolation
when client and coach share client ID; actual RLS. It restores each original
body, verifies exact hash/ACL/owner/volatility and rolls back the entire fixture.
The fixture uses explicit stand-ins for identity mapping, privileged assurance,
JSON validation and no real audit/touch trigger bodies; it does not certify
real HTTP, actual service assurance or trigger integration.

Generate an additional rollback-only full restored catalog rehearsal:
node scripts/ops/foundation_draft_authority_contract.mjs --generate-full-restored-rehearsal
It requires the isolated full-catalog PG17 restore database, Unix socket,
postgres, explicit marker and environment PRODUCTION. It verifies exact
source + metadata and table shape, RLS flag, policies, constraints, triggers
before and after the narrow changes, restores via rollback and checks again.
No COMMIT or deployment path; NOT executed until full restoration exists.
It does not perform live data writes. Real full-catalog rehearsal, HTTP and
positive real account flows, external custody and end-to-end recovery remain
release blockers. Do not merge or deploy merely on synthetic CI green.
