import {reportCivilDate,isWithinCivilPeriod,parseDateValue} from '../domain/civil-date.js';
import {stableEvidenceJson,evidenceNumber} from '../domain/evidence-signal.js';

export const IRI2_SNAPSHOT_SCHEMA='iberfit-iri2-snapshot-v1';
export const IRI2_LONGITUDINAL_SCHEMA='iberfit-iri2-longitudinal-v1';
export const IRI_INITIAL_DIAGNOSTIC_KIND='iri-initial-diagnostic';
export const EVOLUTION_FOLLOWUP_KIND='evolution-followup';

const INITIAL_IRI_TYPES=new Set(['inicial','initial',IRI_INITIAL_DIAGNOSTIC_KIND,'iri','assessment','diagnostico','baseline']);
const FOLLOWUP_IRI_TYPES=new Set([EVOLUTION_FOLLOWUP_KIND,'followup','follow-up','seguimiento','reevaluacion','reassessment']);

// The same baseline classification is used by Client, Coach, Admin and reports.
// A contradictory explicit follow-up marker is never silently reclassified as IRI.
export function iriAssessmentClassification(record){
  if(!record||typeof record!=='object'||Array.isArray(record))return 'unknown';
  const body=record.body&&typeof record.body==='object'&&!Array.isArray(record.body)
    ?record.body:{};
  const fields=['assessmentType','assessment_type','assessmentKind','assessment_kind','kind','type','phase'];
  const markers=[];
  for(const source of [record,body]){
    for(const key of fields){
      const raw=source[key];
      if(typeof raw!=='string')continue;
      const value=raw.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
      if(value)markers.push({key,value});
    }
  }
  if(markers.some(({value})=>FOLLOWUP_IRI_TYPES.has(value)))return 'followup';
  const primary=markers.find(({key})=>key==='assessmentType'||key==='assessment_type'||key==='assessmentKind'||key==='assessment_kind')
    ||markers.find(({key})=>key==='kind')
    ||markers[0];
  return !primary?'legacy':INITIAL_IRI_TYPES.has(primary.value)?'initial':'unknown';
}
export function isInitialIriAssessment(record){
  return ['initial','legacy'].includes(iriAssessmentClassification(record));
}
const RECEIPT_KEYS=['firstSessionCompletedAt','first_session_completed_at'];
function declaredIriValues(record,keys){
  return [record,record?.body].flatMap(part=>keys.map(key=>part?.[key]))
    .filter(value=>value!==null&&value!==undefined&&value!=='');
}
// An explicitly withheld diagnosis cannot be exposed by a conflicting alias.
export function iriVisibleToClient(record){
  return declaredIriValues(record,['visibleToClient','visible_to_client','clientVisible','client_visible'])
    .every(value=>value===true||['true','1','sí','si','yes'].includes(String(value).trim().toLowerCase()));
}
const DENIED_IRI_STATUSES=new Set(['draft','borrador','pending','pendiente','cancelled','canceled','cancelado','cancelada','revoked','revocado','revocada','withdrawn','retirado','retirada','archived','archivado','archivada','anulado','anulada']);
export function iriConfirmationDenied(record){
  const normalize=value=>String(value).trim().toLowerCase();
  return declaredIriValues(record,['serverConfirmed','server_confirmed']).some(value=>value!==true&&value!=='true')||
    declaredIriValues(record,['syncStatus','sync_status']).some(value=>normalize(value)!=='clean')||
    declaredIriValues(record,['status','estado']).some(value=>DENIED_IRI_STATUSES.has(normalize(value)));
}
export function hasInitialIriCompletionReceipt(record){
  return declaredIriValues(record,RECEIPT_KEYS).length>0;
}
export function initialIriCompletionReceipt(record,{now=new Date()}={}){
  if(!isInitialIriAssessment(record)||iriConfirmationDenied(record))return null;
  const end=reportCivilDate(now),values=declaredIriValues(record,RECEIPT_KEYS);
  if(!end||!values.length||values.some(value=>typeof value!=='string'||
    !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.test(value)||
    !isWithinCivilPeriod(value,'0001-01-01',end,now)))return null;
  const instant=parseDateValue(values[0])?.getTime();
  if(values.some(value=>parseDateValue(value)?.getTime()!==instant))return null;
  return values[0];
}

