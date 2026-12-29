import {applyAdaptiveContext} from './adaptive-context.js';
import {generateSessionProposal} from './session-engine.js';
import {exerciseDisplayName} from '../exercises/names.js';
import {normalizeClientModality} from '../domain/modality.js';
import {trainingServiceActive} from '../domain/training-service.js';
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

// Shared professional proposal workflow: preserve each controller's own guards, status and event contracts.
export function createProposalWorkflow({root,store,getCatalog,context,requireCoach,requireVisibleClient,requireActiveTrainingService,values,ensureValidForm,status,emit,escape}){
  async function transferIntelligence(action,button){
    requireCoach();const {state,clientId,role}=context();requireVisibleClient(clientId);
    if(!state.identity?.id||!trainingServiceActive((state.collections.clients||[]).find(item=>item.id===clientId)))throw new Error('M26_TRAINING_SERVICE_NOT_ACTIVE');
    const form=root.querySelector?.('[data-workflow-form="intelligence"]');
    if(!form||String(values(form).proposalClientId||'')!==clientId)throw new Error('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED');
    const intent=action==='transfer-intelligence'?getProposalPreview(form):null;
    const actorId=state.identity.id;
    const current=()=>{const latest=store.getRouteAuthorizationSnapshot?.()||store.getState();const client=(latest.collections.clients||[]).find(item=>item.id===clientId);return latest.identity?.id===actorId&&latest.identity?.role===role&&latest.selectedClientId===clientId&&Boolean(client)&&root.querySelector?.('[data-workflow-form="intelligence"]')===form&&trainingServiceActive(client)&&(!intent||proposalPreviewCurrent(form,intent,latest,root));};
    if((action==='transfer-intelligence'&&!intent)||!current())throw new Error('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED');
    const detail={action,actorId,clientId,proposal:intent?.proposal,scope:button?.dataset?.proposalScope,isCurrent:current};
    status(root,'intelligence',action==='list-intelligence-drafts'?'Consultando borradores de este dispositivo…':'Preparando el borrador independiente…','pending');
    emit(root,'m26:proposal-draft',detail);
    if(!detail.completion)throw new Error('M26_PROPOSAL_DRAFT_UNAVAILABLE');
    const result=await detail.completion;
    if(action==='list-intelligence-drafts'&&current()){
      const list=form.querySelector?.('[data-proposal-draft-list]');if(list)list.innerHTML=renderProposalDraftList(result);
      status(root,'intelligence','Borradores de este dispositivo consultados.','success');
    }else if(action!=='list-intelligence-drafts'&&result===false&&current())throw new Error('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED');
  }
  function generateIntelligence(){
    requireCoach();
    const form=root.querySelector?.('[data-workflow-form="intelligence"]');
    if(!form)throw new Error('M26_INTELLIGENCE_FORM_REQUIRED');
    clearProposalPreview(form);
    ensureValidForm(form);
    const raw=values(form);
    const {clientId,state}=context();
    requireVisibleClient(clientId);
    requireActiveTrainingService(clientId);
    if(raw.proposalClientId&&String(raw.proposalClientId)!==String(clientId))throw new Error('M26_ADAPTIVE_INPUT_CLIENT_MISMATCH');
    const modality=normalizeClientModality(raw.modality);
    if(!modality)throw new Error('M26_INTELLIGENCE_MODALITY_INVALID');
    const ageValue=String(raw.ageYears??'').trim();
    const ageYears=ageValue===''?null:Number(ageValue);
    const coachQuestion=String(raw.coachQuestion||'').trim().slice(0,1200);
    const input=applyAdaptiveContext({
      clientId,
      goal:raw.goal,
      durationMinutes:Number(raw.durationMinutes),
      experience:raw.experience,
      modality,
      ageYears:Number.isFinite(ageYears)?ageYears:null,
      equipment:String(raw.equipment||'').split(/[,;\n]/).map((x)=>x.trim()).filter(Boolean),
      equipmentScope:'session',
      space:raw.space==='limited'?'limited':'unspecified',
      restrictions:[],painAreas:[],contraindications:[],
      coachQuestion,
    },state,clientId);
    const catalog=getCatalog();
    const generated=generateSessionProposal(input,catalog);
    const contextWarnings=[];
    const reason=input.adaptiveContext?.decision?.reason;
    if(reason==='adherence_evidence_pending')contextWarnings.push('La agenda contiene evidencia pendiente; no se reduce la sesión por una supuesta falta de adherencia.');
    if(reason==='historical_recovery_review')contextWarnings.push('El bienestar registrado es histórico o no verificable. Confirma el estado actual antes de ajustar.');
    if(reason==='historical_pain_review')contextWarnings.push('Existe dolor importante registrado anteriormente. Confirma su evolución antes de entrenar.');
    if(!Number.isFinite(ageYears))contextWarnings.push('Sin fecha de nacimiento: no se aplicaron criterios dependientes de la edad.');
    const proposal=Object.freeze({...generated,coachQuestion,contextWarnings:Object.freeze(contextWarnings)});
    const preview=root.querySelector?.('[data-intelligence-preview]');
    if(preview)preview.innerHTML=`${coachQuestion?`<section class="m26-intelligence-brief"><p class="m26-eyebrow">Criterio del entrenador</p><p>${escape(coachQuestion)}</p></section>`:''}${contextWarnings.length?`<section class="m26-notice is-warning"><strong>Contexto incompleto</strong><p>${escape(contextWarnings.join(' '))}</p></section>`:''}<section class="m26-notice is-${proposal.requiresManualReview?'warning':'success'}"><strong>${escape(proposal.exercises.length)} ejercicios propuestos</strong><p>${escape(proposal.estimatedMinutes)} min estimados · ${escape(proposal.structure.type)} · revisión del entrenador obligatoria.</p></section>${renderProposalContext(proposal)}<div class="m26-stack">${proposal.exercises.map((item)=>`<article class="m26-list-card"><div><h3>${escape(exerciseDisplayName(catalog.get(item.exerciseId)||item))}</h3><p>${renderProposalPrescription(item,catalog.get(item.exerciseId)||item)}${item.previousLoad!==null&&item.previousLoad!==undefined?` · carga histórica ${escape(item.previousLoad)} kg`:''}</p><small>${escape(item.loadInstruction||'Carga a revisar por el entrenador')}</small><p>Alternativa: ${escape(exerciseDisplayName(catalog.get(item.alternativeId)||{name_es:'Pendiente de revisar'}))}</p></div></article>`).join('')}</div>`;
    status(root,'intelligence',proposal.requiresManualReview||contextWarnings.length?'Propuesta conservadora: requiere revisión manual.':'Propuesta lista para revisión.',proposal.requiresManualReview||contextWarnings.length?'pending':'success');
    if(preview){rememberProposalPreview(form,proposal,state);preview.insertAdjacentHTML?.('beforeend',renderProposalHandoff());}
    emit(root,'m26:intelligence-proposal',{proposal});
    return proposal;
  }
  return {transferIntelligence,generateIntelligence};
}
