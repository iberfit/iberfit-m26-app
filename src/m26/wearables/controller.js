import {
  parseWearableExportTextAsync,
  summarizeWearableData,
} from './normalization.js';
import {
  wearableProviderDefinition,
  normalizeWearableProvider,
} from './contracts.js';
import {
  wearableZeroCostPolicy,
} from './free-policy.js';
import {
  createWearableBridgeService,
} from './bridge-service.js';
import {
  createWearableRemoteSync,
} from './remote-sync.js';
import {formatSleepDuration} from './duration-format.js';
import {assertWearableClientContinuity,createWearableForegroundSync,createNativeForegroundHeartbeat,isCertifiedNativeAutoSyncSource,runConnected360ForegroundPages,visibleWearableHistoryWrap,wearableManualSyncMessage,summarizeWearableForegroundReceipt} from './foreground-sync.js';
import {
  createConnected360QaNativeChannel,
  isConnected360QaNativeAvailable,
} from './qa-native-channel.js';
import {createConnected360QaImporter} from './qa-native-import.js';
import {createConnected360V46QaImporter} from './v46-qa-import.js';
import {createConnected360V46QaNativeChannel} from './v46-qa-native-channel.js';
import {createConnected360V46ProdNativeChannel,isConnected360ProdNativeAvailable} from './v46-prod-native-channel.js';
import {mountDocumentConsentPanel} from './document-consent-panel.js';
import {createConnected360ProductionSync} from './v46-production-sync.js';
import {formatConnected360ProductionSummary,connected360WorkoutHistory,createConnected360SummaryReader,connected360WorkoutMix,connected360AppleRecentRows,connected360RecentOwnerRows,connected360DualOwnerRecentView,connected360OwnerProviderContinuity,connected360WorkoutDays,connected360TodayRows,connected360FilterActivityRows,connected360ActivitySource,connected360ActivityMetricPresentation,connected360ActivityOverlapRows,connected360ActivityDateCursor,connected360ActivityDatePage,connected360RecentTrainingRows,connected360TrainingArchivePage,connected360SelectedDayTimeline,connected360RecentTimeline,connected360ActivityContinuity} from './v46-production-summary.js';
import {createAppleHealthQaNativeChannel,isAppleHealthQaNativeAvailable} from './apple-qa-native-channel.js';
import {createAppleForegroundQaSync,isAppleForegroundQaAvailable} from './apple-foreground-qa-channel.js';
import {createAppleExerciseCandidateSync,verifyAppleExerciseStatus} from './v53-apple-authorization-contract.js';
import {connected360RecipientDecision,verifyConnected360CoachRecipients,verifyConnected360AppleCoachRecipients,verifyConnected360AppleCoachTrendRecipients,verifyConnected360AndroidCoachDetailRecipients,verifyConnected360AppleCoachDetailRecipients,sameConnected360CoachScope} from './v49-coach-activity-contract.js';
import {confirmedSessionExecutionsForClient,sessionExecutionIsCompleted,sessionExecutionCompletionDate} from '../domain/session-execution-truth.js';
import {unambiguousTrainingRecordOwner} from '../domain/training-operational-truth.js';
import {
  createLatestTaskCoordinator,
} from '../platform/latest-task.js';
import {
  HEALTH_CONNECT_HISTORICAL_CAPABILITIES,
  createHealthConnectHistoricalPlan,
  healthConnectHistoricalMetricKeys,
  healthConnectLocalCivilDate,
} from './historical-acquisition.js';

function escapeHtml(value){
  return String(value??'')
    .replaceAll('&','&amp;')
    .replaceAll('<','&lt;')
    .replaceAll('>','&gt;')
    .replaceAll('"','&quot;')
    .replaceAll("'",'&#039;');
}

function setStatus(root,message,kind='info'){
  const node=root.querySelector?.('[data-wearable-status]');
  if(!node)return;
  node.textContent=message;
  node.dataset.status=kind;
}

function emitDiagnostic(stage,error){
  const raw=String(error?.message||error||'');
  const code=raw.match(/\bM26_[A-Z0-9_:-]{2,120}\b/u)?.[0]
    ||`M26_${String(stage||'wearable')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/gu,'_')
      .replace(/^_+|_+$/gu,'')
      .slice(0,70)}_FAILED`;

  try{
    console.error(`[IBERFIT:${stage}] ${code}`);
  }catch{}

  try{
    globalThis.dispatchEvent?.(
      new CustomEvent(
        'm26:diagnostic',
        {
          detail:Object.freeze({
            stage,
            code,
            status:Number.isInteger(error?.status)
              ?error.status
              :null,
          }),
        },
      ),
    );
  }catch{}

  return code;
}

function context(store){
  // Identity and selected workspace only. This runs on every DOM mutation;
  // cloning the entire authenticated archive blocks physical route paint.
  const state=typeof store.getWorkspaceScopeSnapshot==='function'
    ?store.getWorkspaceScopeSnapshot():store.getState();
  const role=String(state.identity?.role||'').toLowerCase();

  return {
    role,
    clientId:role==='client'
      ?state.identity?.clientId
      :state.selectedClientId,
    // Server-projected immutable auth uid, never a client-editable label.
    ownerId:state.identity?.id??null,
  };
}

function metric(label,value,unit=''){
  return `<div class="m26-field"><span>${escapeHtml(label)}</span><strong>${value===null||value===undefined?'Sin dato':`${escapeHtml(value)}${unit?` ${escapeHtml(unit)}`:''}`}</strong></div>`;
}

function compactMetric(value,unit=''){
  return value===null||value===undefined
    ?null
    :`${value}${unit}`;
}

function wearableContextText(preview){
  if(!preview?.summary)return '';

  const {
    summary,
    providerLabel,
  }=preview;

  const values=[
    [
      'pasos medios',
      compactMetric(summary.metrics.steps),
    ],
    [
      'actividad',
      compactMetric(
        summary.metrics.activeMinutes,
        ' min/día',
      ),
    ],
    [
      'sueño',
      compactMetric(
        formatSleepDuration(summary.metrics.sleepMinutes),
        '/día',
      ),
    ],
    [
      'FC reposo',
      compactMetric(
        summary.metrics.restingHeartRate,
        ' lpm',
      ),
    ],
    [
      summary.vfc?.method?`VFC (${summary.vfc.method.toUpperCase()})`:'VFC',
      compactMetric(
        summary.vfc?.valueMs??summary.metrics.hrvMs,
        ' ms',
      ),
    ],
    [
      'entrenamiento',
      compactMetric(
        summary.metrics.workoutMinutes,
        ' min/día',
      ),
    ],
  ]
    .filter(([,value])=>value!==null)
    .map(([label,value])=>`${label}: ${value}`);

  const reviewState=preview.synchronized===true
    ?'confirmado'
    :'revisado localmente';

  const syncNotice=preview.synchronized===true
    ?''
    :' Datos no sincronizados.';

  return `Contexto de dispositivos ${reviewState} (${providerLabel}, ${summary.daysWithData} día${summary.daysWithData===1?'':'s'}): ${values.length?values.join(' · '):'sin métricas válidas'}.${syncNotice}`;
}

function renderPreview(root,parsed,provider){
  const summary=summarizeWearableData(
    parsed.accepted,
    {days:7},
  );

  const node=root.querySelector?.(
    '[data-wearable-preview]',
  );

  if(!node)return null;

  const providerLabel=
    wearableProviderDefinition(provider)?.label
    ||'Archivo';

  node.innerHTML=`
    <div class="m26-panel-heading">
      <div>
        <p class="m26-eyebrow">Vista previa protegida</p>
        <h3 tabindex="-1" data-wearable-preview-title>
          ${escapeHtml(providerLabel)} ·
          ${summary.daysWithData}
          día${summary.daysWithData===1?'':'s'}
        </h3>
      </div>
      <span class="m26-badge is-neutral">
        ${parsed.accepted.length} aceptados ·
        ${parsed.rejected.length} omitidos
      </span>
    </div>

    <div class="m26-field-grid">
      ${metric('Pasos medios',summary.metrics.steps)}
      ${metric(
        'Minutos activos',
        summary.metrics.activeMinutes,
        'min',
      )}
      ${metric(
        'Sueño medio',
        formatSleepDuration(summary.metrics.sleepMinutes),
      )}
      ${metric(
        'FC reposo media',
        summary.metrics.restingHeartRate,
        'lpm',
      )}
      ${metric(
        summary.vfc?.method?`VFC media (${summary.vfc.method.toUpperCase()})`:'VFC · Variabilidad de la frecuencia cardíaca',
        summary.vfc?.valueMs??summary.metrics.hrvMs,
        'ms',
      )}
      ${metric(
        'Entrenamiento',
        summary.metrics.workoutMinutes,
        'min',
      )}
    </div>

    <p class="m26-notice">
      Revisa el resumen antes de incorporarlo.
      El archivo original no se almacena.
      Elegir ${escapeHtml(providerLabel)} identifica únicamente el origen del archivo: no conecta ningún dispositivo ni activa una sincronización automática.
      Al seleccionar «Autorizar e incorporar», permites guardar en IBERFIT las métricas mostradas de esta fuente.
      Puedes desconectarla o eliminar esos datos desde Ajustes.
    </p>

    <div class="m26-action-grid m26-wearable-preview-actions">
      <button
        type="button"
        class="m26-primary-action"
        data-wearable-action="confirm-import"
      >
        Autorizar e incorporar
      </button>

      <button
        type="button"
        data-wearable-action="use-in-checkin"
      >
        Añadir al bienestar
      </button>

      <button
        type="button"
        data-wearable-action="download-summary"
      >
        Descargar resumen
      </button>

      <button
        type="button"
        data-wearable-action="clear-preview"
      >
        Descartar
      </button>
    </div>
  `;

  node.hidden=false;

  node
    .querySelector?.('[data-wearable-preview-title]')
    ?.focus?.({preventScroll:false});

  return {
    provider,
    providerLabel,
    summary,
    records:parsed.accepted.map((record)=>
      structuredClone(record)
    ),
    acceptedCount:parsed.accepted.length,
    rejectedCount:parsed.rejected.length,
    generatedAt:new Date().toISOString(),
    synchronized:false,
  };
}

function downloadJson(data,fileName){
  const blob=new Blob(
    [JSON.stringify(data,null,2)],
    {type:'application/json'},
  );

  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');

  link.href=url;
  link.download=fileName;
  link.rel='noopener';
  link.click();

  setTimeout(
    ()=>URL.revokeObjectURL(url),
    0,
  );
}

function downloadTemplate(){
  const rows=[
    {
      date:new Date().toISOString().slice(0,10),
      steps:7500,
      activeMinutes:42,
      sleepMinutes:450,
      restingHeartRate:58,
      hrvMs:48,
      vfcMethod:'rmssd',
      activeEnergyKcal:520,
      workoutMinutes:35,
      quality:'media',
    },
  ];

  downloadJson(
    {records:rows},
    'iberfit-plantilla-dispositivos.json',
  );
}

function setFormBusy(form,busy){
  form?.setAttribute?.(
    'aria-busy',
    String(Boolean(busy)),
  );

  for(
    const control of
    form?.querySelectorAll?.(
      'button,input,select',
    )||[]
  ){
    control.disabled=Boolean(busy);
  }
}

function friendlyError(code){
  if(/(?:APPLE_QA|HEALTH)_LOCAL_APPROVAL_EXPIRED/u.test(code)){
    return 'La autorización local caducó. Vuelve a pulsar «Permitir UNA lectura» en la aplicación de pruebas.';
  }
  if(/CONNECTED360_(?:SCOPE_EXPANSION_REQUIRES_REVOKE|IMPORT_SCOPE_FORBIDDEN)/u.test(code)){
    return 'Este archivo solicita nuevas métricas. Desconecta la fuente y vuelve a autorizarla con los permisos actualizados.';
  }
  if(/CONNECTED360_(?:CONSENT_VERSION_CONFLICT|GRANT_REVOKED|GRANT_STALE|CONSENT_REVOKED)/u.test(code)){
    return 'La autorización ha cambiado o se revocó desde otro dispositivo. Revisa la fuente y confirma de nuevo solo si quieres volver a compartirla.';
  }
  if(/CONNECTED360_ONLINE_REAUTHORIZE_REQUIRED/u.test(code)){
    return 'Para conceder permisos nuevos necesitas conexión. El archivo sigue bajo tu control.';
  }
  if(/SUPERSEDED|ABORTED/.test(code)){
    return 'La revisión anterior se canceló sin guardar datos.';
  }

  if(/TOO_LARGE/.test(code)){
    return 'El archivo supera el límite de 5 MB.';
  }

  if(/TOO_MANY_ROWS/.test(code)){
    return 'El archivo supera el límite de 10.000 registros.';
  }

  if(/REQUIRED/.test(code)){
    return 'Selecciona un archivo normalizado JSON o CSV.';
  }

  if(/NATIVE_BRIDGE|HEALTH_CONNECT/.test(code)){
    return 'Health Connect estará disponible desde la aplicación Android IBERFIT.';
  }

  return 'No fue posible completar la operación wearable.';
}

function supersededError(error){
  const next=error instanceof Error
    ?error
    :new Error(
      String(
        error
        ||'M26_WEARABLE_IMPORT_SUPERSEDED',
      ),
    );

  next.m26Silent=true;
  return next;
}

export function mountConnected360CoachSharingPanel(wrap,{provider,clientId,stillCurrent,getToken,transport,longitudinal=false,detail=false}={}){
    const apple=provider==='apple_health';
    if(typeof longitudinal!=='boolean'||typeof detail!=='boolean'||(longitudinal&&detail)||(longitudinal&&!apple))throw Error('M26_COACH_SHARING_PURPOSE_INVALID');
    if(!['apple_health','health_connect'].includes(provider))throw Error('M26_COACH_SHARING_PROVIDER_INVALID');
    if(apple&&transport.connected360AppleCandidateAvailable?.()!==true)throw Error('M26_V56_CANDIDATE_DISABLED');
    if(detail&&!apple&&transport.connected360AndroidDetailCandidateAvailable?.()!==true)throw Error('M26_V60_CANDIDATE_DISABLED');
    const readRemote=detail?(apple?transport.connected360AppleCandidateCoachDetailRecipients:transport.connected360AndroidCandidateCoachDetailRecipients):longitudinal?transport.connected360AppleCandidateCoachTrendRecipients:apple?transport.connected360AppleCandidateCoachRecipients:transport.connected360ProductionCoachRecipients;
    const writeRemote=detail?(apple?transport.setConnected360AppleCandidateCoachDetailConsent:transport.setConnected360AndroidCandidateCoachDetailConsent):longitudinal?transport.setConnected360AppleCandidateCoachTrendConsent:apple?transport.setConnected360AppleCandidateCoachConsent:transport.setConnected360ProductionCoachConsent;
    if(typeof readRemote!=='function'||typeof writeRemote!=='function')throw Error('M26_COACH_SHARING_UNAVAILABLE');
    const document=wrap.ownerDocument;
    const panel=document.createElement('section');
    if(detail){if(apple)panel.dataset.qaAppleCoachDetailSharing='true';else panel.dataset.qaAndroidCoachDetailSharing='true';}else if(longitudinal)panel.dataset.qaAppleCoachTrendSharing='true';else if(apple)panel.dataset.qaAppleCoachSharing='true';else panel.dataset.prodConnected360CoachSharing='true';
    const title=document.createElement('h4');title.textContent=detail?(apple?"Compartir entrenamientos individuales · Apple Salud (QA)":"Compartir entrenamientos individuales · Health Connect (QA)"):longitudinal?"Compartir tendencias de Apple Salud · QA":apple?'Compartir actividad de Apple Salud · QA':'Compartir actividad con mi entrenador';
    const description=document.createElement('p');
    description.textContent=detail?(apple?"Permiso independiente para compartir entrenamientos de Apple Salud de los últimos 30 días: fecha, hora, deporte, duración y distancia. Solo registros de la autorización vigente. No incluye biometría, rutas ni informes. Retirar el permiso no borra tu historial.":"Permiso independiente para compartir entrenamientos de Health Connect de los últimos 30 días: fecha, hora, deporte, duración total y distancia. Solo registros de la autorización vigente. No incluye biometría, rutas ni informes. Retirar el permiso no borra tu historial."):longitudinal?"Permiso independiente para comparar días y disciplinas de Apple Salud en dos periodos de hasta 365 días cada uno (hasta 730 días en total). Solo registros de la autorización vigente. No incluye biometría, rutas ni publicación de informes.":apple?"Puedes compartir los días y tipos de deporte de Apple Salud de los últimos 7 días con el entrenador que elijas. No incluye frecuencia cardíaca, distancia, rutas ni informes. Retirar el permiso no borra tu historial.":"Puedes compartir los días y tipos de deporte de Health Connect de los últimos 7 días con el entrenador que elijas. No incluye frecuencia cardíaca, distancia, rutas ni informes. Retirar el permiso no borra tu historial.";
    const status=document.createElement('p');status.setAttribute('role','status');
    const content=document.createElement('div');
    const open=document.createElement('button');open.type='button';open.textContent=detail?"Gestionar permiso de entrenamientos individuales":longitudinal?"Gestionar permisos de tendencias":'Gestionar permisos del entrenador';
    panel.className='m26-panel m26-panel-soft';
    open.className='m26-primary-action';
    panel.append(title,description,open,status,content);wrap.append(panel);
    let busy=false,retired=false,controller=null;
    const active=()=>!retired&&stillCurrent()&&panel.isConnected&&(!apple||transport.connected360AppleCandidateAvailable?.()===true)&&(!detail||apple||transport.connected360AndroidDetailCandidateAvailable?.()===true);
    const retire=()=>{if(retired)return;retired=true;controller?.abort();controller=null;content.replaceChildren();status.textContent='';panel.remove();};
    function button(label,handler){
      const el=document.createElement('button');el.type='button';el.textContent=label;
      el.addEventListener('click',()=>{if(active()&&!busy&&el.isConnected&&content.contains(el))void handler();});
      return el;
    }
    function renderRecipients(value){
      const verified=(detail?(apple?verifyConnected360AppleCoachDetailRecipients:verifyConnected360AndroidCoachDetailRecipients):longitudinal?verifyConnected360AppleCoachTrendRecipients:apple?verifyConnected360AppleCoachRecipients:verifyConnected360CoachRecipients)(value,{clientId});
      content.replaceChildren();
      if(!verified.recipients.length){status.textContent='No hay entrenadores disponibles para compartir actividad.';return;}
      status.textContent='Selecciona el permiso que quieras gestionar.';
      for(const recipient of verified.recipients){
        const row=document.createElement('section');
        const name=document.createElement('strong');name.textContent=recipient.displayName;
        const state=document.createElement('p');
        state.textContent=recipient.effective?'Acceso activo':recipient.recorded?'Permiso registrado; acceso no activo':'Sin permiso';
        row.append(name,state);
        function confirm(allow){
          if(!active())return;
          const confirmation=document.createElement('p');
          confirmation.textContent=detail?(allow?(apple?"Confirma el acceso de este entrenador al detalle de entrenamientos de Apple Salud de los últimos 30 días. Los otros permisos no cambian.":"Confirma el acceso de este entrenador al detalle de entrenamientos de Health Connect de los últimos 30 días. Los otros permisos no cambian."):"Confirma la retirada del permiso de entrenamientos individuales. No cambia los otros permisos ni se borra tu historial."):longitudinal?(allow?"Confirma el acceso de este entrenador a las comparaciones de Apple Salud de hasta 730 días. El permiso semanal no cambia.":"Confirma la retirada del permiso de tendencias. No cambia el permiso semanal ni se borra tu historial."):apple?(allow?"Confirma que quieres compartir los datos de Apple Salud con este entrenador.":"Confirma que quieres retirar el permiso de Apple Salud sin borrar tu historial."):(allow?'Confirma que quieres compartir estos datos con este entrenador.':'Confirma que quieres retirar este permiso sin borrar tu historial.');
          row.replaceChildren(name,state,confirmation,
            button(allow?'Confirmar permiso':'Confirmar retirada',()=>write(recipient,allow)),
            button('Cancelar',()=>renderRecipients(verified)));
        }
        if(recipient.eligible&&!recipient.effective)row.append(button('Autorizar actividad compartida',()=>confirm(true)));
        if(recipient.recorded)row.append(button('Retirar permiso',()=>confirm(false)));
        content.append(row);
      }
    }
    async function load(){
      if(!active()||busy)return;
      busy=true;controller=new AbortController();open.disabled=true;content.replaceChildren();status.textContent='Consultando permisos…';
      try{
        const token=await getToken();if(!active())return;
        const value=await readRemote.call(transport,token,clientId,{signal:controller.signal});
        if(active())renderRecipients(value);
      }catch{if(active())status.textContent='No se pudieron consultar los permisos. Vuelve a intentarlo.';}
      finally{controller=null;busy=false;if(active())open.disabled=false;else retire();}
    }
    async function write(recipient,allow){
      if(!active()||busy)return;
      busy=true;controller=new AbortController();open.disabled=true;content.replaceChildren();
      status.textContent='Guardando tu decisión…';
      try{
        const decision=connected360RecipientDecision(recipient,allow,{confirmed:true});
        const token=await getToken();if(!active())return;
        await writeRemote.call(transport,token,decision,{confirmed:true,signal:controller.signal});
        if(active())status.textContent='Decisión guardada. Consulta el estado actualizado del permiso.';
      }catch{if(active())status.textContent='No se pudo confirmar el cambio. Consulta el estado antes de volver a intentarlo.';}
      finally{controller=null;busy=false;if(active())open.disabled=false;else retire();}
    }
    open.addEventListener('click',()=>void load());
    return Object.freeze({panel,provider,active,retire});
  }

