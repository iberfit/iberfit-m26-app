# PRODUCT MASTERY 360 — reconciliation register
Date: 2026-12-07. Issue #1510. Base `39efe48d029b18e8c8ca30764af4513f22a97f3e` (production and protected Canary).
Status: incremental candidate, NOT certified or deployable. Preserve ULTIMATE 360.

## Source requirements
- Auditoría integral de IBERFIT: experiencia, visibilidad, facilidad de uso y calidad de producto, pp. 4–11 (UX and acceptance priorities).
- IBERFIT: investigación profunda de producto y oportunidades funcionales para elevar la aplicación, pp. 4–10 (functional opportunities).
Both audits predate the latest release and distinguish observations from proposals. The following is an initial code-backed reconciliation, not a complete inventory or UX measurement.

| Workstream | Evidence in exact base | Residual requirement / acceptance |
| --- | --- | --- |
| Universal access | src/m26/app/access-ui.js, application.js; public/.well-known/assetlinks.json; Android signed 26.59.7 | Physical Android/iOS/PWA/browser acceptance, recovery without bypass. |
| Local-first / zero-data-loss | workflows/occurrence-encrypted-journal.js, occurrence-workout-checkpoint.js, session-recovery.js; U42/U51 and Ultimate tests | Certify physical unlock, offline/close/reconnect, conflict and U74 specific write; no absolute guarantee. |
| Hoy / onboarding | experience/client-day-context.js, first28-activation.js, modules/route-view-model.js | One dominant action, no false stale evidence; time to correct first action <5s in usability test, not an existing measurement. |
| One-hand workout | workflows/session-controller.js, session-ui.js, session-execution.js; quick adjustments and explicit confirmation | Measure <=2 interactions for ordinary set, controls 44–48px, real touch; preserve advanced features. |
| Exercise memory | workflows/session-builder.js, session-ui.js, engagement/exercise-performance-engine-core.js | Historical confirmed notes present, NOT editable persistent client+exercise notes; verify separate ownership and persistence model before addition. Best comparable/reference context and ergonomic placement remain to assess. |
| Alternatives | workflows/session-ui.js, session-controller.js | Contextual ordering exists; no automatic clinical suitability; evaluate permitted variants, hierarchy, intent and real usability. |
| Progression | workflows/coach-progression-review.js, intelligence/session-adjustment-cues.js | Explainable review exists, NOT quantified next prescription with accept/edit/reject; design coach-controlled draft and measured evidence without prescribing automatically. |
| Final feedback / readiness | tests/m34_session_mobile_quick_feedback.test.mjs, tests/m43_feedback_observation_truth.test.mjs, intelligence/adaptive-context.js | Verify actual flow and ordinary finish friction; no composite readiness score or forced questionnaire. |
| Timers / reusable blocks | workflows/session-timer.js, session-builder.js, session-execution.js | Timer and block machinery exists; audit EMOM/AMRAP/Tabata/intervals and reusable block coverage before extending, no parallel engine. |
| Planned vs Actual / weekly decision | engagement/progress-engine.js, planning/periodization-workbench.js, intelligence/longitudinal-aggregation.js, decision-brief.js | Provenance and weekly evidence exist; verify meaningful deviations, exact references and clear Coach decision UI, not automatic noncompliance. |
| Coach context | experience/coach-cockpit.js, shell/shell-controller.js | Exact tasks and portfolio counts exist; measure route context retention and action latency, remove redundant navigation without losing destinations. |
| Connected360 | wearables/controller.js, v46-production-summary.js, historical-acquisition.js, v49-coach-activity-contract.js; docs/product/IBERFIT_CONNECTED360_ACTIVITY_CONTINUITY_POST_GX350.md | Audit deployed pagination, source corrections/deletions, permission revocation, historical completeness, physical Samsung/Apple, and consented Coach detail. No claim of full history or background sync. |
| Admin | admin/route-render.js, quality/runtime-observability.js | Local health exists, not server status; assess exception workflow and minimally scoped evidence without new PII collection. |
| SIGNATURE / accessibility | design/iberfit-premium-v3.css, guided-tour-responsive.css, athletic-client-evidence.js | Audit effective cascade and touch/focus/zoom/contrast, role-specific reading hierarchy, not full redesign or token replacement. |
| Activation / retention | experience/first28-activation.js, journey-continuity.js | User-centered task observation, optional coaching signals and measurable funnel without manipulative streaks. No fabricated usage metrics. |
| Async states / performance | app/hydration-coordinator.js, platform/pwa.js, quality/runtime-observability.js | Inventory loading/empty/stale/offline/error/retry per critical route and verify runtime; preserve existing owners/leases and budgets. |
| Web marketing | separate scope, not changed by this app branch | Record public copy/CRO issues separately; no unrequested commercial website deployment. |
| QA | 8095 regression passed, 15 PR and 16 protected-source workflows, M44 and production promotion approved | Add exact targeted tests and one consolidated draft PR; investigate Sonar new coverage measurement, physical acceptance and private backup custody remain open. |

