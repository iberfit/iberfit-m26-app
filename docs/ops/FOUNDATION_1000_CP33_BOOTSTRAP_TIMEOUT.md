# CP33 — QA Client bootstrap SQL timeout

Base CP32 d681b63ef5d0bc493a6d70deaecce6627287fb12, PR #1594. Device run 53306330651 failed mobile before primary-ready: HTTP 500 on canonical bootstrap at 8,327 ms. Canary Policy run 53306330596 failed only because the required Device gate failed. Other 13 workflows succeeded. QA PostgREST and PostgreSQL aggregate log observations within the 25-second incident window confirmed statement timeout / SQLSTATE 57014. No threshold or retry policy changed.

## Measured candidate and safety
- Existing completed history paging and execution scalar fast path are retained. The previously disabled session scalar switch remains off: its earlier end-to-end benchmark did not establish a benefit.
- The execution deferral predicate repeatedly read many fields of large JSONB bodies. CP33 uses a typed text projection via jsonb_to_record once per execution/source session; all owner, revision, UUID, publication, visibility, status, retention and fallback conditions stay identical.
- Read-only QA synthetic Client A: 1,126 execution rows, eligible 1,092 before and after, zero mismatches. Two alternating EXPLAIN ANALYZE pairs for this predicate only: 314.519 -> 107.161 ms and 313.271 -> 107.830 ms; shared buffer hits 56,054 -> 16,407. These are suboperation measurements, not a whole-login SLA or billing estimate.
- Generated synthetic SQL probe (84 cases, including malformed bodies, nulls, foreign owner/source, ID/revision conflicts and all visibility aliases) executed in PostgreSQL QA: zero mismatches and zero unexpected outcomes.
- Rehearsal executed in QA, with a deliberate subtransaction rollback; complete JSONB equality for both synthetic Clients A/B, exact source hashes and all pg_proc metadata except prosrc preserved. Post-rehearsal original definition hashes verified. Initial rehearsal rejected an incorrectly computed candidate hash before DDL; corrected literal replacement locally and reran successfully.
- Actual QA migration foundation_cp33_execution_visibility_qa registered in ledger 20270102165257. Applying the exact SQL reran full equality and metadata guards atomically. Readback inner 48add02f080826ed9efc76ef330228ac, outer dd67aed5b6f057613c31d5679652f814, SECURITY DEFINER/STABLE, search_path unchanged, outer work_mem 4MB unchanged. No permissions, table rows, real data or credentials changed. The outer hash allowlist retains all preexisting entries and adds only the new exact inner hash.

## Reproduction / rollback
Run the local Node regression test; generate the synthetic probe through scripts/ops/cp33/render_execution_visibility_probe.mjs (read-only synthetic SQL). Default render_execution_visibility_sql.mjs emits a rollback rehearsal. Explicit rollback mode emits a hash-pinned reverse transaction with full equality and metadata guards. Do not run outside QA or without current exact definitions. Retain migration ledger rather than delete its history.

## Release
QA only; new exact-SHA Device Experience Gate, full CI and Canary Policy Gate remain required. No production migration, no production deployment, no export of real backups, no credential creation/rotation, no new paid service. Do not claim the 10-second SLA is fixed from predicate benchmarks alone. Image generator remains parked; Foundation remains the only active macrobloque here.
