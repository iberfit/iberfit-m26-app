import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createExerciseCatalog} from '../src/m26/exercises/catalog.js';
import {generateSessionProposal,validateSessionProposal} from '../src/m26/intelligence/session-engine.js';
import {applyAdaptiveContext} from '../src/m26/intelligence/adaptive-context.js';
const catalog=createExerciseCatalog(JSON.parse(readFileSync(new URL('../baseline_m25_2/exercise-catalog-m25.json',import.meta.url))));
const input=(extra={})=>({clientId:'c',goal:'fuerza',durationMinutes:60,experience:'intermedio',modality:'online',equipment:['mancuernas'],...extra});
const state={identity:{role:'coach',id:'coach'},collections:{clients:[{id:'c'}],clientProfiles:[{clientId:'c',equipment:['barra','banco','mancuerna'],restrictions:['rodilla']}],sessionExecutions:[],checkins:[],appointments:[],sessions:[],iriAssessments:[]},pendingOperations:[],conflicts:[],rejectedOperations:[]};
test('NG17 session-specific empty or limited material is never enlarged with the habitual profile',()=>{
 for(const equipment of [[],['banda']]){const out=applyAdaptiveContext(input({equipment,equipmentScope:'session'}),state,'c');assert.deepEqual(out.equipment,equipment);assert.ok(out.restrictions.includes('rodilla'));}
 const out=applyAdaptiveContext(input({equipment:[],equipmentScope:'profile'}),state,'c');assert.ok(out.equipment.includes('barra'));
});
test('NG17 plural aliases resolve without substring matching other equipment',()=>{
 for(const equipment of [['mancuernas'],['barra'],['banco'],['sin material']]){const p=generateSessionProposal(input({equipment}),catalog);const allowed=new Set(['sin equipo','peso corporal',...equipment.map(x=>({'mancuernas':'mancuerna','sin material':'sin equipo'})[x]||x)]);for(const item of p.exercises){for(const id of [item.exerciseId,item.alternativeId])assert.ok(allowed.has(catalog.get(id).equipment),catalog.get(id).equipment);}}
 const p=generateSessionProposal(input({equipment:['mancuernas']}),catalog);assert.ok(p.exercises.some(x=>catalog.get(x.exerciseId).equipment==='mancuerna'));
});
test('NG17 missing traction without material is declared rather than replaced by unrelated movement',()=>{
 const p=generateSessionProposal(input({equipment:[]}),catalog);assert.ok(p.rationale.contextPlan.omittedPatterns.some(x=>x.pattern==='tracción'&&x.reason==='unavailable'));assert.ok(!p.exercises.some(x=>x.requestedPattern==='tracción'));assert.ok(p.requiresManualReview);assert.ok(validateSessionProposal(p,catalog).ok);
});
test('NG17 duration 20/30/45/60 uses real sets, rests and fixed allowances; no automatic increase in intensity',()=>{
 let last=0;for(const durationMinutes of [20,30,45,60]){const p=generateSessionProposal(input({durationMinutes}),catalog);const plan=p.rationale.contextPlan;const seconds=(p.warmup.minutes+p.cooldown.minutes)*60+p.exercises.reduce((n,x)=>n+30+(x.measurementProfile==='endurance'?x.plannedDurationMinutes*60:x.measurementProfile==='intervals'?x.intervalRepetitions*x.intervalWorkSeconds+(x.intervalRepetitions-1)*x.intervalRecoverySeconds:x.sets*60+(x.sets-1)*x.restSeconds),0);assert.equal(plan.estimatedSeconds,seconds);assert.equal(p.estimatedMinutes,Math.ceil(seconds/60));assert.ok(seconds<=durationMinutes*60);assert.ok(p.exercises.length>=last);last=p.exercises.length;assert.ok(p.exercises.every(x=>(['endurance','intervals'].includes(x.measurementProfile)?x.sets===1:x.sets>=2&&x.restSeconds>=75)&&x.targetRpe<=7));assert.ok(p.requiresCoachApproval&&!p.coachApproved);assert.ok(validateSessionProposal(p,catalog).ok);}
});
test('NG17 limited space excludes known travel and jumps, explicitly requires review of physical fit',()=>{
 const p=generateSessionProposal(input({space:'limited'}),catalog);assert.ok(p.rationale.contextPlan.omittedPatterns.some(x=>x.pattern==='locomoción'&&x.reason==='space'));assert.ok(p.exercises.every(x=>!['locomoción','salto'].includes(x.pattern)));assert.ok(p.requiresManualReview);assert.equal(p.rationale.contextPlan.space,'limited');
});
test('NG17 invalid budget and foreign context cannot produce a proposal',()=>{
 for(const durationMinutes of [NaN,Infinity,20.5,true])assert.throws(()=>generateSessionProposal(input({durationMinutes}),catalog),/M26_SESSION_DURATION_INVALID/);
 assert.throws(()=>generateSessionProposal(input({adaptiveContext:{clientId:'other'}}),catalog),/M26_ADAPTIVE_INPUT_CLIENT_MISMATCH/);
});
test('NG17 missing RPE/RIR or incompatible loads cannot trigger a progression suggestion',()=>{
 const e=catalog.list().find(x=>x.pattern==='sentadilla'&&x.equipment==='mancuerna');
 const exposure={averageRpe:7,averageRir:3,loadKg:20};
 for(const other of [{...exposure,averageRpe:null},{...exposure,averageRir:null},{...exposure,loadKg:30}]){
  const p=generateSessionProposal(input({patterns:['sentadilla'],preferredExerciseIds:[e.id],previousLoads:{[e.id]:20},performanceHistory:{[e.id]:[exposure,other]},adaptiveContext:{decision:{level:'normal',progressionAllowed:true}}}),catalog);
  const item=p.exercises.find(x=>x.exerciseId===e.id);assert.ok(item);assert.doesNotMatch(item.loadInstruction,/Valorar/);
 }
});