// Owner-only longitudinal view. One bounded read per deliberate action.
// Do not turn historical observations into current readiness or coach consent.
export function mountConnected360AppleTrendsPanel(wrap,{clientId,stillCurrent,getToken,transport,readProfessional=null,setTimer=setTimeout,clearTimer=clearTimeout}={}){
 const professional=typeof readProfessional==='function';
 if(transport?.connected360AppleCandidateAvailable?.()!==true
  ||(professional?typeof transport.connected360AppleCandidateCoachTrends!=='function':typeof transport.connected360AppleCandidateOwnerTrends!=='function'))
  throw Error('M26_V57_CANDIDATE_DISABLED');
 const document=wrap.ownerDocument,panel=document.createElement('section');
 if(professional)panel.dataset.qaAppleCoachTrends='true';else panel.dataset.qaAppleTrends='true';
 const element=(tag,copy)=>{const node=document.createElement(tag);node.textContent=copy;return node;};
 const title=element('h4',professional?"Tendencias deportivas compartidas · Apple Salud (QA)":'Tendencias de Apple Salud · QA');
 const intro=element('p','Compara días con actividad registrada en periodos de igual duración. No se incluye el día de hoy.');
 const label=element('label','Elige el periodo de comparación');
 const select=document.createElement('select');
 for(const [days,copy] of [[7,'7 días'],[28,'28 días'],[90,'90 días'],[365,'365 días']]){
  const option=element('option',copy);option.value=String(days);select.append(option);
 }
 select.value='28';label.append(select);
 const action=element('button','Consultar tendencias');action.type='button';
 const status=element('p','');status.setAttribute('role','status');
 const content=document.createElement('div');
 const boundary=element('small',professional?"Los días sin registros no demuestran descanso. Solo se muestran observaciones autorizadas de la conexión vigente; no son sesiones confirmadas ni un diagnóstico de recuperación.":"Esta vista del historial es privada. Los días sin registros no demuestran descanso.");
 panel.append(title,intro,label,action,status,content,boundary);wrap.append(panel);
 let retired=false,epoch=0,abort=null,leaseTimer=null;
 const active=()=>!retired&&panel.isConnected&&stillCurrent()&&transport.connected360AppleCandidateAvailable?.()===true;
 function clear(){
  epoch++;abort?.abort();abort=null;if(leaseTimer!==null){clearTimer(leaseTimer);leaseTimer=null;}content.replaceChildren();status.textContent='';action.disabled=false;
 }
 function retire(){if(retired)return;retired=true;clear();panel.remove();}
 function metric(parent,caption,count){
  const row=document.createElement('p');row.append(element('span',caption),element('strong',': '+String(count)));parent.append(row);
 }
 function render(view,days){
  if(view?.provider!=='apple_health'||view.windowDays!==days||view.coverage!=='observed-only'||view.automaticPlanChange!==false||view.periods?.length!==2||(professional?view.purpose!=='coaching-apple-trends-v1':Object.hasOwn(view,'purpose')))throw Error('M26_V57_VIEW_INVALID');
  const [recent,previous]=view.periods;
  for(const [period,heading] of [[recent,'Periodo reciente'],[previous,'Periodo anterior']]){
   const section=document.createElement('section');
   section.append(element('h5',heading),element('p',period.periodStart+' — '+period.periodEnd));
   metric(section,'Días con actividad registrada',period.observedDays);
   if(!professional){
    metric(section,'Solo registros de autorización vigente',period.currentOnlyDays);
    metric(section,'Solo registros de autorizaciones anteriores',period.retainedOnlyDays);
    metric(section,'Registros de ambas autorizaciones',period.mixedDays);
   }
   content.append(section);
  }
  const sports=new Map();
  for(const [index,period] of view.periods.entries())for(const row of period.disciplines){
   if(!sports.has(row.sport))sports.set(row.sport,[0,0]);
   sports.get(row.sport)[index]=row.observedDays;
  }
  if(!sports.size){status.textContent='Sin registros en los periodos consultados.';return;}
  const names={running:'Carrera',cycling:'Ciclismo',walking:'Caminata',strength:'Fuerza',hiit:'HIIT',swimming:'Natación',other:'Otro entrenamiento'};
  const table=document.createElement('table');
  table.append(element('caption','Actividad registrada por disciplina'));
  const head=document.createElement('thead'),header=document.createElement('tr');
  for(const copy of ['Disciplina','Periodo reciente','Periodo anterior']){
   const cell=element('th',copy);cell.setAttribute('scope','col');header.append(cell);
  }
  head.append(header);table.append(head);
  const body=document.createElement('tbody');
  for(const [sport,counts] of sports){
   const row=document.createElement('tr'),name=element('th',names[sport]);name.setAttribute('scope','row');
   row.append(name,...counts.map(count=>element('td',String(count))));body.append(row);
  }
  table.append(body);content.append(table);status.textContent='';
 }
 select.addEventListener('change',clear);
 action.addEventListener('click',async()=>{
  if(!active()||action.disabled)return;
  clear();const request=epoch,days=Number(select.value),controller=new AbortController();abort=controller;
  const live=()=>active()&&request===epoch&&!controller.signal.aborted;
  action.disabled=true;status.textContent='Consultando tendencias…';
  try{
   if(![7,28,90,365].includes(days))throw Error('M26_V57_PERIOD_INVALID');
   let view;
   if(professional)view=await readProfessional(days,live,{signal:controller.signal});
   else{
    const token=await getToken();if(!live())return;
    view=await transport.connected360AppleCandidateOwnerTrends(token,clientId,days,{signal:controller.signal});
   }
   if(live()){
    render(view,days);
    if(professional)leaseTimer=setTimer(()=>{if(request===epoch)clear();},30000);
   }
  }catch{if(live()){content.replaceChildren();status.textContent=professional?"No se pudieron consultar las tendencias autorizadas. Comprueba el permiso específico y vuelve a intentarlo.":'No se pudieron consultar las tendencias. Puedes reintentar.';}}
  finally{if(request===epoch){abort=null;if(active())action.disabled=false;else retire();}}
 });
 return Object.freeze({panel,provider:'apple_health',active,clear,retire});
}

// Demand-only professional activity detail. Retire all visible data on scope
// change, failure or lease expiry; no health cache and no background reads.
export function mountConnected360AppleCoachDetailPanel(wrap,options={}){
 return mountConnected360CoachDetailPanel(wrap,{...options,provider:'apple_health'});
}
export function mountConnected360AndroidCoachDetailPanel(wrap,options={}){
 return mountConnected360CoachDetailPanel(wrap,{...options,provider:'health_connect'});
}
function mountConnected360CoachDetailPanel(wrap,{provider,stillCurrent,readProfessional,transport,setTimer=setTimeout,clearTimer=clearTimeout}={}){
 const apple=provider==='apple_health';
 const available=()=>apple?transport?.connected360AppleCandidateAvailable?.()===true:transport?.connected360AndroidDetailCandidateAvailable?.()===true;
 const read=apple?transport?.connected360AppleCandidateCoachActivityPage:transport?.connected360AndroidCandidateCoachActivityPage;
 const purpose=apple?'coaching-apple-activity-detail-v1':'coaching-health-connect-activity-detail-v1';
 if(!available()||typeof read!=='function'||typeof readProfessional!=='function'||typeof stillCurrent!=='function')throw Error('M26_V59_CANDIDATE_DISABLED');
 const document=wrap.ownerDocument,panel=document.createElement('section');
 if(apple)panel.dataset.qaAppleCoachActivityDetail='true';else panel.dataset.qaAndroidCoachActivityDetail='true';
 const el=(tag,copy='')=>{const node=document.createElement(tag);node.textContent=copy;return node;};
 const button=copy=>{const node=el('button',copy);node.type='button';return node;};
 const open=button("Consultar entrenamientos individuales"),previous=button("Página anterior"),next=button("Página siguiente");
 const status=el('p');status.setAttribute('role','status');
 const content=el('div'),nav=el('div');nav.append(previous,next);
 panel.append(el('h4',apple?"Entrenamientos individuales compartidos · Apple Salud (QA)":"Entrenamientos individuales compartidos · Health Connect (QA)"),el('p',"Actividad autorizada de los últimos 30 días. Los ritmos son estimaciones; no son sesiones confirmadas de IBERFIT."),open,status,content,nav);wrap.append(panel);
 let retired=false,epoch=0,abort=null,timer=null,trail=[],cursor=null,following=null;
 const active=()=>!retired&&panel.isConnected&&stillCurrent()&&available();
 const controls=()=>{const busy=abort!==null;open.disabled=busy;previous.disabled=busy||!trail.length;next.disabled=busy||following===null;};
 const clear=()=>{epoch++;abort?.abort();abort=null;if(timer!==null){clearTimer(timer);timer=null;}trail=[];cursor=null;following=null;content.replaceChildren();status.textContent='';controls();};
 const retire=()=>{if(retired)return;retired=true;clear();panel.remove();};
 function render(page,target){
  if(page?.provider!==provider||page.purpose!==purpose||page.coverage!=='partial'||!Array.isArray(page.rows)||page.rows.length>20||!Object.hasOwn(page,'nextCursor'))throw Error('M26_V59_VIEW_INVALID');
  for(const row of page.rows){
   if(row?.provider!==provider||row.source!=='imported'||row.authorizationState!=='current'||typeof row.dayKey!=='string'||typeof row.dayLabel!=='string'||typeof row.label!=='string'||typeof row.dayDetail!=='string')throw Error('M26_V59_VIEW_INVALID');
  }
  const groups=renderProductionWorkoutDays(document,page.rows,target?.startedAt??null);
  if(page.rows.length&&!groups.length)throw Error('M26_V59_VIEW_INVALID');
  content.replaceChildren(...groups);
  status.textContent=page.rows.length?"Entrenamientos autorizados disponibles.":"No hay entrenamientos individuales autorizados en esta página.";
 }
 async function load(target,history){
  if(!active()||abort)return;
  clear();const request=epoch,controller=new AbortController();abort=controller;controls();
  const live=()=>request===epoch&&active()&&!controller.signal.aborted;
  status.textContent="Consultando entrenamientos individuales…";
  try{
   const page=await readProfessional(target,live,{signal:controller.signal});
   if(!live())return;
   render(page,target);trail=history;cursor=target;following=page.nextCursor;
   timer=setTimer(()=>{if(request===epoch)clear();},30000);
  }catch{if(live()){clear();status.textContent="No se pudieron consultar los entrenamientos autorizados. Comprueba el permiso específico y vuelve a intentarlo.";}}
  finally{if(request===epoch){abort=null;if(active())controls();else clear();}}
 }
 open.addEventListener('click',()=>void load(null,[]));
 previous.addEventListener('click',()=>{if(trail.length)void load(trail[trail.length-1],trail.slice(0,-1));});
 next.addEventListener('click',()=>{if(following!==null)void load(following,[...trail,cursor]);});
 controls();return Object.freeze({panel,provider,active,clear,retire});
}

// Deliberate certification only; native DEBUG requires one-shot local approval.
export function mountConnected360AppleExerciseQaPanel(wrap,{transport,native,getIdentity,getToken,stillCurrent,foreground=null}={}){
 if(!wrap?.ownerDocument||transport?.connected360AppleCandidateAvailable?.()!==true||native?.available?.()!==true
  ||!['connected360AppleCandidateStatus','authorizeConnected360AppleCandidate','importConnected360AppleCandidate','connected360AppleCandidateHistory'].every(k=>typeof transport[k]==='function')
  ||typeof stillCurrent!=='function'||!stillCurrent())return null;
 const document=wrap.ownerDocument,panel=document.createElement('section');
 panel.dataset.qaAppleExerciseImport='true';
 const el=(tag,copy)=>{const n=document.createElement(tag);if(copy!==undefined)n.textContent=copy;return n;};
 const status=el('p');status.setAttribute('role','status');
 const content=el('div'),check=el('input');check.type='checkbox';
 const navigation=el('div'),previous=el('button','Anterior'),next=el('button','Siguiente');
 previous.type=next.type='button';navigation.hidden=true;navigation.append(previous,next);
 let historyCursor=null,previousCursors=[],nextCursor=null;
 const clearHistory=()=>{historyCursor=null;previousCursors=[];nextCursor=null;content.replaceChildren();navigation.hidden=true;};
 const label=el('label');label.append(check,el('span','Autorizo guardar las actividades del dispositivo de certificación en esta cuenta de pruebas.'));
 const consent=el('button','Registrar permiso de actividades (QA)'),sync=el('button',foreground?'Sincronizar ahora (QA)':'Importar actividades (QA)'),history=el('button','Consultar historial guardado (QA)');
 for(const button of [consent,sync,history])button.type='button';
 consent.disabled=true;
 panel.append(el('h4','Certificación de actividad Apple Salud'),el('p',foreground?'Solo Canary y cuenta de pruebas. Autoriza la actividad en el iPhone y el permiso de IBERFIT. La sincronización se inicia al abrir o recuperar la conexión, sin lecturas en segundo plano.':'Solo Canary y cuenta de pruebas autorizada. Autoriza la prueba local de historial en el iPhone. El permiso de IBERFIT es independiente. No es sincronización automática de producción.'),label,consent,sync,history,status,content,navigation);
 wrap.append(panel);
 let retired=false,epoch=0,abort=null,refreshPending=false;
 const expected=getIdentity();
 const active=()=>{
  const current=getIdentity();
  return !retired&&panel.isConnected&&stillCurrent()&&transport.connected360AppleCandidateAvailable?.()===true&&native.available?.()===true
   &&expected?.role==='client'&&current?.role==='client'&&Boolean(expected.ownerId)&&Boolean(expected.clientId)
   &&expected.ownerId===current.ownerId&&expected.clientId===current.clientId;
 };
 const coordinator=foreground?null:createAppleExerciseCandidateSync({transport,native,getIdentity,getToken,canRun:active});
 const controls=busy=>{
  consent.disabled=busy||!check.checked;sync.disabled=history.disabled=check.disabled=busy;
  previous.disabled=busy||previousCursors.length===0;next.disabled=busy||nextCursor===null;
 };controls(false);
 const retire=()=>{if(retired)return;retired=true;refreshPending=false;epoch++;abort?.abort();abort=null;if(coordinator)coordinator.destroy();clearHistory();panel.remove();};
 const run=async(work)=>{
  if(!active()||abort)return;
  const request=++epoch,controller=new AbortController();abort=controller;controls(true);
  const live=()=>active()&&epoch===request&&!controller.signal.aborted;
  try{await work({signal:controller.signal,live});}
  catch{if(live()){status.textContent='No se pudo confirmar la operación. Revisa los permisos y reintenta; los registros ya guardados se conservan.';}}
  finally{if(epoch===request){abort=null;if(active()){controls(false);if(refreshPending){refreshPending=false;void loadHistory(null,[]);}}else retire();}}
 };
 check.addEventListener('change',()=>controls(Boolean(abort)));
 consent.addEventListener('click',()=>run(async({signal,live})=>{
  if(!check.checked)return;
  check.checked=false;status.textContent='Comprobando el permiso del servidor…';
  const token=await getToken();if(!live())return;
  const current=verifyAppleExerciseStatus(await transport.connected360AppleCandidateStatus(token,{signal}));if(!live())return;
  if(!current.authorized){
   const freshToken=await getToken();if(!live())return;
   await transport.authorizeConnected360AppleCandidate(freshToken,current,{confirmed:true,signal});if(!live())return;
  }
  status.textContent=foreground?'Permiso de actividades registrado. Autoriza la actividad en el iPhone para iniciar la sincronización al abrir.':'Permiso de actividades registrado. Autoriza la lectura local de historial en el iPhone antes de importar.';
  if(foreground)void foreground.trigger({force:true}).catch(()=>{});
 }));
 async function readHistory({signal,live},cursor=null,trail=[]){
  const token=await getToken();if(!live())return;
  const page=await transport.connected360AppleCandidateHistory(token,cursor,{signal});if(!live())return;
  if(!Array.isArray(page?.rows)||!Object.hasOwn(page,'nextCursor'))throw Error('M26_V55_APPLE_HISTORY_INVALID');
  const nodes=connected360WorkoutDays(page.rows,{beforeStartedAt:cursor?.startedAt??null}).map(day=>{
   const group=el('section'),list=el('ul');group.append(el('h5',day.label+(day.continued?' · continuación':'')));
   for(const row of day.rows)list.append(el('li',row.label+' · '+row.dayDetail+(row.authorizationState==='retained'?' · Registro conservado':'')));
   group.append(list);return group;
  });
  content.replaceChildren(...nodes);
  historyCursor=cursor;previousCursors=trail;nextCursor=page.nextCursor;
  navigation.hidden=!previousCursors.length&&nextCursor===null;
  status.textContent=nodes.length?'Actividades guardadas en la cuenta de pruebas.':'No hay actividades guardadas disponibles.';
 }
 function loadHistory(cursor,trail){
  return run(async args=>{status.textContent='Consultando historial guardado…';await readHistory(args,cursor,trail);});
 }
 history.addEventListener('click',()=>loadHistory(null,[]));
 previous.addEventListener('click',()=>{if(previousCursors.length)return loadHistory(previousCursors.at(-1),previousCursors.slice(0,-1));});
 next.addEventListener('click',()=>{if(nextCursor!==null)return loadHistory(nextCursor,[...previousCursors,historyCursor]);});
 sync.addEventListener('click',()=>run(async({signal,live})=>{
  clearHistory();status.textContent='Importando actividades autorizadas…';
  const result=foreground?await foreground.trigger({force:true}):await runConnected360ForegroundPages({runPage:()=>coordinator.runPage({signal}),canRun:live,signal});
  if(!live())return;
  if(result?.ok!==true){status.textContent='No se ha iniciado la importación. Comprueba el permiso del servidor y la autorización local.';return;}
  refreshPending=false; // This explicit read covers the completed sweep.
  await readHistory({signal,live});if(!live())return;
  if(result.workoutHistoryPending)status.textContent+=' Quedan páginas por importar; continúa mientras siga vigente la autorización local.';
 }));
 const refreshAfterSync=()=>{if(!foreground||!active())return;if(abort){refreshPending=true;return;}void loadHistory(null,[]);};
 return Object.freeze({panel,provider:'apple_health',active,retire,refreshAfterSync});
}

// Presentation-only view of the existing authorized activity rows.
// No cross-source totals, inferred workout completion or new data reads.
export function renderProductionWorkoutDays(document,rows,beforeStartedAt=null){
  return renderWorkoutDaysWithOverlap(document,rows,beforeStartedAt,new Set(connected360ActivityOverlapRows(rows)));
}

// The overlap context belongs to the authorized page, not its filtered subset.
function renderWorkoutDaysWithOverlap(document,rows,beforeStartedAt,overlaps){
  return connected360WorkoutDays(rows,{beforeStartedAt}).map(day=>{
    const group=document.createElement('section');
    group.dataset.prodConnected360Day=day.dayKey;
    group.className='m26-activity-day';
    const heading=document.createElement('h5');
    const date=document.createElement('time');
    date.setAttribute('datetime',day.dayKey);
    date.textContent=day.label;
    heading.append(date);
    if(day.continued)heading.append(document.createTextNode(' · continuación'));
    const list=document.createElement('ul');
    list.className='m26-activity-day-list';
    list.setAttribute('role','list');
    for(const row of day.rows){
      const item=document.createElement('li');
      item.className='m26-activity-entry';
      item.dataset.activityOrigin=row.source==='iberfit'?'confirmed':'imported';
      const label=document.createElement('strong');
      label.textContent=row.label;
      const detail=document.createElement('p');
      detail.className='m26-activity-entry-detail';
      detail.textContent=row.dayDetail;
      const source=document.createElement('small');
      source.className='m26-activity-entry-source';
      source.textContent=row.source==='iberfit'?'Entrenamiento IBERFIT confirmado':row.provider==='apple_health'?'Actividad importada · Apple Salud':'Actividad importada · Health Connect';
      const titleRow=document.createElement('div');
      titleRow.className='m26-activity-entry-heading';
      titleRow.append(label,detail);
      item.append(titleRow);
      const display=connected360ActivityMetricPresentation(row);
      if(display){
        detail.textContent=display.time;
        titleRow.dataset.activityClock='observed';
        const metrics=document.createElement('dl');
        metrics.className='m26-activity-metrics';
        for(const metric of display.metrics){
          const pair=document.createElement('div');
          const name=document.createElement('dt');
          name.textContent=metric.label;
          const value=document.createElement('dd');
          value.textContent=metric.value;
          pair.append(name,value);
          metrics.append(pair);
        }
        item.append(metrics);
      }
      item.append(source);
      if(row.authorizationState==='retained'){
        const historical=document.createElement('small');
        historical.className='m26-activity-entry-retained';
        historical.textContent='Registro conservado de una autorización anterior';
        item.append(historical);
      }
      if(overlaps.has(row)){
        const overlap=document.createElement('small');
        overlap.className='m26-activity-entry-retained';
        overlap.dataset.activityOverlap='true';
        overlap.textContent='Coincide en el tiempo con otra actividad importada. No implica que sean la misma sesión.';
        item.append(overlap);
      }
      list.append(item);
    }
    group.append(heading,list);
    return group;
  });
}