const CONFIRMED_INITIAL_STATUSES=new Set(['confirmed','confirmada','confirmado','completed','completada','completado','approved','aprobada','aprobado']);
function baselineField(record,...keys){
  for(const key of keys){
    const value=record?.[key]??record?.body?.[key];
    if(value!==undefined&&value!==null&&value!=='')return value;
  }
  return null;
}
export function initialIriMeasurementDate(record){
  return baselineField(record,'assessmentDate','assessment_date','evaluatedAt','evaluated_at');
}
// Resolve the canonical record before any classification, visibility or receipt
// filter. A superseded row must not reappear just because its replacement was
// revoked, reclassified, hidden or quarantined. Equal-revision conflicts fail closed.
export function iriAssessmentRecordId(record){
  const ids=declaredIriValues(record,['id','entityId','entity_id']);
  return ids.length&&ids.every(value=>typeof value==='string'&&value.trim()===value&&value===ids[0])?ids[0]:null;
}
export function reconcileIriAssessmentsForClient(records,clientId){
  const owner=String(clientId||'').trim();
  if(!owner)return [];
  const byId=new Map(),blocked=new Set();
  for(const record of Array.isArray(records)?records:[]){
    if(!record||typeof record!=='object'||Array.isArray(record))continue;
    const owners=declaredIriValues(record,['clientId','client_id','clienteId','cliente_id']);
    if(!owners.includes(owner))continue;
    const ids=declaredIriValues(record,['id','entityId','entity_id']);
    const id=iriAssessmentRecordId(record);
    const revisions=declaredIriValues(record,['revision']).map(value=>evidenceNumber(value,{min:0,integer:true}));
    if(!id||owners.some(value=>value!==owner)||revisions.some(value=>value===null||value!==revisions[0])){
      for(const candidate of ids)if(typeof candidate==='string'&&candidate.trim())blocked.add(candidate);
      continue;
    }
    const revision=revisions[0]??0,previous=byId.get(id);
    if(!previous||revision>previous.revision)byId.set(id,{record,revision,conflict:false});
    else if(revision===previous.revision&&stableEvidenceJson(previous.record)!==stableEvidenceJson(record))previous.conflict=true;
  }
  return [...byId.entries()].filter(([id,row])=>!blocked.has(id)&&!row.conflict).map(([,row])=>row.record);
}
export function initialIriRecordsForClient(records,clientId){
  const sortDate=record=>parseDateValue(initialIriMeasurementDate(record))?.getTime()??Infinity;
  return reconcileIriAssessmentsForClient(records,clientId).filter(isInitialIriAssessment)
    .sort((a,b)=>sortDate(a)-sortDate(b)||iriAssessmentRecordId(a).localeCompare(iriAssessmentRecordId(b)));
}
export function selectInitialIriRecord(records,clientId,{assessmentId=null,confirmedOnly=false,selection='baseline',now=new Date()}={}){
  const initial=initialIriRecordsForClient(records,clientId);
  const confirmed=record=>Boolean(initialIriCompletionReceipt(record,{now}));
  const eligible=confirmedOnly?initial.filter(confirmed):initial;
  if(assessmentId)return eligible.find(record=>iriAssessmentRecordId(record)===assessmentId)||null;
  if(selection==='latest'){
    const time=record=>parseDateValue(initialIriMeasurementDate(record)||baselineField(record,'updatedAt','updated_at','createdAt','created_at'))?.getTime()??0;
    return eligible.reduce((latest,record)=>!latest||time(record)>time(latest)?record:latest,null);
  }
  return eligible.find(confirmed)||eligible[0]||null;
}
// Same owner, actual measurement date, earliest confirmed initial diagnosis.
// The date of creation or a later follow-up never replaces the baseline.
export function selectInitialIriBaseline(records,clientId,{now=new Date(),allowHistoricalUnconfirmed=false}={}){
  const end=reportCivilDate(now);
  if(!end)return null;
  let selected=null;
  for(const record of initialIriRecordsForClient(records,clientId)){
    const id=iriAssessmentRecordId(record),revision=evidenceNumber(baselineField(record,'revision'),{min:0,integer:true})??0;
    if(iriConfirmationDenied(record))continue;
    const status=String(baselineField(record,'status','estado')||'').trim().toLowerCase();
    const sync=String(baselineField(record,'syncStatus','sync_status')||'').trim().toLowerCase();
    const receipt=baselineField(record,'firstSessionCompletedAt','first_session_completed_at');
    const date=initialIriMeasurementDate(record);
    if(sync&&sync!=='clean')continue;
    if(status&&!CONFIRMED_INITIAL_STATUSES.has(status))continue;
    // Untyped historical rows may describe a recorded assessment, but never
    // establish a confirmed diagnosis. This opt-in is for descriptive counts only.
    const historical=allowHistoricalUnconfirmed&&iriAssessmentClassification(record)==='legacy'&&
      !declaredIriValues(record,['status','estado']).length&&!hasInitialIriCompletionReceipt(record);
    if(!CONFIRMED_INITIAL_STATUSES.has(status)&&!receipt&&!historical)continue;
    if(hasInitialIriCompletionReceipt(record)&&!initialIriCompletionReceipt(record,{now}))continue;
    if(!isWithinCivilPeriod(date,'0001-01-01',end,now))continue;
    const civil=reportCivilDate(date),instant=parseDateValue(date)?.getTime()??Infinity;
    const rank={record,id,revision,civil,instant};
    if(!selected||civil<selected.civil||
      (civil===selected.civil&&(instant<selected.instant||
        (instant===selected.instant&&(revision>selected.revision||
          (revision===selected.revision&&id<selected.id))))))selected=rank;
  }
  return selected?.record||null;
}

