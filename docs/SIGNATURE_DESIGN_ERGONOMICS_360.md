# IBERFIT Signature Design & Ergonomics 360

Base: `db9b7acfd7c788c1b17c82aef4db8adeed8feb6a` (the certified production source and Canary head at preparation).

## Design intent

- Client: a single material accent on the true training decision, editorial reading of confirmed progress, legible numerical detail. No simulated metrics, no conflation of IRI and evolution.
- Coach: preserve the existing priority decision and destination set; the quick-access rail responds to available content width, not just physical viewport. No visual reordering of keyboard navigation.
- Live training: effort controls use available workbench width, keep the ten canonical values and touch height, expose the existing scale explanation to assistive technology and distinguish selection from focus.
- Admin: keep the operational KPI ledger readable when narrow, retain all six actual measurements, visible focus on scrollable tables and active editing rows.

Reference principles: [TrainingPeaks coach onboarding](https://www.trainingpeaks.com/get-started-coach/) and [athlete user guide](https://help.trainingpeaks.com/hc/en-us/articles/231472468-TrainingPeaks-Athlete-User-Guide) support separation of operational tasks from athlete trends. Apply the principle, not their visual design.

## Safety and deployment boundary

The existing deferred premium stylesheet remains the only changed style asset; no new runtime URL, font, dependency, telemetry, external asset or database migration. Session UI additions are descriptive accessibility attributes only. The role guard, command handlers, Auth, RLS, stored data, IRI and native bridges are unchanged. Do not bypass the existing protected release process.

## Verification

- `node --test tests/m26_signature_ergonomics360.test.mjs tests/m26_total_excellence_client_evidence.test.mjs`
- Existing device-experience workflow includes the new spec using actual client/coach/admin synthetic routes and a focused width/focus fixture for effort controls. Mobile and desktop screenshots are attached to test results.
- Run the complete existing CI, device, authenticated and release-policy gates; the focused synthetic test does not certify real authenticated execution.
- Review screenshots and exact-SHA Canary before any promotion. No claim of visual approval before the browser gate runs.
- Rollback: revert the single PR through the established protected procedure; no schema or data rollback is required for this diff.

