/* Confirmed executions are already scoped to the authenticated client by
 * the canonical data model. Only display completed results, not raw events,
 * private Coach notes, tokens, or unconfirmed work-in-progress. */
import {formatIberfitDate,reportCivilDate} from '../domain/civil-date.js';
import {confirmedSessionExecutionsForClient,sessionExecutionIsCompleted,sessionExecutionCompletionDate,sessionExecutionId} from '../domain/session-execution-truth.js';
import {trainingServiceStatusFrom} from '../domain/training-service.js';
import {evidenceNumber} from '../domain/evidence-signal.js';
const escape=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
const completed=new Set(['completada','completado','completed']);
function safeDate(value){
  return formatIberfitDate(value,{locale:'es-CL',dateStyle:'long',includeTime:false})||'Fecha pendiente';
}
// Read-only history for an ended service. No route, grant or execution is reopened.
// Only the authenticated owner and the reconciled, confirmed canonical rows are used.
export function projectEndedClientTrainingHistory(state,clientId){
  const owner=String(clientId||'').trim();
  const client=(state?.collections?.clients||[]).find(row=>row?.id===owner);
  if(!owner||state?.identity?.role!=='client'||state.identity.clientId!==owner||
    !client||trainingServiceStatusFrom(client)!=='ended')return null;
  const rows=confirmedSessionExecutionsForClient(state,owner);
  return Object.freeze(rows.flatMap(record=>{
    const sources=[record,record?.body].filter(value=>value&&typeof value==='object'&&!Array.isArray(value));
    const owners=sources.flatMap(value=>['clientId','client_id','clienteId','cliente_id'].map(key=>value[key]))
      .filter(value=>value!==undefined&&value!==null&&value!=='');
    if(!owners.length||owners.some(value=>value!==owner)||
      !sessionExecutionIsCompleted(record,{allowDatedFallback:false})||
      sources.some(value=>Array.isArray(value.pendingOperationIds)&&value.pendingOperationIds.length))return [];
    const body=record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)?record.body:record;
    const text=value=>typeof value==='string'?value.trim().slice(0,160):'';
    const title=text(body.sourceSnapshot?.title)||text(body.planSnapshot?.title)||text(body.title)||text(record.title)||'Entrenamiento realizado';
    const completedAt=sessionExecutionCompletionDate(record);
    const date=reportCivilDate(completedAt)?completedAt:null;
    const results=body.results;
    const recordCount=Array.isArray(results)?results.length:results&&typeof results==='object'?Object.keys(results).length:0;
    const sessionRpe=evidenceNumber(body.feedback?.sessionRpe,{min:1,max:10});
    // Do not pass raw execution, results, feedback comments or private notes to the view.
    return [Object.freeze({id:sessionExecutionId(record),title,date,statusRaw:'completed',recordCount,
      body:Object.freeze({completedAt:date,...(sessionRpe!==null?{feedback:Object.freeze({sessionRpe})}:{})})})];
  }));
}
export function renderCompletedSessionHistory(vm,{hideEmpty=false}={}){
  const confirmedEntries=(Array.isArray(vm?.executions)?vm.executions:[])
    .filter(item=>completed.has(String(item?.statusRaw||item?.body?.status||'').toLowerCase()))
    .sort((a,b)=>String(b?.body?.completedAt||b?.date||'')
      .localeCompare(String(a?.body?.completedAt||a?.date||'')));
  const entries=confirmedEntries.slice(0,12);
  // When the current Client has neither published sessions nor any confirmed
  // execution, the introductory empty state already explains what happens next.
  if(hideEmpty&&entries.length===0)return '';
  const titles=new Map((vm?.rc39?.sessionProjections||[])
    .filter(item=>item?.id)
    .map(item=>[String(item.id),String(item.title||'').trim()]));
  const content=entries.map(item=>{
    const body=item?.body&&typeof item.body==='object'?item.body:{};
    const sessionId=String(body.sessionId||'');
    const title=titles.get(sessionId)
      ||String(body.sourceSnapshot?.title||body.planSnapshot?.title||'').trim()
      ||(item?.title&&item.title!=='Registro'?String(item.title):'Entrenamiento realizado');
    const resultRows=body.results;
    const count=Array.isArray(resultRows)?resultRows.length:
      resultRows&&typeof resultRows==='object'?Object.keys(resultRows).length:
      Number.isSafeInteger(item.recordCount)&&item.recordCount>=0?item.recordCount:0;
    const effort=evidenceNumber(body.feedback?.sessionRpe,{min:1,max:10});
    const effortTag=effort!==null
      ?`<span>Esfuerzo percibido ${escape(effort)}/10</span>`:'';
    return `<article class="m26-rc39-history-item" data-m43-completed-session>
      <div><p class="m26-eyebrow">Sesión confirmada</p>
      <h4>${escape(title)}</h4><p>${escape(safeDate(body.completedAt||item.date))}</p></div>
      <div class="m26-rc39-history-item__metrics">
        ${count?`<span>${escape(count)} ${count===1?'registro':'registros'}</span>`:''}${effortTag}
        <span class="m26-badge is-success">Completada</span>
      </div></article>`;
  }).join('');
  return `<section class="m26-panel m26-rc39-history" data-m43-session-history
    aria-label="Historial de entrenamientos">
    <div class="m26-panel-heading"><div><p class="m26-eyebrow">Tu progreso real</p>
    <h3>Sesiones realizadas</h3>
    <p>Entrenamientos finalizados y confirmados en tu expediente.</p>${confirmedEntries.length>12?'<p>Se muestran los 12 entrenamientos confirmados más recientes.</p>':''}</div></div>
    ${content?`<div class="m26-rc39-history-list">${content}</div>`:
      '<p class="m26-rc39-history-empty">Cuando completes una sesión, aparecerá aquí después de confirmarse.</p>'}
  </section>`;
}
