import {normalizeAppointmentRecord} from '../domain/appointment.js';
import {parseDateValue} from '../domain/civil-date.js';
import {deriveAdherenceAlerts} from './adherence-engine.js';
import {computeProgressSummary,progressWindow} from './progress-engine.js';
import {buildProgressHub} from './progress-hub.js';
import {confirmedScheduledCompletion,reusableConfirmedSummary,adherenceDecisionContext} from './progress-continuity.js';
import {buildCrmRenewalSummary} from './crm-renewals.js';
import {reconcileAdherenceAppointments} from './confirmed-adherence.js';
import {evidenceNumber,currentWearableEvidence} from '../domain/evidence-signal.js';

function arr(value){return Array.isArray(value)?value:[];}
function finite(value){return evidenceNumber(value);}
function count(value){
  const n=finite(value);
  return n!==null&&Number.isSafeInteger(n)&&n>=0?n:null;
}
function percent(value){return Number.isFinite(value)?Math.round(value*100):null;}
function within(value,start,end){const date=parseDateValue(value);return Boolean(date&&date.getTime()>=start.getTime()&&date.getTime()<=end.getTime());}
function factor(id,label,status,evidence,source,quality='media',detail=null){return Object.freeze({id,label,status,evidence,detail,source,quality});}

function adherenceFactor(summary){
  const scheduled=confirmedScheduledCompletion(summary,{allowLegacy:true});
  if(!scheduled||scheduled.planned<3){
    return factor('adherence','Adherencia','insufficient','Se necesitan al menos 3 sesiones planificadas comparables en 28 días.','appointments+sessionExecutions','limitada');
  }
  const {planned,completed,adherence}=scheduled;
  const decision=adherenceDecisionContext(summary,{allowLegacy:true});
  const uncertain=decision.uncertain;
  const rawStatus=completed===0||adherence<0.4?'red':adherence<0.7?'yellow':'green';
  // An incomplete closure is an operational review, not a client risk verdict.
  const status=uncertain?'yellow':rawStatus;
  const result=factor(
    'adherence',
    'Adherencia',
    status,
    `${completed} de ${planned} sesiones confirmadas · ${percent(adherence)}%`,
    'appointments+sessionExecutions',
    uncertain?'limitada':summary?.dataQuality||'media',
    uncertain?'Existen citas sin cierre, ausencias del Coach o registros contradictorios. Revisar antes de atribuir la falta de continuidad al cliente.':status==='green'?'Continuidad dentro del rango de seguimiento.':'La señal describe continuidad observada; no explica por sí sola la causa.',
  );
  return uncertain?Object.freeze({...result,requiresVerification:true}):result;
}

function cancellationFactor(state,clientId,{now}){
  const {start,end}=progressWindow({now,days:28});
  const resolved=[];
  const evidence=reconcileAdherenceAppointments(state?.collections?.appointments,{clientId,
    include:row=>{const appointment=normalizeAppointmentRecord(row);return Boolean(appointment.startAt&&within(appointment.startAt,start,end));}});
  for(const raw of evidence.rows){
    const appointment=normalizeAppointmentRecord(raw);
    if(['realizada','cancelada','ausencia_cliente'].includes(appointment.status))resolved.push(appointment);
  }
  if(!resolved.length){
    return factor('cancellations','Cancelaciones','insufficient','No hay citas resueltas suficientes para valorar cancelaciones en 28 días.','appointments','limitada');
  }
  const cancelled=resolved.filter((item)=>item.status==='cancelada').length;
  const noShows=resolved.filter((item)=>item.status==='ausencia_cliente').length;
  const disruptions=cancelled+noShows;
  const ratio=disruptions/resolved.length;
  const status=noShows>=2||(resolved.length>=3&&ratio>=0.5)
    ?'red'
    :noShows>=1||cancelled>=2||(resolved.length>=3&&ratio>=0.25)
      ?'yellow'
      :'green';
  return factor(
    'cancellations',
    'Cancelaciones',
    status,
    `${cancelled} cancelación${cancelled===1?'':'es'} · ${noShows} ausencia${noShows===1?'':'s'} del cliente · ${resolved.length} citas resueltas`,
    'appointments',
    resolved.length>=4?'alta':resolved.length>=2?'media':'limitada',
    'Las reprogramaciones y citas todavía no resueltas no se penalizan como abandono.',
  );
}

function feedbackFactor(summary,alerts){
  const feedbackAlerts=arr(alerts).filter((alert)=>['pain-high','recovery-context','post-session-discomfort'].includes(String(alert?.id||'')));
  if(feedbackAlerts.length){
    return factor(
      'feedback',
      'Feedback',
      'yellow',
      feedbackAlerts.map((alert)=>alert.title).join(' · '),
      'checkins+sessionExecutions',
      summary?.dataQuality||'media',
      'Es contexto de seguimiento y retención; no es un diagnóstico ni prescribe cambios automáticamente.',
    );
  }
  if((count(summary?.checkins)??0)>0){
    return factor('feedback','Feedback','green',`${summary.checkins} registro${summary.checkins===1?'':'s'} de bienestar en 28 días sin alerta contextual prioritaria.`,'checkins','media');
  }
  return factor('feedback','Feedback','insufficient','Sin feedback reciente suficiente para clasificar esta dimensión.','checkins+sessionExecutions','limitada');
}

