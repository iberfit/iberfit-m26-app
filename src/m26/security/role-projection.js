import {iriAssessmentClassification,iriConfirmationDenied,hasInitialIriCompletionReceipt,initialIriCompletionReceipt,reconcileIriAssessmentsForClient,iriVisibleToClient} from '../workflows/iri-2-longitudinal.js';
import {isClientVisibleAppointment} from '../domain/appointment.js';
import {sessionVisibilityLevel} from '../rc39/session-policy.js';
import {readGoalMeasurement} from '../planning/goal-measurement.js';
import {evidenceNumber,checkinConfirmationAllowsEvidence} from '../domain/evidence-signal.js';

const ROLE_ALIASES=Object.freeze({admin:'admin',administrador:'admin',administrator:'admin',coach:'coach',entrenador:'coach',client:'client',cliente:'client'});
const ALWAYS_PRIVATE_FOR_CLIENT=new Set(['privateNotes','coachAvailability','intelligenceRuns','domainEvents','wearableSyncRuns']);
const PUBLICATION_SCOPED=new Set(['reports','trainingCycles','sessions']);
const PUBLIC_STATUSES=new Set(['publicado','publicada','published','disponible','en_curso','activo','active','habilitado','enabled','completado','completada','completed']);
const SAFE_ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
const SENSITIVE_CLIENT_KEYS=new Set(['body','raw','privatenote','privatenotes','coachnote','coachnotes','internalnote','internalnotes','internalcomment','audit','auditlog','command','commandpayload','cost','price','margin','token','accesstoken','refreshtoken','oauthtoken','secret','secrets','password','credential','credentials','apikey','authorization','prototype','constructor','proto']);
const MAX_NESTED_DEPTH=6;
const MAX_NESTED_ARRAY=1000;
const MAX_NESTED_KEYS=120;
const MAX_NESTED_STRING=5000;

