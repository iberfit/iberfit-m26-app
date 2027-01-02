# CP32 — Client bootstrap projection performance

Base: CP31 `9c81b21a0420810a51484eaa0e86d487765178eb`, PR #1594.
Scope: browser-side owned-record projection; no change to database, permissions, deployment, or credential lifecycle.

## Evidence

- Inspected the existing QA RPC chain and its exact-definition fast-path guards; no SQL change is proposed here. The canonical bootstrap RPC's observed QA aggregate had 14,244 calls, weighted mean 2,211.6 ms and maximum 10,720.3 ms. These are aggregate historical observations, not a before/after experiment. SQL latency remains an open Foundation item.
- The projection traverses wrapper and body aliases repeatedly. CP32 removes intermediate filter/map/flatMap allocations and validates the identical raw owner ID once. Conflicting aliases, empty values, explicit falsy values, visibility, sensitive-key redaction and role checks remain intact.
- Node v24.24.0, synthetic workload: 1,200 execution rows, 800 check-ins, 300 cycles, conflicting foreign owners and visibility denials, private notes excluded. Alternating old/new projection, 8 warm-up pairs, 32 measured pairs per process. Two independent processes: medians 15.424 → 11.901 ms (22.84%); 16.104 → 12.515 ms (22.29%). Deep equality and byte-identical JSON outputs before timing. 1,032 executions, 752 check-ins, 286 cycles visible; zero private notes. These results are local CPU measurements, not end-to-end browser or production certification.
- 12/12 targeted tests passed: EX85 plus CP32 edge cases, bootstrap hot path and M43 completed execution projection. No timing threshold added to CI.

## Closure discipline

Remain on the Foundation review branch; full CI and Canary Policy Gate must certify the candidate. Investigate the remaining QA bootstrap latency with controlled synthetic, same-response comparisons and preserve exact allowlisted definition guards. Validate mobile/tablet and actual user flows before release. No production promotion, real backup export, credential regeneration or rotation.

The five product macrobloques remain Foundation & Reliability; Signature Design & Ergonomics; Professional & Client Mastery; Performance & Business Intelligence; Ultimate Release Certification. The automatic image-generation workstream is parked (standby); retain assets and existing configuration without expanding that scope. Do not equate a green CI or a local benchmark to global 1000/1000 certification.
