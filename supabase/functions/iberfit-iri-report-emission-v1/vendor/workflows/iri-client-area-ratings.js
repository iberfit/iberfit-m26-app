import {measuredNumber,recoveryDeltaEvidence} from './iri-report-measurements.js';
function finite(value,min=-Infinity,max=Infinity){
  return measuredNumber(value,min,max);
}
function clamp(value,min=0,max=10){
  return Math.max(min,Math.min(max,Number(value)||0));
}
function half(value){
  return Math.round(clamp(value)*2)/2;
}
function text(value){
  return String(value??'').replace(/\s+/gu,' ').trim().toLocaleLowerCase('es');
}
function includesAny(value,needles=[]){
  const source=text(value);
  return needles.some((needle)=>source.includes(needle));
}
function noPain(value){
  const source=text(value);
  return ['no','ninguno','ninguna','sin dolor'].includes(source)||/^sin s[ií]ntomas?$/u.test(source);
}
function observedText(value){
  return typeof value==='string'&&Boolean(text(value))&&!/^(?:sin (?:dato[s]?|registro|informaci[oó]n)|no (?:registrad[oa]|evaluad[oa]|realizad[oa])|pendiente|desconocid[oa]|n\/?a|[-—])$/u.test(text(value));
}
function eligibleValue(test,key,min,max){
  return test?.skipped===true||test?.valid===false?null:finite(test?.[key],min,max);
}
function normScore(scoring,domain){
  const raw=scoring?.domainScores?.[domain]?.score10;
  const value=finite(raw,0,10);
  return value===null?null:half(value);
}
function movementRating(draft={},scoring={}){
  const mobility=draft?.mobility||{};
  if(mobility?.skipped)return null;
  const normalized=normScore(scoring,'mobility');
  if(normalized!==null)return Object.freeze({score:normalized,basis:'baremo-compatible'});
  let points=0,available=0;
  const ankle=mobility?.ankle||{};
  const al=eligibleValue(ankle,'leftBest',0),ar=eligibleValue(ankle,'rightBest',0);
  if(al!==null&&ar!==null){
    available+=3;
    const best=Math.min(al,ar);
    points+=best>=8?2:best>=6?1.5:best>=4?1:0.5;
    const diff=Math.abs(al-ar);
    points+=diff<=1?1:diff<=2?0.5:0;
  }
  const posterior=mobility?.posteriorChain||{};
  const pl=eligibleValue(posterior,'leftBest'),pr=eligibleValue(posterior,'rightBest');
  if(pl!==null&&pr!==null){
    available+=2;
    const best=Math.min(pl,pr);
    points+=best>=7?1.5:best>=5?1:0.5;
    points+=Math.abs(pl-pr)<=1?0.5:0;
  }
  const squat=mobility?.assistedSquat||{};
  if(!squat?.skipped&&squat?.valid!==false&&observedText(squat?.depth)){
    available+=2;
    points+=includesAny(squat.depth,['completa','profunda'])?2:includesAny(squat.depth,['parcial'])?1:0.5;
    if(observedText(squat.knees)){
      available+=1;
      points+=includesAny(squat.knees,['buena','alineaci','estable'])?1:0.5;
    }
    if(observedText(squat.trunk)){
      available+=1;
      points+=includesAny(squat.trunk,['bueno','buena','neutro','estable'])?1:includesAny(squat.trunk,['liger','leve'])?0:0.25;
    }
  }
  if(al!==null&&ar!==null&&observedText(ankle.pain)){
    available+=1;
    points+=noPain(ankle.pain)?1:0;
  }
  if(available<4)return null;
  return Object.freeze({score:half(points/available*10),basis:'valoracion-iberfit'});
}
function strengthRating(draft={},scoring={}){
  const strength=draft?.strength||draft?.strengthAssessment||{};
  if(strength?.skipped)return null;
  const normalized=normScore(scoring,'strength');
  if(normalized!==null)return Object.freeze({score:normalized,basis:'baremo-compatible'});
  let score=0,parts=0;
  const lowerSkipped=strength?.lowerBody?.skipped===true;
  const squat=lowerSkipped?null:eligibleValue(strength?.squat60,'repetitions',0,200);
  const chair=lowerSkipped?null:eligibleValue(strength?.chairStand,'repetitions',0,100);
  if(squat!==null){
    parts+=2.5;
    score+=squat>40?2.5:squat>=26?2:squat>=15?1.25:0.5;
  }else if(chair!==null){
    parts+=2.5;
    score+=chair>=18?2.5:chair>=14?2:chair>=10?1.5:0.75;
  }
  const push=eligibleValue(strength?.push,'repetitions',0,200);
  if(push!==null&&!strength?.push?.skipped){
    parts+=2.5;
    const variant=text(strength?.push?.variant);
    if(includesAny(variant,['knees','rodilla'])){
      score+=push>20?2.5:push>=11?2:push>=5?1.5:0.75;
    }else{
      score+=push>=20?2.5:push>=12?2:push>=6?1.5:0.75;
    }
  }
  const trx=eligibleValue(strength?.trxRow,'repetitions',0,200);
  if(trx!==null&&!strength?.trxRow?.skipped){
    parts+=2.5;
    score+=trx>20?2.5:trx>=13?2:trx>=8?1.5:1;
  }
  const plank=eligibleValue(strength?.core,'frontPlankSeconds',0,1800);
  if(plank!==null&&!strength?.core?.skipped){
    parts+=2.5;
    score+=plank>=90?2.5:plank>=60?2:plank>=30?1.5:0.75;
  }
  if(parts<5)return null;
  return Object.freeze({score:half(score/parts*10),basis:'valoracion-iberfit'});
}
function cardioRating(draft={},scoring={}){
  const cardio=draft?.cardio||{};
  if(cardio?.skipped||cardio?.valid===false)return null;
  const normalized=normScore(scoring,'cardio');
  if(normalized!==null)return Object.freeze({score:normalized,basis:'baremo-compatible'});
  if(cardio?.valid!==true)return null;
  // The orientative rubric is not a clinical cut-off or a validated norm.
  // Restrict it to the configured field protocol; retain other observations descriptively.
  if(cardio.protocol!=='treadmill-3min-field'||finite(cardio.durationSeconds)!==180)return null;
  const configured=finite(cardio.speedKmh,.5,30)!==null&&finite(cardio.inclinePercent,0,30)!==null&&observedText(cardio.locomotionMode)&&observedText(cardio.recoveryMode)&&observedText(cardio.hrMethod);
  if(!configured)return null;
  const first=recoveryDeltaEvidence(cardio,1),second=recoveryDeltaEvidence(cardio,2);
  if(!first.verified||second.conflict)return null;
  const hrr1=first.value;
  let score=1; // protocolo válido
  score+=hrr1>30?5:hrr1>=21?4:hrr1>=12?3:1.5;
  const hrr2=second.verified?second.value:null;
  if(hrr2!==null)score+=hrr2>40?1:hrr2>=25?0.75:0.5;
  const rpe=finite(cardio?.rpe,0,10);
  if(rpe!==null)score+=(rpe>=3&&rpe<=6)?1:(rpe<=8?0.5:0.25);
  score+=0.5;
  return Object.freeze({score:half(score),basis:'valoracion-iberfit'});
}
export function clientIriAreaRatings(draft={},scoring={}){
  return Object.freeze({
    movement:movementRating(draft,scoring),
    strength:strengthRating(draft,scoring),
    recovery:cardioRating(draft,scoring),
  });
}
export const __clientIriAreaRatingInternals=Object.freeze({movementRating,strengthRating,cardioRating,half});