function finite(value){return evidenceNumber(value);}
function clean(value,max=500){
  return String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
}
function dateValue(value){
  const raw=clean(value,32);
  const ts=Date.parse(raw);
  return Number.isFinite(ts)?ts:null;
}
const IRI_PRIORITY_DOMAINS=Object.freeze(['general','composition','mobility','strength','cardio','recovery','adherence','other']);
const IRI_PRIORITY_STATUSES=Object.freeze(['active','maintain','completed','paused']);
function normalizedPriorityRecords(records=[],labels=[],fallbackReviewDate=''){
  const source=Array.isArray(records)?records:[];
  const fallback=Array.isArray(labels)?labels.map((item)=>clean(item,500)).filter(Boolean):[];
  const count=Math.min(6,Math.max(source.length,fallback.length));
  const normalized=[];
  for(let index=0;index<count;index++){
    const item=source[index]&&typeof source[index]==='object'&&!Array.isArray(source[index])?source[index]:{};
    const label=clean(item.label||fallback[index],500);if(!label)continue;
    const domain=clean(item.domain,40).toLowerCase(),status=clean(item.status,40).toLowerCase();
    normalized.push(Object.freeze({label,domain:IRI_PRIORITY_DOMAINS.includes(domain)?domain:'general',rationale:clean(item.rationale,800),target:clean(item.target,600),strategy:clean(item.strategy,1200),reviewDate:clean(item.reviewDate||fallbackReviewDate,32),status:IRI_PRIORITY_STATUSES.includes(status)?status:'active'}));
  }
  return Object.freeze(normalized);
}
function priorityRecordFingerprint(records=[]){return JSON.stringify((Array.isArray(records)?records:[]).map((item)=>[clean(item?.label,500),clean(item?.domain,40),clean(item?.rationale,800),clean(item?.target,600),clean(item?.strategy,1200),clean(item?.reviewDate,32),clean(item?.status,40)]));}
function sameValue(a,b){
  if(a===null||a===undefined||b===null||b===undefined)return false;
  return String(a).trim().toLowerCase()===String(b).trim().toLowerCase();
}
function sameNumber(a,b,tolerance=.001){
  const x=finite(a),y=finite(b);
  return x!==null&&y!==null&&Math.abs(x-y)<=tolerance;
}
function protocolKey(parts=[]){
  return parts.map((value)=>clean(value,120).toLowerCase()).join('|');
}
function metric(id,label,value,unit='',meta={}){
  const numeric=finite(value);
  return Object.freeze({id,label,value:numeric,unit,...meta});
}
function strengthProtocol(record={}){
  return protocolKey([
    record.variant,
    record.supportHeightCm,
    record.handleHeightCm,
    record.configuration,
    record.protocolVersion,
  ]);
}
function cardioProtocol(record={}){
  return protocolKey([
    record.protocol,
    record.stepHeightCm,
    record.cadenceBpm,
  ]);
}
function compositionProtocol(record={}){
  return protocolKey([record.method,record.device]);
}
function snapshotMetrics(draft={}){
  const body=draft.bodyComposition||{};
  const mobility=draft.mobility||{};
  const strength=draft.strength||{};
  const cardio=draft.cardio||{};
  return Object.freeze({
    weightKg:metric('weightKg','Peso',body.weightKg,'kg',{domain:'composition',comparison:'descriptive'}),
    waistCm:metric('waistCm','Cintura',body.waistCm,'cm',{domain:'composition',comparison:'descriptive'}),
    bodyFatPercent:metric('bodyFatPercent','Grasa corporal',body.bodyFatPercent,'%',{
      domain:'composition',
      comparison:'protocol',
      protocol:compositionProtocol(body),
    }),
    muscleMassKg:metric('muscleMassKg','Masa muscular',body.muscleMassKg,'kg',{
      domain:'composition',
      comparison:'protocol',
      protocol:compositionProtocol(body),
    }),
    chairStandReps:metric('chairStandReps','Silla 30 s',strength.chairStand?.repetitions,'rep',{
      domain:'strength',
      comparison:'protocol',
      valid:strength.chairStand?.valid===true,
      protocol:strengthProtocol(strength.chairStand),
    }),
    pushReps:metric('pushReps','Empuje',strength.push?.repetitions,'rep',{
      domain:'strength',
      comparison:'protocol',
      valid:strength.push?.valid===true,
      protocol:strengthProtocol(strength.push),
    }),
    trxRowReps:metric('trxRowReps','Remo TRX',strength.trxRow?.repetitions,'rep',{
      domain:'strength',
      comparison:'protocol',
      valid:strength.trxRow?.valid===true,
      protocol:strengthProtocol(strength.trxRow),
    }),
    frontPlankSeconds:metric('frontPlankSeconds','Plancha frontal',strength.core?.frontPlankSeconds,'s',{
      domain:'strength',
      comparison:'descriptive',
    }),
    ankleLeftCm:metric('ankleLeftCm','Tobillo izquierdo',mobility.ankle?.leftBest,'cm',{
      domain:'mobility',
      comparison:'descriptive',
    }),
    ankleRightCm:metric('ankleRightCm','Tobillo derecho',mobility.ankle?.rightBest,'cm',{
      domain:'mobility',
      comparison:'descriptive',
    }),
    posteriorLeftCm:metric('posteriorLeftCm','Cadena posterior izquierda',mobility.posteriorChain?.leftBest,'cm',{
      domain:'mobility',
      comparison:'descriptive',
    }),
    posteriorRightCm:metric('posteriorRightCm','Cadena posterior derecha',mobility.posteriorChain?.rightBest,'cm',{
      domain:'mobility',
      comparison:'descriptive',
    }),
    cardioDeltaOneMinute:metric('cardioDeltaOneMinute','Recuperación FC 1 min',cardio.deltaOneMinute,'lpm',{
      domain:'cardio',
      comparison:'protocol',
      valid:cardio.valid===true,
      protocol:cardioProtocol(cardio),
    }),
    restingHr:metric('restingHr','FC reposo',cardio.restingHr,'lpm',{
      domain:'cardio',
      comparison:'descriptive',
    }),
  });
}

