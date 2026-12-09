import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validateActionOutcomeDraft,validateActionOutcomeReview,validateActionDecisionDraft,actionOutcomeReviewQuality,matchesActionOutcomeReceipt,summarizeActionOutcomes,actionOutcomeEntities} from '../src/m26/intelligence/action-outcome.js';
import {buildActionOutcomeCommand} from '../src/m26/engagement/command-builders.js';
import {M26_EXTENDED_COMMAND_REGISTRY} from '../src/m26/command-catalog.js';
const clientId='client-a',id='decision-a',now=new Date('2026-12-09T01:00:00Z');
const decision={signalSource:'session',signalSummary:'Mayor esfuerzo observado',decisionSummary:'Ajustar volumen',interventionType:'load_adjustment',interventionSummary:'Reducir una serie',expectedOutcome:'Esfuerzo comparable',reviewAt:'2026-12-12'};
const outcome={outcomeStatus:'stable',outcomeSummary:'Esfuerzo estable',outcomeEvidence:'Dos sesiones con RPE 7',reviewedAt:'2026-12-08'};
const open={entityType:'action_outcome',id,clientId,revision:1,status:'abierto',visibleToClient:false,createdAt:'2026-12-03T12:00:00Z',...decision};
const closed={...open,...outcome,status:'cerrado',revision:2};
const receipt={clientId,id,baseRevision:1,expected:outcome,previous:open};
test('all four evaluable outcomes require documented context, not just a label',()=>{
 for(const outcomeStatus of ['improved','stable','worse','mixed'])for(const outcomeEvidence of ['', '  ', 'x',null])assert.deepEqual(validateActionOutcomeDraft({...outcome,outcomeStatus,outcomeEvidence}).errors,['outcomeEvidence']);
 assert.equal(validateActionOutcomeDraft(outcome).ok,true);
});
test('not assessable remains available without pretending there is evidence',()=>{
 const draft=validateActionOutcomeDraft({...outcome,outcomeStatus:'not_assessable',outcomeSummary:'No hubo sesiones comparables',outcomeEvidence:''});
 assert.equal(draft.ok,true);assert.equal(draft.value.outcomeEvidence,null);assert.equal(draft.value.visibleToClient,false);
 assert.equal(validateActionOutcomeDraft({...outcome,outcomeStatus:'not_assessable',outcomeSummary:''}).ok,false);
});
test('review dates follow Santiago day and cannot predate creation or be future; early review allowed',()=>{
 assert.equal(validateActionOutcomeReview(outcome,open,{now}).ok,true);
 for(const reviewedAt of ['2026-12-09','2026-12-02','2026-02-30',''])assert.equal(validateActionOutcomeReview({...outcome,reviewedAt},open,{now}).ok,false);
 assert.equal(validateActionOutcomeReview({...outcome,reviewedAt:'2026-12-03'},open,{now}).ok,true);
});
test('receipt confirms exact submitted creation fields rather than mere existence',()=>{
 const expected={...decision,signalSummary:'  Mayor esfuerzo observado  '};
 const request={clientId,id,baseRevision:0,expected};
 assert.equal(matchesActionOutcomeReceipt(open,request),true);
 for(const patch of [{status:'cerrado'},{revision:0},{clientId:'other'},{id:'other'},{visibleToClient:true},{decisionSummary:'Otra decisión'},{reviewAt:'2026-12-13'}])assert.equal(matchesActionOutcomeReceipt({...open,...patch},request),false);
});
test('closure receipt checks each observed result and preserves original intervention',()=>{
 assert.equal(matchesActionOutcomeReceipt(closed,receipt),true);
 for(const patch of [{outcomeStatus:'improved'},{outcomeSummary:'Otro resultado'},{outcomeEvidence:'Otro dato'},{reviewedAt:'2026-12-07'},{revision:1},{status:'abierto'},{interventionSummary:'Otra intervención'},{expectedOutcome:'Otro objetivo'},{clientId:'other'},{visibleToClient:true}])assert.equal(matchesActionOutcomeReceipt({...closed,...patch},receipt),false);
});
test('nullable evidence round trips without fabricating data for no-evaluation',()=>{
 const expected={...outcome,outcomeStatus:'not_assessable',outcomeEvidence:''};
 assert.equal(matchesActionOutcomeReceipt({...closed,...expected,outcomeEvidence:null},{...receipt,expected}),true);
});
test('unconfirmed or conflicting latest receipt cannot be used',()=>{
 for(const rows of [[open,{...closed,syncStatus:'pending'}],[open,closed,{...closed,outcomeSummary:'Conflicting'}],[open,{...closed,serverConfirmed:false}]])assert.equal(actionOutcomeEntities(rows,clientId).length,0);
});
test('historical closures with missing evidence or invalid chronology remain visible but excluded',()=>{
 const rows=[closed,{...closed,id:'missing',outcomeEvidence:''},{...closed,id:'future',reviewedAt:'2026-12-09'},{...closed,id:'old',reviewedAt:'2026-12-01'},{...closed,id:'none',outcomeStatus:'not_assessable'}];
 const s=summarizeActionOutcomes(rows,clientId,{now});assert.equal(s.closedCount,5);assert.equal(s.undocumentedClosedCount,3);assert.equal(s.assessableCount,1);assert.equal(s.improvementRate,0);
 assert.equal(actionOutcomeReviewQuality(closed,{asOf:s.asOf}).assessable,true);
 assert.equal(actionOutcomeReviewQuality(rows[4],{asOf:s.asOf}).assessable,false);
});
test('short legacy notes do not become documented outcome evidence',()=>{
 assert.equal(actionOutcomeReviewQuality({...closed,outcomeEvidence:'x'},{asOf:'2026-12-08'}).documented,false);
});
test('canonical command builder refuses missing evidence for evaluable outcomes',()=>{
 assert.throws(()=>buildActionOutcomeCommand({clientId:'57339e70-7a99-48d6-820f-7d4a51f89d9d',trackingId:'fd7f2e99-5a3f-49d7-86df-e49e9cdb8f0b',baseRevision:1,outcome:{...outcome,outcomeEvidence:''}},{registry:M26_EXTENDED_COMMAND_REGISTRY,role:'coach'}),/INVALID:outcomeEvidence/);
});
test('controller uses validated receipt and renders actual review date and context with escaping',()=>{
 const source=fs.readFileSync('src/m26/engagement/engagement-controller.js','utf8');
 assert.match(source,/validateActionOutcomeReview\(values,current\)/);assert.match(source,/matchesActionOutcomeReceipt\(persisted,\{clientId,id:trackingId,baseRevision,expected:validation.value,previous:current\}\)/);
 assert.match(source,/escapeText\(item.outcomeEvidence/);assert.match(source,/reviewed.input.max=summaryData.asOf/);assert.match(source,/updateEvidenceRequirement\(\)/);
});