function canonicalRole(value){
 const key=typeof value==='string'?value.trim().toLowerCase():'';
 return Object.hasOwn(ROLE_ALIASES,key)?ROLE_ALIASES[key]:null;
}
function roleOf(user){return user&&Object.hasOwn(user,'role')?canonicalRole(user.role):null;}
function requiredRole(user){const role=roleOf(user);if(!role)throw new Error('M26_IDENTITY_REQUIRED');return role;}
function safeId(value){const id=String(value||'').trim();return SAFE_ID.test(id)?id:null;}
function bodyOf(record){return record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)?record.body:{};}
function field(record,...keys){const body=bodyOf(record);for(const key of keys){const value=record?.[key]??body?.[key];if(value!==undefined&&value!==null&&value!=='')return value;}return null;}
const CLIENT_OWNER_KEYS=['clientId','client_id','clienteId','cliente_id'];
function agreedId(values){
 const first=values[0];
 if(!values.length||typeof first!=='string')return null;
 const id=safeId(first);
 if(!id)return null;
 // Exact raw agreement is still required; validate the identical ID once.
 for(let i=1;i<values.length;i++)if(values[i]!==first)return null;
 return id;
}
function clientIdentityId(user){return agreedId(CLIENT_OWNER_KEYS.filter(k=>Object.hasOwn(user||{},k)).map(k=>user[k]).filter(v=>v!==null&&v!==undefined&&v!==''));}
function clientIdOf(record,key){
 const owners=cycleDeclared(record,CLIENT_OWNER_KEYS);
 if(key==='clients')return safeId(record?.id)?agreedId([...cycleDeclared(record,['id']),...owners]):null;
 if(owners.length)return agreedId(owners);
 return key==='clientProfiles'&&safeId(record?.id)?agreedId(cycleDeclared(record,['id'])):null;
}
function booleanField(record,...keys){const value=field(record,...keys);if(value===null)return null;if(typeof value==='boolean')return value;const text=String(value).trim().toLowerCase();if(['true','1','sí','si','yes'].includes(text))return true;if(['false','0','no'].includes(text))return false;return null;}
const CLIENT_VISIBILITY_KEYS=['visibleToClient','visible_to_client','clientVisible','client_visible'];
const PUBLICATION_VISIBILITY_KEYS=[...CLIENT_VISIBILITY_KEYS,'publishedToClient','published_to_client'];
function isVisiblePublication(record){
 const statuses=cycleDeclared(record,['status','estado']);
 const visibility=cycleDeclared(record,PUBLICATION_VISIBILITY_KEYS);
 return statuses.length>0&&statuses.every(v=>typeof v==='string'&&PUBLIC_STATUSES.has(v.trim().toLowerCase()))
   &&visibility.every(v=>booleanField({v},'v')===true);
}
// The cycle projection must not turn a conflicting owner, status or explicit
// visibility alias into an authorized public coaching intention.
function appendDeclared(values,record,keys){
 if(!record||typeof record!=='object'||Array.isArray(record))return;
 for(const key of keys){
  if(!Object.hasOwn(record,key))continue;
  const value=record[key];
  if(value!==null&&value!==undefined&&value!=='')values.push(value);
 }
}
function cycleDeclared(record,keys){
 // Preserve wrapper-before-body order, all aliases and explicit falsy values.
 const values=[];
 const body=bodyOf(record);
 appendDeclared(values,record,keys);
 appendDeclared(values,body,keys);
 return values;
}
export function isVisibleClientCycle(record,owner){
 if(!record||typeof record!=='object'||Array.isArray(record)||typeof owner!=='string'||!owner.trim())return false;
 const owners=cycleDeclared(record,['clientId','client_id','clienteId','cliente_id']);
 const statuses=cycleDeclared(record,['status','estado']);
 const visibility=cycleDeclared(record,['visibleToClient','visible_to_client','clientVisible','client_visible','publishedToClient','published_to_client']);
 return owners.length>0&&owners.every(v=>v===owner)&&statuses.length>0&&statuses.every(v=>typeof v==='string'&&PUBLIC_STATUSES.has(v.trim().toLowerCase()))&&visibility.every(v=>booleanField({v},'v')===true);
}
function isVisibleGeneric(record){return cycleDeclared(record,CLIENT_VISIBILITY_KEYS).every(v=>booleanField({v},'v')===true);}
function normalizedKey(key){const text=String(key||'');return /^[a-zA-Z0-9]+$/.test(text)?text.toLowerCase():text.normalize('NFD').replace(/[^a-zA-Z0-9]/g,'').toLowerCase();}
function sensitiveKey(key){return SENSITIVE_CLIENT_KEYS.has(normalizedKey(key));}
function safeClientValue(input,depth=0){
  if(input===undefined)return undefined;if(input===null)return null;
  if(typeof input==='string')return input.replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,MAX_NESTED_STRING);
  if(typeof input==='number')return Number.isFinite(input)?input:undefined;if(typeof input==='boolean')return input;
  if(typeof input==='bigint')return input.toString();if(input instanceof Date)return Number.isFinite(input.getTime())?input.toISOString():undefined;
  if(typeof input!=='object'||depth>=MAX_NESTED_DEPTH)return undefined;
  if(Array.isArray(input))return input.slice(0,MAX_NESTED_ARRAY).map((item)=>safeClientValue(item,depth+1)).filter((item)=>item!==undefined);
  const output={};let count=0;for(const [key,child] of Object.entries(input)){if(count>=MAX_NESTED_KEYS)break;if(sensitiveKey(key))continue;const safe=safeClientValue(child,depth+1);if(safe!==undefined){output[key]=safe;count++;}}return output;
}
function value(record,...keys){const found=field(record,...keys);return found===null?undefined:safeClientValue(found);}
function assign(target,key,record,...keys){const found=value(record,...keys);if(found!==undefined)target[key]=found;return target;}
function base(record,key){
  const projected={};
  if(key==='clients')assign(projected,'id',record,'id');else {assign(projected,'id',record,'id');assign(projected,'clientId',record,'clientId','client_id','clienteId','cliente_id');}
  assign(projected,'status',record,'status','estado');assign(projected,'revision',record,'revision');
  return projected;
}
const SESSION_BLOCK_FIELDS=Object.freeze([
      ['id',['id']],['type',['type','tipo']],['groupId',['groupId','group_id']],['exerciseId',['exerciseId','exercise_id']],
      ['name',['name','title','exerciseName','exercise_name']],['sets',['sets','series']],['reps',['reps','repetitions','repeticiones']],
      ['restSeconds',['restSeconds','rest_seconds','descanso']],['tempo',['tempo','ritmo']],['range',['range','rango']],
      ['load',['load','carga']],['loadKg',['loadKg','load_kg']],['plannedLoad',['plannedLoad']],['targetRpe',['targetRpe','target_rpe']],['targetRir',['targetRir','target_rir']],
      ['durationSeconds',['durationSeconds','duration_seconds']],['alternativeId',['alternativeId','alternative_id']],
      ['plannedDurationMinutes',['plannedDurationMinutes']],['plannedDistanceKm',['plannedDistanceKm']],
      ['plannedDistanceM',['plannedDistanceM']],['poolLengthM',['poolLengthM']],
      ['plannedSpeedKmh',['plannedSpeedKmh']],['plannedCadenceRpm',['plannedCadenceRpm']],
      ['plannedPowerWatts',['plannedPowerWatts']],['plannedWarmupMinutes',['plannedWarmupMinutes']],
      ['plannedCooldownMinutes',['plannedCooldownMinutes']],['plannedPace',['plannedPace']],
      ['plannedPacePer100M',['plannedPacePer100M']],
      ['targetHeartRateZone',['targetHeartRateZone']],['targetHeartRateBpm',['targetHeartRateBpm']],
      ['plannedElevationM',['plannedElevationM']],['intervalRepetitions',['intervalRepetitions']],
      ['intervalWorkSeconds',['intervalWorkSeconds']],['intervalRecoverySeconds',['intervalRecoverySeconds']],
      ['intervalDistanceM',['intervalDistanceM']],['measurementProfile',['measurementProfile']],
      ['prescriptionNotes',['prescriptionNotes']],['progression',['progression']],
      ['rounds',['rounds','rondas']],
    ]);