## Increment PM01 — truthful Hoy aggregates
Code inspection: route-view-model computes owner-scoped progress with the exact frame clock; first28-activation validates dated rolling summaries but client-day-context only checked days. A stale/malformed summary could render a 28-day count/trend as current. Correct the existing projection only; keep legacy undated summaries and independently dated wellbeing, last session and movement. No new traffic, schema, permissions, storage or dependencies.
Files: src/m26/experience/client-day-context.js; tests/m26_client_day_context_intelligence_u63.test.mjs.
Acceptance: current rolling 28-day totals retained; stale/partial/invalid or wrong-day windows suppressed; explicit zero and legacy evidence retained; independently dated observations unchanged. Targeted regression and full candidate CI pending.

## Working policy
Use a single candidate branch and consolidated commit batches; draft PR after coherent increment(s). No direct writes to protected Canary or production. No backend changes without separate evidence. Preserve all inherited capabilities. Before marking ready: audit requirement-by-requirement, verify complete diff, test exact SHA, run device/auth/write/visual and M44 gates; production identity confirmed directly. Track implementation vs validation vs deployment separately.

## PM02 — contextual exercise memory and best comparable reference
Verified existing completion evidence in session-ui.js (planificado vs registrado), quick set controls and contextual alternatives; no duplicate engine. Add Coach-only, descriptive highest total reps across bounded confirmed exposures at exactly the same observed resistance, count and explicitly recorded variant/equipment/load basis/side. No new prescription, automated load change, record claim, or remote query. Reject conflicting owner/exercise before rendering historical values or reuse actions; legacy unscoped noncanonical summaries preserved. Tests added for matched/changed context, cross-owner, absent context, strength-only and legacy compatibility. No performance claim before actual run. Full candidate validation pending.

## PM03 — live workout truthful repeat and rest ownership
Quick repeat now refuses draft work that differs from the prior set, new notes that would otherwise be discarded, and missing or changed explicit context. Ordinary confirmation and Use and review remain available; unchanged legacy repeat remains available with explicitly confirmed effort. UI, pre-dispatch checks and error recovery aligned; four languages. Delayed automatic rest transition now binds original actor, owner, execution object and command bus as well as deadline and step; stale callbacks cannot mutate a replaced workspace. Three regressions added (two pure, one simulated timer with three replacement modes); candidate tests pending. No change to rest timing, data contract, permission or production.

## PM04 — explainable numerical progression within the existing range
Coach-only planning proposal, not automatic programming. A positive longitudinal review with at least three distinct, ordered, scoped strength exposures, explicit comparable context, equal load and series, uniform latest reps, observed RIR above target and RPE no higher than target can suggest one extra rep per set inside the Coach's already prescribed range at unchanged kg/lb. Reject unknown units, incompatible or exhausted range, alternative exercise, timed work, assistance, insufficient observations, foreign evidence. Existing editable prescription remains authoritative; no auto-apply, new mutation, load increment or medical score. Four languages and four regression cases added. Explicit accept/adjust/reject workflow beyond normal manual editing and actual task time still pending. Full candidate execution pending.
