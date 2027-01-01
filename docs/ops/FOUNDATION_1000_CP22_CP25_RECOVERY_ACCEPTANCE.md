# CP22–CP25 recovery acceptance matrix — 2027-01-01

Non-authorizing checkpoint. No production export, deployment, rotation or credential changes.

| Gate | Existing evidence | Required next evidence |
|---|---|---|
| CP22 independent custody | CP21 operator synthetic PASS; CI M44 214/214 | Protected synthetic job, private real archive independently retrieved and authenticated, isolated restore |
| CP22 catalog | Historical real isolated SQL and roles proof | CP12 full restored authority rehearsal, exact source parity, rollback |
| CP23 Auth | Historical isolated GoTrue/SMTP and synthetic JWT | Isolated three-role HTTP flows, MFA/WebAuthn, session invalidation, positive Storage and training writes |
| CP23 Vault | Ciphertext commitment and synthetic key recovery | Archived key independently retrieved, real isolated decryption, no secret output |
| CP23 Edge | 39 observed files verified | Resolve missing auto-factory import map, reproduce bundles, isolated runtime with synthetic secrets |
| CP24 monitoring | Existing custody checks | Protected job execution, failure alert, capacity and freshness checks, no automatic rotation |
| CP25 RTO/RPO | Historical runner timings only | Timed independent recovery from simulated loss through operational readiness; measured data-loss boundary |

All gates remain open until authenticated evidence exists. Do not treat operator output, historical artifacts, synthetic tests or catalog hashes as interchangeable. Bind evidence to exact source SHA, run attempt, archive identity and isolated destination. Preserve existing release gate and draft status. Do not publish new ciphertext to public GitHub merely for validation. Real export and rotation remain prohibited under current authorization.

CP21 operator evidence: PR #1594 comment 8286868237; master issue #1260 comment 8286867539. Baseline ca4dce8f31b81f1ea8feb444024a12dfa715f86a; 13 successful workflows, Admin Matrix skipped, intentional Draft policy block.
