// Exact historical production source artifacts, not deployable runtime code.
// The central Sonar policy test verifies these paths against the M44 provenance
// inventory and validates their pinned source bytes.
export const M44_IMMUTABLE_CPD_ARCHIVES=Object.freeze([
  "scripts/ops/m44_legacy_edge_source/iberfit-admin-client-invite-v1-prod-20261119/index.ts",
  "scripts/ops/m44_legacy_edge_source/iberfit-evolution-report-emission-v1-prod-20261115/index.ts",
  "scripts/ops/m44_legacy_edge_source/iberfit-iri-report-emission-v1-prod-20261115/index.ts",
  "scripts/ops/m44_legacy_edge_source/iberfit-evolution-report-emission-v1-prod-20261115/pdf-renderer.js",
  "scripts/ops/m44_legacy_edge_source/iberfit-evolution-report-emission-v1-prod-20261115/storage-recovery.js",
  "scripts/ops/m44_legacy_edge_source/iberfit-webauthn-v1-prod-20261231/index.ts"
]);
export const HISTORICAL_CPD_EDGE_PATHS=Object.freeze([
  'scripts/ops/m44_legacy_edge_source/iberfit-admin-client-invite-v1-prod-20261117.ts',
  ...M44_IMMUTABLE_CPD_ARCHIVES,
]);

// Account lifecycle: certified, immutable SQL artifacts. The two versioned
// migrations install complete hosted function bodies (CREATE OR REPLACE), not
// additional maintained implementations. Keep their exact source and QA/rollback
// copies pinned; any change requires explicit review and recertification.
export const ACCOUNT_IMMUTABLE_CPD_SHA256=Object.freeze({
  "qa/sql/account_invitation_decommission_guard_candidate.sql": "a37d5ead0138ad5eb434659873a883a57a02fc578e5da28461bdb3c5e1cf9173",
  "qa/sql/account_lifecycle_exact_capture_rollback.sql": "df68d4986a2b1b31a2b697d3c7a5d92c614ea7ee870b172907ff144457eb86a8",
  "qa/sql/account_decommission_canonical_transaction.sql": "9f477bce066214ee933e9ee10659324c3e326c76e7f8313075fc1f9aaf6b2b71",
  "qa/sql/account_lifecycle_v4_preuse_rollback.sql": "4620d48b5e52fce1d7cbae825ea7629cbf82a057670955ceb1319e477bab4305",
  "qa/sql/account_invitation_decommission_guard_transaction.sql": "5b6f57a624030cffdd2b6190b85c28bb0ce0922f37c9b66cc3c05524198c9c73",
  "supabase/migrations/20261225235959_account_decommission_exact_capture_v3.sql": "a4c2b16942d959fcd05ed1077084e16220ae7fca9179394a13471661fa8516a2",
  "supabase/migrations/20261226033746_account_invitation_decommission_guard_v4.sql": "81a36a844db500011d9b96ddbdeaaacaacf0e9ce6ea664a83c0ad426ab0584ab"
});
export const ACCOUNT_IMMUTABLE_CPD_PATHS=Object.freeze(Object.keys(ACCOUNT_IMMUTABLE_CPD_SHA256));