export function iri2SnapshotFromDraft(draft={}){
  const diagnosis=draft.diagnosis||{};
  return Object.freeze({
    schema:IRI2_SNAPSHOT_SCHEMA,
    assessmentId:clean(draft.assessmentId||draft.id,120),
    clientId:clean(draft.clientId,120),
    assessmentDate:clean(draft.assessmentDate,32),
    timestamp:dateValue(draft.assessmentDate),
    metrics:snapshotMetrics(draft),
    decision:Object.freeze({
      strengths:Object.freeze(Array.isArray(diagnosis.strengths)?diagnosis.strengths.map((x)=>clean(x,500)).filter(Boolean):[]),
      priorities:Object.freeze(Array.isArray(diagnosis.priorities)?diagnosis.priorities.map((x)=>clean(x,500)).filter(Boolean):[]),
      priorityRecords:normalizedPriorityRecords(diagnosis.priorityRecords,diagnosis.priorities,diagnosis.reevaluationDate),
      coachInterpretation:clean(diagnosis.coachInterpretation,2000),
      trainingImplications:clean(diagnosis.trainingImplications,2000),
      initialPlan:clean(diagnosis.initialPlan,2000),
      recommendedFrequency:clean(diagnosis.recommendedFrequency,240),
      reevaluationDate:clean(diagnosis.reevaluationDate,32),
      reviewAccepted:diagnosis.reviewAccepted===true,
    }),
  });
}

