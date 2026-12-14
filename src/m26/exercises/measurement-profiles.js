import {evidenceNumber} from '../domain/evidence-signal.js';
// Exercise-specific prescription profiles. The catalog remains the source of identity;
// this deterministic projection supplies presentation/validation without rewriting history.
const norm=(value)=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const cardioNames=/carrera|correr|trote|trotadora|caminar|caminata|senderismo|biciclet|ciclismo|mountain.?bike|\bmtb\b|rodillo|spinning|air.?bike|eliptica|ergometro|skierg|ski.?erg|cinta inclinada|subida de escaleras|natacion|nadar|nado|piscina|aguas abiertas|swim|estilo libre|braza|crol/;
const travelNames=/farmer[- ]carry|front[- ]rack[- ]carry|suitcase[- ]carry|overhead[- ]carry|arrastre de trineo|sled[- ]push|sled[- ]drag/;
const intervalNames=/interval|fartlek|serie de carrera|series? de nataci[oó]n|series? en piscina|repeticiones en cuesta|sprint interval/;
const holdNames=/plancha|plank|\bhold\b|isometr|wall sit|l-sit|prone cobra|handstand hold|hollow hold/;
export const EXERCISE_METRIC_FIELDS=Object.freeze({
  plannedDistanceKm:{max:1000, label:'Distancia objetivo (km)'},
  plannedDistanceM:{max:100000, label:'Distancia objetivo (m)'},
  poolLengthM:{max:100,label:'Longitud de piscina (m) · opcional'},
  plannedSpeedKmh:{max:120,label:'Velocidad objetivo (km/h)'},
  plannedDurationMinutes:{max:1440,label:'Duración objetivo (min)'},
  plannedWarmupMinutes:{max:240,label:'Calentamiento previsto (min)'},
  plannedCooldownMinutes:{max:240,label:'Vuelta a la calma prevista (min)'},
  plannedPace:{maxLength:16,label:'Ritmo objetivo (min/km)'},
  plannedPacePer100M:{maxLength:16,label:'Ritmo objetivo de natación (min/100 m)'},
  targetHeartRateBpm:{maxLength:24,label:'FC objetivo (lpm o rango)'},
  targetHeartRateZone:{maxLength:12,label:'Zona de FC (ej. Z2)'},
  plannedCadenceRpm:{max:250,label:'Cadencia objetivo (rpm)'},
  plannedPowerWatts:{max:2500,label:'Potencia objetivo (W)'},
  plannedElevationM:{max:15000,label:'Desnivel positivo objetivo (m)'},
  intervalWorkSeconds:{max:86400,label:'Trabajo por intervalo (s)'},
  intervalRecoverySeconds:{max:86400,label:'Recuperación por intervalo (s)'},
  intervalRepetitions:{max:1000,label:'Número de intervalos'},
  intervalDistanceM:{max:100000,label:'Distancia por repetición (m)'},
});
export const EXERCISE_METRIC_KEYS=Object.freeze(Object.keys(EXERCISE_METRIC_FIELDS));
export function exerciseMeasurementProfile(exercise={}){
  const title=norm((exercise?.name_es||exercise?.name||'')+' '+(exercise?.id||''));
  const pattern=norm(exercise?.pattern);
  const override=norm(exercise?.measurementProfile||exercise?.measurement_profile);
  if(['endurance','intervals','isometric','mobility','carry','strength','power'].includes(override)){
    const cardio=override==='endurance'||override==='intervals';
    return Object.freeze({kind:override,sport:cardio?guessSport(title):null,cardio});
  }
  // Lateral band walks are glute activation, not continuous endurance training.
  if(pattern==='activacion gluteo')return Object.freeze({kind:'strength',sport:null,cardio:false});
  if(travelNames.test(title))return Object.freeze({kind:'carry',sport:null,cardio:false});
  if(intervalNames.test(title))return Object.freeze({kind:'intervals',sport:guessSport(title),cardio:true});
  if(cardioNames.test(title)||pattern==='ciclico'||pattern==='locomocion')
    return Object.freeze({kind:'endurance',sport:guessSport(title),cardio:true});
  if(holdNames.test(title)&&!/(arrastre|mountain climber)/.test(title))
    return Object.freeze({kind:'isometric',sport:null,cardio:false});
  if(['recuperacion','respiracion','columna','cuello'].includes(pattern)||pattern.startsWith('movilidad')||/estiramiento|foam roll|movilidad|\bcars\b|\bopen book\b|rock back/.test(title))
    return Object.freeze({kind:'mobility',sport:null,cardio:false});
  if(['salto','potencia'].includes(pattern)||/lanzamiento|\bjump\b|\bpogo\b/.test(title))
    return Object.freeze({kind:'power',sport:null,cardio:false});
  return Object.freeze({kind:'strength',sport:null,cardio:false});
}
function guessSport(title){
  // Never infer a run from a generic cyclical or locomotion profile. The sport
  // drives pace inputs, coaching cues and future observed-session matching.
  if(/natacion|nadar|nado|piscina|aguas abiertas|swim|estilo libre|braza|crol/.test(title))return 'swimming';
  if(/biciclet|ciclismo|mountain.?bike|\bmtb\b|rodillo|spinning|air.?bike/.test(title))return 'cycling';
  if(/remo ergometro|remo indoor|maquina de remo/.test(title))return 'rowing';
  if(/skierg|ski.?erg/.test(title))return 'ski';
  if(/eliptica/.test(title))return 'elliptical';
  if(/subida de escaleras|escaladora|stepper/.test(title))return 'stairs';
  if(/carrera|correr|trote|trotadora|fartlek|sprint|running|repeticiones en cuesta/.test(title))return 'running';
  if(/caminar|caminata|senderismo|cinta inclinada|marcha nordica/.test(title))return 'walking';
  return null;
}
export function initialExercisePrescription(exercise={}){
  const {kind}=exerciseMeasurementProfile(exercise);
  if(kind==='endurance'||kind==='intervals')return {sets:1,reps:'',restSeconds:0,tempo:'libre',targetRpe:5,targetRir:0};
  if(kind==='isometric')return {sets:3,reps:'30 s',restSeconds:60};
  if(kind==='carry')return {sets:3,reps:'',restSeconds:60};
  if(kind==='mobility')return {sets:2,reps:'8',restSeconds:0};
  return {sets:3,reps:'8–12',restSeconds:60};
}
// Existing plannedWarmupMinutes is a preparation target, not observed work.
// Only an explicitly valid, positive quantity is visible in strength views.
export function strengthWarmupMinutes(p={},profile={}){
  if(profile.kind!=='strength'||!metricValueValid('plannedWarmupMinutes',p.plannedWarmupMinutes))return null;
  const value=evidenceNumber(typeof p.plannedWarmupMinutes==='string'?p.plannedWarmupMinutes.replace(',','.'):p.plannedWarmupMinutes,{min:0,max:240});
  return value!==null&&value>0?value:null;
}
export function metricPrescriptionSummary(p={},exercise={}){
  const profile=exerciseMeasurementProfile(exercise),parts=[];
  if(profile.cardio||profile.kind==='carry'){
    if(p.plannedDistanceKm!==''&&p.plannedDistanceKm!=null)parts.push(p.plannedDistanceKm+' km');
    if(p.plannedDistanceM!==''&&p.plannedDistanceM!=null)parts.push(p.plannedDistanceM+' m');
    if(profile.sport==='swimming'&&p.poolLengthM)parts.push('Piscina '+p.poolLengthM+' m');
    if(p.plannedSpeedKmh)parts.push(p.plannedSpeedKmh+' km/h');
    if(p.plannedDurationMinutes!==''&&p.plannedDurationMinutes!=null)parts.push(p.plannedDurationMinutes+' min');
    if(p.plannedPace&&profile.sport!=='swimming')parts.push(p.plannedPace+' min/km');
    if(p.plannedPacePer100M&&profile.sport==='swimming')parts.push(p.plannedPacePer100M+' min/100 m (objetivo)');
    if(p.targetHeartRateZone)parts.push(p.targetHeartRateZone);
    if(p.targetHeartRateBpm)parts.push('FC '+p.targetHeartRateBpm+' lpm');
    // Keep prescribed interval work and recovery visible in every consumer of
    // this summary, including the live focus and the next-exercise preview.
    // Explicit zero recovery is meaningful; missing or invalid values are not.
    const explicitMetric=(field,{positive=false}={})=>{
      const value=p[field];
      if(value===null||value===undefined||String(value).trim()===''||!metricValueValid(field,value))return null;
      const parsed=evidenceNumber(typeof value==='string'?value.replace(',','.'):value,{min:0});
      return parsed!==null&&(!positive||parsed>0)?String(value).trim():null;
    };
    if(profile.kind==='intervals'){
      const repetitions=explicitMetric('intervalRepetitions',{positive:true});
      const distance=explicitMetric('intervalDistanceM',{positive:true});
      const work=explicitMetric('intervalWorkSeconds',{positive:true});
      const recovery=explicitMetric('intervalRecoverySeconds');
      if(repetitions!==null)parts.push(repetitions+' intervalos');
      if(distance!==null)parts.push(distance+' m/repetición');
      if(work!==null)parts.push(work+' s trabajo/intervalo');
      if(recovery!==null)parts.push(recovery+' s recuperación/intervalo');
    }
    if(profile.sport==='cycling'){
      const cadence=explicitMetric('plannedCadenceRpm',{positive:true});
      const power=explicitMetric('plannedPowerWatts',{positive:true});
      if(cadence!==null)parts.push(cadence+' rpm');
      if(power!==null)parts.push(power+' W');
    }
    if(profile.cardio){
      const elevation=explicitMetric('plannedElevationM',{positive:true});
      if(elevation!==null)parts.push(elevation+' m desnivel positivo');
    }
    if(p.plannedWarmupMinutes)parts.push(p.plannedWarmupMinutes+' min calentamiento');
    if(p.plannedCooldownMinutes)parts.push(p.plannedCooldownMinutes+' min vuelta a la calma');
  }else{
    if(p.reps)parts.push(p.reps);
    if(['isometric','mobility'].includes(profile.kind)&&metricValueValid('plannedDurationMinutes',p.plannedDurationMinutes)){
      const minutes=evidenceNumber(typeof p.plannedDurationMinutes==='string'?p.plannedDurationMinutes.replace(',','.'):p.plannedDurationMinutes,{min:0,max:1440});
      if(minutes!==null&&minutes>0)parts.push(String(p.plannedDurationMinutes).trim()+' min');
    }
    const warmup=strengthWarmupMinutes(p,profile);
    if(warmup!==null)parts.push(warmup+' min calentamiento');
  }
  return parts.join(' · ')||'Objetivo por concretar';
}
// A live replacement reuses the original prescription, so its measurement
// kind and, for cardio, known sport must match. This is not a clinical or
// biomechanical equivalence claim.
export function exerciseAlternativeCompatibility(source,target){
  if(!source||!target)return false;
  const a=exerciseMeasurementProfile(source),b=exerciseMeasurementProfile(target);
  if(a.kind!==b.kind)return false;
  if(a.cardio)return Boolean(a.sport&&b.sport&&a.sport===b.sport);
  return true;
}
export function metricValueValid(field,value){
  if(value===undefined||value===null||(typeof value==='string'&&!value.trim()))return true;
  if(typeof value!=='number'&&typeof value!=='string')return false;
  if(['plannedPace','plannedPacePer100M'].includes(field))return /^\d{1,2}:[0-5]\d$/.test(String(value).trim())&&Number(String(value).trim().split(':')[0])*60+Number(String(value).trim().split(':')[1])>0;
  if(field==='targetHeartRateZone')return /^(?:Z[1-7]|zona [1-7])$/i.test(String(value).trim());
  if(field==='targetHeartRateBpm'){
    const match=String(value).trim().match(/^(\d{2,3})(?:\s*[-–]\s*(\d{2,3}))?$/);
    if(!match)return false;
    const low=Number(match[1]),high=match[2]===undefined?low:Number(match[2]);
    return low>=30&&high<=250&&low<=high;
  }
  const descriptor=EXERCISE_METRIC_FIELDS[field];
  if(!descriptor)return false;
  const n=evidenceNumber(typeof value==='string'?value.replace(',','.'):value,{min:0,max:descriptor.max});
  if(field==='poolLengthM')return Number.isFinite(n)&&n>=15&&n<=100;
  return Number.isFinite(n)&&n>=0&&n<=descriptor.max&&
    (field!=='intervalRepetitions'||(n>=1&&Number.isInteger(n)))&&
    (field!=='intervalDistanceM'||n>0);
}
export function hasCardioPrescription(p={}){
  const positive=(v)=>{const n=evidenceNumber(typeof v==='string'?v.replace(',','.'):v,{min:0});return n!==null&&n>0;};
  return positive(p.plannedDistanceKm)||positive(p.plannedDistanceM)||positive(p.plannedDurationMinutes)||
    (positive(p.intervalRepetitions)&&positive(p.intervalWorkSeconds));
}
