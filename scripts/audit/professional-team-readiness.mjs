import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const SCHEMA = 'iberfit.professional-team-readiness.v1';
const counts = Object.freeze([
  'publicTables', 'publicTablesWithoutRls', 'independentActiveCoaches',
  'businessOnlyIndependentCoach', 'businessOnlyOtherRole',
  'legacyOnlyIndependentCoach', 'legacyOnlyOtherRole',
  'endedBusinessButLegacyActive', 'currentAssignmentsWithoutMembership',
]);
const flags = Object.freeze([
  'assignmentHelperReferencesLegacy', 'accessHelperReferencesLegacy',
  'contextReferencesBusinessAssignments', 'assignmentHelperReferencesTokenMetadata',
]);

// This evaluates a supplied aggregate catalog observation, not a JWT or
// a live authorization decision. It does not connect to or modify a database.
// Even a clean observation cannot certify a role without behavioral evidence.
export function evaluateProfessionalTeamReadiness(evidence) {
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence) || evidence.schema !== SCHEMA) {
    throw new Error('TEAM_READINESS_INVALID_SCHEMA');
  }
  const keys = ['schema', ...counts, ...flags];
  if (Object.keys(evidence).length !== keys.length || keys.some(key => !Object.hasOwn(evidence, key))) {
    throw new Error('TEAM_READINESS_INVALID_FIELDS');
  }
  for (const key of counts) {
    if (!Number.isSafeInteger(evidence[key]) || evidence[key] < 0) throw new Error(`TEAM_READINESS_INVALID_COUNT:${key}`);
  }
  for (const key of flags) {
    if (typeof evidence[key] !== 'boolean') throw new Error(`TEAM_READINESS_INVALID_FLAG:${key}`);
  }
  if (evidence.publicTables===0 || evidence.publicTablesWithoutRls>evidence.publicTables ||
      evidence.endedBusinessButLegacyActive>evidence.legacyOnlyIndependentCoach+evidence.legacyOnlyOtherRole) {
    throw new Error('TEAM_READINESS_INCONSISTENT_COUNTS');
  }
  const findings=[];
  if (evidence.publicTablesWithoutRls) findings.push('PUBLIC_RLS_COVERAGE_REVIEW');
  if (evidence.businessOnlyIndependentCoach || evidence.legacyOnlyIndependentCoach) findings.push('INDEPENDENT_COACH_ASSIGNMENT_RECONCILIATION');
  if (evidence.businessOnlyOtherRole || evidence.legacyOnlyOtherRole) findings.push('OTHER_ROLE_ASSIGNMENT_RECONCILIATION');
  if (evidence.endedBusinessButLegacyActive) findings.push('ENDED_ASSIGNMENT_ACCESS_REVIEW');
  if (evidence.currentAssignmentsWithoutMembership) findings.push('MEMBERSHIP_ASSIGNMENT_REVIEW');
  if ((evidence.assignmentHelperReferencesLegacy || evidence.accessHelperReferencesLegacy) && evidence.contextReferencesBusinessAssignments) findings.push('MULTIPLE_ASSIGNMENT_AUTHORITY_PATHS');
  if (evidence.assignmentHelperReferencesTokenMetadata) findings.push('REVOCATION_FRESHNESS_REVIEW');
  if (evidence.independentActiveCoaches < 2) findings.push('INDEPENDENT_COACH_SAMPLE_INSUFFICIENT');
  return Object.freeze({
    schema:SCHEMA,
    observationStatus:findings.length?'REVIEW_REQUIRED':'CATALOG_OBSERVATION_CLEAN',
    findings:Object.freeze(findings),
    // Separation, assignment change, suspension, revocation with outstanding
    // tokens, RLS, Storage, RPC and recovery require independent QA evidence.
    staffRolloutAuthorized:false,
    productionReleaseAuthorized:false,
    behavioralCertificationRequired:true,
  });
}

function main(){
  try {
    const input=JSON.parse(readFileSync(process.argv[2]||0,'utf8'));
    const report=evaluateProfessionalTeamReadiness(input);
    console.log(JSON.stringify(report,null,2));
    // A catalog-only review must not be mistaken for a rollout gate pass.
    process.exitCode=2;
  } catch(error){
    // Never echo untrusted evidence or private values in errors.
    console.error(/^TEAM_READINESS_[A-Z_:a-z]+$/.test(error?.message||'')?error.message:'TEAM_READINESS_INVALID_INPUT');
    process.exitCode=1;
  }
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) main();