function comparable(previous,current){
  if(finite(previous?.value)===null||finite(current?.value)===null)return false;
  if(previous.comparison==='protocol'||current.comparison==='protocol'){
    if(previous.valid===false||current.valid===false)return false;
    const p=clean(previous.protocol,500),c=clean(current.protocol,500);
    if(!p||!c||p!==c)return false;
  }
  return true;
}
function compareMetric(previous,current){
  if(!comparable(previous,current))return Object.freeze({
    id:current?.id||previous?.id||'metric',
    label:current?.label||previous?.label||'Métrica',
    comparable:false,
    reason:'protocol_or_value_not_comparable',
  });
  const previousValue=finite(previous.value),currentValue=finite(current.value);
  const delta=Number((currentValue-previousValue).toFixed(3));
  const ratio=previousValue===0?null:(delta/Math.abs(previousValue))*100;
  const relative=Number.isFinite(ratio)?Number(ratio.toFixed(1)):null;
  const trend=Math.abs(delta)<0.0005?'stable':delta>0?'up':'down';
  return Object.freeze({
    id:current.id,
    label:current.label,
    unit:current.unit,
    domain:current.domain,
    comparable:true,
    previous:previousValue,
    current:currentValue,
    delta,
    relative,
    trend,
    comparison:current.comparison,
  });
}
function sortSnapshots(items=[]){
  return [...items]
    .filter(Boolean)
    .sort((a,b)=>(a.timestamp??Number.MAX_SAFE_INTEGER)-(b.timestamp??Number.MAX_SAFE_INTEGER));
}
function sameClient(current,candidate){
  if(!current?.clientId||!candidate?.clientId)return true;
  return current.clientId===candidate.clientId;
}
function normalizedDecisionList(value=[]){
  return (Array.isArray(value)?value:[])
    .map((item)=>clean(item,500))
    .filter(Boolean);
}
function decisionHasContent(decision={}){
  return Boolean(
    normalizedDecisionList(decision.priorities).length||
    normalizedPriorityRecords(decision.priorityRecords,decision.priorities,decision.reevaluationDate).length||
    normalizedDecisionList(decision.strengths).length||
    clean(decision.coachInterpretation,2000)||
    clean(decision.trainingImplications,2000)||
    clean(decision.initialPlan,2000)||
    clean(decision.recommendedFrequency,240)||
    clean(decision.reevaluationDate,32)
  );
}
function normalizedKey(value){
  return clean(value,2000).toLocaleLowerCase('es');
}
function decisionListDelta(previous=[],current=[]){
  const before=normalizedDecisionList(previous);
  const after=normalizedDecisionList(current);
  const beforeKeys=new Set(before.map(normalizedKey));
  const afterKeys=new Set(after.map(normalizedKey));
  return Object.freeze({
    changed:before.length!==after.length||before.some((item)=>!afterKeys.has(normalizedKey(item))),
    added:Object.freeze(after.filter((item)=>!beforeKeys.has(normalizedKey(item)))),
    removed:Object.freeze(before.filter((item)=>!afterKeys.has(normalizedKey(item)))),
  });
}
function decisionEntry(snapshot,previous=null){
  const decision=snapshot?.decision||{};
  const previousDecision=previous?.decision||{};
  const priorities=decisionListDelta(previousDecision.priorities,decision.priorities);
  const priorityDetailsChanged=Boolean(previous)&&priorityRecordFingerprint(previousDecision.priorityRecords)!==priorityRecordFingerprint(decision.priorityRecords);
  const planChanged=Boolean(previous)&&normalizedKey(previousDecision.initialPlan)!==normalizedKey(decision.initialPlan);
  const implicationsChanged=Boolean(previous)&&normalizedKey(previousDecision.trainingImplications)!==normalizedKey(decision.trainingImplications);
  const frequencyChanged=Boolean(previous)&&normalizedKey(previousDecision.recommendedFrequency)!==normalizedKey(decision.recommendedFrequency);
  const reevaluationChanged=Boolean(previous)&&normalizedKey(previousDecision.reevaluationDate)!==normalizedKey(decision.reevaluationDate);
  const changed=Boolean(previous)&&(priorities.changed||priorityDetailsChanged||planChanged||implicationsChanged||frequencyChanged||reevaluationChanged);
  const label=!previous
    ?'Decisión inicial'
    :priorities.changed
      ?'Prioridades actualizadas'
      :changed
        ?'Plan revisado'
        :'Decisión mantenida';
  return Object.freeze({
    assessmentId:snapshot.assessmentId||null,
    assessmentDate:snapshot.assessmentDate||null,
    label,
    strengths:Object.freeze(normalizedDecisionList(decision.strengths)),
    priorities:Object.freeze(normalizedDecisionList(decision.priorities)),
    priorityRecords:normalizedPriorityRecords(decision.priorityRecords,decision.priorities,decision.reevaluationDate),
    coachInterpretation:clean(decision.coachInterpretation,2000),
    trainingImplications:clean(decision.trainingImplications,2000),
    initialPlan:clean(decision.initialPlan,2000),
    recommendedFrequency:clean(decision.recommendedFrequency,240),
    reevaluationDate:clean(decision.reevaluationDate,32),
    changes:Object.freeze({
      changed,
      prioritiesChanged:priorities.changed,
      priorityDetailsChanged,
      prioritiesAdded:priorities.added,
      prioritiesRemoved:priorities.removed,
      planChanged,
      implicationsChanged,
      frequencyChanged,
      reevaluationChanged,
    }),
  });
}

