# Foundation 1000 — CP21 private ciphertext custody

Parent CP20: `80ede34e5036212d71c9ef07bb25a1bf224f8223`. Candidate only; no release, no merge, no data writes.

## Evidence and decisions

The operator reported CP20 custody configuration ready: OAuth renewal, private Drive destination ancestry and four protected GitHub environment secrets. Auto-custody was not activated. The GitHub repository is public. Existing one-day ciphertext artifacts are encrypted, not private access-controlled storage. Never create a new public ciphertext artifact solely to validate the Drive setup.

- Separate strict v2 certified and pending policies. Unknown/missing/legacy status is not managed; legacy and pending files are preserved outside the rotation plan. Missing certification is append-only. Existing same-run certified identity is immutable on a pending retry; pending promotion requires affirmative backend proof and exact run, SHA, digest, timestamp and bytes. Never claim unrelated matching bytes. Recheck revisions and survivor bytes.
- Report byte custody independently of backend RLS/rollback. Platform recovery remains false.
- Windows operator path: use local DPAPI credential in memory only; create a small, explicitly synthetic AES-256-GCM test object in the exact owner-only folder; download, hash, decrypt and recheck privacy/ancestry/revision. The test object remains non-managed and is not a production archive. Optionally import an already-published fresh exact-source ciphertext after verifying the same workflow attempt and successful restore/publication steps; no dispatch or rotation. No secret is printed, copied to a file or sent to GitHub.
- New explicit protected Canary manual `private_only=true` input: after real isolated DB/Storage restore, wrap only the existing IBF ciphertext deterministically, validate the wrapper, upload directly to owner-only Drive, verify independent readback and retain append-only. If custody fails, fail the workflow. This mode suppresses GitHub ciphertext publication even on failure; it cannot satisfy the current release proof, which requires its own artifact and job evidence. Regular release path remains unchanged, including its existing one-day ciphertext exposure; migration of that release proof to private-only custody is not yet certified.
- Manual private-only mode requires branch protection, exact repository/ref and dispatch, plus all four credentials; no production credentials in the transfer process. Always distinct from full platform, RTO/RPO or production recovery certification.

## Validation

Local Node recovery regression: 309 passing, zero failures (synthetic/contract tests; no real data accessed). Actual private Drive readback is pending operator execution. CI must be run on the draft revision; no protected credentials or production access on draft. Do not enable automatic rotation until a real private archive and isolated recovery are certified.

## Subsequent gates

1. Operator live synthetic Drive proof and existing-ciphertext lookup, without creating fresh publicly accessible ciphertext.
2. Review and integrate protected private-only input; run actual direct private custody from Canary only after authorized release integration, then independently recover exact bytes and run the Foundation full restored authority rehearsal.
3. Reconcile actual backend catalog/ledger drift; certify user, role, ACL/RLS, rollback, Storage and scoped Auth/Vault/Edge before claiming broader recovery.
4. Migrate release evidence away from public ciphertext without weakening existing promotion checks. Verify disaster RTO/RPO and repeat offsite recovery with separately escrowed key; then consider retention automation.