test('NG17 short ordinary sessions cover at least two patterns without sacrificing series recovery',()=>{
 const p=generateSessionProposal(input({durationMinutes:20,equipment:[],space:'limited'}),catalog);assert.ok(p.exercises.length>=2);assert.ok(p.exercises.every(x=>x.restSeconds>=75));assert.equal(p.warmup.minutes,5);assert.equal(p.cooldown.minutes,3);
 const r=generateSessionProposal(input({durationMinutes:20,adaptiveContext:{decision:{level:'reduced',setAdjustment:-1,restAdjustment:15,durationFactor:0.85}}}),catalog);assert.equal(r.warmup.minutes,10);assert.equal(r.cooldown.minutes,5);assert.ok(r.exercises.every(x=>x.restSeconds>=90));
});
test('NG17 exact equipment never treats unrecognized compound material as separate capabilities',()=>{
 const p=generateSessionProposal(input({equipment:['barra y banco']}),catalog);assert.ok(p.exercises.every(x=>catalog.get(x.exerciseId).equipment==='sin equipo'&&catalog.get(x.alternativeId).equipment==='sin equipo'));
});
test('NG17 context panel escapes material and clearly identifies estimated, not measured, duration',async()=>{
 const {renderProposalContext}=await import('../src/m26/intelligence/proposal-ui.js');const p=generateSessionProposal(input({equipment:['<script>alert(1)</script>'],durationMinutes:30}),catalog);const html=renderProposalContext(p);assert.match(html,/min estimados/);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>/);assert.match(html,/Patrones pendientes de revisar/);assert.match(html,/material auxiliar/);
});

test('NG17 all real catalog proposals become valid canonical drafts across material, goal, time and experience',async()=>{
 const {importAiProposalAsDraft,validateSessionDraft}=await import('../src/m26/workflows/session-builder.js');
 const {exerciseMeasurementProfile,exerciseAlternativeCompatibility}=await import('../src/m26/exercises/measurement-profiles.js');
 let count=0;
 for(const goal of ['fuerza','salud','cardio','hipertrofia'])for(const durationMinutes of [20,30,45,60])for(const experience of ['inicial','intermedio','avanzado'])for(const equipment of [[],['mancuernas'],['barra'],['banda'],['TRX'],['mancuernas','banco','barra','banda']]){
  const p=generateSessionProposal(input({goal,durationMinutes,experience,equipment}),catalog),d=importAiProposalAsDraft(p,catalog),check=validateSessionDraft(d,catalog);
  assert.ok(check.ok,JSON.stringify({goal,durationMinutes,experience,equipment,errors:check.errors}));assert.ok(p.estimatedMinutes<=durationMinutes);assert.equal(d.previewAccepted,false);
  for(const item of p.exercises){const ex=catalog.get(item.exerciseId),alt=catalog.get(item.alternativeId);assert.ok(exerciseAlternativeCompatibility(ex,alt),item.exerciseId);if(exerciseMeasurementProfile(ex).cardio){assert.equal(item.sets,1);assert.equal(item.reps,'');assert.equal(item.targetRir,0);assert.equal(item.previousLoad,null);}}
  count++;
 }
 assert.equal(count,288);
});

