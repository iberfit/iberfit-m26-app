import {escapeHtml as e} from '../platform/html-escape.js';
import {exerciseMeasurementProfile,metricPrescriptionSummary} from '../exercises/measurement-profiles.js';

// This is an estimate based on the proposal, never a measured workout duration.
const REASONS=Object.freeze({unavailable:'sin alternativa compatible en el catálogo',space:'espacio reducido',time:'tiempo disponible',recovery:'contexto de recuperación'});
export function renderProposalContext(proposal){
  const plan=proposal?.rationale?.contextPlan;
  if(!plan)return '';
  const material=Array.isArray(proposal.rationale.equipment)?proposal.rationale.equipment:[];
  const omissions=Array.isArray(plan.omittedPatterns)?plan.omittedPatterns:[];
  return `<section class="m26-panel m26-panel-soft" data-proposal-context aria-label="Contexto de esta propuesta"><div class="m26-panel-heading"><div><p class="m26-eyebrow">Adaptación de la sesión</p><h3>${e(proposal.estimatedMinutes)} min estimados de ${e(plan.requestedMinutes)} disponibles</h3><p>Estimación: 60 s por serie no cardiovascular, tiempo objetivo de cardio e intervalos, descansos entre series, 30 s por cambio de ejercicio, calentamiento (${e(proposal.warmup?.minutes??'—')} min) y vuelta a la calma (${e(proposal.cooldown?.minutes??'—')} min). Revisa el tiempo real y la preparación necesaria antes de publicar.</p></div></div><p><strong>Material de referencia:</strong> ${material.length?e(material.join(', ')):'Sin material confirmado; solo peso corporal.'}</p>${plan.budgetMinutes<plan.requestedMinutes?`<p>Tiempo objetivo ajustado por recuperación: ${e(plan.budgetMinutes)} min.</p>`:''}${plan.reducedVolume?'<p>Se han reducido series para mantener los descansos previstos.</p>':''}${plan.space==='limited'?'<p>Espacio reducido: se excluyen patrones de desplazamiento y salto. El catálogo no certifica dimensiones ni espacio libre; comprueba cada ejercicio y su alternativa.</p>':''}${omissions.length?`<div class="m26-notice is-warning"><strong>Patrones pendientes de revisar</strong><ul>${omissions.map(item=>`<li>${e(item.pattern)} · ${e(REASONS[item.reason]||'revisión profesional')}</li>`).join('')}</ul></div>`:''}<p>Comprueba también el material auxiliar y las restricciones individuales; el catálogo no sustituye la valoración del Coach.</p></section>`;
}
export function clearProposalPreview(form){
  if(form)intents.delete(form);
  const preview=form?.querySelector?.('[data-intelligence-preview]');
  if(preview)preview.innerHTML='';
}

export function renderProposalPrescription(item,exercise){
  const profile=exerciseMeasurementProfile(exercise);
  if(profile.kind==='intervals')return `${e(item.intervalRepetitions)} intervalos · ${e(item.intervalWorkSeconds)} s trabajo · ${e(item.intervalRecoverySeconds)} s recuperación · RPE ${e(item.targetRpe)}`;
  if(profile.cardio)return `${e(metricPrescriptionSummary(item,exercise))} · RPE ${e(item.targetRpe)}`;
  return `${e(item.sets)} series · ${e(item.reps)} · ${e(item.restSeconds)} s descanso · RPE ${e(item.targetRpe)}`;
}

// The DOM contains only an opaque intent. Editing or replacing the form retires it.
const intents=new WeakMap();
export function rememberProposalPreview(form,proposal,state){
 const snapshot=JSON.stringify([...new FormData(form).entries()]);
 const intent=Object.freeze({proposal:structuredClone(proposal),actorId:state.identity?.id,clientId:proposal.clientId,role:state.identity?.role,snapshot});
 intents.set(form,intent);return intent;
}
export function proposalPreviewCurrent(form,intent,state,root){
 return Boolean(form&&intent&&intents.get(form)===intent&&root.querySelector?.('[data-workflow-form="intelligence"]')===form&&state.identity?.id===intent.actorId&&state.identity?.role===intent.role&&state.selectedClientId===intent.clientId&&JSON.stringify([...new FormData(form).entries()])===intent.snapshot);
}
export function getProposalPreview(form){return intents.get(form);}
export function renderProposalHandoff(){return '<div class="m26-panel m26-panel-soft"><p>Transfiere la propuesta al constructor para revisar cada ejercicio y elegir la modalidad. No se publica nada. El borrador será independiente y se guardará solo en este dispositivo.</p><button type="button" class="m26-primary-action" data-workflow-action="transfer-intelligence">Revisar en el constructor</button></div>';}
export function renderProposalRecovery(){return '<section class="m26-panel m26-panel-soft" aria-label="Propuestas guardadas"><h3>Borradores de propuestas en este dispositivo</h3><p>Independientes de los borradores sincronizados del constructor.</p><button type="button" data-workflow-action="list-intelligence-drafts">Ver borradores guardados</button><div data-proposal-draft-list aria-live="polite"></div></section>';}
export function renderProposalDraftList(rows){return rows.length?`<div class="m26-stack">${rows.map(row=>`<article class="m26-list-card"><div><h3>${e(row.title)}</h3><p>${e(row.durationMinutes)} min · ${e(new Date(row.updatedAt).toLocaleString('es-CL',{timeZone:'America/Santiago'}))}</p></div><button type="button" data-workflow-action="recover-intelligence-draft" data-proposal-scope="${e(row.scope)}">Continuar borrador</button></article>`).join('')}</div>`:'<p>No hay borradores de propuestas guardados para este expediente en este dispositivo.</p>';}