function activityFactor(summary){
  const wearable=summary?.wearable||{};
  const available=count(wearable.daysWithData)??0;
  const decision=wearable.decision||{};
  const evidence=currentWearableEvidence(wearable);
  const days=evidence.days;
  const supported=evidence.eligible&&days>=2;
  if(!supported){
    return factor('activity','Actividad','insufficient',
      available
        ?'Hay datos de actividad disponibles, pero falta cobertura actual comparable y de origen único; no se interpreta como inactividad.'
        :'Menos de 2 días con datos de actividad recientes; no se interpreta como inactividad.',
      'wearableDailySummaries','limitada');
  }
  const freshness=String(decision.freshness||wearable.freshness||'sin_datos');
  const status=freshness==='reciente'?'green':'yellow';
  return factor(
    'activity','Actividad',status,
    `${days} días actuales confirmados · ${freshness}`,
    'wearableDailySummaries',
    decision.quality||'limitada',
    status==='green'?'Cobertura actual comparable disponible.':'Comprobar actualización del dispositivo; la ausencia de sincronización no implica inactividad.',
  );
}

function evolutionFactor(hub){
  const relevant=arr(hub?.pillars).filter((pillar)=>['strength','volume','iri'].includes(String(pillar?.id||'')));
  const available=relevant.filter((pillar)=>pillar.status!=='insufficient');
  if(!available.length){
    return factor('evolution','Evolución','insufficient','Sin fuerza, volumen o IRI comparables suficientes para valorar evolución.','progressHub','limitada');
  }
  const reviews=available.filter((pillar)=>pillar.status==='review');
  const status=reviews.length?'yellow':'green';
  return factor(
    'evolution',
    'Evolución',
    status,
    reviews.length?`${reviews.map((pillar)=>pillar.label).join(', ')} requiere revisión contextual.`:`${available.length} área${available.length===1?'':'s'} de progreso con evidencia sin señal de revisión.`,
    'progressHub',
    available.length>=2?'alta':'media',
    'La evolución se apoya en señales canónicas y no presume causalidad.',
  );
}

function renewalFactor(crm){
  const renewal=crm?.renewal;
  if(!renewal||renewal.status==='insufficient'){
    return factor(
      'renewal',
      'Renovación',
      'insufficient',
      renewal?.evidence||'No existe evidencia comercial canónica suficiente para clasificar renovación.',
      'crmRenewals',
      'limitada',
      'La ausencia de datos comerciales no se convierte en riesgo de abandono.',
    );
  }
  if(renewal.status==='overdue'){
    const days=finite(renewal.daysToRenewal);
    const elapsed=days===null?null:Math.abs(days);
    return factor(
      'renewal',
      'Renovación',
      'yellow',
      elapsed===null?'Existe una renovación explícitamente vencida.':`Renovación explícita vencida hace ${elapsed} día${elapsed===1?'':'s'}.`,
      'crmRenewals',
      'alta',
      'Requiere revisión humana de continuidad comercial; no implica impago, abandono ni autoriza un mensaje automático.',
    );
  }
  const days=finite(renewal.daysToRenewal);
  const evidence=renewal.status==='upcoming'
    ?days===null?'Existe una renovación próxima registrada explícitamente.':`Renovación explícita prevista en ${Math.max(0,days)} día${days===1?'':'s'}.`
    :renewal.status==='completed'
      ?'La renovación figura explícitamente como confirmada.'
      :'Existe evidencia explícita de renovación vigente.';
  return factor(
    'renewal',
    'Renovación',
    'green',
    evidence,
    'crmRenewals',
    renewal.date?'alta':'media',
    renewal.status==='upcoming'?'Es una señal operativa para seguimiento, no un riesgo automático.':'Sin señal comercial vencida en la evidencia disponible.',
  );
}

function bandFor(factors){
  const byId=new Map(factors.map((item)=>[item.id,item]));
  const adherenceFactor=byId.get('adherence');
  const adherence=adherenceFactor?.requiresVerification?'insufficient':adherenceFactor?.status;
  const cancellations=byId.get('cancellations')?.status;
  if(adherence==='red'||cancellations==='red'||(adherence==='yellow'&&cancellations==='yellow'))return 'red';
  if(factors.some((item)=>item.status==='yellow'))return 'yellow';
  if(factors.filter((item)=>item.status!=='insufficient').length>=2)return 'green';
  return 'insufficient';
}

