const VERSION='m26-rc63-7';
const PREVIOUS_VERSION='m26-rc63-6';
// Historical compatibility markers retained for regression evidence: m26-rc63-4, m26-rc63-3, m26-rc63-2, m26-rc63-1, m26-rc62-3, m26-rc62-2, m26-rc62-1, m26-rc61-2, m26-rc61-1, m26-rc60-2b, m26-rc60-2a, m26-rc60-1, m26-rc59-6, m26-rc59-5, m26-rc59-4, m26-rc59-3, m26-rc59-2, m26-rc59-1, m26-rc59-0c3, m26-rc59-0c1, m26-rc59-0c-design, m26-rc59-0b, m26-rc59-0a, m26-rc58-6, m26-rc58-5c-b, m26-rc28, m26-rc27, m26-rc23, m26-rc19, m26-rc17.
const SHELL=`iberfit-${VERSION}-shell`;
const PREVIOUS_SHELL=`iberfit-${PREVIOUS_VERSION}-shell`;
const OFFLINE='/m26/offline.html';
const NETWORK_TIMEOUT_MS=6000;
const INSTALL_ASSET_TIMEOUT_MS=10000;
const APP_SHELL=/* RC58_GENERATED_APP_SHELL */["/baseline_m25_2/exercise-catalog-m25.json","/m26/app.js","/m26/assets/brand/2027/iberfit-firma-claro.svg","/m26/assets/brand/2027/iberfit-firma-oscuro.png","/m26/assets/brand/2027/iberfit-firma-oscuro.svg","/m26/assets/brand/2027/iberfit-isotipo-dorado.svg","/m26/assets/brand/2027/iberfit-isotipo-verde.svg","/m26/assets/brand/norte/iberfit-firma-norte-claro.svg","/m26/assets/brand/norte/iberfit-firma-norte-oscuro.svg","/m26/assets/brand/norte/iberfit-isotipo-norte-dorado.svg","/m26/assets/brand/norte/iberfit-isotipo-norte-verde.svg","/m26/business-report.css","/m26/evolution-report.css","/m26/fonts/inter-latin-wght-normal.woff2","/m26/fonts/report-inter-bold.ttf","/m26/fonts/report-inter-regular.ttf","/m26/fonts/report-serif-bold.ttf","/m26/fonts/report-serif-regular.ttf","/m26/fonts/source-serif-4-latin-wght-normal.woff2","/m26/icons/apple-touch-icon-180.png","/m26/icons/icon-192.png","/m26/icons/icon-512.png","/m26/icons/icon-maskable-192.png","/m26/icons/icon-maskable-512.png","/m26/icons/signature-apple-touch-icon-180.png","/m26/icons/signature-favicon-16.png","/m26/icons/signature-favicon-32.png","/m26/icons/signature-favicon-48.png","/m26/icons/signature-favicon.ico","/m26/icons/signature-icon-192.png","/m26/icons/signature-icon-512.png","/m26/icons/signature-icon-maskable-192.png","/m26/icons/signature-icon-maskable-512.png","/m26/index.html","/m26/invitation-install-offer.css","/m26/iri-report.css","/m26/iri-report.html","/m26/manifest.webmanifest","/m26/offline.css","/m26/offline.html","/m26/offline.js","/m26/preauth-critical.css","/m26/pwa-preflight.js","/m26/report-typography.css","/m26/vendor/echarts-6.1.0.esm.min.js","/m26/vendor/pdfjs-3.2.146/pdf.min.js","/m26/vendor/pdfjs-3.2.146/pdf.worker.min.js","/public/iberfit/exercises/iberfit-exercise-media-v1.json","/public/iberfit/exercises/iberfit-exercise-media-v2.json","/public/isotipo-iberfit.png","/public/vendor/repdb/iberfit-canonical-media-map-v1.json","/src/m26/activities/activity-timeline-ui.js","/src/m26/activities/free-activity-auto-sync.js","/src/m26/activities/free-activity-coach-history.js","/src/m26/activities/free-activity-coach-panel.css","/src/m26/activities/free-activity-coach-panel.js","/src/m26/activities/free-activity-coach-reader.js","/src/m26/activities/free-activity-history-lifecycle.js","/src/m26/activities/free-activity-history-sync.js","/src/m26/activities/free-activity-location.js","/src/m26/activities/free-activity-native-binding.js","/src/m26/activities/free-activity-native-ble.js","/src/m26/activities/free-activity-native-gps.js","/src/m26/activities/free-activity-native-history-host.js","/src/m26/activities/free-activity-native-history.js","/src/m26/activities/free-activity-native-proof-bridge.js","/src/m26/activities/free-activity-native-proof-transport.js","/src/m26/activities/free-activity-owner-history-cloud.js","/src/m26/activities/free-activity-panel.js","/src/m26/activities/free-activity-persistence.js","/src/m26/activities/free-activity-pilot-recovery.js","/src/m26/activities/free-activity-recovery.js","/src/m26/activities/free-activity-sensor.js","/src/m26/activities/free-activity-sharing-route.js","/src/m26/activities/free-activity-supabase.js","/src/m26/activities/free-activity.js","/src/m26/activities/native-proof-environment.js","/src/m26/activities/signature-sport-insights.js","/src/m26/activities/universal-activity-panel.css","/src/m26/activities/universal-activity-panel.js","/src/m26/activities/universal-activity-preview.js","/src/m26/activities/wear-account-proof-host.js","/src/m26/activities/wear-capture-broker-client.js","/src/m26/admin/admin-state.js","/src/m26/admin/admin.css","/src/m26/admin/audit-experience.js","/src/m26/admin/business-report.js","/src/m26/admin/client-create-wizard.js","/src/m26/admin/coach-capacity.js","/src/m26/admin/command-catalog.js","/src/m26/admin/command-center.js","/src/m26/admin/controller.js","/src/m26/admin/index.js","/src/m26/admin/lead-followup.js","/src/m26/admin/media-review.css","/src/m26/admin/media-review.js","/src/m26/admin/navigation.js","/src/m26/admin/operation-triage.js","/src/m26/admin/permission-policy.js","/src/m26/admin/route-render.js","/src/m26/admin/service.js","/src/m26/admin/shell-enhancer.js","/src/m26/admin/transport.js","/src/m26/admin/view-model.js","/src/m26/agenda/fullcalendar-agenda.js","/src/m26/analytics/posthog-manual.js","/src/m26/app/access-ui.js","/src/m26/app/application.js","/src/m26/app/auth-operation-timeout.js","/src/m26/app/client-communication-prefetch.js","/src/m26/app/client-history-demand-controller.js","/src/m26/app/confirmed-session-appointment.js","/src/m26/app/hydration-coordinator.js","/src/m26/app/index.js","/src/m26/app/password-recovery.js","/src/m26/app/preauth-start-policy.js","/src/m26/app/public-resource-cache-storage.js","/src/m26/app/qa-coach-core-auth-smoke.js","/src/m26/app/recovery-request-policy.js","/src/m26/app/session-foreground-refresh.js","/src/m26/app/session-vault.js","/src/m26/app/verified-role-read.js","/src/m26/app/wearable-bootstrap-demand.js","/src/m26/app/webauthn.js","/src/m26/app/workflow-controller-base.js","/src/m26/app/workflow-controller.js","/src/m26/app/workspace-entry-gate.js","/src/m26/canonical-store.js","/src/m26/command-bus.js","/src/m26/command-catalog.js","/src/m26/communication/client-service-prompts.js","/src/m26/communication/command-catalog.js","/src/m26/communication/communication.css","/src/m26/communication/controller.js","/src/m26/communication/index.js","/src/m26/communication/notification-center.js","/src/m26/communication/route-render.js","/src/m26/communication/service.js","/src/m26/communication/state.js","/src/m26/communication/transport.js","/src/m26/communication/view-model.js","/src/m26/communication/web-push.js","/src/m26/data-experience/data-trust.js","/src/m26/data-experience/echarts-element.js","/src/m26/data-experience/index.js","/src/m26/data-experience/longitudinal-ui.js","/src/m26/data-experience/observation-explorer.js","/src/m26/data-experience/progress-decision-ui.js","/src/m26/design/adaptive-layout.css","/src/m26/design/athletic-client-evidence.js","/src/m26/design/auth-native.css","/src/m26/design/brand-vision.css","/src/m26/design/dark-iberfit-v2.css","/src/m26/design/guided-tour-responsive.css","/src/m26/design/iberfit-premium-v3.css","/src/m26/design/icons.css","/src/m26/design/icons.js","/src/m26/design/premium-ux.css","/src/m26/design/primitives.css","/src/m26/design/primitives.js","/src/m26/design/role-surfaces.css","/src/m26/design/role-surfaces.js","/src/m26/design/runtime-static.css","/src/m26/design/signature-ux-v2.css","/src/m26/design/tokens.css","/src/m26/design/tokens.generated.js","/src/m26/design/typography.css","/src/m26/domain/appointment.js","/src/m26/domain/canonical-training-collections.js","/src/m26/domain/civil-date.js","/src/m26/domain/client-completed-history-loader.js","/src/m26/domain/client-completed-history-merge.js","/src/m26/domain/client-completed-history-pager.js","/src/m26/domain/client-profile.js","/src/m26/domain/dated-training-occurrences.js","/src/m26/domain/evidence-signal.js","/src/m26/domain/initial-assessment.js","/src/m26/domain/modality.js","/src/m26/domain/occurrence-commands.js","/src/m26/domain/optional-number.js","/src/m26/domain/privileged-history-assembler.js","/src/m26/domain/professional-followup.js","/src/m26/domain/qa-canonical-summary-transport.js","/src/m26/domain/qa-coach-archive-compact.js","/src/m26/domain/qa-inflight-read-gate.js","/src/m26/domain/session-execution-truth.js","/src/m26/domain/training-operational-truth.js","/src/m26/domain/training-service.js","/src/m26/engagement/activity-capabilities.js","/src/m26/engagement/activity-drafts.js","/src/m26/engagement/adherence-engine.js","/src/m26/engagement/bulk-operation-resolution.js","/src/m26/engagement/challenge-metrics.js","/src/m26/engagement/client-timeline-360.js","/src/m26/engagement/command-builders.js","/src/m26/engagement/command-service.js","/src/m26/engagement/confirmed-adherence.js","/src/m26/engagement/conflict-center.js","/src/m26/engagement/crm-renewals.js","/src/m26/engagement/engagement-controller.js","/src/m26/engagement/exercise-performance-engine-core.js","/src/m26/engagement/exercise-performance-engine.js","/src/m26/engagement/index.js","/src/m26/engagement/operation-resolution.js","/src/m26/engagement/progress-continuity.js","/src/m26/engagement/progress-engine.js","/src/m26/engagement/progress-hub.js","/src/m26/engagement/retention-health.js","/src/m26/exercises/castellano.js","/src/m26/exercises/catalog.js","/src/m26/exercises/index.js","/src/m26/exercises/measurement-profiles.js","/src/m26/exercises/names.js","/src/m26/exercises/running-prescription-feedback.js","/src/m26/exercises/search.js","/src/m26/exercises/swimming-prescription-feedback.js","/src/m26/experience/adaptive-experience.js","/src/m26/experience/client-day-context.js","/src/m26/experience/client-experience.js","/src/m26/experience/coach-cockpit.js","/src/m26/experience/coach-today-agenda.js","/src/m26/experience/first28-activation.js","/src/m26/experience/invitation-install-offer.js","/src/m26/experience/journey-continuity.js","/src/m26/experience/route-view-transitions.js","/src/m26/experience/session-haptics.js","/src/m26/guidance/contextual-guidance.js","/src/m26/index.js","/src/m26/intelligence/action-outcome.js","/src/m26/intelligence/adaptive-context.js","/src/m26/intelligence/decision-brief.js","/src/m26/intelligence/index.js","/src/m26/intelligence/live-session-intelligence.js","/src/m26/intelligence/longitudinal-aggregation.js","/src/m26/intelligence/next-session-prep.js","/src/m26/intelligence/prepared-session-outline.js","/src/m26/intelligence/proposal-drafts.js","/src/m26/intelligence/proposal-ui.js","/src/m26/intelligence/session-adjustment-cues.js","/src/m26/intelligence/session-engine.js","/src/m26/intelligence/session-entry-intent.js","/src/m26/intelligence/session-entry-policy.js","/src/m26/intelligence/training360-decision-pack.js","/src/m26/library/exercise-media-observability.js","/src/m26/library/exercise-media-ui.js","/src/m26/library/exercise-media-viewer.css","/src/m26/library/exercise-media.js","/src/m26/library/exercise-video-player.js","/src/m26/modules/client-followup-scope.js","/src/m26/modules/domain-selectors.js","/src/m26/modules/index.js","/src/m26/modules/route-render-base.js","/src/m26/modules/route-render.js","/src/m26/modules/route-view-model.js","/src/m26/motion/motion-controller.js","/src/m26/motion/sensory-physics.js","/src/m26/norms/evidence-registry.js","/src/m26/norms/iri-scoring.js","/src/m26/norms/norms-engine.js","/src/m26/onboarding/client-contextual-guide.js","/src/m26/onboarding/client-genie-visual.js","/src/m26/onboarding/client-guided-welcome.js","/src/m26/onboarding/client-wearable-invitation.js","/src/m26/onboarding/coach-launch-journey.js","/src/m26/onboarding/coach-launch-readiness.js","/src/m26/onboarding/guided-tour.js","/src/m26/onboarding/progressive-onboarding.js","/src/m26/planning/coach-plan-finder.js","/src/m26/planning/goal-measurement.js","/src/m26/planning/goal-review.js","/src/m26/planning/periodization-explorer.js","/src/m26/planning/periodization-workbench.js","/src/m26/platform/html-escape.js","/src/m26/platform/id.js","/src/m26/platform/index.js","/src/m26/platform/key-value-store.js","/src/m26/platform/latest-task.js","/src/m26/platform/offline-command-repository.js","/src/m26/platform/pwa.js","/src/m26/privacy/device-data.js","/src/m26/production-state.js","/src/m26/productivity/bulk-preparation.js","/src/m26/productivity/coach-productivity.js","/src/m26/productivity/large-list-policy.js","/src/m26/productivity/session-reuse.js","/src/m26/profile/client-avatar.js","/src/m26/publication/client-content.js","/src/m26/publication/index.js","/src/m26/qa/authenticated-canary.js","/src/m26/quality/runtime-observability.js","/src/m26/rc39/agenda-extension.js","/src/m26/rc39/calendar.js","/src/m26/rc39/client-session-priority.js","/src/m26/rc39/completed-session-history.js","/src/m26/rc39/controller.js","/src/m26/rc39/multi-role.js","/src/m26/rc39/published-session-entry-intent.js","/src/m26/rc39/rc39.css","/src/m26/rc39/route-render.js","/src/m26/rc39/session-policy.js","/src/m26/rc39/shell-enhancer.js","/src/m26/rc39/transport.js","/src/m26/rc39/view-model.js","/src/m26/rc42/rc42.css","/src/m26/rc44/rc44.css","/src/m26/security/index.js","/src/m26/security/role-projection.js","/src/m26/shared/application-context.js","/src/m26/shared/index.js","/src/m26/shared/integration-context.js","/src/m26/shared/permission-set.js","/src/m26/shell/index.js","/src/m26/shell/mobile-more-disclosure.js","/src/m26/shell/navigation.js","/src/m26/shell/role-policy.js","/src/m26/shell/route-guard.js","/src/m26/shell/shell-controller.js","/src/m26/shell/shell-render.js","/src/m26/shell/shell-view-model.js","/src/m26/shell/shell.css","/src/m26/supabase-transport.js","/src/m26/telemetry/bounded-timeline.js","/src/m26/telemetry/canonical-telemetry.js","/src/m26/telemetry/durable-outbox.js","/src/m26/telemetry/index.js","/src/m26/telemetry/persistence-contract.js","/src/m26/telemetry/remote-sync.js","/src/m26/ui/action-state.js","/src/m26/ui/castellano.js","/src/m26/ui/client-360.js","/src/m26/ui/client-bottom-nav.css","/src/m26/ui/coach-exercise-effort-continuity.js","/src/m26/ui/design-system.js","/src/m26/ui/exercise-effort-metric.js","/src/m26/ui/exercise-history-window.js","/src/m26/ui/guided-input.js","/src/m26/ui/i18n-domain.js","/src/m26/ui/i18n-shell.js","/src/m26/ui/i18n-surface-admin.js","/src/m26/ui/i18n-surface-dynamic.js","/src/m26/ui/i18n-surface-extra.js","/src/m26/ui/i18n-surface-final-residual.js","/src/m26/ui/i18n-surface-iri-photogrammetry-v2.js","/src/m26/ui/i18n-surface-onboarding-client.js","/src/m26/ui/i18n-surface-p0-client-auth.js","/src/m26/ui/i18n-surface-route-a.js","/src/m26/ui/i18n-surface-route-b.js","/src/m26/ui/i18n-surface-route-c.js","/src/m26/ui/i18n-surface-route-d.js","/src/m26/ui/i18n-surface-route-e.js","/src/m26/ui/i18n-surface-session.js","/src/m26/ui/i18n-surface-wearables.js","/src/m26/ui/i18n-surface-workspace.js","/src/m26/ui/i18n-surface.js","/src/m26/ui/i18n.js","/src/m26/ui/index.js","/src/m26/ui/interactive-audit.js","/src/m26/ui/motion-preference-ui.js","/src/m26/ui/native-workspace.js","/src/m26/ui/preferences.js","/src/m26/ui/professional-status-tone.js","/src/m26/ui/progress-continuity.js","/src/m26/ui/session-readiness.js","/src/m26/vendor/fullcalendar-7.0.2/all.global.js","/src/m26/vendor/fullcalendar-7.0.2/es.global.js","/src/m26/vendor/fullcalendar-7.0.2/monarch.global.js","/src/m26/vendor/fullcalendar-7.0.2/monarch.purple.css","/src/m26/vendor/fullcalendar-7.0.2/monarch.theme.css","/src/m26/vendor/fullcalendar-7.0.2/skeleton.css","/src/m26/vendor/fuse-7.5.0.basic.min.js","/src/m26/wearables/activation-experience.js","/src/m26/wearables/apple-foreground-qa-channel.js","/src/m26/wearables/apple-qa-native-channel.js","/src/m26/wearables/bridge-service.js","/src/m26/wearables/client-health-snapshot.js","/src/m26/wearables/connection-state.js","/src/m26/wearables/contracts.js","/src/m26/wearables/controller.js","/src/m26/wearables/device-hub.js","/src/m26/wearables/device-layer.js","/src/m26/wearables/document-coach-api.js","/src/m26/wearables/document-coach-draft.js","/src/m26/wearables/document-coach-panel.js","/src/m26/wearables/document-consent-api.js","/src/m26/wearables/document-consent-contract.js","/src/m26/wearables/document-consent-panel.js","/src/m26/wearables/duration-format.js","/src/m26/wearables/foreground-sync.js","/src/m26/wearables/free-policy.js","/src/m26/wearables/historical-acquisition.js","/src/m26/wearables/index.js","/src/m26/wearables/live-telemetry.js","/src/m26/wearables/measurement-capability-contract.js","/src/m26/wearables/native-transport.js","/src/m26/wearables/normalization.js","/src/m26/wearables/qa-native-channel.js","/src/m26/wearables/qa-native-import.js","/src/m26/wearables/qa-native-provenance.js","/src/m26/wearables/remote-sync.js","/src/m26/wearables/session-evidence.js","/src/m26/wearables/v45-source-reconciliation.js","/src/m26/wearables/v46-prod-native-channel.js","/src/m26/wearables/v46-production-summary.js","/src/m26/wearables/v46-production-sync.js","/src/m26/wearables/v46-qa-import.js","/src/m26/wearables/v46-qa-native-channel.js","/src/m26/wearables/v47-progress-bridge.js","/src/m26/wearables/v49-coach-activity-contract.js","/src/m26/wearables/v53-apple-authorization-contract.js","/src/m26/wearables/view-model.js","/src/m26/workflows/agenda-workflow.js","/src/m26/workflows/client-onboarding.js","/src/m26/workflows/coach-capture-ui.js","/src/m26/workflows/coach-capture.js","/src/m26/workflows/coach-invitation-outcome.js","/src/m26/workflows/coach-progression-review.js","/src/m26/workflows/confirmed-execution.js","/src/m26/workflows/draft-conflict-recovery.js","/src/m26/workflows/draft-store.js","/src/m26/workflows/encrypted-recovery-archive.js","/src/m26/workflows/evolution-pdf-access.js","/src/m26/workflows/evolution-report-document.js","/src/m26/workflows/evolution-report-governance.js","/src/m26/workflows/guided-bridge.js","/src/m26/workflows/guided-journal.js","/src/m26/workflows/guided-receipt.js","/src/m26/workflows/guided-write-fence.js","/src/m26/workflows/index.js","/src/m26/workflows/interval-clock-ui.js","/src/m26/workflows/interval-clock.js","/src/m26/workflows/interval-prescription.js","/src/m26/workflows/iri-2-longitudinal.js","/src/m26/workflows/iri-client-area-ratings.js","/src/m26/workflows/iri-countdown.js","/src/m26/workflows/iri-evidence-engine.js","/src/m26/workflows/iri-external-report-controller.js","/src/m26/workflows/iri-external-report.css","/src/m26/workflows/iri-first-session.js","/src/m26/workflows/iri-photogrammetry-controller.js","/src/m26/workflows/iri-photogrammetry-service.js","/src/m26/workflows/iri-photogrammetry-v2.js","/src/m26/workflows/iri-photogrammetry.css","/src/m26/workflows/iri-photogrammetry.js","/src/m26/workflows/iri-profile.js","/src/m26/workflows/iri-protocol-catalog.js","/src/m26/workflows/iri-report-document.js","/src/m26/workflows/iri-report-measurements.js","/src/m26/workflows/iri-report-page.js","/src/m26/workflows/iri-report-visuals.js","/src/m26/workflows/iri-setup-presets.js","/src/m26/workflows/iri-workflow.js","/src/m26/workflows/mutation-feedback.js","/src/m26/workflows/occurrence-coach-batch-publisher.js","/src/m26/workflows/occurrence-coordinator.js","/src/m26/workflows/occurrence-encrypted-journal.js","/src/m26/workflows/occurrence-indexeddb-store.js","/src/m26/workflows/occurrence-owner-key.js","/src/m26/workflows/occurrence-private-reader.js","/src/m26/workflows/occurrence-qa-ui.js","/src/m26/workflows/occurrence-runtime.js","/src/m26/workflows/occurrence-session-retirement-gate.js","/src/m26/workflows/occurrence-workout-checkpoint.js","/src/m26/workflows/occurrence-workout-draft.js","/src/m26/workflows/occurrence-workout-service.js","/src/m26/workflows/ordinary-preparation-command.js","/src/m26/workflows/ordinary-preparation-reader.js","/src/m26/workflows/ordinary-transition-evidence.js","/src/m26/workflows/planning-draft-safety.js","/src/m26/workflows/planning-workflow.js","/src/m26/workflows/private-guided-runtime.js","/src/m26/workflows/professional-followup-controller.js","/src/m26/workflows/professional-followup-ui.js","/src/m26/workflows/protected-recovery-review-ui.js","/src/m26/workflows/publication-workflow.js","/src/m26/workflows/report-cycle-objective.js","/src/m26/workflows/report-draft-safety.js","/src/m26/workflows/report-evidence-lineage.js","/src/m26/workflows/report-print-fonts.js","/src/m26/workflows/report-private-detail.js","/src/m26/workflows/report-reassessment-evidence.js","/src/m26/workflows/report-result-coordinates.js","/src/m26/workflows/report-sport-evidence.js","/src/m26/workflows/report-trend-contract.js","/src/m26/workflows/report-workflow.js","/src/m26/workflows/session-builder.js","/src/m26/workflows/session-controller.js","/src/m26/workflows/session-entry-freshness.js","/src/m26/workflows/session-execution.js","/src/m26/workflows/session-pdf-brand.js","/src/m26/workflows/session-pdf-document.js","/src/m26/workflows/session-pdf.js","/src/m26/workflows/session-recovery.js","/src/m26/workflows/session-sync-recovery-ui.js","/src/m26/workflows/session-time-budget.js","/src/m26/workflows/session-time-review-ui.js","/src/m26/workflows/session-timer.js","/src/m26/workflows/session-ui.js","/src/m26/workflows/strength-load-tools.js","/src/m26/workflows/strength-load-ui.js","/src/m26/workflows/strength-preparation.js","/src/m26/workflows/wear-guided-contracts.js","/src/m26/workflows/wear-guided-host.js","/src/m26/workflows/wear-guided-stage.js"];
const CRITICAL_APP_SHELL=Object.freeze([
  '/m26/index.html',
  '/m26/app.js',
  '/m26/offline.html',
  '/m26/offline.css',
  '/m26/offline.js',
  '/public/isotipo-iberfit.png',
  '/m26/assets/brand/2027/iberfit-isotipo-dorado.svg',
  '/m26/assets/brand/2027/iberfit-firma-oscuro.svg',
  '/m26/assets/brand/2027/iberfit-firma-oscuro.png',
  '/m26/icons/signature-icon-192.png',
  '/src/m26/supabase-transport.js',
  '/src/m26/app/session-vault.js',
]);
const NEVER_CACHE_PREFIXES=['/auth/v1/','/api/','/rest/v1/','/rpc/','/functions/'];
const NEVER_CACHE_MEDIA_PREFIXES=['/public/iberfit/exercises/video/'];
const CACHEABLE_PREFIXES=['/m26/','/src/m26/','/baseline_m25_2/','/public/iberfit/exercises/','/public/vendor/repdb/'];
const CACHE_FIRST_PATHS=new Set(['/m26/manifest.webmanifest','/public/isotipo-iberfit.png','/baseline_m25_2/exercise-catalog-m25.json','/public/iberfit/exercises/iberfit-exercise-media-v1.json','/public/iberfit/exercises/iberfit-exercise-media-v2.json','/public/vendor/repdb/iberfit-canonical-media-map-v1.json','/m26/icons/icon-192.png','/m26/icons/icon-512.png','/m26/icons/icon-maskable-192.png','/m26/icons/icon-maskable-512.png','/m26/icons/apple-touch-icon-180.png']);
function isMutableReleaseMetadata(pathname){
  return [
    '/m26/runtime-config.js',
    '/m26/runtime-config.example.js',
    '/m26/version.json',
    '/m26/sw.js',
    '/m26/iberfit-sw.js',
  ].includes(pathname);
}
function isProtected(request,url){return request.method!=='GET'||url.origin!==self.location.origin||NEVER_CACHE_PREFIXES.some((prefix)=>url.pathname.startsWith(prefix))||NEVER_CACHE_MEDIA_PREFIXES.some((prefix)=>url.pathname.startsWith(prefix))||isMutableReleaseMetadata(url.pathname);}
function isReleasePinnedPath(pathname){
  return pathname.startsWith('/src/m26/')||
    (pathname.startsWith('/m26/')&&!isMutableReleaseMetadata(pathname));
}
function isCacheablePath(pathname){return CACHEABLE_PREFIXES.some((prefix)=>pathname.startsWith(prefix))||pathname==='/public/isotipo-iberfit.png';}
function shouldStore(response){return response?.ok&&response.type!=='opaqueredirect'&&!/no-store/i.test(response.headers?.get?.('cache-control')||'');}
async function fetchWithDeadline(input,init={},timeoutMs=NETWORK_TIMEOUT_MS){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),Math.max(1000,Number(timeoutMs)||NETWORK_TIMEOUT_MS));
  try{
    return await fetch(input,{...init,signal:controller.signal});
  }finally{
    clearTimeout(timer);
  }
}
async function fetchShellAsset(cache,url){
  const response=await fetchWithDeadline(
    url,
    {
      cache:'reload',
      credentials:'same-origin',
      redirect:'error',
    },
    INSTALL_ASSET_TIMEOUT_MS,
  );
  if(!response.ok)throw new Error(`M26_SW_SHELL_MISSING:${url}`);
  await cache.put(url,response);
}
async function installShell(){
  const cache=await caches.open(SHELL);
  await Promise.all(
    CRITICAL_APP_SHELL.map((url)=>fetchShellAsset(cache,url))
  );
}
async function warmReleaseShell(){
  const cache=await caches.open(SHELL);
  const critical=new Set(CRITICAL_APP_SHELL);
  const queue=APP_SHELL.filter((url)=>!critical.has(url));
  const workerCount=Math.min(6,Math.max(1,queue.length));
  let stored=0;
  let failed=0;
  await Promise.all(
    Array.from(
      {length:workerCount},
      async()=>{
        while(queue.length){
          const url=queue.shift();
          if(!url)continue;
          if(await cache.match(url))continue;
          try{
            await fetchShellAsset(cache,url);
            stored+=1;
          }catch{
            failed+=1;
          }
        }
      }
    )
  );
  return Object.freeze({stored,failed});
}
async function releaseCacheFirst(request){
  const cache=await caches.open(SHELL);
  const cached=await cache.match(request);
  if(cached)return cached;
  try{
    const response=await fetchWithDeadline(
      request,
      {
        cache:'reload',
        credentials:'same-origin',
        redirect:'error',
      },
      NETWORK_TIMEOUT_MS,
    );
    if(shouldStore(response))await cache.put(request,response.clone());
    return response;
  }catch{
    return Response.error();
  }
}
async function releaseNavigationResponse(request){
  const cache=await caches.open(SHELL);
  const direct=await cache.match(request);
  if(direct)return direct;
  const shell=await cache.match('/m26/index.html');
  if(shell)return shell;
  try{
    const response=await fetchWithDeadline(
      request,
      {
        cache:'reload',
        credentials:'same-origin',
        redirect:'error',
      },
      NETWORK_TIMEOUT_MS,
    );
    if(shouldStore(response))await cache.put(request,response.clone());
    return response;
  }catch{
    return await cache.match('/m26/offline.html')||Response.error();
  }
}
async function cacheFirst(request,event){
  const cache=await caches.open(SHELL);
  const cached=await cache.match(request);
  const update=fetchWithDeadline(
    request,
    {
      credentials:'same-origin',
      redirect:'error',
    },
    NETWORK_TIMEOUT_MS,
  )
    .then((response)=>{
      if(shouldStore(response)){
        event?.waitUntil?.(cache.put(request,response.clone()));
      }
      return response;
    })
    .catch(()=>null);
  if(cached){
    event?.waitUntil?.(update.then(()=>undefined));
    return cached;
  }
  return await update||Response.error();
}
async function networkFirst(request,{fallback=null,event}={}){
  const cache=await caches.open(SHELL);
  try{
    const response=await fetchWithDeadline(
      request,
      {
        credentials:'same-origin',
        redirect:'error',
      },
      NETWORK_TIMEOUT_MS,
    );
    if(shouldStore(response)){
      const copy=response.clone();
      event?.waitUntil?.(cache.put(request,copy));
    }
    return response;
  }catch{
    const cached=await cache.match(request);
    if(cached)return cached;
    if(fallback){
      const offline=await cache.match(fallback);
      if(offline)return offline;
    }
    return Response.error();
  }
}
self.addEventListener('install',(event)=>event.waitUntil(installShell()));
self.addEventListener(
  'activate',
  (event)=>event.waitUntil(
    caches
      .keys()
      .then(
        (keys)=>Promise.all(
          keys
            .filter(
              (key)=>
                key.startsWith('iberfit-m26-') &&
                key!==SHELL &&
                key!==PREVIOUS_SHELL
            )
            .map((key)=>caches.delete(key))
        )
      )
      .then(()=>self.clients.claim())
  )
);
self.addEventListener(
  'message',
  (event)=>{
    // Older cached clients still send this command. Do not let a single
    // window override the service-worker lifecycle for every other window.
    // Ignoring it also protects clients that have not yet received app.js.
    if(event.data?.type==='SKIP_WAITING')return;
    if(event.data?.type==='WARM_RELEASE'){
      event.waitUntil?.(warmReleaseShell());
    }
  }
);
self.addEventListener(
  'fetch',
  (event)=>{
    const request=event.request;
    const url=new URL(request.url);

    if(isProtected(request,url)||!isCacheablePath(url.pathname))return;

    if(request.mode==='navigate'){
      if(!url.pathname.startsWith('/m26/'))return;
      event.respondWith(releaseNavigationResponse(request));
      return;
    }

    if(isReleasePinnedPath(url.pathname)){
      event.respondWith(releaseCacheFirst(request));
      return;
    }

    if(
      CACHE_FIRST_PATHS.has(url.pathname) ||
      /\.(?:png|webp|woff2|webmanifest)$/iu.test(url.pathname) ||
      /^\/public\/iberfit\/exercises\/images\/[A-Za-z0-9][A-Za-z0-9._:-]{0,199}\/(?:main|start|peak)\.webp$/u.test(url.pathname) ||
      /^\/public\/vendor\/repdb\/images\/flat\/[a-z0-9-]+-(?:main|start|peak)\.webp$/u.test(url.pathname)
    ){
      event.respondWith(cacheFirst(request,event));
      return;
    }

    event.respondWith(networkFirst(request,{event}));
  }
);

