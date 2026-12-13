import test from 'node:test';
import assert from 'node:assert/strict';
import {buildClientFirst28Activation} from '../src/m26/experience/first28-activation.js';
const now=new Date('2026-12-12T15:00:00Z');
const client={id:'owner',createdAt:'2026-12-10T12:00:00Z',trainingServiceStatus:'active'};
const experience={serviceKind:'training',readiness:{cycle:true}};
const progress={clientId:'owner',days:28,confirmedWorkoutExecutions:1,checkins:1};
const run=(patch={})=>buildClientFirst28Activation({clientId:'owner',client,experience,progress,now,...patch});
test('NG02B preserves normal onboarding and genuine civil-date enrollment',()=>{
 assert.equal(run().day,3);assert.equal(run().next.area,'progreso');assert.equal(run({client:{...client,createdAt:'2026-12-10'}}).day,3);
});
test('NG02B paused outer service cannot become active from a conflicting body',()=>{
 assert.equal(run({client:{...client,trainingServiceStatus:'paused',body:{trainingServiceStatus:'active'}}}),null);
});
test('NG02B conflicting explicit status aliases do not claim an active service',()=>{
 for(const patch of [{training_service_status:'ended'},{serviceStatus:'none'},{trainingService:{status:'paused'}}])assert.equal(run({client:{...client,...patch}}),null);
});
test('NG02B explicit active service retains precedence over old lifecycle compatibility metadata',()=>{
 assert.equal(run({client:{...client,lifecycleStatus:'iri_only'}}).day,3);
 assert.equal(run({client:{id:'owner',createdAt:client.createdAt,status:'active'}}).day,3);
 assert.equal(run({client:{id:'owner',createdAt:client.createdAt,status:'paused'}}),null);
});
test('NG02B conflicting enrollment dates or instants are not valid welcome anchors',()=>{
 for(const value of ['2026-12-11T12:00:00Z','2026-12-10T13:00:00Z'])assert.equal(run({client:{...client,created_at:value}}),null);
 assert.equal(run({client:{...client,body:{createdAt:'2026-12-11'}}}),null);
});
test('NG02B equivalent enrollment aliases retain one date regardless of explicit offset',()=>{
 assert.equal(run({client:{...client,created_at:'2026-12-10T09:00:00-03:00'}}).day,3);
 assert.equal(run({client:{...client,body:{created_at:'2026-12-10'}}}).day,3);
});
test('NG02B ambiguous timezone-less or invalid enrollment timestamp cannot drive an onboarding day',()=>{
 for(const value of ['2026-12-10T12:00:00','2026-12-10T24:00:00Z','2026-11-31T12:00:00Z'])assert.equal(run({client:{...client,createdAt:value}}),null);
});
test('NG02B keeps future, foreign, ended and IRI-only clients out of onboarding',()=>{
 assert.equal(run({client:{...client,createdAt:'2026-12-12T16:00:00Z'}}),null);
 assert.equal(run({client:{...client,body:{id:'foreign'}}}),null);
 assert.equal(run({client:{...client,trainingServiceStatus:'ended'}}),null);
 assert.equal(run({client:{...client,trainingServiceStatus:'none'}}),null);
});
test('NG02B incomplete or stale history remains unknown without erasing the welcome',()=>{
 const p=run({progress:{...progress,startAt:'2026-11-14T15:00:00Z'}});assert.equal(p.confirmedSessions,null);assert.equal(p.next.area,'sesion');assert.equal(p.actionsAreNavigationOnly,true);
});
test('NG02B does not mutate wrapped enrollment or progress and retains exact 28-day cutoff',()=>{
 const c={...client,body:{created_at:'2026-12-10T12:00:00Z',trainingServiceStatus:'active'}};const before=structuredClone(c);
 const p=run({client:c});assert.deepEqual(c,before);assert.ok(Object.isFrozen(p)&&Object.isFrozen(p.next));
 assert.equal(run({client:{...client,createdAt:'2026-11-15'}}).day,28);assert.equal(run({client:{...client,createdAt:'2026-11-14'}}),null);
});