function safeSessionBlocks(record){
  const blocks=value(record,'blocks','bloques');if(!Array.isArray(blocks))return [];
  return blocks.slice(0,120).map((block)=>{
    const item={};
    for(const [canonical,keys] of SESSION_BLOCK_FIELDS)assign(item,canonical,block,...keys);
    if(Array.isArray(block?.exerciseIds))item.exerciseIds=block.exerciseIds.slice(0,12).map(safeId).filter(Boolean);
    // Preserve only client-facing prescriptions for circuits, never arbitrary
    // Coach/private attributes nested in the original exercise payload.
    if(item.exerciseIds?.length&&block?.prescriptions&&typeof block.prescriptions==='object'&&!Array.isArray(block.prescriptions)){
      item.prescriptions={};
      for(const id of item.exerciseIds){
        const original=block.prescriptions[id];
        if(original&&typeof original==='object'&&!Array.isArray(original))
          item.prescriptions[id]=safeSessionBlocks({blocks:[original]})[0]||{};
      }
    }
    return item;
  });
}
const EXECUTION_RESULT_FIELDS=Object.freeze([
    ['blockId',['blockId','block_id']],['exerciseId',['exerciseId','exercise_id']],
    ['setIndex',['setIndex','set_index']],['setNumber',['setNumber','set_number']],
    ['reps',['reps','repeticiones']],['seconds',['seconds','durationSeconds']],
    ['load',['load','carga']],['loadKg',['loadKg','load_kg']],
    ['rpe',['rpe']],['rir',['rir']],
    ['distanceKm',['distanceKm']],['distanceM',['distanceM']],
    ['paceMinPerKm',['paceMinPerKm']],['pacePer100M',['pacePer100M']],
    ['avgSpeedKmh',['avgSpeedKmh']],['avgHeartRateBpm',['avgHeartRateBpm']],
    ['cadenceRpm',['cadenceRpm']],['powerWatts',['powerWatts']],
    ['elevationGainM',['elevationGainM']],['intervalsCompleted',['intervalsCompleted']],
    ['completed',['completed','completado']],
    ['skipped',['skipped']],['serverConfirmed',['serverConfirmed','server_confirmed']],['status',['status','estado']],
    ['recordedAt',['recordedAt','recorded_at']],
    ['completedAt',['completedAt','completed_at']],
    ['correctedAt',['correctedAt','corrected_at']],
 ]);
