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

## CP22/CP25 — synthetic source-loss exercise

The existing secret-free M44 synthetic PostgreSQL 17 job now exercises the actual TAR → IBF → private-format ZIP → verified unzip → authenticated decrypt → guarded unpack → PostgreSQL restore path. A newly created source database receives two checkpoint rows and a third committed post-checkpoint row. The drill deletes only that disposable database and its original local files, then restores using the retained ZIP, separately retained digest and ephemeral synthetic key. It verifies the exact checkpoint rows, absence of the later row and the original synthetic Storage bytes. The job records monotonic elapsed milliseconds from simulated loss to the verified DB/Storage state and the exact synthetic lost-row boundary.

This is local custody within one networkless fixture, not a second-host disaster or independently retrieved Drive archive. It cannot certify operational RTO/RPO, real private archive restore, hosted Auth, Vault, Edge or release. The existing protected Drive proof, production workflow, production release policy and rotation controls are unchanged. CI must execute the real PostgreSQL 17 exercise; the local regression contract uses a Docker/SQL double with real cryptography and archive processing.

## CP24 — read-only Drive health observation

The opt-in protected M44 dispatch `VERIFY_PRIVATE_DRIVE_HEALTH_ONLY` checks owner-only ancestry, exact configured folder, twice-observed paginated inventory, metadata consistency, and enough account capacity for one maximum supported archive (512 MiB). It distinguishes pending, synthetic, unmanaged, and historically certified metadata, checks a 48h metadata freshness threshold (NOT the existing independent 2h release proof), and fails the job with a sanitized GitHub error annotation if no fresh certified metadata or capacity is unavailable. A metadata stamp is not authenticated proof of restoration. No IDs, digests, filenames, OAuth data, or contents are printed. No media download, upload, mutation, pruning, new credentials, periodic schedule, or release/rotation authority is involved.

This mode skips both existing crypto/synthetic jobs and the production-backup job for that dispatch, and is inaccessible from review branches. PR CI exercises the read-only contract with fixture data; the actual protected monitor must still be run after separately authorized protected integration. GitHub failure notification delivery and real Drive health have not been certified. No protected workflow is dispatched by this checkpoint.

## CP23 — isolated synthetic authority, Vault custody and Edge staging

- Auth/SQL: the existing networkless PG17 fixture creates a new, entirely synthetic database with Client, Coach and Admin stand-in roles, restores a custom dump including grants, verifies positive scoped training/Storage metadata writes and cross-scope denial, rolls those writes back, purges sessions/refresh tokens only in the restored DB, and verifies synthetic MFA/WebAuthn rows and the original session counts remain intact. This is an actual SQL authorization rehearsal, NOT production-role policy parity, Auth HTTP/MFA/WebAuthn ceremony certification or hosted Storage byte writes.
- Vault: the existing real isolated extension trial now encrypts the generated synthetic root key together with the selected synthetic ciphertext dump, removes the original temporary plaintext, decrypts the sealed IBF with an independent ephemeral random passphrase, and uses ONLY reopened bytes for the positive and wrong-key PostgreSQL trials. No new project credentials, archive export, key rotation or hosted decryption certification.
- Edge: verified source staging reconstructs all 16 observed source directories and checks each of 39 exact reported files again after copying; historical/retired evidence is isolated from other evidence. The repository Auto Factory deno.json has pinned SHA-256 and empty imports; it is staged only as a REPOSITORY_CANDIDATE_NOT_OBSERVED, not asserted as the missing live file. No deploy, network retrieval, dependency lock reconstruction, hosted runtime or EZBR parity is claimed.

All existing production steps remain unchanged. These changes extend synthetic and source evidence only. The real independent archive, exact live Auto Factory import map, complete dependency closure/rebuild and isolated production-equivalent Auth/Edge runtime remain necessary before CP23 can close.
