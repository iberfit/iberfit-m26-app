import {recoveryObservations,measuredNumber} from './iri-report-measurements.js';
function esc(value){return String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');}
function finite(value){return measuredNumber(value)!==null;}
function clamp(value,min=0,max=100){if(!finite(value))return null;const n=Number(value);return Number.isFinite(n)?Math.max(min,Math.min(max,n)):null;}
function fmt(value,digits=0){return finite(value)?Number(value).toLocaleString('es-ES',{minimumFractionDigits:digits,maximumFractionDigits:digits}):'—';}

const DOMAIN_LABELS=Object.freeze({mobility:'Movilidad',strength:'Fuerza funcional',cardio:'Capacidad funcional'});

export function renderFunctionalProfile(scoring={}){
  const domains=['mobility','strength','cardio'].map((key)=>({key,label:DOMAIN_LABELS[key],score:clamp(scoring?.domainScores?.[key]?.score100),detail:scoring?.domainScores?.[key]}));
  const available=domains.filter((item)=>item.score!==null);
  if(available.length===3){
    const cx=120,cy=104,r=72;
    const axis=domains.map((item,index)=>{const angle=-Math.PI/2+index*(Math.PI*2/3);return {item,x:cx+Math.cos(angle)*r,y:cy+Math.sin(angle)*r,angle};});
    const points=axis.map(({item,angle})=>{const rr=r*(item.score/100);return `${(cx+Math.cos(angle)*rr).toFixed(1)},${(cy+Math.sin(angle)*rr).toFixed(1)}`;}).join(' ');
    const axes=axis.map(({x,y})=>`<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" class="iri-profile-axis"/>`).join('');
    const labels=axis.map(({item,x,y},index)=>`<g><text x="${x.toFixed(1)}" y="${(y+(index===0?-7:15)).toFixed(1)}" text-anchor="middle" class="iri-profile-label">${esc(item.label)}</text><text x="${x.toFixed(1)}" y="${(y+(index===0?7:29)).toFixed(1)}" text-anchor="middle" class="iri-profile-value">${esc(fmt(item.score/10,1))}/10</text></g>`).join('');
    return `<figure class="iri-functional-profile"><figcaption>Perfil funcional normalizado</figcaption><svg viewBox="0 0 240 210" role="img" aria-label="Perfil funcional normalizado de movilidad, fuerza funcional y capacidad funcional"><circle cx="${cx}" cy="${cy}" r="${r}" class="iri-profile-grid"/><circle cx="${cx}" cy="${cy}" r="${r/2}" class="iri-profile-grid"/>${axes}<polygon points="${points}" class="iri-profile-shape"/>${labels}</svg><p>Compara únicamente los dominios que el motor IRI expresa en una escala normalizada compatible. La composición corporal y la fotogrametría no alteran esta puntuación.</p></figure>`;
  }
  return `<figure class="iri-functional-profile is-partial"><figcaption>Perfil funcional disponible</figcaption><div class="iri-profile-list">${domains.map((item)=>`<div><span>${esc(item.label)}</span><strong>${item.score===null?'No puntuable':esc(fmt(item.score/10,1)+'/10')}</strong><i aria-hidden="true"><b class="w-pct-${item.score===null?0:Math.round(item.score)}"></b></i></div>`).join('')}</div><p>La cobertura actual no permite construir un perfil completo sin fingir comparabilidad. Los dominios ausentes permanecen como no puntuables. La composición corporal y la fotogrametría no alteran esta puntuación.</p></figure>`;
}

export function mobilitySideValues(test={},min=-Infinity){
  return {
    left:test?.skipped===true?null:measuredNumber(test?.leftBest,min),
    right:test?.skipped===true?null:measuredNumber(test?.rightBest,min),
    skipped:test?.skipped===true,
  };
}
function bilateralValue(value){
  return value===null?'Sin medición':fmt(value,1)+' cm';
}
function bilateralRow(label,{left,right,skipped}){
  const comparable=left!==null&&right!==null;
  const showBars=comparable&&left>=0&&right>=0;
  const max=Math.max(left??0,right??0,10);
  const note=skipped?'Prueba no realizada':!comparable?'Sin comparación bilateral':left===right?'Mismo valor registrado en ambos lados':`Diferencia observada: ${fmt(Math.abs(left-right),1)} cm`;
  const axis=showBars?`<div class="iri-bilateral-axis" aria-hidden="true"><i class="iri-bilateral-left w-pct-${Math.round(left/max*100)}"></i><b></b><i class="iri-bilateral-right w-pct-${Math.round(right/max*100)}"></i></div>`:'';
  return `<article class="iri-bilateral-row" data-bilateral-state="${skipped?'skipped':!comparable?'partial':showBars?'nonnegative':'signed'}"><span>${esc(label)}</span><div class="iri-bilateral-values"><strong>Izquierda ${esc(bilateralValue(left))}</strong><strong>Derecha ${esc(bilateralValue(right))}</strong></div>${axis}<small>${esc(note)}</small></article>`;
}
export function renderMobilityMap(mobility={}){
  const ankle=mobilitySideValues(mobility?.ankle,0),posterior=mobilitySideValues(mobility?.posteriorChain);
  return `<figure class="iri-mobility-comparison"><figcaption>Mapa funcional · comparación bilateral</figcaption><div>${bilateralRow('Tobillo · rodilla a pared',ankle)}${bilateralRow('Cadena posterior',posterior)}</div><p>Las barras comparan distancias no negativas dentro de cada prueba. Los valores con signo se leen directamente. Una diferencia entre lados no demuestra por sí sola un problema.</p></figure>`;
}
function strengthVariantLabel(value){
  const raw=String(value??'').trim().toLowerCase();
  if(raw==='knees'||raw==='knee'||raw.includes('rodilla'))return 'Rodillas apoyadas';
  if(raw==='standard'||raw==='full'||raw.includes('completa'))return 'Variante estándar';
  if(raw==='incline'||raw.includes('inclin'))return 'Con apoyo elevado';
  return String(value??'').trim();
}
function strengthQualityLabel(value){
  const raw=String(value??'').trim().toLowerCase();
  if(raw==='good'||raw==='buena'||raw.includes('buena'))return 'Buena calidad técnica';
  if(raw==='fair'||raw.includes('aceptable'))return 'Calidad técnica aceptable';
  return String(value??'').trim();
}
function strengthObservation(label,test,value,unit,note='',{skipped=false,validity=true,max=200}={}){
  const omitted=skipped||test?.skipped===true;
  const measured=omitted?null:measuredNumber(value,0,max);
  const state=omitted?'skipped':measured===null?'missing':validity&&test?.valid===false?'invalid':validity&&test?.valid!==true?'unreviewed':'observed';
  const shown=measured===null?(omitted?'No realizado':'Sin medición'):fmt(measured,measured%1?1:0)+unit;
  const detail=omitted?test?.skipReason||'':note;
  const status=state==='invalid'?'Prueba no válida':state==='unreviewed'?'Validez no registrada':'';
  return `<div class="iri-strength-observation" data-strength-state="${state}"><span>${esc(omitted?label+' · no realizado':label)}</span><strong>${esc(shown)}</strong>${status?`<small class="iri-strength-status">${esc(status)}</small>`:''}${detail?`<small>${esc(detail)}</small>`:''}</div>`;
}
function strengthItem(index,label,observations){
  return `<article class="iri-strength-pattern"><span class="iri-strength-index">${String(index).padStart(2,'0')}</span><div><span class="iri-strength-domain">${esc(label)}</span>${observations.join('')}</div></article>`;
}
export function renderStrengthPatterns(strength={}){
  const allSkipped=strength?.skipped===true;
  const lowerSkipped=allSkipped||strength?.lowerBody?.skipped===true;
  const chair=strength?.chairStand||{},squat=strength?.squat60||{},push=strength?.push||{},trx=strength?.trxRow||{},core=strength?.core||{};
  const lower=[];
  if(lowerSkipped)lower.push(strengthObservation('Tren inferior',{skipReason:strength?.lowerBody?.skipReason||strength?.skipReason},null,' rep','',{skipped:true}));
  else{
    if(measuredNumber(chair.repetitions,0,100)!==null)lower.push(strengthObservation('Silla · 30 s',chair,chair.repetitions,' rep',finite(chair.chairHeightCm)?'Silla de '+fmt(chair.chairHeightCm)+' cm':'',{max:100}));
    if(measuredNumber(squat.repetitions,0,200)!==null)lower.push(strengthObservation('Sentadilla libre · 60 s',squat,squat.repetitions,' rep',squat.depthCriterion?'Profundidad: '+squat.depthCriterion:''));
    if(!lower.length)lower.push(strengthObservation('Pruebas de tren inferior',{},null,' rep'));
  }
  const options={skipped:allSkipped};
  const omittedReason=allSkipped?strength?.skipReason:'';
  const withReason=test=>allSkipped?{...test,skipReason:omittedReason||test.skipReason}:test;
  return `<section class="iri-strength-patterns" aria-label="Resultados de fuerza por patrones">${strengthItem(1,'Tren inferior',lower)}${strengthItem(2,'Empuje',[strengthObservation('Empuje',withReason(push),push.repetitions,' rep',strengthVariantLabel(push.variant),options)])}${strengthItem(3,'Tracción',[strengthObservation('Tracción · TRX',withReason(trx),trx.repetitions,' rep',finite(trx.handleHeightCm)?'Asas a '+fmt(trx.handleHeightCm)+' cm del suelo':'',options)])}${strengthItem(4,'Control del tronco',[strengthObservation('Estabilidad de tronco',withReason(core),core.frontPlankSeconds,' s',strengthQualityLabel(core.quality),{...options,validity:false,max:1800})])}</section>`;
}
export function renderEffortCurve(cardio={}){
 const g=recoveryObservations(cardio);
 if(!g.points.length)return '<div class="iri-effort-empty">Datos insuficientes para representar la recuperación.</div>';
 const x=i=>48+i*108,y=v=>24+(g.max-v)*112/Math.max(1,g.max-g.min);
 const lines=[g.min,g.max].map(v=>'<line x1="48" y1="'+y(v)+'" x2="372" y2="'+y(v)+'" class="iri-effort-axis"/><text x="36" y="'+(y(v)+3)+'" text-anchor="end" class="iri-effort-label">'+v+'</text>').join('');
 const segments=g.segments.map(([a,b])=>'<path d="M '+x(a.index)+' '+y(a.value)+' L '+x(b.index)+' '+y(b.value)+'" class="iri-effort-path"/>').join('');
 const points=g.points.map(p=>'<g><circle cx="'+x(p.index)+'" cy="'+y(p.value)+'" r="4.5"/><text x="'+x(p.index)+'" y="'+(y(p.value)-10)+'" text-anchor="middle" class="iri-effort-value">'+p.value+'</text></g>').join('');
 const labels=['Reposo','Final','1 min','2 min'].map((label,i)=>'<text x="'+x(i)+'" y="156" text-anchor="middle" class="iri-effort-label">'+label+'</text>').join('');
 return '<figure class="iri-effort-curve"><svg viewBox="0 0 420 174" role="img" aria-label="'+esc('Frecuencia cardiaca en lpm: '+g.points.map(p=>p.label+' '+p.value).join('; '))+'">'+lines+segments+points+labels+'</svg><p class="iri-recovery-note">Frecuencia cardiaca (lpm). Se muestran únicamente mediciones registradas; reposo y esfuerzo son fases distintas.</p></figure>';
}

const PHOTO_VIEW_LABELS=Object.freeze({front:'Frontal',back:'Posterior',left:'Lateral izquierda',right:'Lateral derecha'});

function iriMetricValue(item={}){
  if(!finite(item?.value))return '—';
  const value=measuredNumber(item.value);
  return `${fmt(value,1)}${item?.unit==='cm'?' cm':'°'}`;
}
function iriPhotoSvg(photo,landmarks={},measurements={},calibration={}){
  const width=Number(photo?.widthPx)>0?Number(photo.widthPx):1000;
  const height=Number(photo?.heightPx)>0?Number(photo.heightPx):1500;
  const view=photo?.view;
  const points=landmarks?.[view]||{};
  const point=(key)=>{
    const p=points?.[key],x=measuredNumber(p?.x,0,1),y=measuredNumber(p?.y,0,1);
    if(x===null||y===null)return null;
    return {x:x*width,y:y*height};
  };
  const pairs=view==='front'||view==='back'
    ?[['shoulderLeft','shoulderRight'],['pelvisLeft','pelvisRight']]
    :[['ear','shoulder'],['shoulder','hip'],['hip','ankle']];
  const lines=pairs.map(([a,b])=>{const p1=point(a),p2=point(b);return p1&&p2?`<line x1="${p1.x.toFixed(1)}" y1="${p1.y.toFixed(1)}" x2="${p2.x.toFixed(1)}" y2="${p2.y.toFixed(1)}"/>`:'';}).join('');
  const dots=Object.keys(points).map((key)=>{const p=point(key);return p?`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${Math.max(3,Math.min(width,height)*.0045).toFixed(1)}"/>`:'';}).join('');
  const scale=calibration?.[view];
  const scaleLine=scale?.pointA&&scale?.pointB&&[scale.pointA.x,scale.pointA.y,scale.pointB.x,scale.pointB.y].every(value=>measuredNumber(value,0,1)!==null)&&measuredNumber(scale.knownLengthCm,0.01)!==null
    ?`<g class="iri-photo-scale"><line x1="${Number(scale.pointA.x)*width}" y1="${Number(scale.pointA.y)*height}" x2="${Number(scale.pointB.x)*width}" y2="${Number(scale.pointB.y)*height}"/><text x="${((Number(scale.pointA.x)+Number(scale.pointB.x))/2)*width}" y="${((Number(scale.pointA.y)+Number(scale.pointB.y))/2)*height}" text-anchor="middle">${esc(fmt(scale.knownLengthCm,1))} cm</text></g>`
    :'';
  const rows=Array.isArray(measurements?.metrics)?measurements.metrics.filter((item)=>item?.view===view):[];
  const metricText=rows.slice(0,5).map((item)=>`${item.label}: ${iriMetricValue(item)}`).join(' · ');
  return `<figure><svg class="iri-photo-figure-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Fotogrametría · ${esc(PHOTO_VIEW_LABELS[view])}"><image href="${esc(photo.url)}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid meet" referrerpolicy="no-referrer"></image><g class="iri-photo-overlay">${scaleLine}${lines}${dots}</g></svg><figcaption><div><strong>${esc(PHOTO_VIEW_LABELS[view])}</strong><span>${photo.capturedAt?esc(String(photo.capturedAt).slice(0,10)):''}</span></div>${metricText?`<small>${esc(metricText)}</small>`:''}</figcaption></figure>`;
}

export function renderPhotogrammetryReport(report={}){
  const photos=report?.photosAllowed===false||report?.reason==='consent'||report?.reason==='report-permission'?[]:Array.isArray(report?.photos)?report.photos.filter((item)=>item?.url&&PHOTO_VIEW_LABELS[item?.view]):[];
  const quality=report?.quality||{};
  const measurementRows=Array.isArray(report?.measurements?.metrics)?report.measurements.metrics:[];
  const support=report?.decisionSupport||{};
  const supportFindings=Array.isArray(support?.findings)?support.findings:[];
  const signals=Array.isArray(report?.interpretation?.reproducibleSignals)?report.interpretation.reproducibleSignals:[];
  const differences=Array.isArray(report?.interpretation?.observations)?report.interpretation.observations.filter((item)=>item?.kind==='bilateral_difference'):[];
  const findings=[
    ...supportFindings.slice(0,3).map((item)=>`${item.title}: ${item.meaning}`),
    ...signals.slice(0,2).map((item)=>`${item.label}: ${item.direction} · frontal ${fmt(item.frontDeg,1)}° · posterior ${fmt(item.backDeg,1)}°`),
    ...differences.slice(0,2).map((item)=>`${item.label}: diferencia ${fmt(item.differenceDeg,1)}°`),
  ];
  const meta=`<div class="iri-photo-report-reading"><div><span>Calidad del registro</span><strong>${esc(quality.level==='completa'?'Completa y validada':quality.level==='parcial'?'Parcial':quality.level==='capturas_sin_analisis'?'Capturas sin análisis validado':'Registro disponible')}</strong><small>${esc(`${Number(quality.capturedViews||photos.length)} vistas capturadas · ${Number(quality.analyzedViews||0)} analizadas · ${Number(quality.calibratedViews||0)} calibradas`)}</small></div><div><span>Trazabilidad</span><strong>Revisión ${esc(String(report?.analysisRevision||'—'))}</strong><small>${esc(report?.protocolVersion||'Protocolo histórico')}</small></div>${findings.length?`<ul>${findings.map((item)=>`<li>${esc(item)}</li>`).join('')}</ul>`:'<p>No hay hallazgos reproducibles documentados en esta lectura.</p>'}</div>`;
  if(!photos.length){
    const permissionBlocked=report?.reason==='report-permission'||report?.photosAllowed===false;
    const detail=report?.reason==='consent'
      ?'No hay consentimiento fotográfico activo para consultar las capturas.'
      :permissionBlocked
        ?'El análisis técnico está disponible, pero las fotografías no están autorizadas para aparecer en este informe Cliente.'
        :'No hay capturas disponibles para incorporar a este documento.';
    return `<section class="iri-photo-report iri-photo-report-without-images"><div class="iri-photo-report-empty"><span>Fotogrametría</span><h3>Análisis sin imágenes publicadas</h3><p>${esc(detail)}</p><small>${measurementRows.length?'Las medidas y la lectura validada se conservan sin exponer el original.':'La ausencia de fotografías no se transforma en un hallazgo.'}</small></div>${meta}<p class="iri-photo-safety"><strong>Una foto es una referencia, no un diagnóstico.</strong> La interpretación cobra valor cuando también se relaciona con movilidad, fuerza y movimiento.</p></section>`;
  }
  return `<div class="iri-photo-report"><div class="iri-photo-report-grid">${photos.map((photo)=>iriPhotoSvg(photo,report?.landmarks||{},report?.measurements||{},report?.calibration||{})).join('')}</div>${meta}<p class="iri-photo-safety"><strong>Una foto es una referencia, no un diagnóstico.</strong> La interpretamos junto con movilidad, fuerza, técnica y síntomas del diagnóstico inicial.</p></div>`;
}

export function renderSignatureSlot(coachName='Entrenador IBERFIT',signatureUrl=''){
  const image=signatureUrl?`<img class="iri-signature-image" src="${esc(signatureUrl)}" alt="Firma de ${esc(coachName||'Entrenador IBERFIT')}">`:'<div class="iri-signature-line" aria-hidden="true"></div>';
  return `<div class="iri-signature-slot" aria-label="Firma del entrenador"><span>Firma del entrenador</span>${image}<strong>${esc(coachName||'Entrenador IBERFIT')}</strong></div>`;
}
