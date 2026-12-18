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
