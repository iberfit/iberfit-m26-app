import {reportCivilDate,parseCivilDate} from '../domain/civil-date.js';
import {evidenceNumber,stableEvidenceJson} from '../domain/evidence-signal.js';

export const ACTION_OUTCOME_ENTITY_TYPE='action_outcome';
export const ACTION_OUTCOME_OPEN_STATUS='abierto';
export const ACTION_OUTCOME_CLOSED_STATUS='cerrado';

export const ACTION_OUTCOME_SIGNAL_SOURCES=Object.freeze([
  'checkin',
  'adherence',
  'session',
  'progress',
  'coach_observation',
  'other',
]);

export const ACTION_OUTCOME_INTERVENTION_TYPES=Object.freeze([
  'load_adjustment',
  'technique',
  'recovery',
  'adherence',
  'schedule',
  'communication',
  'plan',
  'other',
]);

export const ACTION_OUTCOME_RESULTS=Object.freeze([
  'improved',
  'stable',
  'worse',
  'mixed',
  'not_assessable',
]);

function text(value,max=2000){
  return String(value??'').replace(/[\u0000-\u001f\u007f]/gu,' ').trim().slice(0,max);
}
function bodyOf(record){
  return record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)
    ?record.body
    :{};
}
function field(record,...keys){
  const body=bodyOf(record);
  for(const key of keys){
    const value=record?.[key]??body?.[key];
    if(value!==undefined&&value!==null&&value!=='')return value;
  }
  return null;
}
function integer(value,fallback=0){
  return evidenceNumber(value,{min:0,integer:true})??fallback;
}
function isoDate(value){
  if(typeof value!=='string')return null;
  return parseCivilDate(value)?.iso??reportCivilDate(value);
}

function isoDateTime(value){
  if(!value)return null;
  const time=new Date(value).getTime();
  return Number.isFinite(time)?new Date(time).toISOString():null;
}
function safeEnum(value,allowed){
  const normalized=text(value,80).toLowerCase();
  return allowed.includes(normalized)?normalized:null;
}
function entityTypeOf(record){
  return text(field(record,'entityType','entity_type'),80).toLowerCase();
}
function clientIdOf(record){
  return text(field(record,'clientId','client_id'),200);
}
function statusOf(record){
  const status=text(field(record,'status','estado'),80).toLowerCase();
  if(['cerrado','closed','completado','completed'].includes(status))return ACTION_OUTCOME_CLOSED_STATUS;
  if(['abierto','open'].includes(status))return ACTION_OUTCOME_OPEN_STATUS;
  return null;
}
function createdTime(record){
  const value=isoDateTime(field(record,'createdAt','created_at','updatedAt','updated_at'));
  return value?new Date(value).getTime():0;
}

export function normalizeActionOutcomeEntity(record={}){
  if(entityTypeOf(record)!==ACTION_OUTCOME_ENTITY_TYPE)return null;
  const clientId=clientIdOf(record);
  const outer=record?.clientId??record?.client_id;
  const inner=record?.body?.clientId??record?.body?.client_id;
  if(!clientId||(outer!=null&&inner!=null&&String(outer)!==String(inner)))return null;
  const id=text(field(record,'entityId','entity_id','id'),200);
  if(!id)return null;

  return Object.freeze({
    entityType:ACTION_OUTCOME_ENTITY_TYPE,
    id,
    clientId,
    revision:integer(field(record,'revision')),
    status:statusOf(record),
    signalSource:safeEnum(field(record,'signalSource','signal_source'),ACTION_OUTCOME_SIGNAL_SOURCES)||'other',
    signalSummary:text(field(record,'signalSummary','signal_summary'),1200),
    decisionSummary:text(field(record,'decisionSummary','decision_summary'),1200),
    interventionType:safeEnum(field(record,'interventionType','intervention_type'),ACTION_OUTCOME_INTERVENTION_TYPES)||'other',
    interventionSummary:text(field(record,'interventionSummary','intervention_summary'),1600),
    expectedOutcome:text(field(record,'expectedOutcome','expected_outcome'),1200),
    reviewAt:isoDate(field(record,'reviewAt','review_at')),
    outcomeStatus:safeEnum(field(record,'outcomeStatus','outcome_status'),ACTION_OUTCOME_RESULTS),
    outcomeSummary:text(field(record,'outcomeSummary','outcome_summary'),1600),
    outcomeEvidence:text(field(record,'outcomeEvidence','outcome_evidence'),1600),
    reviewedAt:isoDate(field(record,'reviewedAt','reviewed_at')),
    visibleToClient:field(record,'visibleToClient','visible_to_client')===true,
    createdAt:isoDateTime(field(record,'createdAt','created_at')),
    updatedAt:isoDateTime(field(record,'updatedAt','updated_at')),
  });
}