// A local filter of the authorized page; no additional fetch, writes or stored health cache.
// A second representation of the existing local date filter: it displays
// counts of visible records (not unique workouts) and never makes a request.
// All dynamic information is textContent, and controls remain mounted.
export function renderConnected360PageDayRail(document,rows,dates,onSelect){
  const element=document.createElement('details');
  element.className='m26-activity-page-timeline';
  const summary=document.createElement('summary');
  summary.textContent='Cronología de esta página';
  const note=document.createElement('p');
  note.className='m26-data-footnote';
  note.textContent='Registros de la página cargada, no un historial completo. Las fuentes no se suman como sesiones únicas.';
  const group=document.createElement('div');
  group.className='m26-activity-day-rail';
  group.setAttribute('role','group');group.setAttribute('aria-label','Fechas en esta página');
  const buttons=[];
  const add=(key,label)=>{
    const button=document.createElement('button');button.type='button';
    button.dataset.activityPageDay=key;
    const value=document.createElement('strong');
    const caption=document.createElement('span');caption.textContent=label;
    button.append(caption,value);group.append(button);
    button.addEventListener('click',()=>onSelect(key));
    buttons.push({button,value,key,label});
  };
  add('','Todas');
  for(const item of dates)add(item.dayKey,item.dayKey.slice(8,10)+'/'+item.dayKey.slice(5,7)+'/'+item.dayKey.slice(0,4));
  element.append(summary,note,group);
  return {element,refresh({filter='',source='',day=''}={}){
    // <=30 source rows due to the existing page contract. Date validation
    // and source rules are the same functions that render the actual rows.
    for(const {button,value,key,label} of buttons){
      const count=connected360FilterActivityRows(rows,filter,source,key).length;
      value.textContent=String(count);
      button.setAttribute('aria-pressed',String(key===day));
      button.setAttribute('aria-label',label+' · '+count+' registros');
    }
  }};
}
export function renderActivityJournalPage(document,rows,beforeStartedAt=null,{day:fixedDay='',allowDateFilter=true,overlapRows=rows}={}){
  const content=document.createElement('section');
  content.className='m26-activity-journal';
  const list=document.createElement('div');
  const status=document.createElement('p');
  status.className='m26-activity-filter-status';
  status.setAttribute('role','status');
  const controls=document.createElement('div');
  controls.className='m26-activity-filters';
  let source='',filter='',day=fixedDay;
  const overlaps=new Set(connected360ActivityOverlapRows(rows));
  if(overlapRows!==rows)for(const row of connected360ActivityOverlapRows(overlapRows))overlaps.add(row);
  const reset=document.createElement('button');
  reset.type='button';reset.className='m26-activity-reset';reset.textContent='Quitar filtros';
  let originField=null,dateField=null,dayRail=null;
  const filterableRows=fixedDay?connected360FilterActivityRows(rows,'','',fixedDay):rows;
  const sources=[
    ['iberfit','Entrenamiento IBERFIT confirmado'],
    ['health_connect','Health Connect'],
    ['apple_health','Apple Salud'],
  ].filter(([key])=>filterableRows.some(row=>connected360ActivitySource(row)===key));
  const labelsForSource=()=>[...new Set(connected360FilterActivityRows(filterableRows,'',source).map(row=>row.label))]
    .sort((a,b)=>a.localeCompare(b,'es'));
  const createFilter=(captionText)=>{
    const field=document.createElement('label');
    field.className='m26-activity-filter';
    const caption=document.createElement('span');caption.textContent=captionText;
    const select=document.createElement('select');
    select.setAttribute('aria-label',captionText);
    field.append(caption,select);controls.append(field);return {field,select};
  };
  const options=(select,entries,allLabel)=>{
    const all=document.createElement('option');all.value='';all.textContent=allLabel;
    const items=entries.map(([key,label])=>{
      const option=document.createElement('option');option.value=key;option.textContent=label;return option;
    });
    select.replaceChildren(all,...items);
  };
  const render=()=>{
    const visible=connected360FilterActivityRows(rows,filter,source,day);
    const groups=renderWorkoutDaysWithOverlap(document,visible,beforeStartedAt,overlaps);
    list.replaceChildren(...groups);
    const total=connected360FilterActivityRows(filterableRows).length;
    status.textContent=groups.length
      ?'Registros visibles: '+visible.length+' / '+total
      :total?'No hay registros con estos filtros en esta página.':'No hay registros en esta página.';
    reset.disabled=!source&&!filter&&day===fixedDay;
    dayRail?.refresh({filter,source,day});
  };
  let activityField=null;
  const refreshActivityOptions=()=>{
    if(!activityField)return;
    const labels=labelsForSource();
    if(!labels.includes(filter))filter='';
    options(activityField.select,labels.map(label=>[label,label]),'Todas');
    activityField.select.value=filter;
    activityField.field.hidden=labels.length<2;
  };
  if(sources.length>1){
    const origin=createFilter('Origen de los registros');originField=origin;
    options(origin.select,sources,'Todas las fuentes');
    origin.select.addEventListener('change',()=>{
      source=origin.select.value;refreshActivityOptions();render();
    });
  }
  if(labelsForSource().length>1){
    activityField=createFilter('Filtrar actividades visibles');
    refreshActivityOptions();
    activityField.select.addEventListener('change',()=>{
      filter=activityField.select.value;render();
    });
  }
  // Keep the selected date independent of origin/discipline. Empty intersections
  // are explicit, never silently broadened to another day or another page.
  const dates=connected360WorkoutDays(rows).filter(group=>
    connected360FilterActivityRows(rows,'','',group.dayKey).length>0);
  if(allowDateFilter&&!fixedDay&&dates.length>1){
    dateField=createFilter('Fecha en esta página');
    options(dateField.select,dates.map(group=>[group.dayKey,group.dayKey.slice(8,10)+'/'+group.dayKey.slice(5,7)+'/'+group.dayKey.slice(0,4)]),'Todas las fechas de esta página');
    dateField.select.addEventListener('change',()=>{day=dateField.select.value;render();});
    // Exact dates in the currently loaded owner page only. The native
    // select stays available; the visual rail adds per-day record counts
    // and shares the same filter, so it cannot broaden authorization.
    dayRail=renderConnected360PageDayRail(document,rows,dates,selected=>{
      day=selected;dateField.select.value=selected;render();
    });
  }
  if(controls.childNodes.length){
    reset.addEventListener('click',()=>{
      source='';filter='';day=fixedDay;
      if(dateField)dateField.select.value='';
      if(originField)originField.select.value='';
      refreshActivityOptions();render();
    });
    controls.append(reset);content.append(controls);
  }
  if(dayRail)content.append(dayRail.element);
  if(overlaps.size){
    const notice=document.createElement('p');
    notice.className='m26-notice';notice.dataset.activityOverlapNotice='true';
    notice.textContent='Hay actividades importadas que coinciden en el tiempo en esta página. Se mantienen separadas, incluso al filtrar; no se suman.';
    content.append(notice);
  }
  content.append(status,list);render();
  return content;
}

// Explicit date seek on a capability-gated full history. No request on
// change, mount or keystroke; the same provider and owner fence is retained.
export function renderActivityHistoryDateSearch(document,{day='',now=new Date(),active=()=>true,onSearch,archive=false}={}){
  const form=document.createElement('form');form.className='m26-activity-history-search';
  const field=document.createElement('label');field.className='m26-activity-filter';
  const caption=document.createElement('span');caption.textContent=archive?'Fecha del entrenamiento':'Fecha del historial completo';
  const input=document.createElement('input');input.type='date';input.required=true;input.value=day;
  // The upper bound uses the same Santiago calendar as the journal.
  input.max=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Santiago',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  input.setAttribute('aria-label',caption.textContent);field.append(caption,input);
  const search=document.createElement('button');search.type='submit';search.textContent='Buscar por fecha';
  const status=document.createElement('p');status.setAttribute('role','status');
  const hint=document.createElement('p');hint.textContent=archive?'Busca entre los entrenamientos confirmados disponibles en tu expediente.':'Busca en el historial importado de esta fuente.';
  form.append(hint,field,search);
  let busy=false;
  const invoke=(target)=>{
    if(busy||!active()||form.isConnected===false||typeof onSearch!=='function')return;
    let cursor;
    try{cursor=target?connected360ActivityDateCursor(target,{now}):null;}
    catch{status.textContent='Selecciona una fecha válida que no sea futura.';return;}
    busy=true;search.disabled=true;input.disabled=true;
    const failed=()=>{if(active()&&form.isConnected!==false)status.textContent='No se pudo consultar el historial autorizado. Puedes reintentar.';};
    try{Promise.resolve(onSearch(cursor,target)).catch(failed).finally(()=>{
      if(form.isConnected!==false){busy=false;search.disabled=false;input.disabled=false;}
    });}catch{failed();busy=false;search.disabled=false;input.disabled=false;}
  };
  form.addEventListener('submit',event=>{event.preventDefault();if(input.value)invoke(input.value);});
  if(day){
    const all=document.createElement('button');all.type='button';all.textContent='Todas las fechas';
    all.addEventListener('click',()=>invoke(''));form.append(all);
  }
  form.append(status);return form;
}

export function confirmedTrainingRecords(store,clientId){
    const identity=store.getState().identity;
    if(identity?.role!=='client'||!identity.id||identity.clientId!==clientId)return [];
    // Reuse the same reconciled ownership/confirmation truth as Progress.
    // Explicit completion is required; never show an optimistic or dated-only draft.
    return confirmedSessionExecutionsForClient(store.getState(),clientId,{requireCompleted:true})
      .filter(record=>sessionExecutionIsCompleted(record,{allowDatedFallback:false}))
      .filter(record=>unambiguousTrainingRecordOwner(record)===clientId&&[record,record?.body].every(value=>
        !(Array.isArray(value?.pendingOperationIds)&&value.pendingOperationIds.length)))
      .map(record=>{
        const item=record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)
          ?{...record,...record.body}:record;
        return {completedAt:sessionExecutionCompletionDate(record),
          title:item?.sourceSnapshot?.title||item?.planSnapshot?.title||item?.title||item?.sessionTitle||item?.session_title};
      });
  }

// Independent of device permission, network and any imported-history capability.
// All pagination is over the current owner-scoped collection, never a new cache.
export function mountConfirmedTrainingArchive(host,{getRecords,active,now=()=>new Date()}={}){
  const document=host.ownerDocument;
  const el=(tag,text)=>{const node=document.createElement(tag);if(text)node.textContent=text;return node;};
  const panel=el('details');host.hidden=false;panel.dataset.confirmedTrainingArchive='true';panel.className='m26-confirmed-training-archive';
  const summary=el('summary','Historial de entrenamientos IBERFIT');
  const body=el('div');panel.append(summary,body);host.append(panel);
  let retired=false,selectedDay='',page=0;
  const live=()=>!retired&&panel.isConnected&&active();
  const retire=()=>{retired=true;body.replaceChildren();panel.remove();host.hidden=true;};
  function render(day='',index=0){
    if(!live()){retire();return;}
    const at=now(),view=connected360TrainingArchivePage(getRecords(),{now:at,day,page:index});
    if(!view)return;
    selectedDay=day;page=view.page;
    const status=el('p',view.total?'Entrenamientos confirmados disponibles: '+view.total:'No hay entrenamientos confirmados disponibles para esta consulta.');
    status.setAttribute('role','status');status.tabIndex=-1;
    const controls=el('div');controls.className='m26-activity-history-navigation';
    const button=(label,next)=>{const b=el('button',label);b.type='button';b.addEventListener('click',()=>{
      if(!b.isConnected||!live())return;render(selectedDay,next);body.querySelector?.('[role="status"]')?.focus?.();});return b;};
    if(view.hasPrevious)controls.append(button('Anterior',page-1));
    if(view.hasNext)controls.append(button('Siguiente',page+1));
    const search=renderActivityHistoryDateSearch(document,{day,now:at,active:live,archive:true,onSearch:(_cursor,date)=>{
      render(date);body.querySelector?.('[role="status"]')?.focus?.();}});
    body.replaceChildren(el('p','Historial disponible en el expediente cargado. No incluye actividad importada ni garantiza que todo el historial remoto esté disponible.'),
      search,status,...(view.rows.length?[renderActivityJournalPage(document,view.rows,null,{day,allowDateFilter:false})]:[]),controls);
  }
  panel.addEventListener('toggle',()=>{if(panel.open)render(selectedDay,page);else body.replaceChildren();});
  return Object.freeze({panel,active:live,retire});
}