function safeExecutionResults(record){
  const input=value(record,'results','resultados');
  // Historic execution collections use arrays. Current session execution
  // commands persist a scoped object keyed by block/exercise/set. Project
  // both as a bounded array of measured rows; never expose arbitrary keys.
  const rows=Array.isArray(input)?input:input&&typeof input==='object'?Object.values(input):[];
  return rows.slice(0,1000).filter(row=>row&&typeof row==='object'&&!Array.isArray(row))
    .map(row=>{
      const item={};
      for(const [canonical,keys] of EXECUTION_RESULT_FIELDS)assign(item,canonical,row,...keys);
      for(const [key,allowed] of [['loadBasis',['total','per-hand','per-side','per-implement','assistance','bodyweight']],['side',['bilateral','left','right','alternating']],['loadUnit',['kg','lb']]]){
        if(allowed.includes(row[key]))item[key]=row[key];
      }
      for(const key of ['variantId','equipmentId']){
        const v=row[key];if(typeof v==='string'&&v.trim()&&v.length<=80&&!/[<>\u0000-\u001f\u007f]/u.test(v))item[key]=v;
      }
      return item;
    });
}
// Execution feedback is client-authored. Project the only sanctioned
// fields from the canonical finishExecution command; never forward arbitrary
// nested Coach annotations (even when a key is named coachPrivateNote).
function safeExecutionFeedback(record){
  const feedback=field(record,'feedback');
  if(!feedback||typeof feedback!=='object'||Array.isArray(feedback))return undefined;
  const out={};
  for(const key of ['sessionRpe','comment','pain','painNotes'])assign(out,key,feedback,key);
  return out;
}
function publicationBase(record,key){const out=base(record,key);assign(out,'visibleToClient',record,'visibleToClient','visible_to_client');assign(out,'title',record,'title','titulo','name','nombre');assign(out,'createdAt',record,'createdAt','created_at');assign(out,'updatedAt',record,'updatedAt','updated_at');return out;}
function projectPublication(key,record){
  const out=publicationBase(record,key);
  if(key==='trainingCycles'){
    assign(out,'name',record,'name','nombre','title','titulo');assign(out,'goal',record,'goal','objective','objetivo','summary','resumen');assign(out,'startDate',record,'startDate','start_date');assign(out,'endDate',record,'endDate','end_date');
    const frequencies=cycleDeclared(record,['weeklyFrequency','weekly_frequency']).map(v=>evidenceNumber(v,{min:1,max:14,integer:true}));
    if(frequencies.length&&frequencies[0]!==null&&frequencies.every(v=>v===frequencies[0]))out.weeklyFrequency=frequencies[0];
    const measured=readGoalMeasurement(record,{clientId:out.clientId});if(measured){const {evidenceRef,...shared}=measured;out.goalMeasurement=shared;}
  }else if(key==='sessions'){
    // Publication time is safe, user-visible metadata for an already
    // authorized session. Omitting it discarded the canonical ordering clock,
    // leaving the newest enabled training buried under old QA/history cards.
    assign(out,'publishedAt',record,'publishedAt','published_at');
    const cycleRefs=[record,bodyOf(record)].flatMap(r=>['cycleId','cycle_id','trainingCycleId','training_cycle_id'].map(k=>r[k])).filter(v=>v!=null&&v!=='');
    if(sessionVisibilityLevel(record)==='full'&&cycleRefs.length&&cycleRefs.every(v=>typeof v==='string'&&safeId(v)===v&&v===cycleRefs[0]))out.cycleId=cycleRefs[0];
    assign(out,'objective',record,'objective','goal','objetivo','summary','resumen');assign(out,'durationMinutes',record,'durationMinutes','duration_minutes','duracionMinutos','duration');assign(out,'startDate',record,'startDate','start_date');assign(out,'endDate',record,'endDate','end_date');assign(out,'deliveryOwnership',record,'deliveryOwnership','delivery_ownership','executionMode','execution_mode');assign(out,'deliveryModality',record,'deliveryModality','delivery_modality','modality','modalidad','execution_type','executionType');const visibility=sessionVisibilityLevel(record);out.clientVisibilityLevel=visibility;out.blocks=visibility==='full'?safeSessionBlocks(record):[];
  }else if(key==='reports'){
    assign(out,'periodStart',record,'periodStart','period_start');assign(out,'periodEnd',record,'periodEnd','period_end');assign(out,'summary',record,'summary','resumen');assign(out,'conclusions',record,'conclusions','conclusiones');assign(out,'recommendations',record,'recommendations','recomendaciones','nextSteps','next_steps');
  }
  return out;
}
const GENERIC_FIELDS=Object.freeze({
    clients:[['lifecycleStatus',['lifecycleStatus','lifecycle_status']],['trainingServiceStatus',['trainingServiceStatus','training_service_status']],['name',['name','nombre']],['modality',['modality','modalidad']],['avatarUrl',['avatarUrl','avatar_url']]],
    clientProfiles:[
      ['birthDate',['birthDate','birth_date','fechaNacimiento','fecha_nacimiento']],
      ['sexForNorms',['sexForNorms','sex_for_norms','sexoBaremos','sexo_baremos']],
      ['genderIdentity',['genderIdentity','gender_identity','identidadGenero','identidad_genero']],
      ['pronouns',['pronouns','pronombres']],
      ['email',['email','correo','contactEmail','contact_email']],
      ['phone',['phone','telefono','mobile','movil','contactPhone','contact_phone']],
      ['preferredContactChannel',['preferredContactChannel','preferred_contact_channel','canalContacto','canal_contacto']],
      ['preferredContactTime',['preferredContactTime','preferred_contact_time','horarioContacto','horario_contacto']],
      ['timezone',['timezone','timeZone','zonaHoraria','zona_horaria']],
      ['objective',['objective','objetivo','primaryObjective','primary_objective']],
      ['secondaryObjectives',['secondaryObjectives','secondary_objectives','objetivosSecundarios','objetivos_secundarios']],
      ['modality',['modality','modalidad']],
      ['trainingAddress',['trainingAddress','training_address','trainingLocation','training_location','address','direccion','direccionEntrenamiento','direccion_entrenamiento']],
      ['commune',['commune','comuna','city','ciudad']],
      ['locationType',['locationType','location_type','tipoLugar','tipo_lugar']],
      ['accessInstructions',['accessInstructions','access_instructions','instruccionesAcceso','instrucciones_acceso']],
      ['preferredSchedule',['preferredSchedule','preferred_schedule','horarioPreferido','horario_preferido']],
      ['sessionDurationMinutes',['sessionDurationMinutes','session_duration_minutes','duracionSesionMinutos','duracion_sesion_minutos']],
      ['weeklyFrequency',['weeklyFrequency','weekly_frequency','frecuenciaSemanal','frecuencia_semanal']],
      ['equipmentAvailable',['equipmentAvailable','equipment_available','equipment','materialDisponible','material_disponible']],
      ['emergencyContactName',['emergencyContactName','emergency_contact_name','contactoEmergenciaNombre','contacto_emergencia_nombre']],
      ['emergencyContactRelation',['emergencyContactRelation','emergency_contact_relation','contactoEmergenciaRelacion','contacto_emergencia_relacion']],
      ['emergencyContactPhone',['emergencyContactPhone','emergency_contact_phone','contactoEmergenciaTelefono','contacto_emergencia_telefono']],
      ['firstName',['firstName','first_name']],
      ['lastName',['lastName','last_name']],
    ],
    clientAccess:[['activatedAt',['activatedAt','activated_at']],['lastAccessAt',['lastAccessAt','last_access_at']]],
    iriAssessments:[['assessmentDate',['assessmentDate','assessment_date','evaluatedAt','evaluated_at']],['evaluatedAt',['evaluatedAt','evaluated_at']],['stepFinalHr',['stepFinalHr','step_final_hr']],['stepOneMinuteHr',['stepOneMinuteHr','step_one_minute_hr']],['pushUps',['pushUps','push_ups']],['chairStand30s',['chairStand30s','chair_stand_30s']],['bodyComposition',['bodyComposition','body_composition']],['strengthPatterns',['strengthPatterns','strength_patterns']]],
    sessionExecutions:[['sessionId',['sessionId','session_id']],['appointmentId',['appointmentId','appointment_id']],['title',['title','sessionTitle','session_title']],['startedAt',['startedAt','started_at']],['completedAt',['completedAt','completed_at','remoteConfirmedAt','remote_confirmed_at','localClosedAt','local_closed_at']],['executionStatus',['executionStatus','execution_status']],['remoteConfirmedAt',['remoteConfirmedAt','remote_confirmed_at']],['localClosedAt',['localClosedAt','local_closed_at']],['updatedAt',['updatedAt','updated_at']],['currentBlockIndex',['currentBlockIndex','current_block_index']],['currentSetIndex',['currentSetIndex','current_set_index']]],
    appointments:[['sessionId',['sessionId','session_id']],['title',['title','titulo','name','nombre']],['startAt',['startAt','start_at','scheduledAt','scheduled_at','date']],['endAt',['endAt','end_at']],['location',['location','ubicacion']],['modality',['modality','modalidad']],['visibleToClient',['visibleToClient','visible_to_client']],['confirmedByClientAt',['confirmedByClientAt','confirmed_by_client_at']],['clientResponse',['clientResponse','client_response']],['changeRequestedAt',['changeRequestedAt','change_requested_at']],['changeRequestReason',['changeRequestReason','change_request_reason']],['changeRequest',['changeRequest','change_request']]],
    checkins:[['createdAt',['createdAt','created_at','recordedAt','recorded_at']],['recordedAt',['recordedAt','recorded_at']],['notes',['notes','notas']],['wearableSummary',['wearableSummary','wearable_summary']]],
    habits:[['title',['title','titulo','name','nombre']],['description',['description','descripcion']],['frequency',['frequency','frecuencia']],['createdAt',['createdAt','created_at']]],
    habitLogs:[['habitId',['habitId','habit_id']],['completed',['completed','completado']],['recordedAt',['recordedAt','recorded_at']],['value',['value','valor']]],
    wearableConnections:[['provider',['provider','proveedor']],['lastSyncedAt',['lastSyncedAt','last_synced_at']],['scopes',['scopes','permisos']],['quality',['quality','calidad']]],
    wearableDailySummaries:[['provider',['provider','proveedor']],['date',['date','fecha']],['steps',['steps','pasos']],['activeMinutes',['activeMinutes','active_minutes']],['sleepMinutes',['sleepMinutes','sleep_minutes']],['restingHeartRate',['restingHeartRate','resting_heart_rate']],['hrvMs',['hrvMs','hrv_ms']],['vfcMethod',['vfcMethod','vfc_method','hrvMethod','hrv_method']],['activeEnergyKcal',['activeEnergyKcal','active_energy_kcal']],['workoutMinutes',['workoutMinutes','workout_minutes']],['quality',['quality','calidad']],['sourceUpdatedAt',['sourceUpdatedAt','source_updated_at']]],
    m26Entities:[['entityType',['entityType','entity_type']],['title',['title','titulo','name','nombre']],['visibleToClient',['visibleToClient','visible_to_client']],['createdAt',['createdAt','created_at']],['updatedAt',['updatedAt','updated_at']]],
});
function projectGeneric(key,record){
  const out=base(record,key);
  const list=GENERIC_FIELDS[key];if(!list)return null;
  for(const [canonical,keys] of list)assign(out,canonical,record,...keys);
  if(key==='sessionExecutions'){
    out.results=safeExecutionResults(record);
    const feedback=safeExecutionFeedback(record);
    if(feedback)out.feedback=feedback;
  }
  return out;
}
// Retain the six client-authored wellbeing measurements and the negative
// confirmation marker even when the backend uses a canonical body envelope.
// Never allow a wrapper/body or alias disagreement to become a valid score.
const CHECKIN_SCORES=Object.freeze({
  energy:['energy','energia'],sleep:['sleep','sueno','sueño'],
  stress:['stress','estres','estrés'],pain:['pain','dolor'],
  fatigue:['fatigue','fatiga'],motivation:['motivation','motivacion','motivación'],
});
function projectCheckin(record,projected){
  const parts=[record,bodyOf(record)];
  const owners=cycleDeclared(record,['clientId','client_id','clienteId','cliente_id']);
  const ids=cycleDeclared(record,['id','entityId','entity_id']);
  const revisions=cycleDeclared(record,['revision']).map(v=>evidenceNumber(v,{min:0,integer:true}));
  if(!owners.length||owners.some(v=>v!==projected.clientId)||
    ids.some(v=>typeof v!=='string'||!v.trim()||v!==ids[0])||
    revisions.some(v=>v===null||v!==revisions[0]))return null;
  if(ids.length)projected.id=ids[0];
  if(revisions.length)projected.revision=revisions[0];
  if(!parts.every(checkinConfirmationAllowsEvidence))projected.serverConfirmed=false;
  for(const [key,aliases] of Object.entries(CHECKIN_SCORES)){
    const values=cycleDeclared(record,aliases).map(v=>evidenceNumber(typeof v==='string'?v.trim().replace(',','.'):v,{min:0,max:10}));
    if(values.length&&values[0]!==null&&values.every(v=>v===values[0]))projected[key]=values[0];
  }
  return projected;
}
function projectIriAssessment(record,projected){
  const owners=cycleDeclared(record,['clientId','client_id','clienteId','cliente_id']);
  const ids=cycleDeclared(record,['id','entityId','entity_id']);
  const revisions=cycleDeclared(record,['revision']).map(v=>evidenceNumber(v,{min:0,integer:true}));
  if(!owners.length||owners.some(v=>v!==projected.clientId)||
    ids.some(v=>typeof v!=='string'||!safeId(v)||v!==ids[0])||
    revisions.some(v=>v===null||v!==revisions[0]))return null;
  if(ids.length)projected.id=ids[0];
  if(revisions.length)projected.revision=revisions[0];
  const kind=iriAssessmentClassification(record);
  if(kind!=='legacy')projected.assessmentType=({initial:'inicial',followup:'seguimiento',unknown:'unknown'})[kind];
  const receipt=initialIriCompletionReceipt(record);
  if(receipt)projected.firstSessionCompletedAt=receipt;
  if(iriConfirmationDenied(record)||(hasInitialIriCompletionReceipt(record)&&!receipt))projected.serverConfirmed=false;
  return projected;
}
function projectRecordForClient(key,record){
  const projected=PUBLICATION_SCOPED.has(key)?projectPublication(key,record):projectGeneric(key,record);
  if(key==='checkins')return projectCheckin(record,projected);
  if(key==='iriAssessments')return projectIriAssessment(record,projected);
  // RLS-owned canonical execution metadata is needed to prove that a
  // published prescription already has EXACTLY one active remote execution.
  // Keep only checked opaque references, not body/results/Coach notes.
  if(key==='m26Entities'&&record?.entityType==='session_execution'){
    const body=bodyOf(record);
    const id=String(record.entityId||'').trim();
    const client=String(record.clientId||'').trim();
    const session=String(body.sessionId||'').trim();
    const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
    const revision=Number(record.revision);
    if(uuid.test(id)&&uuid.test(client)&&uuid.test(session)&&
       String(body.id||'')===id&&String(body.clientId||'')===client&&
       Number.isSafeInteger(revision)&&revision>=0&&Number(body.revision)===revision&&
       ['activa','en_curso','active'].includes(String(record.status||'').toLowerCase())){
      projected.entityId=id;
      projected.sessionId=session;
    }
  }
  return projected;
}
// The same canonical field names recur across thousands of historical rows.
// Cache only successfully checked names for this validation pass, never the
// records, values, owner checks or decisions across users or hydrations.
function assertNoSensitiveKeys(value,path='root',depth=0,checkedKeys=new Set()){
  if(value===null||value===undefined||typeof value!=='object')return true;if(depth>MAX_NESTED_DEPTH)throw new Error(`M26_CLIENT_NESTED_DEPTH_EXCEEDED:${path}`);
  for(const [key,child] of Object.entries(value)){
    if(!checkedKeys.has(key)){
      if(sensitiveKey(key))throw new Error(`M26_CLIENT_SENSITIVE_FIELD_EXPOSED:${path}.${key}`);
      if(checkedKeys.size<512)checkedKeys.add(key);
    }
    // Scalars cannot contain a sensitive key or exceed the object-depth limit.
    if(child!==null&&typeof child==='object')assertNoSensitiveKeys(child,`${path}.${key}`,depth+1,checkedKeys);
  }
  return true;
}