export function validateActionDecisionDraft(input={}){
  const signalSummary=text(input.signalSummary,1200);
  const decisionSummary=text(input.decisionSummary,1200);
  const interventionSummary=text(input.interventionSummary,1600);
  const expectedOutcome=text(input.expectedOutcome,1200);
  const signalSource=safeEnum(input.signalSource,ACTION_OUTCOME_SIGNAL_SOURCES);
  const interventionType=safeEnum(input.interventionType,ACTION_OUTCOME_INTERVENTION_TYPES);
  const reviewAt=isoDate(input.reviewAt);
  const errors=[];
  if(signalSummary.length<3)errors.push('signalSummary');
  if(decisionSummary.length<3)errors.push('decisionSummary');
  if(interventionSummary.length<3)errors.push('interventionSummary');
  if(expectedOutcome.length<3)errors.push('expectedOutcome');
  if(!signalSource)errors.push('signalSource');
  if(!interventionType)errors.push('interventionType');
  if(!reviewAt)errors.push('reviewAt');
  return Object.freeze({
    ok:errors.length===0,
    errors:Object.freeze(errors),
    value:Object.freeze({
      signalSummary,
      signalSource:signalSource||'other',
      decisionSummary,
      interventionType:interventionType||'other',
      interventionSummary,
      expectedOutcome,
      reviewAt,
      visibleToClient:false,
    }),
  });
}

export function validateActionOutcomeDraft(input={}){
  const outcomeStatus=safeEnum(input.outcomeStatus,ACTION_OUTCOME_RESULTS);
  const outcomeSummary=text(input.outcomeSummary,1600);
  const outcomeEvidence=text(input.outcomeEvidence,1600);
  const reviewedAt=isoDate(input.reviewedAt);
  const errors=[];
  if(!outcomeStatus)errors.push('outcomeStatus');
  if(outcomeSummary.length<3)errors.push('outcomeSummary');
  if(outcomeStatus&&outcomeStatus!=='not_assessable'&&outcomeEvidence.length<3)errors.push('outcomeEvidence');
  if(!reviewedAt)errors.push('reviewedAt');
  return Object.freeze({
    ok:errors.length===0,
    errors:Object.freeze(errors),
    value:Object.freeze({
      outcomeStatus:outcomeStatus||null,
      outcomeSummary,
      outcomeEvidence:outcomeEvidence||null,
      reviewedAt,
      visibleToClient:false,
    }),
  });
}

// A professional observation is not a causal or independently verified measurement.
export function actionOutcomeReviewQuality(item,{asOf=reportCivilDate(new Date())}={}){
  const today=parseCivilDate(asOf)?.iso;
  const day=parseCivilDate(item?.reviewedAt)?.iso;
  const created=item?.createdAt?reportCivilDate(item.createdAt):null;
  const validDate=Boolean(today&&day&&day<=today&&(!created||day>=created));
  const validOutcome=ACTION_OUTCOME_RESULTS.includes(item?.outcomeStatus)&&text(item?.outcomeSummary).length>=3;
  const hasEvidence=text(item?.outcomeEvidence).length>=3;
  const documented=Boolean(item?.status===ACTION_OUTCOME_CLOSED_STATUS&&validDate&&validOutcome&&hasEvidence);
  return Object.freeze({validDate,hasEvidence,documented,assessable:documented&&item.outcomeStatus!=='not_assessable'});
}

// Validate against the loaded decision, not its planned review date: an early
// review is legitimate, but a review before the decision or in the future is not.
export function validateActionOutcomeReview(input,item,{now=new Date()}={}){
  const draft=validateActionOutcomeDraft(input);
  const today=reportCivilDate(now),created=item?.createdAt?reportCivilDate(item.createdAt):null;
  const date=draft.value.reviewedAt;
  const errors=[...draft.errors];
  if(!today||!date||date>today||(created&&date<created)){
    if(!errors.includes('reviewedAt'))errors.push('reviewedAt');
  }
  return Object.freeze({ok:errors.length===0,errors:Object.freeze(errors),value:draft.value});
}