export function buildIri2DecisionLog({assessments=[]}={}){
  const snapshots=sortSnapshots(
    (Array.isArray(assessments)?assessments:[])
      .map((item)=>item?.schema===IRI2_SNAPSHOT_SCHEMA?item:iri2SnapshotFromDraft(item))
  );
  const scope=snapshots.find((item)=>item?.clientId)?.clientId||'';
  const confirmed=snapshots.filter((item)=>
    (!scope||!item.clientId||item.clientId===scope)&&
    item.decision?.reviewAccepted===true&&
    decisionHasContent(item.decision)
  );
  const entries=confirmed.map((snapshot,index)=>decisionEntry(snapshot,confirmed[index-1]||null));
  return Object.freeze({
    clientId:scope||null,
    count:entries.length,
    latest:entries.at(-1)||null,
    entries:Object.freeze(entries),
  });
}

function parseWeeklyFrequency(value){
  const raw=clean(value,240);
  const match=raw.match(/(?:^|\D)(\d{1,2})(?:\D|$)/u);
  const number=Number(match?.[1]);
  return Number.isInteger(number)&&number>=1&&number<=14?number:null;
}
function planningDuration(value){
  const number=Number(value);
  return Number.isFinite(number)&&number>=20&&number<=240?Math.round(number):null;
}
function planningModality(value){
  const raw=clean(value,80).toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/gu,'');
  if(raw==='presencial')return 'presencial';
  if(raw==='hibrido'||raw==='hybrid')return 'hibrido';
  if(raw==='online'||raw==='en linea'||raw==='remoto')return 'online';
  return null;
}

export function buildIriPlanningSeed({decisionLog,profile={}}={}){
  const latest=decisionLog?.latest||null;
  if(!latest)return null;
  const priorities=normalizedDecisionList(latest.priorities);
  const suggestedGoal=clean(latest.initialPlan,500)||clean(priorities.join(' · '),500);
  return Object.freeze({
    sourceAssessmentId:clean(latest.assessmentId,120)||null,
    sourceAssessmentDate:clean(latest.assessmentDate,32)||null,
    priorities:Object.freeze(priorities),
    trainingImplications:clean(latest.trainingImplications,1200),
    suggestedGoal,
    suggestedWeeklyFrequency:parseWeeklyFrequency(latest.recommendedFrequency)??parseWeeklyFrequency(profile.weeklyFrequency),
    suggestedSessionDurationMinutes:planningDuration(profile.sessionDurationMinutes),
    suggestedModality:planningModality(profile.modality),
    reevaluationDate:clean(latest.reevaluationDate,32)||null,
    requiresCoachReview:true,
  });
}

export const buildIri2PlanningSeed=buildIriPlanningSeed;