function actionFor(band,factors){
  const risky=factors.filter((item)=>['red','yellow'].includes(item.status));
  const ids=new Set(risky.map((item)=>item.id));
  if(band==='red')return Object.freeze({title:'Recuperar continuidad',detail:'Contactar al cliente y revisar barreras de agenda, asistencia y continuidad antes de modificar el plan.',primaryArea:'agenda',primaryLabel:'Revisar agenda y contacto'});
  const verifyAdherence=risky.some(item=>item.id==='adherence'&&item.requiresVerification===true);
  if((ids.has('adherence')&&!verifyAdherence)||ids.has('cancellations'))return Object.freeze({title:'Intervenir antes de perder continuidad',detail:'Revisar barreras reales y acordar el siguiente paso con el cliente.',primaryArea:'agenda',primaryLabel:'Revisar continuidad'});
  if(ids.has('renewal'))return Object.freeze({title:'Revisar renovación pendiente',detail:'Confirmar continuidad comercial con el cliente. Una fecha vencida no implica impago ni abandono.',primaryArea:'clientes',primaryLabel:'Abrir clientes'});
  if(ids.has('feedback'))return Object.freeze({title:'Revisar feedback reciente',detail:'Dar contexto humano al feedback antes de decidir cualquier ajuste.',primaryArea:'progreso',primaryLabel:'Abrir Cliente 360'});
  if(ids.has('evolution'))return Object.freeze({title:'Revisar evolución y objetivos',detail:'Contrastar la señal con el cliente y la planificación vigente.',primaryArea:'progreso',primaryLabel:'Revisar progreso'});
  if(ids.has('activity'))return Object.freeze({title:'Comprobar actividad y sincronización',detail:'Verificar si el dato atrasado corresponde a falta de sincronización antes de interpretarlo.',primaryArea:'actividad',primaryLabel:'Revisar actividad'});
  if(verifyAdherence)return Object.freeze({title:'Verificar registros de agenda',detail:'Resolver citas pendientes o evidencia contradictoria antes de valorar la continuidad del cliente.',primaryArea:'agenda',primaryLabel:'Revisar agenda'});
  if(band==='green')return Object.freeze({title:'Mantener seguimiento',detail:'No hay señales de riesgo confirmadas con la evidencia disponible. Mantener la cadencia de seguimiento.',primaryArea:'progreso',primaryLabel:'Ver progreso'});
  return Object.freeze({title:'Completar evidencia',detail:'Registrar más sesiones, feedback o actividad antes de clasificar riesgo.',primaryArea:'progreso',primaryLabel:'Completar seguimiento'});
}

export function buildRetentionHealth(state,clientId,{now=new Date(),summary:providedSummary=null}={}){
  if(!clientId)return null;
  const summary=reusableConfirmedSummary(providedSummary,clientId,28,{now})
    ??computeProgressSummary(state,clientId,{now,days:28});
  if(!summary)return null;
  // Same synchronous render and owner: each window is computed once and
  // shared by the existing alert and Progress Hub engines, never cached globally.
  const summaries={
    d7:computeProgressSummary(state,clientId,{now,days:7}),
    d28:summary,
    d90:computeProgressSummary(state,clientId,{now,days:90}),
  };
  const alerts=deriveAdherenceAlerts(state,clientId,{now,summary,summaries});
  const hub=buildProgressHub(state,clientId,{now,summaries:{
    7:summaries.d7,28:summary,90:summaries.d90,
  }});
  const crm=buildCrmRenewalSummary(state,clientId,{now});
  const factors=Object.freeze([
    adherenceFactor(summary),
    activityFactor(summary),
    feedbackFactor(summary,alerts),
    cancellationFactor(state,clientId,{now}),
    evolutionFactor(hub),
    renewalFactor(crm),
  ]);
  const band=bandFor(factors);
  const evidenceCount=factors.filter((item)=>item.status!=='insufficient').length;
  const riskSignals=Object.freeze(factors.filter((item)=>['red','yellow'].includes(item.status)).map((item)=>item.id));
  const labels={green:'Verde',yellow:'Amarillo',red:'Rojo',insufficient:'Evidencia insuficiente'};
  return Object.freeze({
    clientId,
    generatedAt:parseDateValue(now)?.toISOString()||new Date(now).toISOString(),
    band,
    label:labels[band],
    evidenceCount,
    totalDomains:factors.length,
    riskSignals,
    factors,
    nextAction:actionFor(band,factors),
    requiresCoachDecision:true,
    autoPrescription:false,
    autoMessage:false,
    provenance:'deterministic-confirmed-data',
    note:'Retention Engine prioriza continuidad observable y señales comerciales explícitas, manteniendo la evidencia ausente como insuficiente. No calcula un score numérico, no presume impago y no realiza inferencias clínicas.',
  });
}

export const __retentionHealthInternals=Object.freeze({adherenceFactor,cancellationFactor,feedbackFactor,activityFactor,evolutionFactor,renewalFactor,bandFor,actionFor});