// Compare only the submitted canonical contract, including the original
// decision when closing it. A higher revision alone is not a write receipt.
const DECISION_FIELDS=Object.freeze(['signalSource','signalSummary','decisionSummary','interventionType','interventionSummary','expectedOutcome','reviewAt']);
const RESULT_FIELDS=Object.freeze(['outcomeStatus','outcomeSummary','outcomeEvidence','reviewedAt']);
export function matchesActionOutcomeReceipt(item,{clientId,id,baseRevision,expected,previous=null}={}){
  if(!item||!clientId||!id||item.clientId!==clientId||item.id!==id||item.visibleToClient!==false
    ||!Number.isSafeInteger(baseRevision)||baseRevision<0||item.revision<=baseRevision||!expected)return false;
  const closing=previous!==null;
  if(item.status!==(closing?ACTION_OUTCOME_CLOSED_STATUS:ACTION_OUTCOME_OPEN_STATUS))return false;
  const validation=closing?validateActionOutcomeDraft(expected):validateActionDecisionDraft(expected);
  if(!validation.ok)return false;
  const equal=(left,right,keys)=>keys.every(key=>(left[key]??'')===(right[key]??''));
  return equal(item,validation.value,closing?RESULT_FIELDS:DECISION_FIELDS)
    &&(!closing||(previous.clientId===clientId&&previous.id===id&&previous.revision===baseRevision
      &&previous.status===ACTION_OUTCOME_OPEN_STATUS&&equal(item,previous,DECISION_FIELDS)));
}

// Recovery after reopening verifies exactly the acknowledged patch and its
// revision. A close does not carry the previous decision fields; this is not
// a substitute for the stronger live-form before/after comparison above.
export function matchesAcknowledgedActionPatch(item,command,remoteRevision){
  const closing=command?.type==='ACCION_RESULTADO_REGISTRAR';
  if(!item||command?.entityType!=='action_outcome'||(!closing&&command?.type!=='ACCION_SEGUIMIENTO_REGISTRAR')||item.clientId!==command.clientId||item.id!==command.entityId||item.visibleToClient!==false||!Number.isSafeInteger(remoteRevision)||remoteRevision<=command.baseRevision||item.revision!==remoteRevision||item.status!==(closing?ACTION_OUTCOME_CLOSED_STATUS:ACTION_OUTCOME_OPEN_STATUS))return false;
  const validation=closing?validateActionOutcomeDraft(command.payload?.patch):validateActionDecisionDraft(command.payload?.patch);
  return validation.ok&&(closing?RESULT_FIELDS:DECISION_FIELDS).every(key=>(item[key]??'')===(validation.value[key]??''));
}

// Explicit recovery only: a later canonical revision may preserve the exact
// submitted fields. This verifies current content, not historical causality.
export function matchesSupersededAcknowledgedActionPatch(item,command,remoteRevision,records){
  if(!item||!Number.isSafeInteger(item.revision)||!Number.isSafeInteger(remoteRevision)||remoteRevision<=command?.baseRevision||item.revision<=remoteRevision)return false;
  const create=command?.type==='ACCION_SEGUIMIENTO_REGISTRAR';
  if(create&&item.status!==ACTION_OUTCOME_OPEN_STATUS&&item.status!==ACTION_OUTCOME_CLOSED_STATUS)return false;
  if(!matchesAcknowledgedActionPatch(create?{...item,status:ACTION_OUTCOME_OPEN_STATUS}:item,command,item.revision))return false;
  // Normalization is useful for display, but may default absent privacy or
  // truncate historical text. Require explicit raw evidence for settlement.
  const latest=(Array.isArray(records)?records:[]).filter(record=>{
    const normalized=normalizeActionOutcomeEntity(record);
    return normalized?.id===item.id&&normalized.clientId===item.clientId&&normalized.revision===item.revision;
  });
  const patch=command.payload?.patch;
  const keys=[...(create?DECISION_FIELDS:RESULT_FIELDS),'visibleToClient'];
  return latest.length>0&&latest.every(record=>keys.every(key=>{
    const snake=key.replace(/[A-Z]/g,c=>'_'+c.toLowerCase());
    const values=[record,bodyOf(record)].flatMap(source=>[key,snake].filter(k=>Object.hasOwn(source,k)).map(k=>source[k]));
    const expected=patch?.[key];
    return values.length>0&&values.every(value=>value===expected);
  }));
}