test('shared proposal workflow uses current catalog and rejects stale form, account and role before handoff',async()=>{
 const {createProposalWorkflow}=await import('../src/m26/intelligence/proposal-ui.js');
 const {escapeHtml}=await import('../src/m26/platform/html-escape.js');
 const previousFormData=globalThis.FormData;
 let current={...structuredClone(state),selectedClientId:'c'},catalogReads=0,activeCatalog=catalog;
 const events=[],statuses=[],list={innerHTML:''};
 const form={raw:{proposalClientId:'c',goal:'fuerza',durationMinutes:'30',experience:'intermedio',modality:'online',equipment:'mancuernas',coachQuestion:'<review>'},querySelector:()=>list};
 const preview={innerHTML:'',insertAdjacentHTML(_where,html){this.innerHTML+=html;}};
 const root={querySelector:selector=>selector==='[data-workflow-form="intelligence"]'?form:preview};
 const context=()=>({state:current,clientId:current.selectedClientId,role:current.identity.role});
 const workflow=createProposalWorkflow({root,store:{getState:()=>current},getCatalog:()=>{catalogReads++;return activeCatalog;},context,requireCoach:()=>{if(!['coach','admin'].includes(current.identity.role))throw Error('ROLE');},requireVisibleClient:id=>{if(!current.collections.clients.some(row=>row.id===id))throw Error('OWNER');},requireActiveTrainingService:()=>{},values:node=>node.raw,ensureValidForm:()=>{},status:(_root,_scope,message,kind)=>statuses.push({message,kind}),emit:(_root,name,detail)=>{events.push({name,detail});if(name==='m26:proposal-draft'){assert.equal(detail.isCurrent(),true);detail.completion=Promise.resolve(detail.action==='list-intelligence-drafts'?[]:true);}},escape:escapeHtml});
 globalThis.FormData=class{constructor(node){this.node=node;}entries(){return Object.entries(this.node.raw);}};
 try{
  const proposal=workflow.generateIntelligence();assert.equal(catalogReads,1);assert.equal(proposal.coachApproved,false);assert.match(preview.innerHTML,/&lt;review&gt;/);assert.match(preview.innerHTML,/transfer-intelligence/);
  await workflow.transferIntelligence('transfer-intelligence');assert.equal(events.at(-1).detail.proposal.clientId,'c');
  await workflow.transferIntelligence('list-intelligence-drafts');assert.match(list.innerHTML,/No hay borradores/);assert.equal(statuses.at(-1).kind,'success');
  form.raw.durationMinutes='45';const count=events.length;await assert.rejects(workflow.transferIntelligence('transfer-intelligence'),/M26_PROPOSAL_DRAFT_CONTEXT_CHANGED/);assert.equal(events.length,count);
  activeCatalog=createExerciseCatalog(catalog.list().map(exercise=>({...exercise,name_es:'Nombre actualizado '+exercise.id,name_admin_override:true})));
  const refreshed=workflow.generateIntelligence();assert.equal(catalogReads,2);assert.ok(refreshed.exercises.length);
  for(const item of refreshed.exercises){assert.ok(preview.innerHTML.includes('Nombre actualizado '+item.exerciseId));assert.ok(preview.innerHTML.includes('Nombre actualizado '+item.alternativeId));}
  current={...current,identity:{role:'client',id:'coach'}};await assert.rejects(workflow.transferIntelligence('recover-intelligence-draft'),/ROLE/);
  current={...current,identity:{role:'coach',id:'other'}};await assert.rejects(workflow.transferIntelligence('transfer-intelligence'),/M26_PROPOSAL_DRAFT_CONTEXT_CHANGED/);
 }finally{globalThis.FormData=previousFormData;}
});