function cleanScalar(value,max=300){if(value===null||value===undefined)return null;if(typeof value==='number')return Number.isFinite(value)?value:null;if(typeof value==='boolean')return value;return String(value).replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max)||null;}
function registryForClient(entries=[]){return (Array.isArray(entries)?entries:[]).filter((entry)=>{const roles=entry?.allowedRoles||entry?.allowed_roles||[];return Array.isArray(roles)&&roles.map((role)=>canonicalRole(role)).includes('client')&&entry?.enabled!==false;}).slice(0,100).map((entry)=>Object.freeze({type:cleanScalar(entry?.type||entry?.command_type,100),entityType:cleanScalar(entry?.entityType||entry?.entity_type,80),eventName:cleanScalar(entry?.eventName||entry?.event_name,80),allowedRoles:Object.freeze(['cliente']),requiresReason:entry?.requiresReason===true||entry?.requires_reason===true,requiresPreview:entry?.requiresPreview===true||entry?.requires_preview===true,enabled:true})).filter((entry)=>entry.type&&entry.entityType&&entry.eventName);}
export function projectIdentityForRole(user){const role=roleOf(user);const id=safeId(user?.id);if(!role||!id)throw new Error('M26_IDENTITY_REQUIRED');const out={id,role};if(role!=='client'){const authorizedSource=[user?.authorizedRoles,user?.authorized_roles,user?.roles].find(Array.isArray)||[];const authorizedRoles=[...new Set([...authorizedSource,user?.role].map((item)=>canonicalRole(item)).filter(Boolean))];out.authorizedRoles=authorizedRoles;out.roleChoiceConfirmed=user?.roleChoiceConfirmed===true||user?.role_choice_confirmed===true;}if(role==='client'){const clientId=clientIdentityId(user);if(!clientId)throw new Error('M26_CLIENT_IDENTITY_REQUIRED');out.clientId=clientId;}for(const key of ['name','displayName','firstName','lastName','email','status','lastAccessAt']){const source=key==='displayName'?(user?.displayName??user?.display_name):key==='firstName'?(user?.firstName??user?.first_name):key==='lastName'?(user?.lastName??user?.last_name):user?.[key];const safe=cleanScalar(source,key==='email'?254:160);if(safe)out[key]=safe;}return Object.freeze(out);}
export function projectEnvironmentForRole(environment,user){if(requiredRole(user)!=='client')return structuredClone(environment??null);if(typeof environment==='string')return cleanScalar(environment,80);const source=environment&&typeof environment==='object'&&!Array.isArray(environment)?environment:{};const out={};for(const key of ['name','mode','reason','version']){const safe=cleanScalar(source[key],100);if(safe)out[key]=safe;}for(const key of ['commandRegistry','installedCommands']){const registry=registryForClient(source[key]);if(registry.length)out[key]=Object.freeze(registry);}if(source.rc39&&typeof source.rc39==='object'&&!Array.isArray(source.rc39)){out.rc39=Object.freeze({authorizedRoles:source.rc39.authorizedRoles===true,appointmentChangeRequests:source.rc39.appointmentChangeRequests===true});}return Object.freeze(out);}
export function projectCanaryForRole(canary,user){const source=canary&&typeof canary==='object'&&!Array.isArray(canary)?canary:{};const out={active:source.active===true};for(const key of ['scope','version']){const safe=cleanScalar(source[key],100);if(safe)out[key]=safe;}if(requiredRole(user)!=='client'){for(const key of ['commandRegistry','installedCommands'])if(Array.isArray(source[key]))out[key]=structuredClone(source[key]);}return Object.freeze(out);}
export function projectMetricsForRole(metrics){const source=metrics&&typeof metrics==='object'&&!Array.isArray(metrics)?metrics:{};const out={};for(const key of ['checkin','progress','iri'])out[key]=safeClientValue(source[key]);return Object.freeze(out);}

