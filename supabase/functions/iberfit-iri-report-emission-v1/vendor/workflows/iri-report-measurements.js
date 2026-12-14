// The same measured-value and recovery geometry for browser and official IRI.
export function measuredNumber(value,min=-Infinity,max=Infinity){
 if(typeof value==='string'){
  const text=value.trim().replace(',','.');
  if(!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u.test(text))return null;
  value=Number(text);
 }
 return typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max?value:null;
}
// Recovery is a difference between two observed heart-rate measurements.
// A legacy delta alone remains descriptive, not sufficient for a new rating.
export function recoveryDeltaEvidence(cardio={},minute=1){
 const unavailable={value:null,verified:false,conflict:false};
 if(cardio.skipped===true||![1,2].includes(minute))return unavailable;
 const end=measuredNumber(cardio.finalHr,1,300);
 const after=measuredNumber(cardio[minute===1?'oneMinuteHr':'twoMinuteHr'],1,300);
 const raw=cardio[minute===1?'deltaOneMinute':'deltaTwoMinute'];
 const recorded=measuredNumber(raw,-299,299);
 if(end===null||after===null)return {...unavailable,value:recorded};
 const value=end-after;
 if(raw!==null&&raw!==undefined&&raw!==''&&(recorded===null||Math.abs(recorded-value)>1e-9))return {...unavailable,conflict:true};
 return {value,verified:true,conflict:false};
}
// Report-only projection. Never replace signed source measurements.
export function recoveryReportView(cardio={}){
 if(cardio.skipped===true)return {...cardio,restingHr:null,finalHr:null,oneMinuteHr:null,twoMinuteHr:null,deltaOneMinute:null,deltaTwoMinute:null,recoveryEvidenceNote:''};
 const first=recoveryDeltaEvidence(cardio,1),second=recoveryDeltaEvidence(cardio,2);
 const note=first.conflict||second.conflict?'conflict':([first,second].some(item=>item.value!==null&&!item.verified)?'legacy-unverified':'');
 return {...cardio,deltaOneMinute:first.value,deltaTwoMinute:second.value,recoveryEvidenceNote:note};
}
export function recoveryObservations(cardio={}){
 const slots=[['Reposo','restingHr'],['Final','finalHr'],['1 min','oneMinuteHr'],['2 min','twoMinuteHr']];
 const points=cardio.skipped===true?[]:slots.flatMap(([label,key],index)=>{
  const value=measuredNumber(cardio[key],1,300);
  return value===null?[]:[{index,label,value}];
 });
 if(!points.length)return {points,segments:[],min:0,max:300};
 const values=points.map(p=>p.value);
 const min=Math.max(0,Math.floor(Math.min(...values)/10)*10-10),max=Math.min(300,Math.ceil(Math.max(...values)/10)*10+10);
 const segments=[];
 // Baseline and end-of-effort are distinct phases, not adjacent time samples.
 // Only connect consecutive recovery readings; never bridge a missing minute.
 for(let i=1;i<points.length;i++)if(points[i-1].index>=1&&points[i].index-points[i-1].index===1)segments.push([points[i-1],points[i]]);
 return {points,segments,min,max};
}
export function bodyMeasurements(body={}){
 const skipped=body.skipped===true;
 const get=(key,min,max)=>skipped?null:measuredNumber(body[key],min,max);
 const weight=get('weightKg',1,1000),fatPct=get('bodyFatPercent',0,100);
 const muscle=get('muscleMassKg',0,weight??1000);
 const explicitFat=get('fatMassKg',0,weight??1000);
 const rawLean=get('leanMassKg',0,weight??1000);
 const calculatedFat=weight!==null&&fatPct!==null?Math.round(weight*fatPct*10/100)/10:null;
 // Explicit values are not silently substituted with muscle mass.
 const fatMass=explicitFat??calculatedFat;
 // Tolerate instrument rounding but never derive one compartment from conflicting inputs.
 const tolerance=Math.max(.5,(weight??0)*.01);
 const fatConflict=explicitFat!==null&&calculatedFat!==null&&Math.abs(explicitFat-calculatedFat)>tolerance;
 const calculatedLean=!fatConflict&&weight!==null&&fatMass!==null?Math.round((weight-fatMass)*10)/10:null;
 const leanConflict=rawLean!==null&&calculatedLean!==null&&Math.abs(rawLean-calculatedLean)>tolerance;
 const plausible=rawLean!==null&&!leanConflict&&(muscle===null||rawLean>=muscle);
 const lean=plausible?rawLean:(calculatedLean!==null&&(muscle===null||calculatedLean>=muscle)?calculatedLean:null);
 return {weightKg:weight,bodyFatPercent:fatPct,muscleMassKg:muscle,fatMassKg:fatMass,leanMassKg:lean,
  bodyWaterPercent:get('bodyWaterPercent',0,100),waistCm:get('waistCm',1,500),visceralFatLevel:get('visceralFatLevel',0,1000),
  fatMassDerived:explicitFat===null&&calculatedFat!==null,leanMassDerived:!plausible&&lean!==null,
  rawLeanInconsistent:body.leanMassKg!=null&&!plausible&&!skipped,fatConflict,leanConflict,skipped};
}

