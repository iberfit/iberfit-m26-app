import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { SCHEMA, evaluateProfessionalTeamReadiness } from '../scripts/audit/professional-team-readiness.mjs';

const clean=()=>({schema:SCHEMA,publicTables:10,publicTablesWithoutRls:0,independentActiveCoaches:2,
  businessOnlyIndependentCoach:0,businessOnlyOtherRole:0,legacyOnlyIndependentCoach:0,legacyOnlyOtherRole:0,
  endedBusinessButLegacyActive:0,currentAssignmentsWithoutMembership:0,assignmentHelperReferencesLegacy:false,
  accessHelperReferencesLegacy:false,contextReferencesBusinessAssignments:true,assignmentHelperReferencesTokenMetadata:false});

test('A clean catalog observation is not a production or team authorization',()=>{
  const result=evaluateProfessionalTeamReadiness(clean());
  assert.equal(result.observationStatus,'CATALOG_OBSERVATION_CLEAN');
  assert.deepEqual(result.findings,[]);
  assert.equal(result.staffRolloutAuthorized,false);
  assert.equal(result.productionReleaseAuthorized,false);
  assert.equal(result.behavioralCertificationRequired,true);
});
test('Distinct assignment paths and stale-authorization risks remain open even without row drift',()=>{
  const result=evaluateProfessionalTeamReadiness({...clean(),assignmentHelperReferencesLegacy:true,assignmentHelperReferencesTokenMetadata:true});
  assert.deepEqual(result.findings,['MULTIPLE_ASSIGNMENT_AUTHORITY_PATHS','REVOCATION_FRESHNESS_REVIEW']);
  assert.equal(result.staffRolloutAuthorized,false);
});
test('Current relation evidence distinguishes independent coaches from combined roles',()=>{
  const result=evaluateProfessionalTeamReadiness({...clean(),independentActiveCoaches:0,businessOnlyOtherRole:1});
  assert.deepEqual(result.findings,['OTHER_ROLE_ASSIGNMENT_RECONCILIATION','INDEPENDENT_COACH_SAMPLE_INSUFFICIENT']);
  assert.ok(!result.findings.includes('INDEPENDENT_COACH_ASSIGNMENT_RECONCILIATION'));
});
test('Revocation and membership differences are surfaced independently',()=>{
  const result=evaluateProfessionalTeamReadiness({...clean(),publicTablesWithoutRls:1,businessOnlyIndependentCoach:1,legacyOnlyIndependentCoach:2,endedBusinessButLegacyActive:1,currentAssignmentsWithoutMembership:1});
  assert.deepEqual(result.findings,['PUBLIC_RLS_COVERAGE_REVIEW','INDEPENDENT_COACH_ASSIGNMENT_RECONCILIATION','ENDED_ASSIGNMENT_ACCESS_REVIEW','MEMBERSHIP_ASSIGNMENT_REVIEW']);
});
test('Missing, impossible, extra, and coerced evidence fails closed',()=>{
  for(const input of [null,[],{}, {...clean(),schema:'other'}, {...clean(),publicTables:0},
    {...clean(),publicTablesWithoutRls:11}, {...clean(),endedBusinessButLegacyActive:1},
    {...clean(),businessOnlyIndependentCoach:'0'}, {...clean(),independentActiveCoaches:-1},
    {...clean(),assignmentHelperReferencesLegacy:'false'}, {...clean(),privateData:'do not ingest'}]){
    assert.throws(()=>evaluateProfessionalTeamReadiness(input),/TEAM_READINESS_/);
  }
  const missing=clean();delete missing.legacyOnlyOtherRole;
  assert.throws(()=>evaluateProfessionalTeamReadiness(missing),/INVALID_FIELDS/);
});
test('CLI never exits successfully on catalog-only evidence and rejects malformed input',()=>{
  const script=new URL('../scripts/audit/professional-team-readiness.mjs',import.meta.url);
  const valid=spawnSync(process.execPath,[script.pathname],{input:JSON.stringify(clean()),encoding:'utf8'});
  assert.equal(valid.status,2);
  assert.equal(JSON.parse(valid.stdout).productionReleaseAuthorized,false);
  const invalid=spawnSync(process.execPath,[script.pathname],{input:'not-json',encoding:'utf8'});
  assert.equal(invalid.status,1);
  assert.equal(invalid.stderr.trim(),'TEAM_READINESS_INVALID_INPUT');
});
test('Readiness SQL is an aggregate observation and not an installation or data mutation',()=>{
  const sql=readFileSync(new URL('../qa/sql/professional_team_readiness_readonly.sql',import.meta.url),'utf8').replace(/^\s*--.*$/gm,'');
  assert.match(sql,/^\s*with active_roles as/i);
  assert.doesNotMatch(sql,/\b(insert|update|delete|alter|drop|truncate|grant|revoke|create|notify|set_config)\b/i);
  assert.match(sql,/select jsonb_build_object\(/i);
  assert.match(sql,/as evidence;\s*$/i);
  assert.equal((sql.match(/;/g)||[]).length,1);
});