export function projectCollectionsForRole(collections,user,collectionKeys=Object.keys(collections||{})){
  if(requiredRole(user)!=='client')return structuredClone(collections||{});
  const own=clientIdentityId(user);if(!own)throw new Error('M26_CLIENT_IDENTITY_REQUIRED');
  const projected={};
  for(const key of collectionKeys){
    const source=Array.isArray(collections?.[key])?collections[key]:[];
    const records=key==='iriAssessments'?reconcileIriAssessmentsForClient(source,own):source;
    if(ALWAYS_PRIVATE_FOR_CLIENT.has(key)){projected[key]=[];continue;}
    projected[key]=records.filter((record)=>{
      if(clientIdOf(record,key)!==own)return false;
      if(key==='m26Entities'&&['planning','session','report'].includes(String(record?.entityType||'')))return isVisiblePublication(record);
      if(key==='trainingCycles')return isVisibleClientCycle(record,own);
      if(PUBLICATION_SCOPED.has(key))return isVisiblePublication(record)&&(key!=='sessions'||sessionVisibilityLevel(record)!=='hidden');
      if(key==='appointments')return isClientVisibleAppointment(record);
      if(key==='iriAssessments')return iriVisibleToClient(record);
      return isVisibleGeneric(record);
    }).map((record)=>projectRecordForClient(key,record)).filter(Boolean);
  }
  return projected;
}
function revisionMatcher(clientId){const escaped=clientId.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');const pattern=new RegExp(`(?:^|[:|/])${escaped}(?:$|[:|/])`);return key=>{const text=String(key||'');return text===clientId||pattern.test(text);};}
function revisionKeyBelongsToClient(key,clientId){return revisionMatcher(clientId)(key);}
export function projectRemoteRevisionsForRole(revisions,user){if(requiredRole(user)!=='client')return structuredClone(revisions||{});const own=clientIdentityId(user);if(!own)return {};const belongs=revisionMatcher(own);return Object.fromEntries(Object.entries(revisions||{}).filter(([key])=>belongs(key)).map(([key,val])=>[key,safeClientValue(val)]));}
export function assertClientProjectionSafe(collections,user){
  if(requiredRole(user)!=='client')return true;
  const own=clientIdentityId(user);if(!own)throw new Error('M26_CLIENT_IDENTITY_REQUIRED');
  for(const key of ALWAYS_PRIVATE_FOR_CLIENT){if((collections?.[key]||[]).length)throw new Error(`M26_CLIENT_PRIVATE_COLLECTION_EXPOSED:${key}`);}
  const checkedKeys=new Set();
  for(const [key,records] of Object.entries(collections||{}))for(const record of records||[]){if(clientIdOf(record,key)!==own)throw new Error(`M26_CLIENT_CROSS_SCOPE_EXPOSED:${key}`);if(PUBLICATION_SCOPED.has(key)&&!isVisiblePublication(record))throw new Error(`M26_CLIENT_UNPUBLISHED_EXPOSED:${key}`);if(key==='sessions'&&sessionVisibilityLevel(record)==='hidden')throw new Error('M26_CLIENT_HIDDEN_SESSION_EXPOSED');if(key==='appointments'&&!isClientVisibleAppointment(record))throw new Error('M26_CLIENT_UNCONFIRMED_APPOINTMENT_EXPOSED');assertNoSensitiveKeys(record,key,0,checkedKeys);}
  return true;
}
export const M26_CLIENT_PRIVATE_COLLECTIONS=Object.freeze([...ALWAYS_PRIVATE_FOR_CLIENT]);
export const __roleProjectionInternals=Object.freeze({roleOf,clientIdOf,isVisiblePublication,isVisibleGeneric,projectRecordForClient,safeSessionBlocks,safeExecutionResults,assertNoSensitiveKeys,normalizedKey,sensitiveKey,safeClientValue,revisionKeyBelongsToClient,cleanScalar,registryForClient});