function recentFirst(a,b){
  const at=Date.parse(a.updatedAt||a.createdAt||'')||0,bt=Date.parse(b.updatedAt||b.createdAt||'')||0;
  return bt-at||b.revision-a.revision||a.id.localeCompare(b.id);
}
function reconcileActionOutcomes(records,clientId){
  const owner=text(clientId,200),groups=new Map();
  for(const record of Array.isArray(records)?records:[]){
    const item=normalizeActionOutcomeEntity(record);
    if(!item||(owner&&item.clientId!==owner))continue;
    const key=JSON.stringify([item.clientId,item.id]);
    const sync=text(field(record,'syncStatus','sync_status'),80).toLowerCase();
    const invalid=Boolean(!item.status||(sync&&sync!=='clean')||field(record,'serverConfirmed','server_confirmed')===false);
    const signature=stableEvidenceJson([item,invalid]);
    const previous=groups.get(key);
    if(!previous||item.revision>previous.item.revision)groups.set(key,{item,invalid,signature,conflict:false});
    else if(item.revision===previous.item.revision&&signature!==previous.signature)previous.conflict=true;
  }
  const selected=[...groups.values()];
  return {
    items:selected.filter(row=>!row.invalid&&!row.conflict).map(row=>row.item).sort(recentFirst),
    conflictCount:selected.filter(row=>row.conflict).length,
    unconfirmedCount:selected.filter(row=>row.invalid&&!row.conflict).length,
  };
}
export function actionOutcomeEntities(records=[],clientId=null){
  return Object.freeze(reconcileActionOutcomes(records,clientId).items);
}
function openReviewOrder(a,b){
  if(a.reviewAt!==b.reviewAt){
    if(!a.reviewAt)return 1;
    if(!b.reviewAt)return -1;
    return a.reviewAt.localeCompare(b.reviewAt);
  }
  return recentFirst(a,b);
}

export function summarizeActionOutcomes(records=[],clientId=null,{now=new Date()}={}){
  const {items,conflictCount,unconfirmedCount}=reconcileActionOutcomes(records,clientId);
  const today=reportCivilDate(now);
  const open=items.filter(item=>item.status===ACTION_OUTCOME_OPEN_STATUS).sort(openReviewOrder);
  const closed=items.filter(item=>item.status===ACTION_OUTCOME_CLOSED_STATUS);
  const overdue=today?open.filter(item=>item.reviewAt&&item.reviewAt<today):[];
  const dueToday=today?open.filter(item=>item.reviewAt===today):[];
  // A closed decision is not by itself a measured outcome.
  const documented=closed.filter(item=>actionOutcomeReviewQuality(item,{asOf:today}).documented);
  const outcomes=Object.fromEntries(ACTION_OUTCOME_RESULTS.map(key=>[
    key,documented.filter(item=>item.outcomeStatus===key).length,
  ]));
  const assessable=documented.filter(item=>item.outcomeStatus!=='not_assessable').length;
  const completionRate=items.length?closed.length/items.length:null;
  const improvementRate=assessable?(outcomes.improved||0)/assessable:null;
  return Object.freeze({
    total:items.length,
    openCount:open.length,closedCount:closed.length,overdueCount:overdue.length,dueTodayCount:dueToday.length,
    missingReviewDateCount:open.filter(item=>!item.reviewAt).length,
    conflictCount,unconfirmedCount,asOf:today,
    undocumentedClosedCount:closed.length-documented.length,
    completionRate,improvementRate,assessableCount:assessable,
    outcomes:Object.freeze(outcomes),
    open:Object.freeze(open),closed:Object.freeze(closed),overdue:Object.freeze(overdue),
    dueToday:Object.freeze(dueToday),
    reviewQueue:Object.freeze([...open,...closed]),
    latest:items[0]||null,needsReview:overdue[0]||dueToday[0]||open[0]||null,
  });
}

export const __actionOutcomeInternals=Object.freeze({
  bodyOf,
  field,
  isoDate,
  isoDateTime,
  safeEnum,
  entityTypeOf,
  clientIdOf,
  statusOf,
  createdTime,
});
