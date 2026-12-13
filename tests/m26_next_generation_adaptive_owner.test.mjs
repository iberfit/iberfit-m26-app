import test from 'node:test';
import assert from 'node:assert/strict';
import {applyAdaptiveContext} from '../src/m26/intelligence/adaptive-context.js';
const now=new Date('2026-12-12T15:00:00Z'),owner='owner-a';
function state(){return {identity:{role:'coach',id:'coach-a'},collections:{clients:[{id:owner}],clientProfiles:[],iriAssessments:[],sessionExecutions:[],appointments:[],checkins:[],sessions:[],trainingCycles:[],wearableDailySummaries:[],m26Entities:[]},pendingOperations:[],conflicts:[],rejectedOperations:[]};}
const run=(input,id=owner,s=state())=>applyAdaptiveContext(input,s,id,{now});
test('NG04E a different explicit draft owner rejects context before any source reads',()=>{
 const inaccessible=new Proxy({},{get(){throw Error('UNEXPECTED_SOURCE_READ');}});
 assert.throws(()=>run({clientId:'other',previousLoads:{squat:100},restrictions:['private'],painAreas:['private']},owner,inaccessible),/M26_ADAPTIVE_INPUT_CLIENT_MISMATCH/);
});
test('NG04E a stale nested adaptive context from another person cannot be relabeled',()=>{
 for(const input of [{clientId:owner,adaptiveContext:{clientId:'other'},previousLoads:{squat:100}},{adaptiveContext:{clientId:'other'},performanceHistory:{squat:[{}]}}])assert.throws(()=>run(input),/M26_ADAPTIVE_INPUT_CLIENT_MISMATCH/);
});
test('NG04E malformed owner values cannot masquerade as a valid person',()=>{
 for(const clientId of [true,{},[],Infinity,'   '])assert.throws(()=>run({clientId}),/M26_ADAPTIVE_INPUT_CLIENT_MISMATCH/);
});
test('NG04E ownerless templates and same-owner drafts preserve normal planning context',()=>{
 for(const input of [{equipment:['mancuernas']},{clientId:owner,equipment:['mancuernas'],adaptiveContext:{clientId:owner}},{clientId:null,equipment:['mancuernas']}]){
  const before=structuredClone(input),s=state(),stateBefore=structuredClone(s),out=run(input,owner,s);
  assert.equal(out.clientId,owner);assert.equal(out.adaptiveContext.clientId,owner);assert.ok(out.equipment.includes('mancuernas'));assert.deepEqual(input,before);assert.deepEqual(s,stateBefore);assert.ok(Object.isFrozen(out));
 }
});