// Optional instrument-reported segmental observations. No body-wide extrapolation,
// no normative interpretation, no conversion between mass and reference percent.
export const SEGMENTAL_REGIONS=Object.freeze([
 ['rightArm','Brazo derecho'],['leftArm','Brazo izquierdo'],['trunk','Tronco'],['rightLeg','Pierna derecha'],['leftLeg','Pierna izquierda'],
].map(Object.freeze));
export const SEGMENTAL_FIELDS=Object.freeze(['muscleKg','fatKg','muscleReferencePercent','fatReferencePercent']);
export function segmentalFieldName(region,field){return `segmental_${region}_${field}`;}
export function normalizeSegmentalForm(raw={},previous={}){
 const result={};
 for(const [region] of SEGMENTAL_REGIONS){
  const entry={};
  for(const field of SEGMENTAL_FIELDS){
   const key=segmentalFieldName(region,field);
   const prior=previous&&Object.hasOwn(previous,region)?previous[region]:null;
   const value=Object.hasOwn(raw,key)?raw[key]:prior&&Object.hasOwn(prior,field)?prior[field]:undefined;
   const n=measuredNumber(value,0,field.endsWith('Kg')?350:1000);
   if(n!==null)entry[field]=n;
  }
  if(Object.keys(entry).length)result[region]=Object.freeze(entry);
 }
 return Object.freeze(result);
}
export function segmentalReportView(body={}){
 if(body.skipped===true)return [];
 const source=normalizeSegmentalForm({},body.segmental);
 const weight=measuredNumber(body.weightKg,1,350);
 return SEGMENTAL_REGIONS.flatMap(([key,label])=>{
  if(!source[key])return [];
  const values={...source[key]};
  const inconsistent=weight!==null&&['muscleKg','fatKg'].some(field=>values[field]>weight);
  return [{key,label,values,inconsistent}];
 });
}

// Shared schematic geometry. Front-facing figure: the person's right is on the reader's left.
// The shape and colour encode only region and data availability, never anatomy or risk.
export const SEGMENTAL_SHAPES=Object.freeze({
 head:'M 60 4 C 45 4 40 17 43 30 C 46 41 53 46 60 46 C 67 46 74 41 77 30 C 80 17 75 4 60 4 Z',
 rightArm:'M 36 53 Q 22 55 17 76 L 4 134 Q 2 144 10 148 Q 19 150 23 139 L 41 89 L 43 58 Z',
 leftArm:'M 84 53 Q 98 55 103 76 L 116 134 Q 118 144 110 148 Q 101 150 97 139 L 79 89 L 77 58 Z',
 trunk:'M 45 50 Q 60 56 75 50 L 82 77 Q 75 102 79 122 L 82 137 Q 60 149 38 137 L 41 122 Q 45 102 38 77 Z',
 rightLeg:'M 38 143 Q 48 149 57 149 L 54 193 L 48 239 L 46 254 L 33 254 L 31 239 L 29 190 Q 26 163 38 143 Z',
 leftLeg:'M 82 143 Q 72 149 63 149 L 66 193 L 72 239 L 74 254 L 87 254 L 89 239 L 91 190 Q 94 163 82 143 Z',
});

// Single report projection shared by browser and official PDF. A skipped test
// never exposes retained historical inputs. Negative posterior distances are valid.
export function mobilitySideValues(test={},min=-Infinity){
 return {left:test?.skipped===true?null:measuredNumber(test?.leftBest,min),right:test?.skipped===true?null:measuredNumber(test?.rightBest,min),skipped:test?.skipped===true};
}
export function bilateralEvidence(test={},min=-Infinity){
 const {left,right,skipped}=mobilitySideValues(test,min);
 const comparable=left!==null&&right!==null;
 return {left,right,skipped,comparable,delta:comparable?Math.round(Math.abs(left-right)*10)/10:null,showBars:comparable&&left>=0&&right>=0,max:Math.max(left??0,right??0,10)};
}
// Regular intermediate ticks, never implying interpolation between absent samples.
export function recoveryAxisTicks(graph){
 const span=graph.max-graph.min;
 const step=span<=40?10:span<=100?20:50;
 const ticks=[graph.min];
 for(let v=Math.ceil((graph.min+1)/step)*step;v<graph.max;v+=step){if(v-graph.min>=step*.5&&graph.max-v>=step*.5)ticks.push(v);}
 return [...ticks,graph.max];
}
