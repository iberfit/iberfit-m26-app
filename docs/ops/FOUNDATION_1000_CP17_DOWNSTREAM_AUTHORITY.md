# Foundation & Reliability 1000 — CP17 / 2027-01-01

CP16 exact head fc15e27e09e5ea3b4469b18f4a39f63739d857a9:
13 executable PR workflows passed. Admin Interaction Matrix skipped; the
draft Canary policy deliberately blocked. SonarCloud open issue query
returned zero; do not infer full security or release certification.

## Actual catalog / role evidence

The dedicated metadata-only inventory was executed inside READ ONLY
transactions on both fixed projects. All previous candidate signatures,
definition hashes and effective anon/authenticated/service-role EXECUTE
privileges match CP12 exactly; 14 direct policy edges also match.
The new scope records owner, SECURITY DEFINER, volatility, language,
normalized ACL digest (including grantor/grantee/options) and lexical risk
hints without function bodies, credentials or user rows.

| Scope | PROD | QA |
| --- | ---: | ---: |
| Candidate routines | 63 | 102 |
| Anonymous executable | 0 | 0 |
| Authenticated executable | 36 | 48 |
| Authenticated SECURITY DEFINER | 17 | 26 |
| Lexical JWT hints | 1 | 6 |
| Lexical mutation/dynamic hints | 28 | 37 |

All 21 shared divergent functions differ only by definition digest, not the
captured execution/owner/ACL metadata or hints. 42 shared match, 39 QA-only.
These are **lexical review candidates**, not a complete call graph. Three
inspected stable read functions (IRI visibility, telemetry visibility and
draft read) have source formatting differences; do not treat this as a formal
semantic-equivalence proof. QA bootstrap has specific QA fixture branches,
so copying it wholesale to PROD would be inappropriate.

## Actual QA-only probe

Read-only transaction, 2 existing client profiles and coach/admin profiles.
Both clients' own IRI and telemetry boolean scopes passed; both cross-client
draft reads were rejected. Own draft reads returned the expected empty
result (0 positive drafts). Assigned coach IRI and unassigned denial passed;
coach telemetry matched actual independent organization membership (no
positive assignment for the chosen fixture). Privileged draft read without
verified assurance and no-actor calls were denied. Admin IRI passed.
No real HTTP token/session, positive draft payload, positive coach telemetry
or writes verified. No user IDs, draft data or tokens retained.

## Continuous guard

Extend the existing protected live read-only audit from six to eight
comparisons. Both environments must match the downstream baseline, including
source/owner/ACL/role drift and direct policy edge digest. No additional
credential, environment, write path or public PR live access. PR synthetic
CI runs the new contract and transport tests independently.

## Discovered next correction — nullable draft guard

Read-only source/catalog inspection confirmed all three draft RPCs
(get/upsert/delete) in both environments use `IF NOT (client = mapping OR
assignment)` with a nullable mapping. SQL three-valued logic can yield NULL
instead of TRUE for denial; use an explicit `IS DISTINCT FROM TRUE` guard
in the candidate correction and test unmapped/assigned/unassigned actors.
All three are SECURITY INVOKER; the table has RLS enabled and four
owner/tenant policies. This is a defense-in-depth and error-contract finding,
NOT evidence of a cross-client data leak. Actual QA client cross-read and
privileged-assurance denial passed. No write path was invoked, no RPC body
modified. The exact-source correction with rollback and isolated read/write
proof is the next dependency remediation, before certification.

Remaining: real full restored-catalog authority rehearsal, independently
persistent external custody, HTTP authentication and write path validation,
full hosted Auth/Vault/Edge recovery and measured RTO/RPO. Maintain DRAFT.