export function createWearableController({
  root,
  store,
  ownerId,
  transport,
  getToken,
  refreshState=async()=>{},
  isOnline=()=>globalThis.navigator?.onLine!==false,
  productionHistoryEnabled=false,
  getCoachActivityScope=()=>null,
  readCoachActivity=null,
  documentConsentApi=null,
}={}){
  if(
    !root?.addEventListener
    ||!store?.getState
    ||!transport
    ||typeof getToken!=='function'
  ){
    throw new Error(
      'M26_WEARABLE_CONTROLLER_REQUIRED',
    );
  }

  let mounted=false;
  let confirmedArchive=null;
  let currentPreview=null;
  let observer=null;
  let lastOnline=null;
  let nativeIdentityEpoch=0;
  let productionSummaryEpoch=0;
  let productionHistoryMutationDepth=0;
  let productionHistoryRetired=false;
  let coachActivityPanel=null;
  let documentConsentPanel=null;
  const retireDocumentConsent=()=>{const item=documentConsentPanel;documentConsentPanel=null;item?.retire();};
  const coachSharingPanels=new Set();
  const retireCoachSharingPanels=()=>{for(const item of coachSharingPanels)item.retire();coachSharingPanels.clear();};
  const productionSummaryReader=createConnected360SummaryReader();
  let productionReceiptEpoch=0;
  const productionAvailabilityChecks=new WeakMap();

  const tasks=createLatestTaskCoordinator();

  const remoteSync=createWearableRemoteSync({
    transport,
    getToken,
    ownerId,
    refreshState,
    isOnline,
  });

  const bridge=createWearableBridgeService({
    scope:globalThis,
  });
  // This isolated debug-only channel cannot mark devices as linked,
  // persist health data, issue consent or bypass productionAllowed=false.
  const qaClientIdentity=()=>{
    const identity=(typeof store.getSessionActorSnapshot==='function'
      ?store.getSessionActorSnapshot():store.getState()).identity||{};
    return {
      role:identity.role,
      clientId:identity.role==='client'?identity.clientId:null,
      // A changed signed-in user must not inherit the old controller's
      // captured owner. Never substitute the stale ownerId on login switch.
      ownerId:identity.id&&String(identity.id)===String(ownerId)
        ?String(identity.id):null,
    };
  };
  const qaNative=createConnected360QaNativeChannel({
    scope:globalThis,
    getIdentity:qaClientIdentity,
    getToken,
  });
  const qaV46Native=createConnected360V46QaNativeChannel({
    scope:globalThis,
    getIdentity:qaClientIdentity,
    getToken,
  });
  let qaV46ReadEpoch=0;
  const productionAndroid=isConnected360ProdNativeAvailable(globalThis);
  const productionNative=productionAndroid
    ?createConnected360V46ProdNativeChannel({
      scope:globalThis,getIdentity:qaClientIdentity,getToken,
    }):null;
  const productionSync=productionAndroid&&
      typeof transport?.connected360ProductionCapabilities==='function'
    ?createConnected360ProductionSync({
      transport,native:productionNative,getIdentity:qaClientIdentity,
      getToken,isOnline,refreshState,
      onPersisted:()=>{productionReceiptEpoch++;productionSummaryReader.clear();},
    }):null;
  const appleQaNative=createAppleHealthQaNativeChannel({
    scope:globalThis,
    getIdentity:qaClientIdentity,
    getToken,
  });
  // The foreground candidate is only reachable through the independent
  // native host AND the explicit Canary transport certification harness.
  // The one-shot QA host and ordinary PWA never enter this path.
  let appleForegroundPanel=null,appleOwnerFeed=null;
  const appleForegroundEnabled=transport?.connected360AppleCandidateAvailable?.()===true
    &&isAppleForegroundQaAvailable(globalThis);
  const refreshAppleActivities=()=>{appleForegroundPanel?.refreshAfterSync?.();appleOwnerFeed?.refresh?.();};
  const appleForeground=appleForegroundEnabled?createAppleForegroundQaSync({
    transport,getIdentity:qaClientIdentity,getToken,persistentApproval:true,
    canRun:()=>{
      const identity=qaClientIdentity();
      return mounted&&!productionHistoryRetired&&productionHistoryMutationDepth===0
        &&identity.role==='client'&&Boolean(identity.ownerId)&&Boolean(identity.clientId)
        &&isOnline()&&root.ownerDocument?.visibilityState!=='hidden';
    },
    onPersisted:refreshAppleActivities,
    onResult:(result,{persisted}={})=>{if(result?.ok===true&&!persisted)refreshAppleActivities();},
    onError:error=>emitDiagnostic('connected360-apple-foreground-qa',error),
  }):null;
  let appleReadEpoch=0;
  let qaReadEpoch=0;
  // Normal web/Coach/Admin and isolated controller tests must remain fully
  // operational without QA bridge or a native import transport.
  const qaImportAvailable=isConnected360QaNativeAvailable(globalThis)
    &&typeof transport?.importConnected360QaV45==='function';
  const qaImporter=qaImportAvailable
    ?createConnected360QaImporter({
      scope:globalThis,
      transport,
      remoteSync,
      getToken,
      getIdentity:qaClientIdentity,
      isOnline,
      refreshState,
    })
    :Object.freeze({
      clear:()=>{},
      destroy:()=>{},
      hasPreview:()=>false,
      isBusy:()=>false,
      capture:()=>{throw new Error('M26_HEALTH_QA_IMPORT_UNAVAILABLE');},
      commit:async()=>{throw new Error('M26_HEALTH_QA_IMPORT_UNAVAILABLE');},
    });

  const qaV46ImportAvailable=isConnected360QaNativeAvailable(globalThis)
    &&typeof transport?.importConnected360QaV46==='function';
  const qaV46Importer=qaV46ImportAvailable
    ?createConnected360V46QaImporter({
      transport,remoteSync,getIdentity:qaClientIdentity,
      getToken,isOnline,refreshState,
    })
    :Object.freeze({
      clear:()=>{},destroy:()=>{},hasPreview:()=>false,
      isBusy:()=>false,
      capture:()=>{throw new Error('M26_V46_QA_IMPORT_UNAVAILABLE');},
      commit:async()=>{throw new Error('M26_V46_QA_IMPORT_UNAVAILABLE');},
    });

  async function analyze(form){
    const {
      role,
      clientId,
    }=context(store);

    if(role!=='client'||!clientId){
      throw new Error(
        'M26_WEARABLE_CLIENT_CONTROL_REQUIRED',
      );
    }

    const file=form.elements
      ?.namedItem?.('wearableFile')
      ?.files?.[0];

    if(!file){
      throw new Error(
        'M26_WEARABLE_FILE_REQUIRED',
      );
    }

    const provider=String(
      form.elements
        ?.namedItem?.('wearableProvider')
        ?.value
      ||'normalized_file',
    );

    const policy=wearableZeroCostPolicy(provider);

    if(provider!=='normalized_file'&&!policy){
      throw new Error(
        'M26_WEARABLE_PROVIDER_UNKNOWN',
      );
    }

    const task=tasks.begin();

    setFormBusy(form,true);

    setStatus(
      root,
      'Analizando el archivo en este dispositivo…',
      'pending',
    );

    try{
      const text=await file.text();

      if(!task.isCurrent()){
        throw supersededError(
          new Error(
            'M26_WEARABLE_IMPORT_SUPERSEDED',
          ),
        );
      }

      const parsed=
        await parseWearableExportTextAsync(
          text,
          {
            fileName:file.name,
            clientId,
            provider,
            signal:task.signal,
          },
        );

      if(!task.isCurrent()){
        throw supersededError(
          new Error(
            'M26_WEARABLE_IMPORT_SUPERSEDED',
          ),
        );
      }

      currentPreview=renderPreview(
        root,
        parsed,
        provider,
      );

      setStatus(
        root,
        parsed.accepted.length
          ?'Vista previa preparada. Confirma antes de incorporarla.'
          :'No se encontraron registros válidos.',
        parsed.accepted.length
          ?'success'
          :'info',
      );

      return parsed;
    }catch(error){
      if(
        !task.isCurrent()
        ||task.signal.aborted
      ){
        throw supersededError(error);
      }

      throw error;
    }finally{
      if(task.isCurrent()){
        setFormBusy(form,false);
        task.finish();
      }
    }
  }

  async function confirmImport(){
    const {
      role,
      clientId,
    }=context(store);

    if(
      role!=='client'
      ||!clientId
      ||!currentPreview?.records?.length
    ){
      throw new Error(
        'M26_WEARABLE_PREVIEW_REQUIRED',
      );
    }

    setStatus(
      root,
      'Protegiendo y sincronizando el resumen…',
      'pending',
    );

    // Imported files from every declared provider use the same consent gate.
    // No silent grant issuance during native/background synchronization.
    if(!isOnline())throw new Error('M26_CONNECTED360_ONLINE_REAUTHORIZE_REQUIRED');
    const fields=['steps','activeMinutes','sleepMinutes','restingHeartRate',
      'hrvMs','activeEnergyKcal','workoutMinutes'];
    const scopes=fields.filter((field)=>
      currentPreview.records.some((record)=>Number.isFinite(record?.metrics?.[field]))
    );
    if(!scopes.length)throw new Error('M26_CONNECTED360_SCOPE_REQUIRED');
    const consent=await remoteSync.reauthorize({provider:currentPreview.provider,scopes});
    const grant=consent.grantId;
    const result=await remoteSync.stage({
      clientId,
      provider:currentPreview.provider,
      records:currentPreview.records,
      authorizationGrant:grant,
    });

    currentPreview.synchronized=
      result.synced===true;

    const button=root.querySelector?.(
      '[data-wearable-action="confirm-import"]',
    );

    if(button){
      button.disabled=true;
      button.textContent=result.synced
        ?'Incorporado'
        :'Guardado para sincronizar';
    }

    setStatus(
      root,
      result.synced
        ?'Datos incorporados y verificados en tu expediente.'
        :'Guardado en este dispositivo · pendiente de sincronización.',
      'success',
    );

    return result;
  }

  async function syncPending(){
    setStatus(
      root,
      'Sincronizando datos pendientes…',
      'pending',
    );

    const result=await remoteSync.flush();

    setStatus(
      root,
      result.discarded
        ?'Se descartaron registros locales antiguos porque la autorización fue revocada desde otro dispositivo.'
        :result.pending
          ?`${result.pending} registro${result.pending===1?'':'s'} pendiente${result.pending===1?'':'s'}.`
          :'Sincronización completada.',
      result.discarded?'info':result.pending?'pending':'success',
    );

    return result;
  }

  async function connectNativeProvider(
    provider,
    {
      interactive=true,
      silent=false,
      metrics=null,
      startDate=null,
      endDate=null,
      signal=null,
    }={}
  ){
    const {role,clientId,ownerId:sessionOwner}=context(store);
    if(role!=='client'||!clientId){
      throw new Error('M26_WEARABLE_CLIENT_CONTROL_REQUIRED');
    }
    if(!sessionOwner||String(sessionOwner)!==String(ownerId)){
      throw new Error('M26_WEARABLE_ACCOUNT_CHANGED');
    }

    const identityEpoch=nativeIdentityEpoch;
    const requireSameClient=()=>{
      if(signal?.aborted)throw new Error('M26_WEARABLE_SYNC_INVALIDATED');
      if(identityEpoch!==nativeIdentityEpoch)throw new Error('M26_WEARABLE_ACCOUNT_CHANGED');
      assertWearableClientContinuity(
        {role:'client',clientId,ownerId:sessionOwner},context(store)
      );
    };
    requireSameClient();
    const normalized=normalizeWearableProvider(provider);
    if(!normalized||!bridge.nativeProviders.includes(normalized)){
      throw new Error('M26_WEARABLE_PROVIDER_UNKNOWN');
    }

    // Native bridges are development-only until certified for production.
    const nativePolicy=wearableZeroCostPolicy(normalized);
    if(!nativePolicy?.productionAllowed){
      throw new Error(nativePolicy?.reason||'M26_ZERO_COST_POLICY_BLOCKED');
    }
    if(!bridge.isAvailable(normalized)){
      throw new Error(
        bridge.providerSupport(normalized).reason
        ||'M26_WEARABLE_NATIVE_BRIDGE_UNAVAILABLE'
      );
    }

    const requestedMetrics=
      Array.isArray(metrics)&&metrics.length
        ?[...new Set(metrics.filter((item)=>bridge.readScopes.includes(item)))]
        :normalized==='health_connect'
          ?[...healthConnectHistoricalMetricKeys()]
          :[...bridge.readScopes];

    if(!requestedMetrics.length){
      throw new Error('M26_WEARABLE_SCOPE_REQUIRED');
    }

    const existing=(
      store.getState().collections?.wearableConnections||[]
    ).find(
      (item)=>
        normalizeWearableProvider(item.provider||item.source)===normalized
    );

    let granted=Array.isArray(existing?.scopes)
      ?existing.scopes.filter((item)=>requestedMetrics.includes(item))
      :[];

    // Returning from background may sync existing grants, never open a new permission ceremony.
    if(!interactive&&!granted.length){
      return Object.freeze({ok:true,skipped:true,reason:'permission-pending',provider:normalized,recordCount:0});
    }
    if(interactive||!granted.length){
      if(!silent){
        setStatus(
          root,
          'Solicitando únicamente los permisos seleccionados…',
          'pending',
        );
      }

      const authorization=await bridge.requestAuthorization({
        provider:normalized,
        clientId,
        scopes:requestedMetrics,
      });

      requireSameClient();
      granted=authorization.granted;
      if(!granted.length){
        throw new Error('M26_WEARABLE_SCOPE_REQUIRED');
      }
    }

    const readable=requestedMetrics.filter((item)=>granted.includes(item));
    if(!readable.length){
      throw new Error('M26_WEARABLE_SCOPE_REQUIRED');
    }

    // Device permissions never authorize uploading health records. An explicit
    // Client click acquires the server grant; passive resume can only reuse a
    // currently valid grant and never calls the reauthorization RPC.
    const consent=interactive
      ?await remoteSync.reauthorize({provider:normalized,scopes:readable})
      :await remoteSync.currentAuthorization({provider:normalized,scopes:readable});
    requireSameClient();
    if(!consent?.grantId)throw new Error('M26_CONNECTED360_GRANT_STALE');

    await bridge.setSyncEnabled({
      provider:normalized,
      clientId,
      enabled:true,
    });
    requireSameClient();

    const resolvedEndDate=endDate||healthConnectLocalCivilDate(new Date());
    let resolvedStartDate=startDate;

    if(!resolvedStartDate){
      const start=new Date(`${resolvedEndDate}T00:00:00Z`);
      start.setUTCDate(start.getUTCDate()-29);
      resolvedStartDate=start.toISOString().slice(0,10);
    }

    const records=await bridge.readDailySummaries({
      provider:normalized,
      clientId,
      startDate:resolvedStartDate,
      endDate:resolvedEndDate,
      metrics:readable,
    });
    requireSameClient();

    let result=Object.freeze({
      ok:true,
      queued:false,
      synced:true,
      imported:0,
      pending:0,
    });

    if(records.length){
      result=await remoteSync.stage({
        clientId,
        provider:normalized,
        records,
        authorizationGrant:consent.grantId,
      });
      requireSameClient();
    }

    if(!silent){
      const label=
        wearableProviderDefinition(normalized)?.label
        ||'Dispositivo';

      setStatus(
        root,
        records.length
          ?(
              result.synced
                ?`${label} sincronizado con ${readable.length} permiso${readable.length===1?'':'s'} de lectura.`
                :'Datos protegidos y pendientes de sincronización.'
            )
          :`Permisos de ${label} concedidos. No hay datos para incorporar todavía.`,
        'success',
      );
    }

    return Object.freeze({
      ...result,
      provider:normalized,
      connected:records.length>0&&result.synced===true,
      permissionGranted:true,
      recordCount:records.length,
      requestedMetrics:Object.freeze([...requestedMetrics]),
      grantedMetrics:Object.freeze([...readable]),
      startDate:resolvedStartDate,
      endDate:resolvedEndDate,
    });
  }
  // Reading already saved records is separate from permission prompts and
  // native acquisition. The visible route reads asynchronously, not in the login gate.
  const canReadProductionHistory=()=>!productionHistoryRetired&&Boolean(productionSync||productionHistoryEnabled===true)
    &&typeof transport.connected360ProductionSummary==='function';
  function paintProductionSyncReceipt(receipt){
    const message=wearableManualSyncMessage(receipt);
    root.querySelectorAll?.('[data-prod-connected360-sync-state], [data-prod-connected360-sync-feedback]')?.forEach?.(node=>{node.textContent=message;});
  }
  function clearProductionHistorySurface(){
    appleOwnerFeed?.retire();appleOwnerFeed=null;
    retireDocumentConsent();
    retireCoachSharingPanels();
    coachActivityPanel?.clear();
    productionSummaryEpoch+=1;
    productionSummaryReader.clear();
    root.querySelectorAll?.('[data-prod-connected360-sync-state], [data-prod-connected360-sync-feedback]')?.forEach?.(node=>{node.textContent='';});
    root.querySelectorAll?.('[data-prod-connected360-summary]')?.forEach?.(node=>{node.textContent='';});
    root.querySelectorAll?.('[data-prod-connected360-workouts]')?.forEach?.(node=>{node.replaceChildren();node.hidden=true;});
    root.querySelectorAll?.('[data-prod-connected360-coach-sharing]')?.forEach?.(node=>node.remove());
    root.querySelectorAll?.('[data-wearable-action="prod-connected360-history"]')?.forEach?.(button=>{button.disabled=false;});
    root.querySelectorAll?.('[data-prod-connected360-feed]')?.forEach?.(node=>{node.hidden=true;});
  }
  function appendProductionHistory(wrap,{native=false,feed=false}={}){
    const document=wrap.ownerDocument;
    const results=document.createElement('p');
    results.dataset.prodConnected360Summary='true';
    results.setAttribute('role','status');
    results.textContent=feed?'Datos de salud: consultando registros disponibles…':native?'Datos de salud: consultando registros disponibles…':'Consulta las actividades guardadas en tu cuenta, sin volver a conectar el dispositivo.';
    const workoutHistory=document.createElement('section');
    workoutHistory.dataset.prodConnected360Workouts='true';
    workoutHistory.hidden=true;
    workoutHistory.setAttribute('aria-label','Entrenamientos importados de Health Connect');
    const refresh=document.createElement('button');
    refresh.type='button';
    refresh.dataset.wearableAction='prod-connected360-history';
    refresh.textContent='Consultar actividad guardada';
    refresh.className=feed?'m26-activity-refresh':'m26-wearable-native-action';
    wrap.append(results,workoutHistory,refresh);
  }
  function recentConfirmedTrainingRows(clientId,now){
    return connected360RecentTrainingRows(confirmedTrainingRecords(store,clientId),{now});
  }
  function renderSelectedHistoryDay(document,page,{day,now,first,clientId,before}){
    if(!day||!first)return null;
    const merged=connected360SelectedDayTimeline(page.rows,confirmedTrainingRecords(store,clientId),{day,now});
    if(!merged?.ownTotal)return null;
    const note=document.createElement('p');
    note.textContent='La primera página de la fecha incluye hasta 10 entrenamientos IBERFIT confirmados del expediente cargado. Las actividades importadas pueden corresponder al mismo entrenamiento; no se suman.';
    const children=[note,renderActivityJournalPage(document,merged.rows,before,{day,allowDateFilter:false,overlapRows:page.rows})];
    if(merged.ownTotal>10){const more=document.createElement('p');more.textContent='Consulta los demás entrenamientos IBERFIT en su historial independiente.';children.push(more);}
    return children;
  }
  // Separate owner-only candidate feed. Reuse the route's existing activity
  // slot and date grouping. It never changes session/adherence/IRI records.
  function mountAppleOwnerFeed(host){
    const mode=host.dataset.prodConnected360Feed;
    if(!['compact','full','evolution'].includes(mode))return null;
    const expected=qaClientIdentity(),identityEpoch=nativeIdentityEpoch,document=host.ownerDocument;
    if(expected.role!=='client'||!expected.ownerId||!expected.clientId)return null;
    const panel=document.createElement('section');
    panel.dataset.qaAppleOwnerFeed='true';
    const el=(tag,copy)=>{const n=document.createElement(tag);if(copy!==undefined)n.textContent=copy;return n;};
    const dual=transport.connected360DualOwnerCandidateAvailable?.()===true&&typeof transport.connected360AndroidCandidateOwnerHistory==='function';
    const heading=el('h4',dual?'Actividad de dispositivos (QA)':mode==='evolution'?'Actividad complementaria · Apple Salud (QA)':'Actividad registrada · Apple Salud (QA)');
    const status=el('p');status.setAttribute('role','status');
    const content=el('div'),navigation=el('div');
    navigation.className='m26-activity-history-navigation';
    const button=(copy,handler)=>{const b=el('button',copy);b.type='button';b.addEventListener('click',()=>{if(active()&&!abort)void handler();});return b;};
    let retired=false,epoch=0,abort=null,cursor=null,trail=[],nextCursor=null,provider=null,refreshPending=false,selectedDay='';
    const active=()=>{const current=qaClientIdentity();return !retired&&mounted&&!productionHistoryRetired&&productionHistoryMutationDepth===0
      &&host.isConnected&&panel.isConnected&&isOnline()&&root.ownerDocument?.visibilityState!=='hidden'
      &&transport.connected360AppleCandidateAvailable?.()===true&&(!dual||transport.connected360DualOwnerCandidateAvailable?.()===true)&&identityEpoch===nativeIdentityEpoch
      &&current.role==='client'&&current.ownerId===expected.ownerId&&current.clientId===expected.clientId;};
    // Retry the exact failed page and source, not a different summary.
    // Keep only navigation coordinates in memory; no retained health rows.
    let failedRead=null;
    const retry=button('Actualizar actividad',()=>failedRead
      ?load(failedRead.target,failedRead.history,failedRead.source,failedRead.day):refresh());
    panel.append(heading,status,retry,content,navigation);host.append(panel);host.hidden=false;
    const retire=()=>{if(retired)return;retired=true;refreshPending=false;failedRead=null;epoch++;abort?.abort();abort=null;panel.remove();if(!host.querySelector?.('[data-prod-connected360]'))host.hidden=true;};
    function render(page,at,target,history,source='apple_health',day=''){
      const recent=source==='apple_health'?connected360AppleRecentRows(page.rows,{now:at,limit:10}):connected360RecentOwnerRows(page.rows,{now:at,limit:10,provider:'health_connect'});
      // Today shows the entire available first page for its civil day, not
      // a three-item preview or a seven-day window. Evolution stays bounded.
      const rows=mode==='full'?page.rows:mode==='compact'?connected360TodayRows(page.rows,{now:at}):recent;
      const scoped=mode==='full'?connected360ActivityDatePage(page,day):null;
      const children=[];
      if(mode==='evolution'){
        const list=el('ul');
        for(const sport of connected360WorkoutMix(rows.filter(row=>row.authorizationState==='current'))){
          const li=el('li');li.append(el('strong',sport.label),el('p',sport.detail));
          if(sport.ranges.length){
            const details=el('details'),ranges=el('ul');
            details.append(el('summary','Variación observada'));
            for(const range of sport.ranges)ranges.append(el('li',range.label+': '+range.text+' · Días con medición: '+range.observedDays));
            details.append(ranges,el('small','Rangos de los registros disponibles; no acreditan mejora ni condiciones comparables.'));
            li.append(details);
          }
          if(sport.observedDays!==null)li.append(el('small','Días con registros de este deporte: '+sport.observedDays));
          if(sport.rangeBoundary)li.append(el('small','Los registros de distinto origen o autorización no se combinan en rangos.'));
          list.append(li);
        }
        children.push(list);
      }else{
        const selected=mode==='full'?renderSelectedHistoryDay(document,page,{day,now:at,first:history.length===0,clientId:expected.clientId,before:target?.startedAt??null}):null;
        if(selected)children.push(...selected);
        else children.push(...(mode==='full'?(scoped.matchingCount?[renderActivityJournalPage(document,rows,target?.startedAt??null,{day,allowDateFilter:false})]:[]):
          renderProductionWorkoutDays(document,rows,target?.startedAt??null)));
      }
      if(mode==='full'&&target===null&&source==='apple_health'&&!dual){
        const continuity=connected360OwnerProviderContinuity({apple:recent,confirmed:recentConfirmedTrainingRows(expected.clientId,at),now:at});
        if(continuity){
          const notice=el('p');notice.className='m26-notice';
          notice.textContent='Continuidad de actividad: '+continuity.days+' días registrados. Comenta con tu entrenador cómo te encuentras antes de la próxima sesión.';
          children.unshift(notice);
        }
      }
      content.replaceChildren(...children);
      status.textContent=day&&!scoped.matchingCount?'No hay más registros importados para la fecha elegida.':rows.length?(source==='apple_health'?'Registros de Apple Salud; no equivalen a sesiones confirmadas ni modifican la adherencia.':'Registros de Health Connect; no equivalen a sesiones confirmadas ni modifican la adherencia.'):(mode==='full'?'No hay actividades importadas en esta página.':'No hay actividades deportivas recientes importadas.');
      cursor=target;trail=history;nextCursor=scoped?scoped.nextCursor:page.nextCursor;provider=source;selectedDay=day;
      navigation.replaceChildren();
      if(mode==='full'){
        content.replaceChildren(renderActivityHistoryDateSearch(document,{day,now:at,active:()=>active()&&!abort,
          onSearch:(next,date)=>load(next,[],source,date)}),...children);
        if(trail.length)navigation.append(button('Anterior',()=>load(trail.at(-1),trail.slice(0,-1),provider,selectedDay)));
        if(nextCursor)navigation.append(button('Siguiente',()=>load(nextCursor,[...trail,cursor],provider,selectedDay)));
        if(dual)navigation.append(button('Volver al resumen',()=>load(null,[],null)));
      }
      panel.hidden=mode==='compact'&&!rows.length;
      host.hidden=panel.hidden&&!host.querySelector?.('[data-prod-connected360]');
    }
    function renderDual(results,at){
      const [apple,android]=results.map(result=>result.status==='fulfilled'?result.value:null);
      if(!apple&&!android)throw Error('M26_V61_OWNER_HISTORY_UNAVAILABLE');
      const confirmed=mode==='full'?recentConfirmedTrainingRows(expected.clientId,at):[];
      const view=connected360DualOwnerRecentView({apple:apple?.rows||[],android:android?.rows||[],confirmed,now:at});
      if(!view)throw Error('M26_V61_OWNER_HISTORY_INVALID');
      const children=[];
      if(mode==='evolution'){
        for(const [label,rows] of [['Apple Salud',view.apple],['Health Connect',view.android]]){
          const list=el('ul');
          for(const sport of connected360WorkoutMix(rows.filter(row=>row.authorizationState==='current'))){
            const li=el('li');li.append(el('strong',sport.label),el('p',sport.detail));
            if(sport.observedDays!==null)li.append(el('small','Días con registros de este deporte: '+sport.observedDays));
            if(sport.ranges.length){
              const details=el('details'),ranges=el('ul');
              details.append(el('summary','Variación observada'));
              for(const range of sport.ranges)ranges.append(el('li',range.label+': '+range.text+' · Días con medición: '+range.observedDays));
              details.append(ranges,el('small','Rangos de los registros disponibles; no acreditan mejora ni condiciones comparables.'));
              li.append(details);
            }
            if(sport.rangeBoundary)li.append(el('small','Los registros de distinto origen o autorización no se combinan en rangos.'));
            list.append(li);
          }
          if(list.childNodes.length)children.push(el('h5',label),list);
        }
      }else if(mode==='full')children.push(renderActivityJournalPage(document,view.rows));
      else children.push(...renderProductionWorkoutDays(document,mode==='compact'?connected360TodayRows(view.rows,{now:at}):view.rows));
      if(mode==='full'&&view.continuity){
        const notice=el('p');notice.className='m26-notice';
        notice.textContent='Continuidad de actividad: '+view.continuity.days+' días registrados. Comenta con tu entrenador cómo te encuentras antes de la próxima sesión.';
        children.unshift(notice);
      }
      content.replaceChildren(...children);navigation.replaceChildren();selectedDay='';provider=null;
      if(mode==='full')navigation.append(button('Historial Apple Salud',()=>load(null,[],'apple_health')),button('Historial Health Connect',()=>load(null,[],'health_connect')));
      const partial=!apple||!android;
      status.textContent=partial?'Una fuente no está disponible. Los registros de la otra fuente se conservan.':'Registros recientes de ambas fuentes. Pueden corresponder a la misma sesión; no se suman ni modifican la adherencia.';
      panel.hidden=mode==='compact'&&!connected360TodayRows(view.rows,{now:at}).length&&!partial;
      host.hidden=panel.hidden;
    }
    async function load(target,history,source=null,day=''){
      if(!active()||abort)return;
      const request=++epoch,controller=new AbortController();abort=controller;retry.disabled=true;
      failedRead=null;retry.textContent='Actualizar actividad';
      content.replaceChildren();navigation.replaceChildren();status.textContent='Consultando actividades…';
      const live=()=>active()&&request===epoch&&!controller.signal.aborted;
      try{
        const token=await getToken();if(!live())return;
        const read=async(which,at)=>{
          const page=which==='health_connect'?await transport.connected360AndroidCandidateOwnerHistory(token,at,{signal:controller.signal})
            :await transport.connected360AppleCandidateHistory(token,at,{signal:controller.signal});
          if(!live())throw Error('M26_V61_SCOPE_CHANGED');
          if(!Array.isArray(page?.rows)||page.rows.length>20||!Object.hasOwn(page,'nextCursor'))throw Error('M26_V55_APPLE_HISTORY_INVALID');
          return page;
        };
        if(dual&&source===null){
          // V48 and V55 take the same owner/client transaction fence.
          // Never compete for it from our own pair of read requests.
          const results=[];
          for(const which of ['apple_health','health_connect']){
            if(!live())return;
            try{results.push({status:'fulfilled',value:await read(which,null)});}
            catch{results.push({status:'rejected'});}
          }
          if(live())renderDual(results,new Date());
        }else{
          const which=source||'apple_health',page=await read(which,target);
          if(live())render(page,new Date(),target,history,which,day);
        }
      }catch{if(live()){
        failedRead={target,history:[...history],source,day};retry.textContent='Reintentar consulta';
        panel.hidden=false;host.hidden=false;status.textContent='No se pudo consultar el historial autorizado. Puedes reintentar.';
        if(mode==='full'&&(target!==null||source!==null))navigation.append(button('Volver al resumen',()=>load(null,[],null)));
      }}
      finally{if(request===epoch){abort=null;retry.disabled=false;if(!active())retire();else if(refreshPending){refreshPending=false;refresh();}}}
    }
    const refresh=()=>{if(!active())return;if(abort){refreshPending=true;return;}
      if(failedRead){void load(failedRead.target,failedRead.history,failedRead.source,failedRead.day);return;}
      if(selectedDay&&provider){void load(connected360ActivityDateCursor(selectedDay),[],provider,selectedDay);return;}
      void load(null,[],null);
    };
    refresh();return Object.freeze({host,active,retire,refresh});
  }
  function appendCoachSharing(wrap,{clientId,stillCurrent,provider='health_connect',longitudinal=false,detail=false}){
    const item=mountConnected360CoachSharingPanel(wrap,{clientId,stillCurrent,provider,getToken,transport,longitudinal,detail});
    coachSharingPanels.add(item);
  }
  async function refreshProductionSummary(wrap,{supersede=false}={}){
    if(!mounted||!canReadProductionHistory()||!wrap?.isConnected||productionHistoryMutationDepth>0
      ||root.ownerDocument?.visibilityState==='hidden')return;
    const target=wrap.querySelector?.('[data-prod-connected360-summary]');
    if(!target)return;
    const refresh=wrap.querySelector?.('[data-wearable-action="prod-connected360-history"]');
    if(refresh?.disabled&&!supersede)return;
    const requestEpoch=++productionSummaryEpoch;
    const identityEpoch=nativeIdentityEpoch;
    const feed=wrap.closest?.('[data-prod-connected360-feed]')||null;
    const sharingHost=wrap.closest?.('[data-m26-device-hub]')?.querySelector?.('[data-m26-coach-sharing-host]')
      ||(feed?.dataset.prodConnected360Feed==='full'?root.querySelector?.('[data-m26-coach-sharing-host]'):null);
    // The full activity feed used to exclude the only production consent UI.
    // Mount in the visible device hub, with the same owner-scoped response and
    // lifetime. Never mount a sharing action on Today or Evolution feeds.
    const sharingTarget=sharingHost||(!feed?wrap:null);
    if(sharingTarget){
      for(const item of coachSharingPanels){
        if(item.provider==='health_connect'&&item.panel?.dataset?.prodConnected360CoachSharing==='true'){
          item.retire();coachSharingPanels.delete(item);
        }
      }
    }
    const expected=qaClientIdentity();
    if(expected.role!=='client'||!expected.ownerId||!expected.clientId)return;
    const stillOwner=()=>{
      const current=qaClientIdentity();
      return mounted&&!productionHistoryRetired&&productionHistoryMutationDepth===0&&isOnline()
        &&root.ownerDocument?.visibilityState!=='hidden'&&identityEpoch===nativeIdentityEpoch&&current.role==='client'
        &&expected.ownerId===current.ownerId&&expected.clientId===current.clientId;
    };
    const stillCurrent=()=>stillOwner()&&wrap.isConnected&&requestEpoch===productionSummaryEpoch;
    if(!isOnline()){
      target.textContent='Necesitas conexión para consultar la actividad guardada.';
      if(feed)feed.hidden=feed.dataset.prodConnected360Feed!=='full';
      return;
    }
    if(feed?.dataset.prodConnected360Feed==='full')feed.hidden=false;
    if(refresh)refresh.disabled=true;
    target.textContent='Datos de salud: consultando registros disponibles…';
    try{
      const key=JSON.stringify([expected.ownerId,expected.clientId,identityEpoch]);
      const response=await productionSummaryReader.read(key,async()=>{
        const token=await getToken();
        if(!stillOwner())throw new Error('M26_V46_PROD_OWNER_CHANGED');
        return transport.connected360ProductionSummary(token);
      },{force:supersede});
      if(stillCurrent()){
        target.textContent=formatConnected360ProductionSummary(response,{nativeAvailable:Boolean(productionSync)});
        // No owner consent surface or request until the server explicitly
        // advertises the certified recipient/read/write capability.
        if(sharingTarget?.isConnected&&response.coachConsentAvailable===true
          &&typeof transport.connected360ProductionCoachRecipients==='function'
          &&typeof transport.setConnected360ProductionCoachConsent==='function'){
          appendCoachSharing(sharingTarget,{clientId:expected.clientId,stillCurrent});
        }
        const history=wrap.querySelector?.('[data-prod-connected360-workouts]');
        if(history){
          const document=history.ownerDocument;
          const now=new Date();
          const allRows=connected360WorkoutHistory(response,{now});
          const today=feed?.dataset.prodConnected360Feed==='compact';
          const rows=today?connected360TodayRows(allRows,{now}):allRows;
          const combined=feed?.dataset.prodConnected360Feed==='full';
          // The server must explicitly advertise the V48 read model. Older
          // deployments keep the existing recent history without a failed RPC.
          const fullHistory=feed?.dataset.prodConnected360Feed==='full'
            &&response.activityHistoryAvailable===true
            &&typeof transport.connected360ProductionActivityPage==='function';
          const timelineRows=combined?connected360RecentTimeline(rows,recentConfirmedTrainingRows(expected.clientId,now)):rows;
          if(feed){
            target.textContent=timelineRows.length?'':combined?'No hay registros deportivos recientes disponibles.':'No hay actividades deportivas recientes importadas.';
            // Do not add another empty panel to Hoy if the owner has no workouts.
            feed.hidden=feed.dataset.prodConnected360Feed!=='full'&&!rows.length;
          }
          const children=[];
          // Reuse the already authorized owner-scoped observations. No extra
          // sync, polling, writes, or inference about missing rest days.
          if(combined){
            const continuity=connected360ActivityContinuity(timelineRows,{now});
            if(continuity){
              const context=document.createElement('section');
              context.className='m26-notice';
              context.dataset.prodConnected360Continuity='true';
              const title=document.createElement('h4');
              title.textContent='Continuidad de actividad';
              const count=document.createElement('p');
              const label=document.createElement('strong');
              label.textContent=continuity.discipline==='running'?'Días consecutivos con carrera registrada':'Días consecutivos con actividad registrada';
              count.append(label,document.createTextNode(': '+continuity.days));
              const period=document.createElement('p');
              const periodLabel=document.createElement('span');
              periodLabel.textContent='Periodo observado';
              period.append(periodLabel,document.createTextNode(': '+continuity.periodStart+' — '+continuity.periodEnd));
              const next=document.createElement('p');
              next.textContent='Comenta con tu entrenador cómo te encuentras antes de la próxima sesión.';
              const boundary=document.createElement('small');
              boundary.textContent='Los registros disponibles no permiten determinar si descansaste ni si necesitas cambiar el entrenamiento.';
              context.append(title,count,period,next,boundary);
              children.push(context);
            }
          }
          if(timelineRows.length){
            const heading=document.createElement('h4');
            const evolution=feed?.dataset.prodConnected360Feed==='evolution';
            heading.textContent=today?'Actividad de hoy':evolution?'Actividad deportiva complementaria':combined?'Tu actividad por días':'Últimos entrenamientos importados';
            const note=document.createElement('p');
            note.textContent=feed?.dataset.prodConnected360Feed==='compact'
              ?'Actividades de hoy disponibles en el resumen reciente de Health Connect (hasta 10 registros).'
              :'Hasta 10 actividades de los últimos 7 días. Fuente: Health Connect. No equivalen a sesiones confirmadas por tu Coach.';
            if(combined)note.textContent='Últimos registros disponibles de 7 días: hasta 20 entrenamientos IBERFIT confirmados y 10 actividades importadas. Los registros de dos fuentes pueden corresponder a una misma sesión; no se suman ni modifican la adherencia. Los entrenamientos IBERFIT se muestran por fecha de finalización.';
            const list=document.createElement('ul');
            if(evolution){
              note.textContent='Último registro disponible por deporte (hasta 10 actividades de los últimos 7 días). No mide el cumplimiento del plan.';
              for(const row of connected360WorkoutMix(rows)){
                const item=document.createElement('li');
                const label=document.createElement('strong');
                label.textContent=row.label;
                item.append(label,document.createTextNode(' · '+row.detail));
                if(row.observedDays!==null){
                  const coverage=document.createElement('small');
                  const labelDays=document.createElement('span');
                  labelDays.textContent='Días con registros de este deporte';
                  coverage.append(document.createTextNode(' · '),labelDays,document.createTextNode(': '+row.observedDays));
                  item.append(coverage);
                }
                if(row.rangeBoundary){
                  const boundary=document.createElement('small');
                  boundary.textContent='Los registros de distinto origen o autorización no se combinan en rangos.';
                  item.append(boundary);
                }
                if(row.ranges?.length){
                  const ranges=document.createElement('details');
                  const title=document.createElement('summary');
                  title.textContent='Variación observada';
                  const details=document.createElement('ul');
                  for(const range of row.ranges){
                    const metric=document.createElement('li');
                    const name=document.createElement('span');
                    name.textContent=range.label;
                    metric.append(name,document.createTextNode(': '+range.text+' · '));
                    const days=document.createElement('span');
                    days.textContent='Días con medición';
                    metric.append(days,document.createTextNode(': '+range.observedDays));
                    details.append(metric);
                  }
                  const caveat=document.createElement('small');
                  caveat.textContent='Rangos de los registros disponibles; no acreditan mejora ni condiciones comparables.';
                  ranges.append(title,details,caveat);
                  item.append(ranges);
                }
                list.append(item);
              }
              const action=document.createElement('button');
              action.type='button';action.dataset.m26Area='actividad';
              action.textContent='Ver mi actividad';
              children.push(heading,note,list,action);
            }else{
              children.push(heading,note,...(combined?[renderActivityJournalPage(document,timelineRows,null,{allowDateFilter:!fullHistory})]:renderProductionWorkoutDays(document,timelineRows)));
              if(today){
                const action=document.createElement('button');action.type='button';action.dataset.m26Area='actividad';
                action.className='m26-activity-history-link';action.textContent='Ver todas mis actividades';children.push(action);
              }
            }
          }
          if(fullHistory){
            const action=document.createElement('button');
            action.type='button';
            action.textContent='Consultar historial de actividades importadas';
            action.className='m26-activity-history-link';
            action.addEventListener('click',async()=>{
              if(!stillCurrent()||action.disabled)return;
              action.disabled=true;
              await renderActivityPage(null,[]);
            });
            children.unshift(renderActivityHistoryDateSearch(document,{
              now,active:stillCurrent,onSearch:(cursor,day)=>renderActivityPage(cursor,[],day),
            }),action);
          }
          history.replaceChildren(...children);
          history.hidden=!timelineRows.length&&!fullHistory;

          async function renderActivityPage(cursor,previousCursors,day=''){
            if(!stillCurrent()||!history.isConnected)return;
            const heading=document.createElement('h4');
            heading.textContent=day?'Actividad importada en la fecha elegida':'Historial de actividad importada';
            heading.tabIndex=-1;
            const status=document.createElement('p');
            status.setAttribute('role','status');
            status.textContent='Consultando actividades…';
            history.replaceChildren(heading,status);
            heading.focus?.();
            const makeControls=(...buttons)=>{
              const group=document.createElement('div');
              group.className='m26-activity-history-navigation';
              group.append(...buttons);
              return group;
            };
            const makeAction=(label,handler)=>{
              const button=document.createElement('button');
              button.type='button';button.textContent=label;
              button.addEventListener('click',()=>{
                if(!stillCurrent()||!button.isConnected||button.disabled)return;
                button.disabled=true;void handler();
              });
              return button;
            };
            try{
              const token=await getToken();
              if(!stillCurrent()||!history.isConnected)return;
              const page=await transport.connected360ProductionActivityPage(token,cursor);
              if(!stillCurrent()||!history.isConnected)return;
              const scoped=connected360ActivityDatePage(page,day);
              status.textContent=day&&!scoped.matchingCount?'No hay más registros importados para la fecha elegida.':page.rows.length
                ?'Página '+(previousCursors.length+1)+' · Actividades importadas de Health Connect; no equivalen a sesiones confirmadas.'
                :'No hay más actividades autorizadas.';
              const search=renderActivityHistoryDateSearch(document,{day,active:stillCurrent,
                onSearch:(next,date)=>renderActivityPage(next,[],date)});
              const groups=renderSelectedHistoryDay(document,page,{day,now:new Date(),first:previousCursors.length===0,clientId:expected.clientId,before:cursor?.startedAt??null})??(scoped.matchingCount?[renderActivityJournalPage(document,page.rows,cursor?.startedAt??null,{day,allowDateFilter:false})]:[]);
              const controls=[];
              if(previousCursors.length)controls.push(makeAction('Anterior',()=>
                renderActivityPage(previousCursors.at(-1),previousCursors.slice(0,-1),day)));
              if(scoped.nextCursor)controls.push(makeAction('Siguiente',()=>
                renderActivityPage(scoped.nextCursor,[...previousCursors,cursor],day)));
              controls.push(makeAction('Volver al resumen',()=>refreshProductionSummary(wrap,{supersede:true})));
              history.append(search,...groups,makeControls(...controls));
            }catch{
              if(!stillCurrent()||!history.isConnected)return;
              status.textContent='No se pudo consultar el historial autorizado. Puedes reintentar.';
              history.append(makeControls(
                makeAction('Reintentar',()=>renderActivityPage(cursor,previousCursors,day)),
                makeAction('Volver al resumen',()=>refreshProductionSummary(wrap,{supersede:true}))));
            }
          }
        }
      }
    }catch{
      if(stillCurrent()){
        if(feed)feed.hidden=false;
        target.textContent='No se ha podido actualizar el historial. '+
          'Los datos existentes se conservan y se reintentará al volver a abrir IBERFIT.';
        const history=wrap.querySelector?.('[data-prod-connected360-workouts]');
        if(history){history.replaceChildren();history.hidden=true;}
      }
    }finally{
      if(stillCurrent()&&refresh)refresh.disabled=false;
    }
  }
  async function autoSyncNativeProviders({signal=null,markRetry=()=>{}}={}){
    const session=context(store);
    if(signal?.aborted||session.role!=='client'||!session.ownerId||
      String(session.ownerId)!==String(ownerId)||!isOnline()||
      productionHistoryRetired||productionHistoryMutationDepth>0)return [];
    const rows=store.getState().collections?.wearableConnections||[];
    const providers=[...new Set(rows.filter(isCertifiedNativeAutoSyncSource).map((item)=>normalizeWearableProvider(item.provider||item.source)).filter((provider)=>provider&&bridge.nativeProviders.includes(provider)&&wearableZeroCostPolicy(provider)?.productionAllowed&&bridge.isAvailable(provider)))];
    const results=[];
    if(productionSync&&!signal?.aborted){
      let savedPage=false,pendingPage=false;
      const receiptEpoch=productionReceiptEpoch;
      const canContinue=()=>{
        const doc=root.ownerDocument||globalThis.document;
        if(!mounted||productionHistoryRetired||productionHistoryMutationDepth>0||!isOnline()
          ||doc?.visibilityState==='hidden')return false;
        try{return assertWearableClientContinuity(session,context(store));}catch{return false;}
      };
      try{
        const result=await runConnected360ForegroundPages({
          runPage:()=>productionSync.sync({signal}),canRun:canContinue,signal,
          onPage:page=>{
            savedPage=savedPage||page?.ok===true;
            pendingPage=page?.workoutHistoryPending===true;
          },
        });
        if(signal?.aborted||!canContinue())return results;
        {
          const receipt=summarizeWearableForegroundReceipt(result,savedPage);
          results.push(receipt);
          paintProductionSyncReceipt(receipt);
          if(result?.ok===true||(savedPage&&result?.skipped==='no-recent-observations')){
            const wrap=visibleWearableHistoryWrap(root)||root.querySelector?.('[data-prod-connected360]');
            if(wrap?.isConnected)void refreshProductionSummary(wrap,{supersede:true});
          }
        }
      }catch(error){
        if(signal?.aborted||!canContinue())return results;
        if(pendingPage||productionReceiptEpoch!==receiptEpoch){
          const wrap=root.querySelector?.('[data-prod-connected360]');
          const note=wrap?.querySelector?.('[data-prod-connected360-status]');
          if(note)note.textContent='La recuperación del historial se ha interrumpido. Continuará en una próxima sincronización.';
          if((savedPage||productionReceiptEpoch!==receiptEpoch)&&wrap?.isConnected)
            void refreshProductionSummary(wrap,{supersede:true});
        }
        // Keep the production result in slot zero even when the native read
        // fails, so another provider's success cannot confirm Android sync.
        results.push(Object.freeze({skipped:'sync-interrupted',
          partial:savedPage||productionReceiptEpoch!==receiptEpoch}));
        paintProductionSyncReceipt(results[0]);
        markRetry();
        emitDiagnostic('connected360-prod-foreground',error);
      }
    }
    for(const provider of providers){
      if(signal?.aborted||productionHistoryRetired||productionHistoryMutationDepth>0)break;
      try{
        assertWearableClientContinuity(session,context(store));
        const result=await connectNativeProvider(provider,{interactive:false,silent:true,signal});
        if(signal?.aborted)break;
        assertWearableClientContinuity(session,context(store));
        results.push(result);
      }catch(error){
        // Account rotation is not a recoverable per-provider failure:
        // stop the entire cycle before reaching another native source.
        if(signal?.aborted||
          error?.message==='M26_WEARABLE_SYNC_INVALIDATED'||
          error?.message==='M26_WEARABLE_ACCOUNT_CHANGED')break;
        markRetry();
        emitDiagnostic('wearable-auto-sync',error);
      }
    }
    return results;
  }

  const foregroundSync=createWearableForegroundSync({
    run:autoSyncNativeProviders,
    canRun:()=>{
      const {role,clientId}=context(store);
      const doc=root.ownerDocument||globalThis.document;
      return mounted&&role==='client'&&Boolean(clientId)&&Boolean(isOnline())
        &&!productionHistoryRetired&&productionHistoryMutationDepth===0
        &&String(context(store).ownerId||'')===String(ownerId)&&doc?.visibilityState!=='hidden';
    },
  });

  function requestForegroundSync({force=false}={}){
    if(appleForeground)void appleForeground.trigger({force}).catch(error=>emitDiagnostic('connected360-apple-foreground-qa',error));
    void foregroundSync.trigger({force}).catch((error)=>{
      emitDiagnostic('wearable-foreground-sync',error);
    });
  }

  // Only a signed Android production host may refresh periodically and only
  // while the same consenting Client is active in the visible foreground.
  const nativeForegroundHeartbeat=createNativeForegroundHeartbeat({
    canRun:()=>{
      const actor=context(store),doc=root.ownerDocument||globalThis.document;
      return mounted&&Boolean(productionSync)&&actor.role==='client'
        &&Boolean(actor.clientId)&&String(actor.ownerId||'')===String(ownerId)
        &&!productionHistoryRetired&&productionHistoryMutationDepth===0
        &&Boolean(isOnline())&&doc?.visibilityState!=='hidden';
    },
    onTick:()=>requestForegroundSync(),
  });
  function onForegroundVisibility(){
    const doc=root.ownerDocument||globalThis.document;
    if(doc?.visibilityState==='hidden'){
      appleReadEpoch+=1;
      root.querySelectorAll?.('[data-apple-qa-workouts]')?.forEach?.(node=>node.replaceChildren());
      nativeForegroundHeartbeat.stop();
      foregroundSync.invalidate();
      productionSync?.invalidate();
      appleForeground?.suspend();
      clearProductionHistorySurface();
      return;
    }
    if(doc?.visibilityState==='visible'){
      nativeForegroundHeartbeat.start();
      requestForegroundSync();
      enhanceControls();
      const wrap=visibleWearableHistoryWrap(root);
      if(wrap)void refreshProductionSummary(wrap);
    }
  }

  function onPageHide(){
    // Background/BFCache must not resume a stale health read or identity lease.
    appleReadEpoch+=1;
    root.querySelectorAll?.('[data-apple-qa-workouts]')?.forEach?.(node=>node.replaceChildren());
    nativeForegroundHeartbeat.stop();
    foregroundSync.invalidate();
    productionSync?.invalidate();
    appleForeground?.suspend();
    clearProductionHistorySurface();
  }

  function onPageShow(){
    const doc=root.ownerDocument||globalThis.document;
    if(doc?.visibilityState!=='hidden'){
      nativeForegroundHeartbeat.start();
      requestForegroundSync();
      enhanceControls();
      const wrap=visibleWearableHistoryWrap(root);
      if(wrap)void refreshProductionSummary(wrap);
    }
  }
  function onNativeHealthPermissionsReturned(){
    // Android only signals that its permission screen returned, NOT whether
    // the user granted it. A previous no-permission read must never be reused.
    if(!mounted||!productionSync)return;
    const expected=qaClientIdentity();
    const epoch=nativeIdentityEpoch;
    if(expected.role!=='client'||!expected.ownerId||!expected.clientId)return;
    const stillCurrent=()=>{
      const current=qaClientIdentity();
      return mounted&&epoch===nativeIdentityEpoch&&
        current.role==='client'&&current.ownerId===expected.ownerId&&
        current.clientId===expected.clientId;
    };
    foregroundSync.invalidate();
    productionSync.invalidate();
    const outcome=(confirmed)=>{
      if(!stillCurrent())return;
      // UI confirmation only: consent, authorization and uploads remain
      // guarded by productionSync. No health records enter this DOM event.
      root.dispatchEvent?.(new CustomEvent('m26:connected360-native-permission-outcome',{
        detail:{confirmed:confirmed===true},
      }));
    };
    void foregroundSync.trigger({force:true}).then((results)=>{
      if(!stillCurrent())return;
      const nativeResult=Array.isArray(results)?results[0]:null;
      outcome(nativeResult?.ok===true||nativeResult?.skipped==='no-recent-observations');
    }).catch(error=>{
      emitDiagnostic('connected360-prod-os-permissions-return',error);
      outcome(false);
    });
  }

  // User-initiated existing OS-permissions review: absolutely no consent
  // mutation, no new scopes, no upload from the button itself.
  async function reviewProductionHealthPermissions(){
    const account=qaClientIdentity();
    if(!mounted||!productionSync||!productionNative
      ||account.role!=='client'||!account.ownerId||!account.clientId)
      throw new Error('M26_V46_PROD_CLIENT_REQUIRED');
    const flags=await productionSync.availability();
    const latest=qaClientIdentity();
    if(flags.serverEnabled!==true||latest.ownerId!==account.ownerId
      ||latest.clientId!==account.clientId||!mounted)
      throw new Error('M26_V46_PROD_PERMISSION_REVIEW_UNAVAILABLE');
    productionNative.requestPermissions([]);
    return Object.freeze({requested:true,permissionReviewOnly:true});
  }

  // Same authenticated native route for the first-day welcome and the
  // Devices screen. No implicit grant, background consent or legacy QA path.
  async function startProductionHealthConnection(scopes){
    if(!mounted||!productionSync||!productionNative)
      throw new Error('M26_V46_PROD_NATIVE_REQUIRED');
    if(!Array.isArray(scopes)||!scopes.length||scopes.length>5
      ||new Set(scopes).size!==scopes.length
      ||scopes.some(metric=>!['steps','sleepMinutes','restingHeartRate',
        'generalHeartRate','exerciseSessions'].includes(metric)))
      throw new Error('M26_V46_PROD_EXPLICIT_CONSENT_REQUIRED');
    const account=qaClientIdentity(),epoch=nativeIdentityEpoch;
    const current=()=>{const latest=qaClientIdentity();return mounted&&!productionHistoryRetired&&Boolean(account.ownerId)&&Boolean(account.clientId)&&epoch===nativeIdentityEpoch&&latest.role==='client'&&latest.ownerId===account.ownerId&&latest.clientId===account.clientId;};
    const flags=await productionSync.availability();
    if(!current())throw new Error('M26_V46_PROD_OWNER_CHANGED');
    if(flags.serverEnabled!==true)throw new Error('M26_V46_PROD_NOT_ACTIVATED');
    await productionSync.authorize(scopes);
    if(!current())throw new Error('M26_V46_PROD_OWNER_CHANGED');
    // Android shows its own independent grant ceremony only after explicit
    // user action and after the server has accepted the selected categories.
    productionNative.requestPermissions(scopes);
    return Object.freeze({requested:true});
  }
  async function connectHealthConnect({capabilities=null}={}){
    if(!bridge.support.healthConnect.available){
      throw new Error('M26_WEARABLE_NATIVE_BRIDGE_UNAVAILABLE');
    }

    const plan=createHealthConnectHistoricalPlan({
      capabilities:
        Array.isArray(capabilities)&&capabilities.length
          ?capabilities
          :undefined,
      days:30,
    });

    return connectNativeProvider(
      'health_connect',
      {
        metrics:plan.metrics,
        startDate:plan.startDate,
        endDate:plan.endDate,
      },
    );
  }

  async function deleteAll(){
    const accepted=globalThis.confirm?.(
      'Se eliminarán de IBERFIT todos tus resúmenes y conexiones de dispositivos. Esta acción no elimina datos del dispositivo de origen.',
    );

    if(!accepted)return false;

    setStatus(
      root,
      'Eliminando tus datos de dispositivos…',
      'pending',
    );

    qaReadEpoch+=1;
    qaV46ReadEpoch+=1;
    appleReadEpoch+=1;
    qaImporter.clear();
    productionSync?.invalidate();
    appleForeground?.invalidate();
    productionHistoryMutationDepth+=1;
    clearProductionHistorySurface();
    foregroundSync.invalidate();
    try{await remoteSync.deleteAll();}finally{productionHistoryMutationDepth-=1;}
    clearPreview(false);

    setStatus(
      root,
      'Datos y conexiones wearable eliminados de IBERFIT.',
      'success',
    );

    return true;
  }

  async function onSubmit(event){
    const form=event.target.closest?.(
      '[data-wearable-import]',
    );

    if(!form)return;

    event.preventDefault?.();

    try{
      await analyze(form);
    }catch(error){
      if(error?.m26Silent)return;

      const code=emitDiagnostic(
        'wearable-import',
        error,
      );

      setStatus(
        root,
        `${friendlyError(code)} Código: ${code}.`,
        'error',
      );
    }
  }

  function clearQaSensitiveSurface(){
    for(const item of coachSharingPanels){if(item.provider==='apple_health'||item.panel?.dataset?.qaAndroidCoachDetailSharing==='true'){item.retire();coachSharingPanels.delete(item);}}
    root.querySelectorAll?.('[data-apple-qa-workouts]')?.forEach?.(node=>node.replaceChildren());
    root.querySelectorAll?.('[data-apple-qa-status]')?.forEach?.(node=>{
      node.textContent='';
    });
    root.querySelectorAll?.('[data-qa-health-preview]')?.forEach?.(preview=>{
      preview.hidden=true;
    });
    root.querySelectorAll?.('[data-qa-health-records]')?.forEach?.(list=>{
      list.textContent='';
    });
    root.querySelectorAll?.('[data-qa-health-status]')?.forEach?.(node=>{
      node.textContent='';
    });
    root.querySelectorAll?.('[data-qa-v46-evidence-status]')?.forEach?.(node=>{
      node.textContent='';
    });
    root.querySelectorAll?.('[data-qa-v46-scope]')?.forEach?.(input=>{
      input.checked=false;input.disabled=true;
    });
    root.querySelectorAll?.('[data-wearable-action="qa-v46-evidence-confirm"]')?.forEach?.(button=>{
      button.disabled=true;
    });
    root.querySelectorAll?.('[data-qa-health-consent]')?.forEach?.(input=>{
      input.checked=false;
      input.disabled=true;
    });
    root.querySelectorAll?.('[data-wearable-action="qa-health-confirm"]')?.forEach?.(btn=>{
      btn.disabled=true;
    });
  }

  function clearPreview(showStatus=true){
    tasks.cancel();
    currentPreview=null;
    qaReadEpoch+=1;
    qaV46ReadEpoch+=1;
    appleReadEpoch+=1;
    qaImporter.clear();
    qaV46Importer.clear();
    clearQaSensitiveSurface();
    const node=root.querySelector?.(
      '[data-wearable-preview]',
    );

    if(node){
      node.innerHTML='';
      node.hidden=true;
    }

    const form=root.querySelector?.(
      '[data-wearable-import]',
    );

    form?.reset?.();
    setFormBusy(form,false);

    if(showStatus){
      setStatus(
        root,
        'Vista previa eliminada.',
        'success',
      );
    }
  }

  function useInCheckin(){
    if(!currentPreview){
      throw new Error(
        'M26_WEARABLE_PREVIEW_REQUIRED',
      );
    }

    const notes=root.querySelector?.(
      '[data-engagement-form="checkin"] textarea[name="notes"]',
    );

    if(!notes){
      throw new Error(
        'M26_WEARABLE_CHECKIN_FORM_REQUIRED',
      );
    }

    const text=wearableContextText(
      currentPreview,
    );

    const previous=String(
      notes.value||'',
    ).trim();

    if(!previous.includes(text)){
      notes.value=[
        previous,
        text,
      ]
        .filter(Boolean)
        .join('\n\n')
        .slice(0,1000);
    }

    notes.dispatchEvent?.(
      new Event(
        'input',
        {bubbles:true},
      ),
    );

    notes.focus?.({
      preventScroll:false,
    });

    setStatus(
      root,
      'Resumen añadido al registro de bienestar. Revísalo antes de enviarlo.',
      'success',
    );
  }

  function downloadSummary(){
    if(!currentPreview){
      throw new Error(
        'M26_WEARABLE_PREVIEW_REQUIRED',
      );
    }

    const {
      records,
      ...safePreview
    }=currentPreview;

    downloadJson(
      {
        schema:'iberfit-device-summary-v44',
        ...safePreview,
        notice:'Resumen sin archivo original, nombres, correos ni tokens.',
      },
      `iberfit-resumen-dispositivos-${new Date().toISOString().slice(0,10)}.json`,
    );

    setStatus(
      root,
      'Resumen descargado sin incluir el archivo original.',
      'success',
    );
  }

  // Demand-only display. A render/route/session change, background, offline
  // or the short display lease retires the result; no refresh timer or cache.
  function enhanceCoachActivity(){
    const host=root.querySelector?.('[data-connected360-coach-activity]');
    const scope=host&&mounted&&!productionHistoryRetired&&typeof readCoachActivity==='function'
      ?getCoachActivityScope():null;
    if(coachActivityPanel&&(!host||host!==coachActivityPanel.host
      ||!sameConnected360CoachScope(scope,coachActivityPanel.scope))){
      coachActivityPanel.retire();coachActivityPanel=null;
    }
    if(!host||!scope||scope.actorId!==String(ownerId)||coachActivityPanel)return;
    const document=host.ownerDocument;
    const title=document.createElement('h3');title.textContent='Actividad externa compartida';
    const note=document.createElement('p');
    note.textContent='Días y deportes autorizados por el cliente. No sustituyen las sesiones confirmadas ni determinan su recuperación.';
    const action=document.createElement('button');action.type='button';action.textContent='Consultar actividad compartida';
    const status=document.createElement('p');status.setAttribute('role','status');
    const body=document.createElement('div');
    let epoch=0,timer=null,abort=null,trendPanel=null,detailPanel=null,androidDetailPanel=null;
    const clear=()=>{
      trendPanel?.clear();
      detailPanel?.clear();
      androidDetailPanel?.clear();
      abort?.abort();abort=null;
      epoch+=1;if(timer!==null){clearTimeout(timer);timer=null;}
      body.replaceChildren();status.textContent='';action.disabled=false;
    };
    const retire=()=>{clear();trendPanel?.retire();detailPanel?.retire();androidDetailPanel?.retire();host.hidden=true;host.replaceChildren();};
    const active=()=>mounted&&!productionHistoryRetired&&host.isConnected&&isOnline()
      &&document.visibilityState!=='hidden'&&sameConnected360CoachScope(scope,getCoachActivityScope());
    action.addEventListener('click',async()=>{
      if(!active()||action.disabled)return;
      clear();const request=epoch;abort=new AbortController();action.disabled=true;
      status.textContent='Consultando actividad compartida…';
      const stillCurrent=()=>request===epoch&&active();
      try{
        const result=await readCoachActivity(scope,stillCurrent,{signal:abort.signal});
        if(!stillCurrent())return;
        status.textContent=result.days.length?'Registros disponibles de los últimos 7 días.':'No hay actividad compartida disponible en esta ventana.';
        const continuity=result.continuityCues??(result.cue?[result.cue]:[]);
        for(const observation of continuity){
          const cue=document.createElement('p');cue.className='m26-notice';
          const source=observation.basis==='combined'?' (IBERFIT y actividad compartida)':
            observation.basis==='external'?' (actividad compartida)':'';
          const period=observation.periodStart&&observation.periodEnd
            ?' · '+observation.periodStart+' — '+observation.periodEnd:'';
          cue.textContent=observation.days+(observation.discipline==='running'
            ?' · Días consecutivos con carrera registrada':' · Días consecutivos con actividad registrada')
            +source+period+'. Revisa la recuperación antes de decidir.';
          body.append(cue);
        }
        for(const observation of result.disciplineCues??[]){
          const cue=document.createElement('p');cue.className='m26-notice';
          cue.textContent=observation.label+' · '+observation.days+' · Días consecutivos con actividad registrada. Revisa la recuperación antes de decidir.';
          body.append(cue);
        }
        const list=document.createElement('ul');
        for(const day of result.days){
          const item=document.createElement('li'),date=document.createElement('strong');
          date.textContent=day.date;item.append(date);
          for(const [index,sport] of day.sports.entries()){
            const label=document.createElement('span');
            label.textContent=typeof sport==='string'?sport:sport.label;
            item.append(document.createTextNode(index?', ':' · '),label);
            if(typeof sport!=='string'&&Array.isArray(sport.providers)){
              const sources=document.createElement('small');
              sources.textContent=' ('+sport.providers.map(provider=>provider==='apple_health'?'Apple Salud':'Health Connect').join(' / ')+')';
              item.append(sources);
            }
          }
          list.append(item);
        }
        if(result.days.length)body.append(list);
        // Drop the displayed evidence after a short lease; never poll.
        timer=setTimeout(()=>{if(request===epoch)clear();},30000);
      }catch{
        if(stillCurrent())status.textContent='No se pudo consultar actividad autorizada. Comprueba el acceso e inténtalo nuevamente.';
      }finally{
        if(request===epoch){if(active())action.disabled=false;else clear();}
      }
    });
    coachActivityPanel={host,scope,clear,retire};
    host.replaceChildren(title,note,action,status,body);host.hidden=false;
    // Longitudinal reading has its own purpose and action. Keep the live
    // session cockpit compact: the comparison belongs in the expediente.
    if(scope.area==='expediente'&&scope.provider==='apple_health'
      &&transport.connected360AppleCandidateAvailable?.()===true&&typeof transport.connected360AppleCandidateCoachTrends==='function'){
      trendPanel=mountConnected360AppleTrendsPanel(host,{clientId:scope.clientId,stillCurrent:active,transport,
        readProfessional:(days,live,{signal})=>readCoachActivity(scope,live,{signal,trendDays:days})});
    }
    if(scope.area==='expediente'&&scope.provider==='apple_health'
      &&transport.connected360AppleCandidateAvailable?.()===true&&typeof transport.connected360AppleCandidateCoachActivityPage==='function'){
      detailPanel=mountConnected360AppleCoachDetailPanel(host,{stillCurrent:active,transport,
        readProfessional:(cursor,live,{signal})=>readCoachActivity(scope,live,{signal,detailPage:true,cursor})});
    }
    if(scope.area==='expediente'&&transport.connected360AndroidDetailCandidateAvailable?.()===true&&typeof transport.connected360AndroidCandidateCoachActivityPage==='function'){
      androidDetailPanel=mountConnected360AndroidCoachDetailPanel(host,{stillCurrent:active,transport,
        readProfessional:(cursor,live,{signal})=>readCoachActivity(scope,live,{signal,androidDetailPage:true,cursor})});
    }
  }
  function enhanceDocumentConsent(){
    if(documentConsentPanel&&!documentConsentPanel.active())retireDocumentConsent();
    if(documentConsentPanel||!mounted||productionHistoryRetired||!isOnline()||documentConsentApi?.available?.()!==true)return;
    const host=root.querySelector?.('[data-m26-device-hub] .m26-device-data-management .m26-device-hub-body');
    const expected=qaClientIdentity(),identityEpoch=nativeIdentityEpoch;
    if(!host||expected.role!=='client'||!expected.ownerId||!expected.clientId||root.ownerDocument?.visibilityState==='hidden')return;
    documentConsentPanel=mountDocumentConsentPanel(host,{clientId:expected.clientId,api:documentConsentApi,stillCurrent:()=>{
      const current=qaClientIdentity();
      return mounted&&!productionHistoryRetired&&isOnline()&&identityEpoch===nativeIdentityEpoch&&host.isConnected
        &&current.role==='client'&&current.ownerId===expected.ownerId&&current.clientId===expected.clientId;
    }});
  }
  function enhanceControls(){
    enhanceDocumentConsent();
    for(const item of coachSharingPanels){if(!item.active()){item.retire();coachSharingPanels.delete(item);}}
    enhanceCoachActivity();
    const archiveOwner=context(store);
    const {role}=archiveOwner;

    const archiveHost=root.querySelector?.('[data-confirmed-training-archive-host]');
    if(confirmedArchive&&(!confirmedArchive.active()||confirmedArchive.panel.parentNode!==archiveHost)){
      confirmedArchive.retire();confirmedArchive=null;
    }
    if(!confirmedArchive&&archiveHost&&mounted&&!productionHistoryRetired&&role==='client'&&archiveOwner.clientId&&
      archiveOwner.ownerId&&String(archiveOwner.ownerId)===String(ownerId)){
      const archiveEpoch=nativeIdentityEpoch;
      confirmedArchive=mountConfirmedTrainingArchive(archiveHost,{getRecords:()=>confirmedTrainingRecords(store,archiveOwner.clientId),active:()=>{
        const current=context(store);
        return mounted&&!productionHistoryRetired&&archiveEpoch===nativeIdentityEpoch&&archiveHost.isConnected&&
          current.role==='client'&&current.ownerId===archiveOwner.ownerId&&current.clientId===archiveOwner.clientId;
      }});
    }

    if(role!=='client')return;

    const feed=root.querySelector?.('[data-prod-connected360-feed]');
    if(appleOwnerFeed&&(!appleOwnerFeed.active()||appleOwnerFeed.host!==feed)){appleOwnerFeed.retire();appleOwnerFeed=null;}
    if(feed&&!appleOwnerFeed&&appleForegroundEnabled&&!canReadProductionHistory()
      &&mounted&&!productionHistoryRetired&&productionHistoryMutationDepth===0&&isOnline()
      &&root.ownerDocument?.visibilityState!=='hidden'&&typeof transport.connected360AppleCandidateHistory==='function'){
      appleOwnerFeed=mountAppleOwnerFeed(feed);
    }
    if(feed&&canReadProductionHistory()&&productionHistoryMutationDepth===0&&!feed.querySelector?.('[data-prod-connected360]')){
      const expected=qaClientIdentity();
      if(expected.ownerId&&expected.clientId){
        const wrap=feed.ownerDocument.createElement('section');
        wrap.dataset.prodConnected360='true';
        wrap.className='m26-wearable-native-connect';
        appendProductionHistory(wrap,{feed:true});
        feed.append(wrap);
        void refreshProductionSummary(wrap);
      }
    }

    const form=root.querySelector?.(
      '[data-wearable-import]',
    );

    const actionGrid=form?.querySelector?.(
      '.m26-action-grid',
    );

    if(
      actionGrid
      &&!actionGrid.querySelector(
        '[data-wearable-action="sync-pending"]',
      )
    ){
      const syncButton=document.createElement(
        'button',
      );

      syncButton.type='button';
      syncButton.dataset.wearableAction=
        'sync-pending';
      syncButton.textContent=
        'Sincronizar pendientes';

      actionGrid.append(syncButton);

      const deleteButton=document.createElement(
        'button',
      );

      deleteButton.type='button';
      deleteButton.className=
        'm26-danger-action';
      deleteButton.dataset.wearableAction=
        'delete-all';
      deleteButton.textContent=
        'Eliminar mis datos';

      actionGrid.append(deleteButton);
    }

    const healthConnectCard=root.querySelector?.(
      '[data-provider="health_connect"]',
    );

    if(
      healthConnectCard
      &&bridge.support.healthConnect.available
      &&!healthConnectCard.querySelector(
        '[data-health-connect-capabilities]',
      )
    ){
      const fieldset=document.createElement('fieldset');
      fieldset.className='m26-health-connect-capabilities';
      fieldset.dataset.healthConnectCapabilities='true';

      const legend=document.createElement('legend');
      legend.textContent='Datos que quieres compartir con IBERFIT';
      fieldset.append(legend);

      const intro=document.createElement('p');
      intro.textContent=
        'Puedes autorizar solo las categorías que quieras. IBERFIT solicita lectura, no escritura.';
      fieldset.append(intro);

      for(const capability of HEALTH_CONNECT_HISTORICAL_CAPABILITIES){
        const label=document.createElement('label');
        label.className='m26-health-connect-capability';

        const input=document.createElement('input');
        input.type='checkbox';
        input.checked=true;
        input.value=capability.key;
        input.dataset.healthConnectCapability=capability.key;

        const copy=document.createElement('span');
        const strong=document.createElement('strong');
        strong.textContent=capability.label;
        const small=document.createElement('small');
        small.textContent=capability.purpose;

        copy.append(strong,small);
        label.append(input,copy);
        fieldset.append(label);
      }

      const privacy=document.createElement('p');
      privacy.className='m26-notice';
      privacy.textContent=
        'Lectura inicial limitada a 30 días. No se solicita historial completo ni lectura en segundo plano.';
      fieldset.append(privacy);

      healthConnectCard.append(fieldset);
    }

    if(productionSync){
      const nativeCard=root.querySelector?.('[data-provider="health_connect"]');
      if(nativeCard&&!nativeCard.querySelector?.('[data-prod-connected360]')){
        const wrap=document.createElement('section');
        wrap.dataset.prodConnected360='true';
        wrap.className='m26-wearable-native-connect';
        const intro=document.createElement('p');
        intro.textContent='Vincula una vez tus entrenamientos y frecuencia cardíaca. Después, IBERFIT actualizará automáticamente los datos disponibles al abrir la aplicación.';
        const consentArea=document.createElement('div');
        consentArea.dataset.prodConnected360Scopes='true';
        for(const [metric,copy] of [
          ['steps','Compartir mis pasos diarios'],
          ['sleepMinutes','Compartir mi duración de sueño'],
          ['restingHeartRate','Compartir mi frecuencia cardíaca en reposo'],
          ['generalHeartRate','Compartir mi frecuencia cardíaca general (no FC en reposo)'],
          ['exerciseSessions','Actividades y entrenamientos · hasta 30 días iniciales disponibles'],
        ]){
          const label=document.createElement('label');
          label.className='m26-wearable-qa-consent';
          const checkbox=document.createElement('input');
          checkbox.type='checkbox';
          checkbox.dataset.prodConnected360Scope=metric;
          checkbox.checked=metric==='exerciseSessions'||metric==='generalHeartRate';
          const span=document.createElement('span');span.textContent=copy;
          label.append(checkbox,span);consentArea.append(label);
        }
        const permissions=document.createElement('button');
        permissions.type='button';
        permissions.dataset.wearableAction='prod-connected360-permissions';
        permissions.textContent='Revisar permisos de Android';
        permissions.disabled=true;
        const connect=document.createElement('button');
        connect.type='button';
        connect.dataset.wearableAction='prod-connected360-connect';
        connect.textContent='Sí, vincular dispositivo';
        connect.className='m26-primary-action';
        connect.disabled=true;
        let available=false;
        const updateConnect=()=>{connect.disabled=!available||!consentArea.querySelector('input:checked')||connect.dataset.connecting==='true';};
        consentArea.addEventListener('change',updateConnect);
        const note=document.createElement('p');
        note.dataset.prodConnected360Status='true';
        note.setAttribute('role','status');
        note.textContent='Verificando disponibilidad segura…';
        const options=document.createElement('details');
        const optionsTitle=document.createElement('summary');
        optionsTitle.textContent='Personalizar datos compartidos';
        options.append(optionsTitle,consentArea);
        wrap.append(intro,connect,note,options,permissions);
        const syncNote=document.createElement('p');
        syncNote.dataset.prodConnected360SyncState='true';
        syncNote.setAttribute('role','status');
        syncNote.setAttribute('aria-atomic','true');
        const check=document.createElement('button');
        check.type='button';
        check.className='m26-wearable-native-action';
        check.dataset.wearableAction='prod-connected360-check-connection';
        check.textContent='Comprobar conexión y actividad';
        const diagnostic=document.createElement('section');
        diagnostic.className='m26-cl360-diagnostic';
        const diagnosticTitle=document.createElement('h4');
        diagnosticTitle.textContent='Estado de la conexión';
        const diagnosticInfo=document.createElement('p');
        diagnosticInfo.textContent='Comprueba los permisos y la actividad disponible sin volver a vincular el reloj. No equivale a una conexión en directo.';
        diagnostic.append(diagnosticTitle,diagnosticInfo,check,syncNote);
        wrap.append(diagnostic);
        if(!feed)appendProductionHistory(wrap,{native:true});
        nativeCard.append(wrap);
        const generation=nativeIdentityEpoch;
        if(!feed)void refreshProductionSummary(wrap);
        let availabilityRequest=null;
        const current=()=>generation===nativeIdentityEpoch&&wrap.isConnected&&mounted
          &&qaClientIdentity().role==='client'&&Boolean(qaClientIdentity().ownerId)
          &&!productionHistoryRetired;
        const checkAvailability=()=>{
          if(!current())return Promise.resolve(false);
          if(availabilityRequest)return availabilityRequest;
          availabilityRequest=(async()=>{
            try{
              const flags=await productionSync.availability();
              if(!current())return false;
              const enabled=flags.serverEnabled===true;
              available=enabled;
              wrap.dataset.prodConnected360Available=String(enabled);
              permissions.disabled=!enabled;
              updateConnect();
              note.textContent=enabled
                ?'Confirma una vez los permisos del teléfono. No tendrás que vincularlo de nuevo en cada entrenamiento.'
                :'Integración nativa instalada; activación sanitaria pendiente de certificación.';
              return enabled;
            }catch{
              if(!current())return false;
              available=false;
              connect.disabled=true;permissions.disabled=true;
              wrap.dataset.prodConnected360Available='false';
              note.textContent='No se ha podido verificar la conexión de salud. Puedes volver a comprobarla.';
              return false;
            }
          })().finally(()=>{availabilityRequest=null;});
          return availabilityRequest;
        };
        productionAvailabilityChecks.set(wrap,checkAvailability);
        void checkAvailability();
      }
    }

    if(!productionSync&&canReadProductionHistory()&&healthConnectCard&&!feed&&!healthConnectCard.querySelector?.('[data-prod-connected360]')){
      const wrap=document.createElement('section');
      wrap.dataset.prodConnected360='true';
      wrap.className='m26-wearable-native-connect';
      appendProductionHistory(wrap);
      healthConnectCard.append(wrap);
    }

    // Show only inside the Android Canary QA container. Never create a
    // production device-link button or bypass source activation policy.
    if(isConnected360QaNativeAvailable(globalThis)){
      const qaCard=root.querySelector?.('[data-provider="health_connect"]');
      if(qaCard&&!qaCard.querySelector?.('[data-wearable-action="qa-health-read"]')){
        // A replaced card must not authorize an unseen, older local preview.
        if(qaImportAvailable&&qaImporter.hasPreview()&&!qaImporter.isBusy())
          qaImporter.clear();
        const control=document.createElement('button');
        control.type='button';
        control.dataset.wearableAction='qa-health-read';
        control.textContent='Probar lectura local Android (QA)';
        const status=document.createElement('p');
        status.dataset.qaHealthStatus='true';
        status.setAttribute('role','status');
        status.textContent='Primero autoriza una lectura en la app Android de pruebas. Esta prueba no guarda ni vincula datos.';
        const details=document.createElement('details');
        details.dataset.qaHealthPreview='true';
        details.hidden=true;
        const summary=document.createElement('summary');
        summary.textContent='Ver días y métricas de la lectura local';
        const daily=document.createElement('ul');
        daily.dataset.qaHealthRecords='true';
        details.append(summary,daily);
        const consent=document.createElement('label');
        consent.className='m26-wearable-qa-consent';
        const check=document.createElement('input');
        check.type='checkbox';
        check.dataset.qaHealthConsent='true';
        check.disabled=!qaImporter.hasPreview();
        const copy=document.createElement('span');
        copy.textContent='Acepto guardar estos resúmenes en mi cuenta IBERFIT de pruebas. Puedo desconectar o borrarlos después.';
        consent.append(check,copy);
        const confirm=document.createElement('button');
        confirm.type='button';
        confirm.dataset.wearableAction='qa-health-confirm';
        confirm.textContent='Autorizar e incorporar (QA)';
        confirm.disabled=true;
        const discard=document.createElement('button');
        discard.type='button';
        discard.dataset.wearableAction='qa-health-discard';
        discard.textContent='Descartar lectura local (QA)';
        if(qaImportAvailable){
          qaCard.append(control,status,details,consent,confirm,discard);
        }else{
          qaCard.append(control,status,details);
        }
        const v46Button=document.createElement('button');
        v46Button.type='button';
        v46Button.dataset.wearableAction='qa-v46-evidence-read';
        v46Button.textContent='Consultar FC general y entrenamientos · QA';
        const v46Status=document.createElement('p');
        v46Status.dataset.qaV46EvidenceStatus='true';
        v46Status.setAttribute('role','status');
        v46Status.textContent='Solo lectura en Android: primero autoriza una lectura en la app QA. No se envían datos.';
        qaCard.append(v46Button,v46Status);
        if(qaV46ImportAvailable){
          // No remote write is triggered by Android read, resume or connectivity.
          // Each category needs an independent, deliberate check and final click.
          const consentRows=document.createElement('div');
          consentRows.dataset.qaV46ConsentArea='true';
          const choices=[
            ['generalHeartRate','Acepto incorporar mi frecuencia cardíaca general a IBERFIT QA.'],
            ['exerciseSessions','Acepto incorporar mis actividades deportivas observadas a IBERFIT QA.'],
          ];
          for(const [metric,labelText] of choices){
            const label=document.createElement('label');
            label.className='m26-wearable-qa-consent';
            const input=document.createElement('input');
            input.type='checkbox';
            input.dataset.qaV46Scope=metric;
            input.disabled=true;
            const copy=document.createElement('span');
            copy.textContent=labelText;
            label.append(input,copy);
            consentRows.append(label);
          }
          const commitButton=document.createElement('button');
          commitButton.type='button';
          commitButton.dataset.wearableAction='qa-v46-evidence-confirm';
          commitButton.textContent='Autorizar e incorporar estas categorías (QA)';
          commitButton.disabled=true;
          consentRows.addEventListener('change',()=>{
            commitButton.disabled=!qaV46Importer.hasPreview()||
              qaV46Importer.isBusy()||
              ![...consentRows.querySelectorAll('[data-qa-v46-scope]')]
                .some(input=>input.checked===true&&!input.disabled);
          });
          qaCard.append(consentRows,commitButton);
        }
      }
    }

    // Explicit QA harness only: a provider card or native bridge alone
    // never enables the Apple professional sharing surface.
    const appleSharingCard=root.querySelector?.('[data-provider="apple_health"]');
    if(appleSharingCard&&mounted&&!productionHistoryRetired&&isOnline()&&root.ownerDocument?.visibilityState!=='hidden'
      &&transport.connected360AppleCandidateAvailable?.()===true&&!appleSharingCard.querySelector?.('[data-qa-apple-coach-sharing]')){
      const expected=qaClientIdentity(),identityEpoch=nativeIdentityEpoch;
      if(expected.role==='client'&&expected.ownerId&&expected.clientId){
        appendCoachSharing(appleSharingCard,{clientId:expected.clientId,provider:'apple_health',stillCurrent:()=>{
          const current=qaClientIdentity();
          return mounted&&!productionHistoryRetired&&isOnline()&&root.ownerDocument?.visibilityState!=='hidden'
            &&identityEpoch===nativeIdentityEpoch&&current.role==='client'&&current.ownerId===expected.ownerId&&current.clientId===expected.clientId;
        }});
      }
    }

    if(appleSharingCard&&mounted&&!productionHistoryRetired&&isOnline()&&root.ownerDocument?.visibilityState!=='hidden'
      &&transport.connected360AppleCandidateAvailable?.()===true
      &&typeof transport.connected360AppleCandidateCoachTrendRecipients==='function'
      &&typeof transport.setConnected360AppleCandidateCoachTrendConsent==='function'
      &&!appleSharingCard.querySelector?.('[data-qa-apple-coach-trend-sharing]')){
      const expected=qaClientIdentity(),identityEpoch=nativeIdentityEpoch;
      if(expected.role==='client'&&expected.ownerId&&expected.clientId){
        appendCoachSharing(appleSharingCard,{clientId:expected.clientId,provider:'apple_health',longitudinal:true,stillCurrent:()=>{
          const current=qaClientIdentity();
          return mounted&&!productionHistoryRetired&&isOnline()&&root.ownerDocument?.visibilityState!=='hidden'
            &&identityEpoch===nativeIdentityEpoch&&current.role==='client'&&current.ownerId===expected.ownerId&&current.clientId===expected.clientId;
        }});
      }
    }

    if(appleSharingCard&&mounted&&!productionHistoryRetired&&isOnline()&&root.ownerDocument?.visibilityState!=='hidden'
      &&transport.connected360AppleCandidateAvailable?.()===true
      &&typeof transport.connected360AppleCandidateCoachDetailRecipients==='function'
      &&typeof transport.setConnected360AppleCandidateCoachDetailConsent==='function'
      &&!appleSharingCard.querySelector?.('[data-qa-apple-coach-detail-sharing]')){
      const expected=qaClientIdentity(),identityEpoch=nativeIdentityEpoch;
      if(expected.role==='client'&&expected.ownerId&&expected.clientId){
        appendCoachSharing(appleSharingCard,{clientId:expected.clientId,provider:'apple_health',detail:true,stillCurrent:()=>{
          const current=qaClientIdentity();
          return mounted&&!productionHistoryRetired&&isOnline()&&root.ownerDocument?.visibilityState!=='hidden'
            &&identityEpoch===nativeIdentityEpoch&&current.role==='client'&&current.ownerId===expected.ownerId&&current.clientId===expected.clientId;
        }});
      }
    }

    if(healthConnectCard&&mounted&&!productionHistoryRetired&&isOnline()&&root.ownerDocument?.visibilityState!=='hidden'
      &&transport.connected360AndroidDetailCandidateAvailable?.()===true
      &&typeof transport.connected360AndroidCandidateCoachDetailRecipients==='function'
      &&typeof transport.setConnected360AndroidCandidateCoachDetailConsent==='function'
      &&!healthConnectCard.querySelector?.('[data-qa-android-coach-detail-sharing]')){
      const expected=qaClientIdentity(),identityEpoch=nativeIdentityEpoch;
      if(expected.role==='client'&&expected.ownerId&&expected.clientId){
        appendCoachSharing(healthConnectCard,{clientId:expected.clientId,provider:'health_connect',detail:true,stillCurrent:()=>{
          const current=qaClientIdentity();
          return mounted&&!productionHistoryRetired&&isOnline()&&root.ownerDocument?.visibilityState!=='hidden'
            &&identityEpoch===nativeIdentityEpoch&&current.role==='client'&&current.ownerId===expected.ownerId&&current.clientId===expected.clientId;
        }});
      }
    }

    if(appleSharingCard&&mounted&&!productionHistoryRetired&&isOnline()&&root.ownerDocument?.visibilityState!=='hidden'
      &&transport.connected360AppleCandidateAvailable?.()===true
      &&typeof transport.connected360AppleCandidateOwnerTrends==='function'&&!appleSharingCard.querySelector?.('[data-qa-apple-trends]')){
      const expected=qaClientIdentity(),identityEpoch=nativeIdentityEpoch;
      if(expected.role==='client'&&expected.ownerId&&expected.clientId){
        const item=mountConnected360AppleTrendsPanel(appleSharingCard,{clientId:expected.clientId,getToken,transport,stillCurrent:()=>{
          const current=qaClientIdentity();
          return mounted&&!productionHistoryRetired&&isOnline()&&root.ownerDocument?.visibilityState!=='hidden'
            &&identityEpoch===nativeIdentityEpoch&&current.role==='client'&&current.ownerId===expected.ownerId&&current.clientId===expected.clientId;
        }});
        coachSharingPanels.add(item);
      }
    }

    // The separate foreground host shares the existing explicit server
    // consent/history panel, but owns its sync independently of the route.
    if(appleSharingCard&&appleForeground?.available()
      &&!appleSharingCard.querySelector?.('[data-qa-apple-exercise-import]')){
      const expected=qaClientIdentity(),identityEpoch=nativeIdentityEpoch;
      const item=mountConnected360AppleExerciseQaPanel(appleSharingCard,{transport,native:appleForeground,foreground:appleForeground,
        getIdentity:qaClientIdentity,getToken,stillCurrent:()=>{
          const current=qaClientIdentity();
          return mounted&&!productionHistoryRetired&&isOnline()&&root.ownerDocument?.visibilityState!=='hidden'
            &&identityEpoch===nativeIdentityEpoch&&current.role==='client'&&current.ownerId===expected.ownerId&&current.clientId===expected.clientId;
        }});
      if(item){appleForegroundPanel=item;coachSharingPanels.add(item);}
    }
    // Explicit QA harness plus exact DEBUG bridge; never an automatic native read.
    if(appleSharingCard&&mounted&&!productionHistoryRetired&&isOnline()&&root.ownerDocument?.visibilityState!=='hidden'
      &&transport.connected360AppleCandidateAvailable?.()===true&&appleQaNative.available()
      &&!appleSharingCard.querySelector?.('[data-qa-apple-exercise-import]')){
      const expected=qaClientIdentity(),identityEpoch=nativeIdentityEpoch;
      if(expected.role==='client'&&expected.ownerId&&expected.clientId){
        const item=mountConnected360AppleExerciseQaPanel(appleSharingCard,{transport,native:appleQaNative,getIdentity:qaClientIdentity,getToken,stillCurrent:()=>{
          const current=qaClientIdentity();
          return mounted&&!productionHistoryRetired&&isOnline()&&root.ownerDocument?.visibilityState!=='hidden'
            &&identityEpoch===nativeIdentityEpoch&&current.role==='client'&&current.ownerId===expected.ownerId&&current.clientId===expected.clientId;
        }});
        if(item)coachSharingPanels.add(item);
      }
    }
    // Existing standalone iPhone DEBUG previews remain local.
    if(isAppleHealthQaNativeAvailable(globalThis)){
      const appleCard=root.querySelector?.('[data-provider="apple_health"]');
      if(appleCard&&!appleCard.querySelector?.('[data-wearable-action="qa-apple-health-read"]')){
        const button=document.createElement('button');
        button.type='button';
        button.dataset.wearableAction='qa-apple-health-read';
        button.textContent='Consultar Apple Salud en este iPhone (QA)';
        const note=document.createElement('p');
        note.dataset.appleQaStatus='true';
        note.setAttribute('role','status');
        note.textContent='Autoriza una lectura local desde la app iPhone QA. No se guardarán ni sincronizarán registros.';
        const workouts=document.createElement('button');workouts.type='button';
        workouts.dataset.wearableAction='qa-apple-workouts-read';
        workouts.textContent='Consultar actividades de Apple Salud (QA)';
        const workoutList=document.createElement('div');workoutList.dataset.appleQaWorkouts='true';
        appleCard.append(button,note,workouts,workoutList);
      }
    }

    const nativeLabels={apple_health:'Conectar Apple Watch',health_connect:'Autorizar Health Connect',samsung_health:'Conectar Samsung Health',wear_os_health_services:'Conectar reloj Wear OS',ble_direct:'Conectar sensor Bluetooth'};
    for(const provider of bridge.nativeProviders){
      const healthConnectAvailable=provider==='health_connect'
        ?bridge.support.healthConnect.available
        :bridge.isAvailable(provider);
      if(!healthConnectAvailable||!wearableZeroCostPolicy(provider)?.productionAllowed)continue;
      const card=root.querySelector?.(`[data-provider="${provider}"]`);
      const action=provider==='health_connect'
        ?'connect-health-connect'
        :'connect-native-provider';
      if(!card||card.querySelector(`[data-wearable-action="${action}"]`))continue;
      const button=document.createElement('button');
      button.type='button';
      button.className='m26-primary-action m26-wearable-native-action';
      button.dataset.wearableAction=action;
      button.dataset.provider=provider;
      button.textContent=nativeLabels[provider]||'Conectar dispositivo';
      card.append(button);
    }
  }

  async function onClick(event){
    const button=event.target.closest?.(
      '[data-wearable-action]',
    );

    if(!button)return;

    const action=button.getAttribute(
      'data-wearable-action',
    );

    event.preventDefault?.();

    try{
      if(action==='download-template'){
        downloadTemplate();

        setStatus(
          root,
          'Plantilla descargada. No incluyas nombres, correos ni identificadores personales.',
          'success',
        );
      }else if(action==='clear-preview'){
        clearPreview();
      }else if(action==='use-in-checkin'){
        useInCheckin();
      }else if(action==='download-summary'){
        downloadSummary();
      }else if(action==='confirm-import'){
        await confirmImport();
      }else if(action==='sync-pending'){
        await syncPending();
      }else if(action==='prod-connected360-history'){
        await refreshProductionSummary(button.closest?.('[data-prod-connected360]'),{supersede:true});
      }else if(action==='prod-connected360-sync-now'||action==='prod-connected360-check-connection'){
        if(button.disabled||!productionSync||!productionNative)return;
        const expected=qaClientIdentity(),epoch=nativeIdentityEpoch;
        const note=button.closest?.('[data-prod-connected360]')?.querySelector?.('[data-prod-connected360-sync-state]')
          ||button.closest?.('[data-m26-device-hub]')?.querySelector?.('[data-prod-connected360-sync-feedback]');
        const current=()=>{
          if(!mounted||!button.isConnected||epoch!==nativeIdentityEpoch||expected.role!=='client'||!expected.ownerId)return false;
          try{return assertWearableClientContinuity(expected,qaClientIdentity());}catch{return false;}
        };
        if(!current())return;
        if(!isOnline()){if(note)note.textContent='Necesitas conexión para sincronizar tu actividad.';return;}
        button.disabled=true;
        if(note)note.textContent='Sincronizando tu actividad…';
        try{
          const card=button.closest?.('[data-prod-connected360]');
          const retry=card&&productionAvailabilityChecks.get(card);
          if(retry&&card.dataset.prodConnected360Available!=='true'){
            if(!await retry()||!current()){if(current()&&note)note.textContent='No se pudo verificar la disponibilidad. Revisa el mensaje de conexión y reintenta.';return;}
          }
          const result=await foregroundSync.trigger({force:true});
          if(!current())return;
          const receipt=Array.isArray(result)?result[0]:null;
          if(note)note.textContent=wearableManualSyncMessage(receipt);
        }catch{
          if(current()&&note)note.textContent='No se pudo confirmar la sincronización. Puedes reintentar.';
        }finally{if(current())button.disabled=false;}
      }else if(action==='prod-connected360-permissions'){
        if(!productionNative)throw new Error('M26_V46_PROD_NATIVE_REQUIRED');
        await reviewProductionHealthPermissions();
        setStatus(root,'Gestiona los permisos en Android y vuelve a IBERFIT.','info');
      }else if(action==='prod-connected360-connect'){
        if(!productionSync||!productionNative)
          throw new Error('M26_V46_PROD_NATIVE_REQUIRED');
        const card=button.closest?.('[data-prod-connected360]');
        const scopes=[...(card?.querySelectorAll?.('[data-prod-connected360-scope]')||[])]
          .filter(item=>item.checked===true).map(item=>item.dataset.prodConnected360Scope);
        if(!scopes.length)throw new Error('M26_V46_PROD_EXPLICIT_CONSENT_REQUIRED');
        if(card?.dataset.prodConnected360Available!=='true'||button.dataset.connecting==='true')return;
        button.dataset.connecting='true';
        button.disabled=true;
        const note=card?.querySelector?.('[data-prod-connected360-status]');
        if(note)note.textContent='Registrando tu consentimiento para las categorías seleccionadas…';
        try{
          await startProductionHealthConnection(scopes);
          if(note)note.textContent='Permiso de IBERFIT guardado. Confirma los permisos de Android. La conexión se comprobará al regresar.';
          card?.querySelectorAll?.('[data-prod-connected360-scope]')?.forEach?.(item=>{
            item.checked=false;
          });
        }catch(error){
          if(note)note.textContent='No se pudo completar la conexión. Tu autorización existente se conserva; puedes reintentar.';
          throw error;
        }finally{
          delete button.dataset.connecting;
          button.disabled=card?.dataset.prodConnected360Available!=='true'||!card?.querySelector('[data-prod-connected360-scope]:checked');
        }
      }else if(action==='qa-apple-workouts-read'){
        const epoch=++appleReadEpoch,identityEpoch=nativeIdentityEpoch;
        const card=button.closest?.('[data-provider="apple_health"]');
        const list=card?.querySelector?.('[data-apple-qa-workouts]');
        if(!list||button.disabled)return;
        button.disabled=true;list.textContent='Consultando actividades de Apple Salud…';
        const current=()=>mounted&&epoch===appleReadEpoch&&identityEpoch===nativeIdentityEpoch
          &&button.isConnected&&list.isConnected&&root.ownerDocument?.visibilityState!=='hidden';
        try{
          const result=await appleQaNative.readWorkouts({days:30});
          if(!current())return;
          const document=list.ownerDocument;
          const notice=document.createElement('p');
          notice.textContent=result.mayHaveMore?'Vista local parcial: hasta 60 actividades de los últimos 30 días.':'Vista local de actividades de los últimos 30 días. No sincronizada.';
          list.replaceChildren(notice);
          if(!result.rows.length){
            const empty=document.createElement('p');empty.textContent='Sin actividades disponibles o permiso no concedido.';list.append(empty);
          }
          let day=null,group=null;
          for(const row of result.rows){
            if(row.day!==day){
              day=row.day;const heading=document.createElement('h5');heading.textContent=day;
              group=document.createElement('ul');list.append(heading,group);
            }
            const item=document.createElement('li');
            const details=[row.time,row.label,Math.round(row.activeSeconds/60)+' min activos'];
            if(row.distanceMeters!==null)details.push((row.distanceMeters/1000).toFixed(2)+' km');
            if(row.activePaceSeconds!==null){
              const pace=Math.floor(row.activePaceSeconds/60)+':'+String(row.activePaceSeconds%60).padStart(2,'0');
              details.push(pace+(row.paceUnitMeters===100?' min/100 m':' min/km'));
            }
            item.textContent=details.join(' · ');group.append(item);
          }
        }catch{
          if(current())list.textContent='No se pudo consultar las actividades. Autoriza otra lectura local y reintenta.';
        }finally{if(button.isConnected)button.disabled=false;}
      }else if(action==='qa-apple-health-read'){
        const epoch=++appleReadEpoch;
        const card=button.closest?.('[data-provider="apple_health"]');
        const note=card?.querySelector?.('[data-apple-qa-status]');
        if(note)note.textContent='Consultando Apple Salud de forma local…';
        const result=await appleQaNative.readLocal({days:7});
        if(epoch!==appleReadEpoch)return;
        const latest=result.rows.at(-1)||null;
        if(note){
          const stats=latest?.metrics||{};
          const sleep=stats.sleepMinutes;
          note.textContent=latest
            ?'Lectura local, no sincronizada · '+latest.date+
              ' · pasos: '+(stats.steps??'Sin dato')+
              ' · sueño: '+(sleep===undefined?'Sin dato':formatSleepDuration(sleep))+
              ' · FC reposo: '+(stats.restingHeartRate??'Sin dato')+
              '. Apple no revela si se concedió cada permiso de lectura. No se ha enviado información al servidor.'
            :'Sin datos disponibles o permisos de lectura no concedidos. No se han enviado registros.';
        }
      }else if(action==='qa-v46-evidence-read'){
        const epoch=++qaV46ReadEpoch;
        const card=button.closest?.('[data-provider="health_connect"]');
        const note=card?.querySelector?.('[data-qa-v46-evidence-status]');
        if(note)note.textContent='Leyendo FC general y sesiones deportivas del teléfono…';
        qaV46Importer.clear();
        card?.querySelectorAll?.('[data-qa-v46-scope]')?.forEach?.(input=>{
          input.checked=false;input.disabled=true;
        });
        const write=card?.querySelector?.('[data-wearable-action="qa-v46-evidence-confirm"]');
        if(write)write.disabled=true;
        const result=await qaV46Native.readLocal();
        if(epoch!==qaV46ReadEpoch)return;
        const available=qaV46ImportAvailable&&(
          result.envelope.heartRateDaily.length||result.envelope.exerciseEvidence.length
        );
        if(available){
          const snapshot=qaV46Importer.capture(result);
          card?.querySelectorAll?.('[data-qa-v46-scope]')?.forEach?.(input=>{
            input.disabled=input.dataset.qaV46Scope==='generalHeartRate'
              ?snapshot.generalHeartRate<1:snapshot.exerciseSessions<1;
          });
        }
        const hrDays=result.envelope.heartRateDaily.length;
        const workouts=result.envelope.exerciseEvidence.length;
        const observed=result.envelope.heartRateDaily.reduce(
          (sum,row)=>sum+row.sampleCount,0
        );
        if(note)note.textContent=
          'Lectura V46 SOLO local: '+hrDays+' día(s) de FC general ('+
          observed+' muestras), '+workouts+' actividad(es) deportiva(s). '+
          'FC general no es FC en reposo. No se han enviado datos a IBERFIT. '+
          (result.metrics.length<2?'Permisos parciales; algunas métricas no están disponibles.':'');
      }else if(action==='qa-v46-evidence-confirm'){
        const card=button.closest?.('[data-provider="health_connect"]');
        const note=card?.querySelector?.('[data-qa-v46-evidence-status]');
        const checks=[...(card?.querySelectorAll?.('[data-qa-v46-scope]')||[])];
        const selected=Object.fromEntries(checks.map(input=>[
          input.dataset.qaV46Scope,input.checked===true&&!input.disabled
        ]));
        if(!qaV46Importer.hasPreview()||qaV46Importer.isBusy()||
          !Object.values(selected).some(Boolean))
          throw new Error('M26_V46_QA_EXPLICIT_CONSENT_REQUIRED');
        button.disabled=true;
        if(note)note.textContent='Comprobando consentimiento y guardando únicamente las categorías elegidas…';
        try{
          const result=await qaV46Importer.commit(selected);
          if(note)note.textContent='Datos autorizados e incorporados en IBERFIT QA. '+
            'Nuevos: '+result.inserted+' · actualizados: '+result.updated+
            ' · sin cambios: '+result.unchanged+'. Sin sincronización automática.';
          for(const input of checks){input.checked=false;input.disabled=true;}
          qaV46ReadEpoch+=1;
        }catch(error){
          if(note)note.textContent='No se ha podido confirmar la importación. '+
            'Revisa tu autorización y vuelve a realizar la lectura si es necesario.';
          throw error;
        }finally{
          button.disabled=!qaV46Importer.hasPreview();
        }
      }else if(action==='qa-health-read'){
        if(qaImporter.isBusy())throw new Error('M26_HEALTH_QA_BUSY');
        const epoch=++qaReadEpoch;
        const card=button.closest?.('[data-provider="health_connect"]');
        const node=card?.querySelector?.('[data-qa-health-status]');
        const confirm=card?.querySelector?.('[data-wearable-action="qa-health-confirm"]');
        const check=card?.querySelector?.('[data-qa-health-consent]');
        const list=card?.querySelector?.('[data-qa-health-records]');
        const details=card?.querySelector?.('[data-qa-health-preview]');
        if(list)list.textContent='';
        if(details)details.hidden=true;
        qaImporter.clear();
        if(confirm)confirm.disabled=true;
        if(check){
          check.checked=false;
          check.disabled=true;
        }
        if(node)node.textContent='Leyendo datos autorizados en el teléfono…';
        const local=await qaNative.readLocal({days:7});
        if(epoch!==qaReadEpoch)return;
        const latest=local.rows.at(-1)||null;
        if(list&&details&&local.rows.length){
          for(const row of local.rows){
            const item=document.createElement('li');
            const values=row.metrics||{};
            const sleep=values.sleepMinutes;
            item.textContent=row.date+' · pasos: '+(values.steps??'Sin dato')+
              ' · sueño: '+(sleep===undefined?'Sin dato':formatSleepDuration(sleep))+
              ' · FC reposo: '+(values.restingHeartRate??'Sin dato');
            list.append(item);
          }
          details.hidden=false;
        }
        if(local.rows.length&&qaImportAvailable){
          qaImporter.capture(local);
          if(check)check.disabled=false;
        }
        if(node){
          const sleep=latest?.metrics?.sleepMinutes;
          node.textContent=latest
            ?'Vista local (no sincronizada) · '+latest.date+
              ' · pasos: '+(latest.metrics.steps??'Sin dato')+
              ' · sueño: '+(sleep===undefined?'Sin dato':formatSleepDuration(sleep))+
              ' · FC reposo: '+(latest.metrics.restingHeartRate??'Sin dato')+
              '. Ningún registro se ha enviado a IBERFIT. La hora de lectura no acredita cuándo lo actualizó el reloj.'
            :'No hay datos del dispositivo en los últimos siete días. No se han enviado registros.';
        }
      }else if(action==='qa-health-confirm'){
        const card=button.closest?.('[data-provider="health_connect"]');
        const check=card?.querySelector?.('[data-qa-health-consent]');
        if(!qaImporter.hasPreview()||check?.checked!==true)
          throw new Error('M26_HEALTH_QA_EXPLICIT_CONSENT_REQUIRED');
        button.disabled=true;
        const note=button.closest?.('[data-provider="health_connect"]')
          ?.querySelector?.('[data-qa-health-status]');
        if(note)note.textContent='Incorporando únicamente los datos autorizados en IBERFIT QA…';
        try{
          const confirmed=await qaImporter.commit({confirmed:true});
          if(note)note.textContent=
            'Incorporados '+confirmed.imported+' resúmenes · '+
            confirmed.unchanged+' sin cambios. Es una importación manual, no una conexión automática. La hora de lectura no certifica la fecha de medición.';
          if(check){
            check.checked=false;
            check.disabled=true;
          }
        }catch(error){
          if(note)note.textContent='No se completó la incorporación. Puedes revisar el error y reintentar.';
          throw error;
        }finally{
          button.disabled=!qaImporter.hasPreview()||check?.checked!==true;
        }
      }else if(action==='qa-health-discard'){
        const card=button.closest?.('[data-provider="health_connect"]');
        if(qaImporter.isBusy()){
          const note=card?.querySelector?.('[data-qa-health-status]');
          if(note)note.textContent='La incorporación está en curso. Si necesitas retirarla, usa Desconectar y borrar datos.';
          return;
        }
        qaReadEpoch+=1;
        qaImporter.clear();
        const preview=card?.querySelector?.('[data-qa-health-preview]');
        if(preview)preview.hidden=true;
        const list=card?.querySelector?.('[data-qa-health-records]');
        if(list)list.textContent='';
        const check=card?.querySelector?.('[data-qa-health-consent]');
        if(check){
          check.checked=false;
          check.disabled=true;
        }
        const confirm=card?.querySelector?.('[data-wearable-action="qa-health-confirm"]');
        if(confirm)confirm.disabled=true;
        const note=card?.querySelector?.('[data-qa-health-status]');
        if(note)note.textContent='Vista previa local eliminada. Ningún dato se ha guardado.';
      }else if(action==='connect-health-connect'){
        const capabilities=[...root.querySelectorAll?.('[data-health-connect-capability]:checked')||[]].map((input)=>input.value);
        await connectHealthConnect({capabilities});
      }else if(action==='connect-native-provider'){
        await connectNativeProvider(button.dataset.provider);
      }else if(action==='revoke-source'||action==='remove-source-data'){
        const {role}=context(store);
        if(role!=='client')throw new Error('M26_WEARABLE_CLIENT_CONTROL_REQUIRED');
        const provider=normalizeWearableProvider(button.dataset.provider);
        if(!provider)throw new Error('M26_WEARABLE_PROVIDER_UNKNOWN');
        const erase=action==='remove-source-data';
        const approved=globalThis.confirm?.(erase
          ?'¿Desconectar la fuente y eliminar sus datos de IBERFIT? No afecta al dispositivo original.'
          :'¿Desconectar esta fuente? No se admitirán nuevas sincronizaciones hasta que vuelvas a autorizarla.');
        if(!approved)return;
        qaReadEpoch+=1;
        appleReadEpoch+=1;
        qaImporter.clear();
        if(provider==='health_connect'){
          productionHistoryMutationDepth+=1;
          clearProductionHistorySurface();
          productionSync?.invalidate();
          foregroundSync.invalidate();
          try{await remoteSync.revoke({provider,deleteData:erase});}
          finally{productionHistoryMutationDepth-=1;}
        }else if(provider==='apple_health'){
          productionHistoryMutationDepth+=1;
          appleForeground?.invalidate();
          clearProductionHistorySurface();
          try{await remoteSync.revoke({provider,deleteData:erase});}
          finally{productionHistoryMutationDepth-=1;}
        }else await remoteSync.revoke({provider,deleteData:erase});
        clearPreview(false);
        setStatus(root,erase?'Fuente desconectada y datos retirados.':'Fuente desconectada. Puedes borrar los datos guardados cuando quieras.','success');
      }else if(action==='delete-all'){
        await deleteAll();
      }
    }catch(error){
      const code=emitDiagnostic(
        `wearable-${action}`,
        error,
      );
      if(action==='qa-apple-health-read'){
        const note=button.closest?.('[data-provider="apple_health"]')?.querySelector?.('[data-apple-qa-status]');
        if(note)note.textContent='No se pudo completar la lectura local de Apple Salud. Código: '+code;
      }
      if(action==='qa-health-read'){
        const note=button.closest?.('[data-provider="health_connect"]')
          ?.querySelector?.('[data-qa-health-status]');
        if(note)note.textContent='Lectura local no completada. Revisa la sesión y la autorización en Android. Código: '+code;
      }

      setStatus(
        root,
        `${friendlyError(code)} Código: ${code}.`,
        'error',
      );
    }
  }

  function onChange(event){
    const consent=event.target.closest?.('[data-qa-health-consent]');
    if(!consent)return;
    const card=consent.closest?.('[data-provider="health_connect"]');
    const confirm=card?.querySelector?.('[data-wearable-action="qa-health-confirm"]');
    if(confirm){
      confirm.disabled=!consent.checked||!qaImporter.hasPreview();
    }
  }

  function onOnline(){
    const online=Boolean(isOnline());
    if(!online){
      lastOnline=false;
      return;
    }

    const reconnected=lastOnline===false;
    lastOnline=true;
    if(!reconnected)return;

    const {role,clientId}=context(store);
    if(role!=='client'||!clientId)return;

    void syncPending().catch((error)=>{
      emitDiagnostic(
        'wearable-online-sync',
        error,
      );
    });
    enhanceControls();
    nativeForegroundHeartbeat.start();
    requestForegroundSync({force:true});
    const wrap=visibleWearableHistoryWrap(root);
    if(wrap)void refreshProductionSummary(wrap);
  }

  function onOffline(){
    appleReadEpoch+=1;
    root.querySelectorAll?.('[data-apple-qa-workouts]')?.forEach?.(node=>node.replaceChildren());
    lastOnline=false;
    // A network loss must retire in-flight native reads and any old grant lease.
    nativeForegroundHeartbeat.stop();
    foregroundSync.invalidate();
    productionSync?.invalidate();
    appleForeground?.suspend();
    clearProductionHistorySurface();
    const wrap=root.querySelector?.('[data-prod-connected360-feed="full"] [data-prod-connected360]');
    if(wrap)void refreshProductionSummary(wrap);
  }

  return Object.freeze({
    mount({syncInitial=true}={}){
      if(mounted)return;

      root.addEventListener(
        'submit',
        onSubmit,
      );

      root.addEventListener(
        'click',
        onClick,
      );
      root.addEventListener('change',onChange);

      lastOnline=Boolean(isOnline());

      globalThis.addEventListener?.(
        'online',
        onOnline,
      );

      globalThis.addEventListener?.(
        'offline',
        onOffline,
      );
      globalThis.addEventListener?.('pageshow',onPageShow);
      globalThis.addEventListener?.('pagehide',onPageHide);
      globalThis.addEventListener?.('m26:native-health-permissions-returned',onNativeHealthPermissionsReturned);
      root.ownerDocument?.addEventListener?.('visibilitychange',onForegroundVisibility);

      if(
        typeof MutationObserver==='function'
      ){
        observer=new MutationObserver(
          enhanceControls,
        );

        observer.observe(
          root,
          {
            childList:true,
            subtree:true,
          },
        );
      }

      mounted=true;
      enhanceControls();
      nativeForegroundHeartbeat.start();

      if(syncInitial){
        requestForegroundSync({force:true});

        const {role,clientId}=context(store);
        if(role==='client'&&clientId&&lastOnline){
          void remoteSync.flush().catch(
            (error)=>{
              emitDiagnostic(
                'wearable-initial-sync',
                error,
              );
            },
          );
        }
      }
    },

    destroy(){
      if(!mounted)return;
      nativeIdentityEpoch+=1;
      confirmedArchive?.retire();confirmedArchive=null;
      clearProductionHistorySurface();
      coachActivityPanel?.retire();coachActivityPanel=null;
      nativeForegroundHeartbeat.stop();
      foregroundSync.invalidate();
      mounted=false;

      tasks.cancel();
      currentPreview=null;
      qaReadEpoch+=1;
      appleReadEpoch+=1;
      qaNative.destroy();
      qaV46Native.destroy();
      appleQaNative.destroy();
      appleForeground?.destroy();
      appleForegroundPanel=null;
      qaImporter.destroy();
      qaV46Importer.destroy();
      productionSync?.destroy();
      clearQaSensitiveSurface();
      observer?.disconnect?.();
      observer=null;

      root.removeEventListener(
        'submit',
        onSubmit,
      );

      root.removeEventListener(
        'click',
        onClick,
      );
      root.removeEventListener('change',onChange);

      globalThis.removeEventListener?.(
        'online',
        onOnline,
      );

      globalThis.removeEventListener?.(
        'offline',
        onOffline,
      );
      globalThis.removeEventListener?.('pageshow',onPageShow);
      globalThis.removeEventListener?.('pagehide',onPageHide);
      globalThis.removeEventListener?.('m26:native-health-permissions-returned',onNativeHealthPermissionsReturned);
      root.ownerDocument?.removeEventListener?.('visibilitychange',onForegroundVisibility);

      lastOnline=null;
    },

    analyze,
    clearPreview,
    confirmImport,
    syncPending,
    connectHealthConnect,
    startProductionHealthConnection,
    reviewProductionHealthPermissions,
    productionHealthReady:()=>mounted&&Boolean(productionSync),
    connectNativeProvider,
    autoSyncNativeProviders,
    // Authenticated, signed-native post-login only: schedule non-blocking
    // reconciliation after quiet mount without waiting in the login path.
    appleForegroundQaReady:()=>mounted&&Boolean(appleForeground?.available()),
    queueNativeInitialSync:()=>{
      if(mounted&&(productionSync||appleForeground?.available()))requestForegroundSync({force:true});
    },
    pendingCount:()=>remoteSync.pendingCount(),
    clearOwner:()=>{
      productionHistoryRetired=true;
      nativeIdentityEpoch+=1;
      confirmedArchive?.retire();confirmedArchive=null;
      clearProductionHistorySurface();
      coachActivityPanel?.retire();coachActivityPanel=null;
      nativeForegroundHeartbeat.stop();
      foregroundSync.invalidate();
      qaReadEpoch+=1;
      appleReadEpoch+=1;
      qaNative.destroy();
      qaV46Native.destroy();
      appleQaNative.destroy();
      appleForeground?.destroy();
      appleForegroundPanel=null;
      qaImporter.destroy();
      qaV46Importer.destroy();
      productionSync?.destroy();
      clearQaSensitiveSurface();
      return remoteSync.clearOwner();
    },
    getPreview:()=>currentPreview,
  });
}

export const __wearableControllerInternals=
  Object.freeze({
    wearableContextText,
    friendlyError,
  });
