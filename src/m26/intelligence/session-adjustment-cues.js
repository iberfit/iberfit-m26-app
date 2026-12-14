// Decision support for Coach, using already owner-scoped, confirmed preparation.
// No scoring of health, automatic changes of training load, diagnosis or writes.
const MAX_CHECKIN_AGE_HOURS=72;
const ADVERSE_TRENDS=new Map([['energy','lower'],['sleep','lower'],['stress','higher'],['fatigue','higher'],['motivation','lower']]);
function isAdverseTrend(row){
  const direction=ADVERSE_TRENDS.get(row?.key);
  const recent=score(row?.recent),previous=score(row?.previous);
  const delta=row?.delta;
  // A change must be adverse for the actual metric, with observed values
  // consistent with the rounded difference. Do not accept an improvement.
  return Boolean(direction&&row.direction===direction&&recent!==null&&previous!==null&&
    typeof delta==='number'&&Number.isFinite(delta)&&Math.abs(delta)<=10&&
    Math.abs((recent-previous)-delta)<=0.101&&
    (direction==='lower'?delta<=-2:delta>=2));
}
function score(value){
  return typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=10?value:null;
}
// A civil date or timezone-less timestamp does not establish a 72-hour
// interval. Reject Date.parse's permissive calendar rollover as well.
function preciseInstant(value){
  if(typeof value!=='string')return Number.NaN;
  const match=/^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.exec(value);
  if(!match)return Number.NaN;
  const day=new Date(match[1]+'T00:00:00Z');
  if(!Number.isFinite(day.getTime())||day.toISOString().slice(0,10)!==match[1])return Number.NaN;
  return Date.parse(value);
}
// Use the same freshness boundary for advice and the underlying evidence display.
export function classifyPreparationCheckin(prep){
  const row=prep?.progress?.latestCheckin;
  if(!row||typeof row!=='object'||Array.isArray(row))return 'missing';
  const when=prep.progress.latestCheckinAt;
  if(when==null||when==='')return 'missing';
  const at=preciseInstant(when),now=preciseInstant(prep.generatedAt);
  if(!Number.isFinite(at)||!Number.isFinite(now)||at>now)return 'unverified';
  return now-at<=MAX_CHECKIN_AGE_HOURS*3600000?'recent':'historical';
}
function comparableAdverseTrends(comparison){
  // The canonical preparer compares exactly four confirmed check-ins and
  // at most five distinct metrics. Never manufacture that provenance.
  if(comparison?.available!==true||comparison.checkins!==4||
    !Number.isInteger(comparison.compared)||comparison.compared<1||comparison.compared>ADVERSE_TRENDS.size||
    !Array.isArray(comparison.signals)||comparison.signals.length>comparison.compared)return [];
  const occurrences=new Map();
  for(const row of comparison.signals){
    if(ADVERSE_TRENDS.has(row?.key))occurrences.set(row.key,(occurrences.get(row.key)||0)+1);
  }
  return comparison.signals.filter(row=>occurrences.get(row?.key)===1&&isAdverseTrend(row));
}
const METRIC_LABELS=Object.freeze({energy:'Energía',sleep:'Sueño',stress:'Estrés',fatigue:'Fatiga',motivation:'Motivación'});
function entry(kind,title,detail,source,sourceLabel,observations=[]){
  return Object.freeze({kind,title,detail,source,sourceLabel,
    observations:Object.freeze(observations.map(row=>Object.freeze(row)))});
}
export function buildCoachSessionReviewCues(prep){
  const noEvidence=()=>Object.freeze({
    state:'insufficient-evidence',items:Object.freeze([]),
    automaticChange:false,coachReviewRequired:true,
  });
  if(prep?.kind!=='next-session-preparation'||prep?.safety?.coachConfirmationRequired!==true)return noEvidence();
  const now=preciseInstant(prep.generatedAt);
  if(!Number.isFinite(now))return noEvidence();
  const items=[];
  const recent=classifyPreparationCheckin(prep)==='recent';
  const checkin=prep.progress?.latestCheckin||{};
  const pain=recent?score(checkin.pain):null;
  if(pain!==null&&pain>0){
    items.push(entry('pain','Dolor comunicado',
      'Preguntar por localización, evolución y movimientos que producen molestias. Revisar alternativas o la conveniencia de entrenar antes de confirmar la sesión.',
      'Check-in confirmado reciente · dolor '+pain+'/10','Registro de las últimas 72 horas',[{label:'Dolor',value:pain}]));
  }
  const factors=recent?[
    ['energía',score(checkin.energy),value=>value<=3],
    ['sueño',score(checkin.sleep),value=>value<=3],
    ['estrés',score(checkin.stress),value=>value>=7],
    ['fatiga',score(checkin.fatigue),value=>value>=7],
  ].filter(([,value,adverse])=>value!==null&&adverse(value)):[];
  if(factors.length){
    items.push(entry('wellbeing','Condiciones recientes',
      'Confirmar con la persona cómo se encuentra; si procede, valorar menos exigencia, más descanso o una variante antes de prescribir cualquier cambio.',
      'Percepción voluntaria confirmada: '+factors.map(([label,value])=>label+' '+value+'/10').join(' · '),
      'Percepción voluntaria confirmada',factors.map(([label,value])=>({label:label[0].toUpperCase()+label.slice(1),value}))));
  }
  const signals=recent?comparableAdverseTrends(prep.wellbeingShift):[];
  if(signals.length){
    items.push(entry('trend','Cambio respecto a registros anteriores',
      'Contrastar el cambio de bienestar con el Cliente. Revisar intensidad, volumen o recuperación solo después de escuchar su contexto.',
      'Comparación de cuatro check-ins · '+signals.slice(0,2).map(row=>String(row.key)).join(', '),
      'Comparación de cuatro registros de bienestar',signals.map(row=>({label:METRIC_LABELS[row.key],previous:row.previous,recent:row.recent}))));
  }
  // Wearable summaries are single-provider contextual daily records; even
  // recent data must never be treated as a medical recovery threshold.
  const wearable=prep.deviceContext||{};
  if(!items.length&&wearable.status==='recent'&&
      Number.isFinite(wearable.metrics?.sleepMinutes)&&
      wearable.metrics.sleepMinutes>=0&&wearable.metrics.sleepMinutes<=1440){
    items.push(entry('wearable','Descanso registrado',
      'Contrastar la percepción del descanso antes de decidir. Un valor diario no equivale a una medición clínica ni justifica por sí solo cambiar las cargas.',
      'Registro diario reciente de una sola fuente autorizada','Registro diario reciente de una sola fuente autorizada'));
  }
  return Object.freeze({
    state:items.length?'review-suggested':'insufficient-evidence',
    items:Object.freeze(items.slice(0,3)),
    automaticChange:false,coachReviewRequired:true,
  });
}
