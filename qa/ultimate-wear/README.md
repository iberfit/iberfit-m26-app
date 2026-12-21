# Ultimate Wear 360 — single integral review
This is an isolated review of the native source composition and candidate server
contracts, not a release or deployed backend. It must not be merged just to
publish dormant functionality. Base: 2f5152855bd4ffc98173535ebb24b09308d175cc.

The actual clean checkout resolves the shared capture-lease overlap and includes
the two prior checkout-only phone transformations. Existing hosted Edge package
files remain byte-identical at this base; the successor package is in
final-release/backend/edge-candidate, and must never be deployed from this path.
No production credentials or app configuration are used by the new tests. The capture Edge entrypoint is also review-only: strict direct QA DB host, dedicated iberfit_capture_login, trusted TLS and separate P-256 signing pins. It has not been deployed or tested against hosted connection/serverless runtime.
PostgreSQL fixtures are synthetic; the runner creates a fresh loopback-only
container for each lane. No migration is installed in hosted QA/production.

Mandatory gates before merge/promotion:
- Compile both real Android variants, run lint and existing native tests.
- Pass full offline regression and both isolated PG17 lanes.
- Connect the verified account/peer, independent signer pins, real WebView and
  wearable enrollment, canonical capture authority and all legacy phone starts.
- Integrate real owner history UI, consent, recovery and end-to-end paths.
- Provision dedicated scoped backend and reversible QA migration; verify exact
  release authority, runtime and rollback, no parallel capture authority.
- Verify a single signed QA phone/watch pair on physical hardware: Health Services,
  GPS, pause/resume/stop, disconnected capture, restart, expiry/account changes,
  activity duplicate prevention and final sync. No claim of physical certification.
- Only thereafter complete release version/signing, protected review, exact Canary
  verification and controlled production promotion with backup/rollback.

### Owner history — actual client panel (QA candidate)
The original encrypted local archive and its local-only evolution metrics remain
the fallback and source of local detail. The existing authenticated owner
adapter now exposes an opt-in broker read lane guarded by the original consent
revision and exact application session lease. The client timeline merges only
verified remote pages, excludes incompatible remote copies, and clears remote
state on consent/session/surface changes. No post-login fetch, polling, overwrite
or client-to-coach sharing. The new runtime gate
`connectedLive360WearOwnerHistoryQaCertified` must remain absent/false until
the dedicated hosted QA broker, database ACLs, consent checks and end-to-end
owner history path have actually been certified. Never enable it in PROD.
The isolated review exercises the same browser implementation as the actual
panel, rather than a duplicate candidate source.

### QA broker package — staged, not activated
The deployable layout is now generated in a new temporary directory using
`node qa/ultimate-wear/stage-capture-broker-qa.mjs --project-ref gjztkdwfmunnzhtvxrsu`.
This only creates a self-contained, JWT-required QA package and SHA-256 file
manifest. It does not provision a role, set secrets, apply SQL, deploy an Edge
function or authorize activation. The production project is rejected. The
review workflow typechecks the exact staged entrypoint in Deno and checks its
disabled configuration. Hosted rollback, independently provisioned signing pins,
dedicated role, and verified native enrollment remain mandatory before deployment.

### Disabled QA SQL transaction and pre-use recovery
`node qa/ultimate-wear/stage-capture-sql-qa.mjs --project-ref gjztkdwfmunnzhtvxrsu` stages the nine reviewed units in one transaction with private roles and schemas, disabled activation, a SHA-256 inventory and a restrictive pre-use rollback. Staging never contacts a database. A separate disposable PG17 lifecycle lane certifies install, rejection of external dependencies, full pre-use rollback and permanent forward-only enforcement after any activation. The new sticky activation flag protects against mistaken rollback even if current activation is disabled. Do not apply the review units individually, do not activate the authority before legacy admission is genuinely fenced, and do not drop used data. Hosted QA credentials, role membership, actual runtime and native admission remain separate gates.

### QA credentials — one-time disabled provisioning
The restricted one-time push workflow provisions the dedicated login and two independent P-256 signing keys within the Actions runner. The private keys and random DB password go directly to Supabase QA secrets with the broker explicitly disabled; only public SPKI and SHA-256 pins are preserved as build evidence. The SQL receives a SCRAM verifier, not the password. Run once only; existing/partial credentials stop rather than being overwritten. This step is not native integration, hosted authentication certification or permission to set activation true.

### QA history admission fence (2026-12-21)
The additive `final-release/autonomy/server/history-admission-fence-qa.sql` was applied to QA only via migration `ultimate_wear_history_admission_fence_qa_20261221` from commit ec7346385d60fb6788350e4f6611580365565cce. PostgreSQL capture lane passed, all three triggers are enabled, deferred admission guard present, zero external execute grants, activation unchanged/never opened and zero devices/reservations. This does not fence legacy sensor START, certify pairing, or authorize activation. For pre-use rollback of this add-on, use `capture-sql/rollback-history-fence-preuse.sql` BEFORE the original schema rollback; never use after activation. No production changes.
