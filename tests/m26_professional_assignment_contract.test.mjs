import test from 'node:test';
import assert from 'node:assert/strict';

// Candidate authorization contract, not the deployed database implementation.
// Legacy-only access is deliberately not silently migrated or granted.
function assigned({actor,client,organization,day,members,roles,assignments}) {
  if (!actor || !client || !organization) return false;
  return members.some(m=>m.user===actor && m.org===organization && m.status==='active')
    && roles.some(r=>r.user===actor && r.role==='coach' && r.active===true)
    && assignments.some(a=>a.user===actor && a.client===client && a.org===organization
      && a.status==='active' && a.start<=day && (a.end===null || a.end>=day));
}
const fixture=()=>({actor:'coach-a',client:'client-a',organization:'org-a',day:'2026-12-23',
  members:[{user:'coach-a',org:'org-a',status:'active'},{user:'coach-b',org:'org-a',status:'active'}],
  roles:[{user:'coach-a',role:'coach',active:true},{user:'coach-b',role:'coach',active:true}],
  assignments:[{user:'coach-a',client:'client-a',org:'org-a',status:'active',start:'2026-12-01',end:null},
    {user:'coach-b',client:'client-b',org:'org-a',status:'active',start:'2026-12-01',end:null}]});
test('candidate contract isolates two independent coaches',()=>{
  const f=fixture();
  assert.equal(assigned(f),true);
  assert.equal(assigned({...f,client:'client-b'}),false);
  assert.equal(assigned({...f,actor:'coach-b'}),false);
  assert.equal(assigned({...f,actor:'coach-b',client:'client-b'}),true);
});
test('candidate contract denies revoked, expired and future assignments',()=>{
  for(const change of [{status:'ended'},{end:'2026-12-22'},{start:'2026-12-24'}]){
    const f=fixture();Object.assign(f.assignments[0],change);assert.equal(assigned(f),false);
  }
});
test('candidate contract denies suspended membership and revoked role without token refresh',()=>{
  const f=fixture();f.members[0].status='suspended';assert.equal(assigned(f),false);
  f.members[0].status='active';f.roles[0].active=false;assert.equal(assigned(f),false);
});
test('candidate contract denies cross-organization and missing identity',()=>{
  const f=fixture();
  assert.equal(assigned({...f,organization:'org-b'}),false);
  assert.equal(assigned({...f,actor:null}),false);
  f.assignments[0].org='org-b';assert.equal(assigned(f),false);
});
test('candidate contract preserves inclusive date boundary and never trusts legacy fallback',()=>{
  const f=fixture();f.assignments[0].end=f.day;assert.equal(assigned(f),true);
  f.assignments=[];f.legacyAssignments=[{user:f.actor,client:f.client,active:true}];
  assert.equal(assigned(f),false);
});