export function buildIri2LongitudinalProfile({current,history=[]}={}){
  if(!current)throw new Error('M26_IRI2_CURRENT_REQUIRED');
  const currentSnapshot=current.schema===IRI2_SNAPSHOT_SCHEMA?current:iri2SnapshotFromDraft(current);
  const prior=sortSnapshots(
    (Array.isArray(history)?history:[])
      .map((item)=>item?.schema===IRI2_SNAPSHOT_SCHEMA?item:iri2SnapshotFromDraft(item))
      .filter((item)=>item.assessmentId!==currentSnapshot.assessmentId&&sameClient(currentSnapshot,item)),
  ).filter((item)=>item.timestamp===null||currentSnapshot.timestamp===null||item.timestamp<=currentSnapshot.timestamp);
  const previous=prior.at(-1)||null;
  const baseline=prior[0]||null;
  const comparisons=[];
  if(previous){
    for(const [id,currentMetric] of Object.entries(currentSnapshot.metrics)){
      const previousMetric=previous.metrics?.[id];
      if(!previousMetric)continue;
      comparisons.push(compareMetric(previousMetric,currentMetric));
    }
  }
  const comparableMetrics=comparisons.filter((item)=>item.comparable);
  const headline=comparableMetrics
    .filter((item)=>Math.abs(item.delta)>0.0005)
    .sort((a,b)=>Math.abs(b.relative??b.delta)-Math.abs(a.relative??a.delta))
    .slice(0,4);
  const domainCoverage={};
  for(const item of comparableMetrics){
    const domain=item.domain||'other';
    domainCoverage[domain]=(domainCoverage[domain]||0)+1;
  }
  return Object.freeze({
    schema:IRI2_LONGITUDINAL_SCHEMA,
    semantics:Object.freeze({
      initialDiagnostic:IRI_INITIAL_DIAGNOSTIC_KIND,
      followup:EVOLUTION_FOLLOWUP_KIND,
      phase:previous?EVOLUTION_FOLLOWUP_KIND:IRI_INITIAL_DIAGNOSTIC_KIND,
    }),
    current:currentSnapshot,
    previous,
    baseline,
    assessments:Object.freeze([...prior,currentSnapshot]),
    comparison:Object.freeze({
      available:Boolean(previous),
      previousAssessmentId:previous?.assessmentId||null,
      previousAssessmentDate:previous?.assessmentDate||null,
      comparableCount:comparableMetrics.length,
      totalCompared:comparisons.length,
      metrics:Object.freeze(comparisons),
      headline:Object.freeze(headline),
      domainCoverage:Object.freeze(domainCoverage),
    }),
  });
}

export function iri2ComparisonSummary(profile={}){
  const comparison=profile?.comparison;
  if(!comparison?.available)return Object.freeze({
    available:false,
    phase:IRI_INITIAL_DIAGNOSTIC_KIND,
    label:'Diagnóstico IRI inicial',
    detail:'Establece el punto de partida para el seguimiento posterior.',
  });
  if(!comparison.comparableCount)return Object.freeze({
    available:true,
    phase:EVOLUTION_FOLLOWUP_KIND,
    label:'Seguimiento registrado',
    detail:'Hay una reevaluación, pero no existen protocolos suficientemente comparables para cuantificar cambios de forma fiable.',
  });
  return Object.freeze({
    available:true,
    phase:EVOLUTION_FOLLOWUP_KIND,
    label:`${comparison.comparableCount} indicadores comparables`,
    detail:`Seguimiento comparado con ${comparison.previousAssessmentDate||'la evaluación anterior'}, sin puntuación global.`,
  });
}

export const buildEvolutionProfile=buildIri2LongitudinalProfile;
export const evolutionComparisonSummary=iri2ComparisonSummary;

export const __iri2LongitudinalInternals=Object.freeze({
  finite,clean,dateValue,IRI_PRIORITY_DOMAINS,IRI_PRIORITY_STATUSES,normalizedPriorityRecords,priorityRecordFingerprint,sameValue,sameNumber,protocolKey,metric,strengthProtocol,cardioProtocol,compositionProtocol,snapshotMetrics,comparable,compareMetric,sortSnapshots,sameClient,normalizedDecisionList,decisionHasContent,normalizedKey,decisionListDelta,decisionEntry,parseWeeklyFrequency,planningDuration,planningModality,
});
