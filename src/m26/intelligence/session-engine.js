const DEFAULT_PATTERNS=['sentadilla','bisagra','empuje','tracción','core','locomoción'];
function n(v=''){return String(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();}
function hasAny(value,needles){const x=n(value);return needles.some(y=>x.includes(n(y)));}
function rank(v){return ({inicial:1,intermedio:2,media:2,avanzado:3,avanzada:3})[n(v)]||2;}
function optionalAge(v){if(v===null||v===undefined||v==='')return null;const value=Number(v);return Number.isFinite(value)?value:null;}
function assertInput(input,catalog){const required=['clientId','goal','durationMinutes','experience','modality'];const missing=required.filter(k=>input[k]===undefined||input[k]===null||input[k]==='');if(missing.length)throw new Error(`M26_SESSION_INPUT_REQUIRED:${missing.join(',')}`);if(!catalog?.count||catalog.count<367)throw new Error('M26_SESSION_CATALOG_REQUIRED');if(!['number','string'].includes(typeof input.durationMinutes)||!Number.isInteger(Number(input.durationMinutes))||Number(input.durationMinutes)<20||Number(input.durationMinutes)>120)throw new Error('M26_SESSION_DURATION_INVALID');if(input.adaptiveContext?.clientId!=null&&String(input.adaptiveContext.clientId)!==String(input.clientId))throw new Error('M26_ADAPTIVE_INPUT_CLIENT_MISMATCH');}
function restrictionTokens(input){return [...(input.restrictions||[]),...(input.painAreas||[]),...(input.contraindications||[])].map(n).filter(Boolean);}
function safe(ex,input){const text=n([ex.name_es,ex.pattern,ex.intent,...(ex.precautions||[]),...(ex.tags||[])].join(' '));return !restrictionTokens(input).some(r=>text.includes(r));}
// Material is a catalog capability, not a substring. A barbell is not a pull-up bar.
const EQUIPMENT_ALIASES=new Map(Object.entries({mancuernas:'mancuerna',bandas:'banda','bandas elasticas':'banda','banda elastica':'banda',bancos:'banco',barras:'barra',discos:'disco',poleas:'polea',maquinas:'maquina',cajones:'cajon',kettlebell:'pesa rusa',kettlebells:'pesa rusa','pesas rusas':'pesa rusa',landmine:'barra anclada','trap bar':'barra hexagonal',fitball:'balon de estabilidad','foam roller':'rodillo de espuma','air bike':'bicicleta de aire','ski erg':'ergometro de esqui',grip:'ejercitador de agarre','sin material':'sin equipo','peso corporal':'sin equipo'}));
function equipmentKey(value){const key=n(value);return EQUIPMENT_ALIASES.get(key)||key;}
function equipmentAllowed(ex,equipment=[]){const key=equipmentKey(ex.equipment);return Boolean(key&&(key==='sin equipo'||equipment.some(x=>equipmentKey(x)===key)));}
function patternMatches(actual,requested){const a=n(actual),r=n(requested);return a===r||(['empuje','traccion'].includes(r)&&a.startsWith(r+' '))||(r==='core'&&['anti-extension','anti-rotacion','anti-inclinacion','rotacion','flexion de tronco'].includes(a));}
function spaceAllows(pattern,space){return space!=='limited'||!['locomocion','salto'].includes(n(pattern));}
function proposalError(code,userMessage){const error=new Error(code);error.userMessage=userMessage;return error;}
function timeCost(item,sets=item.sets){
  if(item.measurementProfile==='intervals')return item.intervalRepetitions*item.intervalWorkSeconds+(item.intervalRepetitions-1)*item.intervalRecoverySeconds+30;
  if(item.measurementProfile==='endurance')return item.plannedDurationMinutes*60+30;
  return sets*60+(sets-1)*item.restSeconds+30;
}
function minimumSets(item){return ['endurance','intervals'].includes(item.measurementProfile)?1:2;}
function alternativeCompatible(source,target){return source.id!==target.id&&n(source.pattern)===n(target.pattern)&&exerciseAlternativeCompatibility(source,target);}

function historyContinuity(ex,input){const index=(input.recentExerciseIds||[]).indexOf(ex.id);if(index<0)return 0;return Math.max(2,8-index);}
function adaptive(input){const d=input.adaptiveContext?.decision||{};return {level:d.level||'normal',reason:d.reason||'not_provided',progressionAllowed:d.progressionAllowed===true&&d.reviewRequired!==true,reviewRequired:d.reviewRequired===true,generatedAt:input.adaptiveContext?.generatedAt,setAdjustment:Number(d.setAdjustment||0),rpeAdjustment:Number(d.rpeAdjustment||0),restAdjustment:Number(d.restAdjustment||0),durationFactor:Number(d.durationFactor||1),patternLimit:Math.max(3,Math.min(6,Number(d.patternLimit||6))),structure:d.structure||null};}
function assertAdaptive(input){const a=adaptive(input);if(a.level==='hold'&&input.coachOverride!==true)throw proposalError('M26_SESSION_SAFETY_REVIEW_REQUIRED','El contexto actual requiere una revisión profesional antes de proponer otra sesión. Revisa las señales del expediente.');if(![a.setAdjustment,a.rpeAdjustment,a.restAdjustment,a.durationFactor,a.patternLimit].every(Number.isFinite)||a.durationFactor<=0||!Number.isInteger(a.setAdjustment)||Math.abs(a.setAdjustment)>3||!Number.isInteger(a.patternLimit))throw proposalError('M26_SESSION_ADAPTIVE_INVALID','No se pudo verificar el contexto de adaptación. Actualiza el expediente y vuelve a intentarlo.');return a;}
function score(ex,input,pattern){let s=0;if(patternMatches(ex.pattern,pattern))s+=45;if(hasAny(ex.intent,[input.goal]))s+=24;if(equipmentAllowed(ex,input.equipment))s+=14;s-=Math.abs(rank(ex.difficulty)-rank(input.experience))*9;s+=historyContinuity(ex,input);if(ex.review_status==='validado_nucleo')s+=5;if(ex.media_status==='validado')s+=4;if((input.preferredExerciseIds||[]).includes(ex.id))s+=10;return s;}
function historyFor(input,exerciseId){return Array.isArray(input.performanceHistory?.[exerciseId])?input.performanceHistory[exerciseId]:[];}
import {evidenceNumber} from '../domain/evidence-signal.js';
import {exerciseMeasurementProfile,exerciseAlternativeCompatibility,hasCardioPrescription,metricValueValid,EXERCISE_METRIC_KEYS} from '../exercises/measurement-profiles.js';
function progressionEvidence(history=[],previous,generatedAt){
  const recent=history.slice(0,2);
  if(recent.length<2)return {ready:false,reason:'menos de dos exposiciones recientes comparables'};
  const contexts=recent.map(x=>x?.comparisonContext);
  const fields=['variantId','equipmentId','side','loadBasis','loadUnit'];
  const a=contexts[0],b=contexts[1];
  if(!a||!b||!fields.every(key=>typeof a[key]==='string'&&a[key].length>0&&a[key]===b[key])||a.side!=='bilateral'||a.loadBasis!=='total'||a.loadUnit!=='kg')return {ready:false,reason:'no consta la misma variante, material y base de carga'};
  const [newer,older]=recent.map(x=>Date.parse(x?.completedAt)),now=Date.parse(generatedAt);
  if(!Number.isFinite(now)||!Number.isFinite(newer)||!Number.isFinite(older)||newer>now||now-older>28*86400000||newer<=older||!Number.isInteger(recent[0].setCount)||recent[0].setCount<=0||recent[0].setCount!==recent[1].setCount||!Number.isInteger(recent[0].totalReps)||recent[0].totalReps<=0||recent[0].totalReps!==recent[1].totalReps)return {ready:false,reason:'faltan exposiciones distintas con igual trabajo medido'};
  const rpes=recent.map(x=>evidenceNumber(x?.averageRpe,{min:1,max:10}));
  const rirs=recent.map(x=>evidenceNumber(x?.averageRir,{min:0,max:20}));
  const loads=recent.map(x=>evidenceNumber(x?.loadKg,{min:0,max:10000}));
  if(loads.some(x=>x===null||Math.abs(x-previous)>0.01)||previous<=0)return {ready:false,reason:'faltan cargas recientes comparables'};
  if(rpes.some(x=>x===null))return {ready:false,reason:'faltan RPE comparables del ejercicio'};
  if(rpes.some((value)=>value>7.5))return {ready:false,reason:'el esfuerzo reciente no deja margen suficiente'};
  if(rirs.some(x=>x===null))return {ready:false,reason:'faltan RIR comparables del ejercicio'};
  if(rirs.some((value)=>value<2))return {ready:false,reason:'el RIR reciente aconseja mantener'};
  return {ready:true,reason:'dos exposiciones recientes con margen de esfuerzo'};
}
function loadInstruction(previous,a,history){
  if(previous===null||previous===undefined)return 'Seleccionar carga que permita completar el rango con técnica estable; el entrenador decide la carga final';
  if(!a.progressionAllowed)return `Referencia histórica: ${previous} kg; confirmar variante, material y base antes de ajustar para mantener el RPE objetivo; el contexto actual no autoriza proponer progresión; el entrenador decide`;
  const evidence=progressionEvidence(history,previous,a.generatedAt);
  if(!evidence.ready)return `Mantener como referencia ${previous} kg registrados; confirmar variante, material y base; no se propone progresión automática porque ${evidence.reason}; el entrenador decide`;
  const low=Math.round(previous*1.025*10)/10,high=Math.round(previous*1.05*10)/10;
  return `Valorar ${low}–${high} kg solo tras confirmar misma variante, material y base, y si técnica y RPE se mantienen; ${evidence.reason}; el entrenador decide`;
}
function prescription(ex,input,index,a){
  const exp=n(input.experience),goal=n(input.goal),conditioning=hasAny(goal,['cardio','resistencia','acondicionamiento']),strength=hasAny(goal,['fuerza','hipertrofia','rendimiento']);
  const profile=exerciseMeasurementProfile(ex),history=historyFor(input,ex.id);
  const common={exerciseId:ex.id,name:ex.name_es,pattern:ex.pattern,measurementProfile:profile.kind,historyCount:history.length,historyEvidence:history.slice(0,2),alternativeId:null,cues:ex.cues?.slice(0,3)||[],source:'catalog',coachEditable:true,adaptation:a.level};
  if(profile.cardio){
    const effort=Math.max(3,Math.min(6,5+a.rpeAdjustment));
    const metrics=profile.kind==='intervals'?{intervalRepetitions:a.level==='normal'?3:2,intervalWorkSeconds:40,intervalRecoverySeconds:30+Math.max(0,a.restAdjustment)}:{plannedDurationMinutes:a.level==='normal'?4:3};
    return {...common,...metrics,sets:1,reps:'',restSeconds:0,tempo:'libre',targetRpe:effort,targetRir:0,previousLoad:null,loadInstruction:'Revisar el ritmo, la duración y el esfuerzo según el objetivo y la respuesta individual; el entrenador decide'};
  }
  const baseSets=conditioning?3:(exp==='inicial'?2:3),sets=Math.max(2,baseSets+a.setAdjustment);
  const reps=profile.kind==='isometric'||profile.kind==='carry'?'20–30 s':profile.kind==='power'?'4–6':conditioning?'30–45 s':strength?(exp==='avanzado'?'6–10':'8–12'):'10–15';
  const rest=Math.max(30,(profile.kind==='power'?90:conditioning?30:(strength?75:45))+a.restAdjustment);
  const previous=profile.kind==='strength'?evidenceNumber(input.previousLoads?.[ex.id],{min:0,max:10000}):null;
  const baseRpe=exp==='inicial'?6:7;
  return {...common,sets,reps,restSeconds:rest,tempo:strength&&profile.kind==='strength'?'3-1-1':'controlado',targetRpe:Math.max(4,Math.min(8,baseRpe+a.rpeAdjustment)),targetRir:Math.max(2,exp==='inicial'?4:3-a.rpeAdjustment),loadInstruction:loadInstruction(previous,a,history),previousLoad:previous};
}
function structureFor(input,count,a){if(a.structure)return {type:a.structure,groups:count};const goal=n(input.goal);if(hasAny(goal,['acondicionamiento','cardio']))return {type:'circuito',rounds:3};if(count>=6&&Number(input.durationMinutes)<=45)return {type:'biseries',groups:Math.ceil(count/2)};return {type:'series',groups:count};}
import {createM26Id} from '../platform/id.js';
export function generateSessionProposal(input,catalog){
  assertInput(input,catalog);const a=assertAdaptive(input);
  const requested=input.patterns?.length?input.patterns:DEFAULT_PATTERNS;
  const patterns=[...new Set(requested.map(x=>String(x).trim()).filter(Boolean))];
  const space=input.space==='limited'?'limited':'unspecified';
  const candidates=catalog.list().filter(ex=>safe(ex,input)&&equipmentAllowed(ex,input.equipment||[])&&spaceAllows(ex.pattern,space));
  const omittedPatterns=[],selected=[],used=new Set();
  for(const pattern of patterns){
    if(selected.length>=a.patternLimit){omittedPatterns.push({pattern,reason:'recovery'});continue;}
    if(!spaceAllows(pattern,space)){omittedPatterns.push({pattern,reason:'space'});continue;}
    const options=candidates.filter(x=>!used.has(x.id)&&patternMatches(x.pattern,pattern)).map(ex=>({ex,s:score(ex,input,pattern)})).sort((x,y)=>y.s-x.s||x.ex.name_es.localeCompare(y.ex.name_es,'es'));
    // Keep a concrete alternative with the same actual movement pattern.
    const pick=options.find(({ex})=>options.some(({ex:alt})=>alternativeCompatible(ex,alt)));
    if(!pick){omittedPatterns.push({pattern,reason:'unavailable'});continue;}
    used.add(pick.ex.id);selected.push({...prescription(pick.ex,input,selected.length,a),requestedPattern:pattern});
  }
  const requestedMinutes=Number(input.durationMinutes);
  // A short, ordinary session can have a shorter preparation and close.
  // Recovery-sensitive sessions retain the full allowance. The Coach reviews fit.
  const shortNormal=a.level==='normal'&&requestedMinutes<=30;
  const warmupMinutes=shortNormal?5:a.level==='normal'?8:10,cooldownMinutes=shortNormal?3:5;
  const budgetMinutes=Math.min(requestedMinutes,Math.max(20,Math.round(requestedMinutes*a.durationFactor)));
  let seconds=(warmupMinutes+cooldownMinutes)*60;
  const exercises=[];
  for(const item of selected){
    const alt=candidates.filter(x=>!used.has(x.id)&&alternativeCompatible(catalog.get(item.exerciseId),x)).sort((x,y)=>score(y,input,item.requestedPattern)-score(x,input,item.requestedPattern))[0];
    if(!alt){omittedPatterns.push({pattern:item.requestedPattern,reason:'unavailable'});continue;}
    const minimum=minimumSets(item);
    if(seconds+timeCost(item,minimum)>budgetMinutes*60){omittedPatterns.push({pattern:item.requestedPattern,reason:'time'});continue;}
    seconds+=timeCost(item,minimum);exercises.push({...item,sets:minimum,alternativeId:alt.id});
  }
  if(!exercises.length)throw proposalError('M26_SESSION_NOT_ENOUGH_SAFE_EXERCISES','No hay ejercicios y alternativas compatibles con el material, las restricciones y el tiempo indicado. Revisa el contexto antes de generar otra propuesta.');
  // Prioritize coverage before additional volume. Never shorten recovery to fit.
  for(const item of exercises){const preferred=selected.find(x=>x.exerciseId===item.exerciseId).sets;while(item.sets<preferred&&seconds+60+item.restSeconds<=budgetMinutes*60){item.sets++;seconds+=60+item.restSeconds;}}
  const structure=structureFor(input,exercises.length,a);
  if((structure.type==='circuito'&&(exercises.length<2||exercises.length>12||exercises.some(x=>x.sets!==structure.rounds)))||(structure.type==='biseries'&&(exercises.length%2!==0||exercises.some((x,i)=>x.sets!==exercises[i^1]?.sets)))||(['circuito','biseries'].includes(structure.type)&&exercises.some(x=>minimumSets(x)===1))){
    // A circuit with unequal prescribed rounds cannot be represented faithfully.
    structure.type='series';delete structure.rounds;delete structure.workSeconds;delete structure.transitionSeconds;structure.groups=exercises.length;
  }
  const estimatedMinutes=Math.ceil(seconds/60);
  const contextPlan=Object.freeze({requestedMinutes,budgetMinutes,estimatedSeconds:seconds,space,equipmentScope:input.equipmentScope==='session'?'session':'profile',omittedPatterns:Object.freeze(omittedPatterns.map(Object.freeze)),reducedVolume:exercises.some(x=>x.sets<selected.find(y=>y.exerciseId===x.exerciseId).sets),estimateMethod:'60s per non-cardio set; explicit endurance/interval time; rest between sets; 30s transition per exercise; warmup and cooldown'});
  const contextEvidence=input.adaptiveContext?.evidence||null;
  return Object.freeze({
    proposalId:createM26Id(),clientId:input.clientId,status:'proposal',requiresCoachApproval:true,coachApproved:false,requiresManualReview:a.reviewRequired||a.level==='hold'||a.level==='reduced'||omittedPatterns.length>0||contextPlan.reducedVolume||space==='limited',
    rationale:{goal:input.goal,experience:input.experience,modality:input.modality,ageYears:optionalAge(input.ageYears),sexForNorms:input.sexForNorms||null,restrictions:restrictionTokens(input),equipment:[...(input.equipment||[])],catalogCount:catalog.count,progressionBasis:Object.keys(input.performanceHistory||{}).length?'historial confirmado por ejercicio':input.previousLoads?'historial de carga':'inicio conservador',adaptiveLevel:a.level,adaptiveReason:a.reason,adaptiveEvidence:contextEvidence,contextEvidence,contextPlan},
    warmup:{minutes:warmupMinutes,focus:['movilidad específica','activación','ensayo técnico']},
    structure,
    exercises:Object.freeze(exercises.map(Object.freeze)),
    cooldown:{minutes:cooldownMinutes,focus:['vuelta a la calma','registro de RPE y molestias']},
    estimatedMinutes,
    qualityChecks:Object.freeze({allFromCatalog:exercises.every(x=>catalog.get(x.exerciseId)),alternativesConcrete:exercises.every(x=>x.alternativeId),objectiveLoad:exercises.every(x=>x.loadInstruction&&x.targetRpe&&Number.isFinite(x.targetRir)),restrictionScreened:true,adaptiveContextApplied:Boolean(input.adaptiveContext),historyAware:Object.keys(input.performanceHistory||{}).length>0,automaticProgression:false,reviewRequired:true})
  });
}
export function validateSessionProposal(proposal,catalog){
  const errors=[];if(!proposal?.requiresCoachApproval)errors.push('coachApprovalRequired');if(!proposal?.exercises?.length)errors.push('exercises');
  for(const item of proposal?.exercises||[]){
    const exercise=catalog.get(item.exerciseId),alternative=catalog.get(item.alternativeId);
    if(!exercise){errors.push(`unknown:${item.exerciseId}`);continue;}
    const profile=exerciseMeasurementProfile(exercise);
    if(evidenceNumber(item.sets,{min:1,max:100,integer:true})===null||evidenceNumber(item.restSeconds,{min:0,max:3600})===null||!item.loadInstruction||evidenceNumber(item.targetRpe,{min:1,max:10})===null||evidenceNumber(item.targetRir,{min:0,max:10})===null||(profile.cardio?item.sets!==1||!hasCardioPrescription(item):!item.reps)||EXERCISE_METRIC_KEYS.some(key=>!metricValueValid(key,item[key])))errors.push(`prescription:${item.exerciseId}`);
    if(!alternative||!alternativeCompatible(exercise,alternative))errors.push(`alternative:${item.exerciseId}`);
  }
  return {ok:errors.length===0,errors};
}
export function approveSessionProposal(proposal,coachId){if(!coachId)throw new Error('M26_SESSION_COACH_REQUIRED');return Object.freeze({...structuredClone(proposal),status:'approved',coachApproved:true,coachId,approvedAt:new Date().toISOString()});}
