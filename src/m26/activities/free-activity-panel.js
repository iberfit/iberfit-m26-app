import {createFreeActivity,FREE_ACTIVITY_SPORTS} from './free-activity.js';
import {createFreeActivityLocation} from './free-activity-location.js';
import {createFreeActivityNativeGps} from './free-activity-native-gps.js';
import {createFreeActivitySensor} from './free-activity-sensor.js';
import {createFreeActivityHistoryLifecycle} from './free-activity-history-lifecycle.js';
import {reconcileOwnerHistoryPage} from './free-activity-owner-history-cloud.js';
import {signatureArchivedActivityComparison,SIGNATURE_ACTIVITY_PERIODS} from './signature-sport-insights.js';
import {escapeHtml} from '../platform/html-escape.js';
import {renderActivityTimeline} from './activity-timeline-ui.js';
const SPORTS=Object.freeze({strength:'Fuerza',running:'Carrera',walking:'Caminata',cycling:'Ciclismo',swimming:'Natación',hiit:'Intervalos',mobility:'Movilidad',other:'Otra actividad'});
const GPS=new Set(['running','walking','cycling']);
const SAVE_STATUS={locked:'Protección local pendiente',ready:'Protección local activa',saving:'Guardando en este dispositivo…',saved:'Guardado cifrado en este dispositivo',error:'No se pudo confirmar el guardado. Reintenta.'};
const STATUS={off:'Sin GPS',acquiring:'Buscando señal GPS…',tracking:'GPS activo',weak:'Señal GPS débil',denied:'Permiso GPS no concedido',unavailable:'GPS no disponible',stopped:'Captura GPS detenida'};
const duration=ms=>{const n=Math.floor(ms/1000);return [Math.floor(n/3600),Math.floor(n%3600/60),n%60].map(v=>String(v).padStart(2,'0')).join(':');};
const same=(a,b)=>a?.role==='client'&&b?.role==='client'&&a.ownerId===b.ownerId&&a.clientId===b.clientId;
const formatKm=m=>m===null?'—':(m/1000).toLocaleString('es-CL',{minimumFractionDigits:2,maximumFractionDigits:2});
const SOURCE_LABELS=Object.freeze({ble_direct:'Pulsómetro',wear_os_health_services:'Reloj Wear OS',apple_health:'Apple Salud'});
export function freeActivitySportMetrics(s){
  const cycling=s.sport==='cycling',valid=!s.gpsClosureIncomplete&&Number.isFinite(s.distanceMeters)&&s.distanceMeters>=100&&Number.isFinite(s.activeMs)&&s.activeMs>=1000;
  let speed='—';if(valid){if(cycling)speed=(s.distanceMeters/s.activeMs*3600).toLocaleString('es-CL',{minimumFractionDigits:1,maximumFractionDigits:1});else{const sec=Math.round(s.activeMs/s.distanceMeters);speed=`${Math.floor(sec/60)}:${String(sec%60).padStart(2,'0')}`;}}
  const sets=Array.isArray(s.sets)?s.sets:[],loaded=sets.filter(x=>x.loadKg!==null),sourceCounts=s.heartRateSourceCounts||{};
  return Object.freeze({speed,speedLabel:cycling?'Velocidad media · km/h':'Ritmo medio · min/km',
    exercises:new Set(sets.map(x=>x.exerciseId)).size,sets:sets.length,reps:sets.reduce((n,x)=>n+x.reps,0),
    loadVolume:loaded.length?Math.round(loaded.reduce((n,x)=>n+x.reps*x.loadKg,0)*100)/100:null,loadedSets:loaded.length,
    sources:Object.entries(sourceCounts).filter(([key,count])=>Object.hasOwn(SOURCE_LABELS,key)&&count>0).map(([key,count])=>`${SOURCE_LABELS[key]} · ${count.toLocaleString('es-CL')}`).join(' / ')});
}

export const freeActivityPilotHost=()=>'<section class="m26-panel m26-free-activity" data-free-activity-host aria-label="Entrenamiento libre"></section>';
/** QA-only surface. Local recovery is explicit, encrypted and never described
 * as a server save. Native sensor capture is optional and restricted to the QA host. */
export function createFreeActivityPanel({root,getIdentity,canStart=()=>true,getCatalog=()=>null,recoveryFactory=null,sensorBridgeFactory=null,historySyncFactory=null,autoArchiveFinished=false,exclusiveSportMode=false,scope=globalThis,geo=scope.navigator?.geolocation,clock=()=>scope.performance.now(),wallClock=()=>Date.now(),newId=()=>scope.crypto.randomUUID()}={}){
  let activity=null,owner=null,sport='running',trackLocation=false,gpsStatus='off',location=null,timer=null,disposed=false,host=null,message='',recovery=null,recoveryOwner=null,unlocked=false,busy=false,saveState='locked',lastSave=-Infinity,retiring=Promise.resolve(),sensor=null,sensorBridge=null,sensorStatus='off',sensorWaitingSince=0,closing=null,historyRows=null,historyLimit=10,historyDays=28,historyError=false,historySync=null,historyRemote=null,syncStatus=null,archived=false,cloudState=null,cloudRequest=null;
  let historyBucket=null;
  const exclusiveSport=()=>(scope.__IBERFIT_EXCLUSIVE_SPORT_QA__===true||exclusiveSportMode===true)&&GPS.has(activity?.snapshot().sport??sport);
  const current=()=>!disposed&&getIdentity()?.role==='client';
  const owned=()=>current()&&same(owner,getIdentity());
  const visible=()=>scope.document?.visibilityState!=='hidden'&&host?.isConnected;
  function stopLocation(){location?.stop();location=null;}
  function stopSensor(){const prior=sensor,bridge=sensorBridge;sensor=null;sensorBridge=null;sensorStatus='off';try{bridge?.destroy?.();}catch{}if(prior)void prior.destroy().catch(()=>{});}
  function startSensor(){stopSensor();if(exclusiveSport()||!sensorBridgeFactory||!owned()||activity?.snapshot().status!=='active')return;
    try{const bridge=sensorBridgeFactory();if(!bridge){sensorStatus='unavailable';return;}sensorBridge=bridge;
      const instance=createFreeActivitySensor({bridge,activity,identity:owner,getIdentity,clock,wallClock,onSample:update});sensor=instance;sensorStatus='connecting';
      void instance.start().then(started=>{if(sensor!==instance||!owned())return;sensorStatus=started?'waiting':'unavailable';sensorWaitingSince=clock();update();}).catch(()=>{if(sensor!==instance||!owned())return;sensorStatus='unavailable';update();});
    }catch{stopSensor();sensorStatus='unavailable';}}
  function stopCapture(){stopLocation();stopSensor();}
  function sensorText(s){if(s.status==='finished')return s.heartRateSamples?'Promedio de las muestras registradas':'Sin muestras de pulso';if(s.status==='paused')return 'Captura pausada';if(s.heartRateBpm!==null)return `${SOURCE_LABELS[s.heartRateLiveSource]||'Sensor'} · señal en directo`;if(sensorStatus==='unavailable')return 'Pulsómetro no disponible · puedes continuar';if(sensorStatus==='connecting')return 'Conectando pulsómetro…';if(sensorStatus==='waiting')return s.heartRateSamples||clock()-sensorWaitingSince>=15000?'Sin señal reciente · esperando pulsómetro':'Esperando primera medición';return 'Sin sensor activo';}
  function gpsText(s){if(s.status==='finished')return s.gpsClosureIncomplete?'GPS · registro parcial':s.distanceMeters===null?'GPS · sin distancia registrada':'GPS · registro finalizado';if(s.status==='paused')return 'Captura GPS pausada';return STATUS[gpsStatus]||STATUS.off;}
  const syncLabel=s=>({idle:'Sincronización de prueba disponible',syncing:'Comprobando actividades…',paused:'Sincronización de prueba en pausa',pending:'Quedan actividades por comprobar',confirmed:'Comprobación de sincronización de prueba completada',retained:'Hay actividades nativas pendientes de recuperar. Tu historial local se conserva.',unconfirmed:'Sincronización no confirmada. Tu historial local se conserva.'}[s?.state]||'Sincronización de prueba no disponible');
  function setSyncStatus(s){syncStatus=s;const el=host?.querySelector('[data-free-sync-status]');if(el)el.textContent=syncLabel(s);const retry=host?.querySelector('[data-free-action=retry-sync]');if(retry)retry.hidden=!['pending','unconfirmed','retained'].includes(s?.state);}
  function grantMarkup(){if(!historyRemote?.refresh)return '';const g=historyRemote.getAuthorization();return `<section data-free-remote-grant aria-label="Sincronización protegida"><h3>Sincronización con IBERFIT · QA</h3><p>${g?.allowed===true?'Autorización de guardado en IBERFIT vigente.':g?'Guardado remoto desactivado.':'Autorización no confirmada. Tu archivo local se conserva.'}</p><p class="m26-free-note">Incluye resúmenes de actividad, distancia, pulso y fuerza registrados. No incluye rutas, ejercicios individuales ni autorización de acceso para tu Coach.</p>${g?`<button type="button" data-free-action="${g.allowed?'remote-revoke':'remote-authorize'}">${g.allowed?'Retirar autorización de sincronización':'Autorizar sincronización'}</button>`:''}<button type="button" data-free-action="remote-refresh">Comprobar autorización</button></section>`;}
  function updateGrant(){const el=host?.querySelector('[data-free-remote-grant]');if(el)el.outerHTML=grantMarkup();}
  function clearCloudHistory(){cloudState=null;cloudRequest=null;try{historyRemote?.cancelOwnerHistory?.();}catch{}}
  function updateHistorySection(){const el=host?.querySelector('[data-free-history]');if(el&&!activity&&same(recoveryOwner,getIdentity()))el.outerHTML=historyMarkup();}
  function stopHistorySync(){clearCloudHistory();const prior=historySync,remote=historyRemote;historySync=null;historyRemote=null;syncStatus=null;try{prior?.destroy();}catch{}try{remote?.destroy?.();}catch{}}
  function startHistorySync(instance,actor){
    if(!historySyncFactory||!canArchive()||!same(actor,getIdentity()))return;
    try{const config=historySyncFactory({identity:actor,getIdentity,repository:instance.persistence,canCapture:()=>current()&&visible()&&unlocked&&!busy&&!activity&&canStart(),canReadHistory:()=>current()&&visible()&&unlocked&&!busy&&!activity&&historyRows!==null,onGrant:()=>{if(recovery===instance&&same(actor,getIdentity())){clearCloudHistory();updateGrant();updateHistorySection();}}});if(!config)return;historyRemote=config;
      const lifecycle=createFreeActivityHistoryLifecycle({identity:actor,getIdentity,isUnlocked:()=>unlocked&&recovery===instance,isSurfaceVisible:()=>visible(),scope,getAuthorization:config.getAuthorization,subscribeAuthorization:config.subscribeAuthorization,createSync:config.createSync,nativeHistoryEnabled:config.nativeHistoryEnabled===true,onStatus:s=>{if(recovery===instance&&same(actor,getIdentity()))setSyncStatus(s);}});
      historySync=lifecycle;void lifecycle.unlocked();if(typeof config.refresh==='function')void config.refresh().catch(()=>{});
    }catch{stopHistorySync();setSyncStatus({state:'unavailable'});}
  }
  function releaseRecovery(){stopHistorySync();const old=recovery;recovery=null;recoveryOwner=null;unlocked=false;busy=false;saveState='locked';lastSave=-Infinity;if(old)retiring=Promise.allSettled([retiring,Promise.resolve(old.destroy())]);return retiring;}
  function reset(){archived=false;closing=null;stopCapture();activity?.retire();activity=null;owner=null;gpsStatus='off';message='';}
  function resetAccount(){reset();sport='running';trackLocation=false;historyRows=null;historyLimit=10;historyDays=28;historyBucket=null;historyError=false;releaseRecovery();}
  function setSaveStatus(state){saveState=state;const el=host?.querySelector('[data-free-save]');if(el)el.textContent=archived?'Guardado cifrado en tu historial local':SAVE_STATUS[state]||'';const retry=host?.querySelector('[data-free-action=retry-save]');if(retry)retry.hidden=state!=='error';const archive=host?.querySelector('[data-free-action=archive]');if(archive)archive.disabled=busy||state==='error';const resume=host?.querySelector('[data-free-action=resume]');if(resume)resume.disabled=exclusiveSport()||state==='error'||!canStart()||activity?.snapshot().durationLimitReached===true;if(state==='error'&&activity&&owned()&&activity.snapshot().status==='active'){if(typeof location?.close==='function'){closing=null;activity.markLocationIncomplete();}activity.pause();stopCapture();gpsStatus='off';try{recovery.persistence.save(activity.checkpoint());}catch{}message='Actividad pausada para proteger tus datos. Reintenta el guardado antes de continuar.';render();}}
  function saveNow(){if(!recovery||!unlocked||!activity||!owned())return;lastSave=clock();try{recovery.persistence.save(activity.checkpoint());}catch{setSaveStatus('error');}}
  function clearTimer(){if(timer!==null){scope.clearInterval(timer);timer=null;}}
  function update(){if(!host?.isConnected||!activity||!owned())return;const s=activity.snapshot();
    const values={time:duration(s.activeMs),distance:formatKm(s.distanceMeters),pace:freeActivitySportMetrics(s).speed,pulse:(s.status==='finished'?s.heartRateAverage:s.heartRateBpm)??'—',sensor:sensorText(s),gps:gpsText(s)};
    for(const [key,value] of Object.entries(values)){const el=host.querySelector(`[data-free-value="${key}"]`);if(el&&el.textContent!==String(value))el.textContent=value;}
  }
  function exerciseOptions(query=''){return (getCatalog()?.search?.(query)||[]).filter(x=>typeof x?.id==='string'&&/^[a-zA-Z0-9._:-]{1,120}$/u.test(x.id)).slice(0,30).map(x=>`<option value="${escapeHtml(x.id)}">${escapeHtml(x.name_es||x.name||x.id)}</option>`).join('');}
  function strengthMarkup(s){if(s.sport!=='strength')return '';const catalog=getCatalog();const rows=s.sets.map((x,i)=>`<li><strong>${escapeHtml(catalog?.get?.(x.exerciseId)?.name_es||x.exerciseId)}</strong><span>Serie ${i+1} · ${x.reps} rep${x.loadKg===null?'':` · ${x.loadKg} kg`}${x.rpe===null?'':` · RPE ${x.rpe}`}${x.rir===null?'':` · RIR ${x.rir}`}</span></li>`).join('');return `<section class="m26-free-strength"><h3>Series realizadas · ${s.sets.length}</h3>${s.status==='active'?`<form data-free-set-form><label>Buscar ejercicio<input type="search" data-free-exercise-search autocomplete="off" placeholder="Ej. sentadilla"></label><label>Ejercicio<select name="exerciseId" required><option value="">Selecciona un ejercicio</option>${exerciseOptions()}</select></label><div class="m26-free-set-fields"><label>Repeticiones<input name="reps" type="number" min="1" max="200" required inputmode="numeric"></label><label>Carga (kg)<input name="loadKg" type="number" min="0" max="1000" step="any" inputmode="decimal"></label><label>RPE<input name="rpe" type="number" min="0" max="10" step="0.5" inputmode="decimal"></label><label>RIR<input name="rir" type="number" min="0" max="20" inputmode="numeric"></label></div><button type="submit" class="m26-primary-action">Registrar serie</button></form>`:''}${rows?`<ol>${rows}</ol>`:'<p>Aún no has registrado series.</p>'}</section>`;}
  function summaryMarkup(s,m){
    const n=x=>x.toLocaleString('es-CL',{maximumFractionDigits:2});
    const item=(label,value)=>`<div><dt>${label}</dt><dd>${value}</dd></div>`;
    let rows='';if(s.sport==='strength')rows+=item('Ejercicios',n(m.exercises))+item('Series',n(m.sets))+item('Repeticiones',n(m.reps))+item('Volumen de carga registrada · kg',m.loadVolume===null?'—':n(m.loadVolume));
    if(s.heartRateSamples)rows+=item('FC mínima · lpm',n(s.heartRateMin))+item('FC máxima · lpm',n(s.heartRateMax))+item('Muestras válidas',n(s.heartRateSamples));
    if(!rows)return '';
    const notes=[];if(s.sport==='strength'&&m.loadedSets<m.sets)notes.push(`Carga registrada en ${m.loadedSets} de ${m.sets} series. El volumen no incluye las series sin carga indicada.`);
    if(s.heartRateSamples){notes.push(`Promedio de muestras recibidas, no de toda la duración. ${m.sources?'Origen: '+m.sources+'.':''}`);if(s.heartRateSource==='mixed')notes.push('Se utilizaron varias fuentes de pulso.');}
    return `<section class="m26-free-summary" aria-label="Resumen deportivo"><h3>Resumen deportivo</h3><dl>${rows}</dl>${notes.map(text=>`<p class="m26-free-note">${escapeHtml(text)}</p>`).join('')}</section>`;
  }
  const canArchive=()=>typeof recovery?.persistence?.archive==='function'&&typeof recovery?.persistence?.history==='function';
  function historyInsightsMarkup(){
    if(!historyRows||!same(recoveryOwner,getIdentity()))return '';
    try{
      const {current:w,previous}=signatureArchivedActivityComparison(historyRows,{identity:recoveryOwner,now:wallClock(),days:historyDays});
      const time=seconds=>seconds===null?'Sin medición':duration(seconds*1000);
      const controls=SIGNATURE_ACTIVITY_PERIODS.map(days=>`<button type="button" data-free-action="history-period" data-free-days="${days}" aria-pressed="${historyDays===days}">${days} días</button>`).join('');
      const number=new Intl.NumberFormat('es-CL',{maximumFractionDigits:2});
      const breakdown=w.bySport.map(x=>`<div><dt>${escapeHtml(SPORTS[x.sport])}</dt><dd>${x.sessions} · ${time(x.activeSeconds)}${x.distanceEligible?`<small class="m26-free-note"> · ${x.distanceMeters===null?'Sin distancia completa':number.format(x.distanceMeters/1000)+' km registrados'} · ${x.distanceKnown}/${x.distanceEligible} con distancia completa</small>`:''}</dd></div>`).join('');
      const fmt=new Intl.DateTimeFormat('es-CL',{dateStyle:'short',timeZone:'UTC'});
      const date=day=>fmt.format(new Date(day+'T00:00:00Z'));
      const range=x=>escapeHtml(date(x.startDay)+' – '+date(x.endDay));
      const timeline=renderActivityTimeline(w,historyBucket,{formatDate:date,formatDuration:time});
      const periods=`<p class="m26-free-note">Período actual: ${range(w)} (incluye hoy).</p><section class="m26-free-history-comparison" aria-label="Período anterior"><h5>Período anterior</h5><p class="m26-free-note">${range(previous)}</p><dl class="m26-free-insight-metrics"><div><dt>Actividades</dt><dd>${previous.sessions}</dd></div><div><dt>Tiempo activo</dt><dd>${time(previous.activeSeconds)}</dd></div><div><dt>Días con registros</dt><dd>${previous.daysWithRecords}/${previous.days}</dd></div></dl>${previous.excludedOverlaps?`<p class="m26-free-note">${previous.excludedOverlaps} registros solapados excluidos del período anterior.</p>`:''}${previous.knownActive<previous.sessions?'<p class="m26-free-note">Tiempo anterior: solo mediciones disponibles.</p>':''}</section>`;
      return `<section class="m26-free-history-insights" aria-label="Evolución de actividades propias"><h4>Tu evolución deportiva</h4><div class="m26-free-period" role="group" aria-label="Período">${controls}</div><dl class="m26-free-insight-metrics"><div><dt>Actividades</dt><dd>${w.sessions}</dd></div><div><dt>Tiempo activo</dt><dd>${time(w.activeSeconds)}</dd></div><div><dt>Días con registros</dt><dd>${w.daysWithRecords}/${w.days}</dd></div></dl>${breakdown?`<dl class="m26-free-insight-sports">${breakdown}</dl>`:''}${timeline}${periods}<p class="m26-free-note">Solo actividades propias archivadas en este dispositivo. El día actual puede estar incompleto.${w.knownActive<w.sessions?' El tiempo activo suma solo mediciones disponibles.':''} Los días sin registros no indican inactividad.${w.excludedOverlaps?` ${w.excludedOverlaps} registros solapados excluidos.`:''}${w.omitted?` ${w.omitted} registros con fechas no comparables excluidos.`:''}</p></section>`;
    }catch{return '<p class="m26-free-note" role="status">Evolución no disponible. El historial local se conserva.</p>';}
  }
  // A separate read lane: no polling, no local writes, no blocking the start
  // button. Every page belongs to the current unlocked owner/consent only.
  const cloudAvailable=()=>historyRemote?.ownerHistoryEnabled===true&&historyRemote.getAuthorization()?.allowed===true&&historyRows!==null&&same(recoveryOwner,getIdentity());
  async function readCloudHistory(more=false){
    if(cloudRequest||!cloudAvailable()||!visible()||!unlocked||busy||activity)return;
    const remote=historyRemote,actor=recoveryOwner,local=historyRows,grant=remote.getAuthorization();
    const prior=more?cloudState:null;
    if(more&&(!prior?.next||prior.seen.size>=500))return;
    const state=prior||{rows:[],seen:new Set(),confirmed:new Set(),conflicts:new Set(),next:null,status:'idle'};
    const ticket={};cloudRequest=ticket;cloudState={...state,status:'loading'};updateHistorySection();
    const live=()=>cloudRequest===ticket&&historyRemote===remote&&historyRows===local&&remote.getAuthorization()===grant&&same(actor,getIdentity())&&unlocked&&visible()&&!activity;
    try{
      const page=await remote.readOwnerHistory({cursor:prior?.next||null,limit:10});
      if(!live())return;
      if(page.rows.some(r=>state.seen.has(r.activityId))||state.seen.size+page.rows.length>500)throw Error('M26_FREE_HISTORY_PAGE_CONFLICT');
      const result=await reconcileOwnerHistoryPage({owner:{role:'client',project:'gjztkdwfmunnzhtvxrsu',account:actor.ownerId,client:actor.clientId},identity:actor,checkpoints:local,page});
      if(!live())return;
      cloudState={rows:[...state.rows,...result.rows],seen:new Set([...state.seen,...page.rows.map(x=>x.activityId)]),
        confirmed:new Set([...state.confirmed,...result.confirmed]),conflicts:new Set([...state.conflicts,...result.conflicts]),next:page.next,status:'ready'};
      if(more)historyLimit+=10;
    }catch{if(live())cloudState={...state,status:'error'};}
    finally{if(cloudRequest===ticket){cloudRequest=null;if(cloudState?.status==='loading')cloudState=null;updateHistorySection();}}
  }
  function historyMarkup(){
    if(!canArchive())return '';
    const fmt=new Intl.DateTimeFormat('es-CL',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Santiago'});
    const cloud=cloudAvailable()?cloudState:null;
    const local=(historyRows||[]).map(cp=>({id:cp.id,endedAt:cp.endedAt,cp}));
    const timeline=[...local,...(cloud?.rows||[]).map(summary=>({id:summary.activityId,endedAt:summary.endedAt,summary}))].sort((a,b)=>b.endedAt-a.endedAt||(a.id<b.id?-1:a.id>b.id?1:0));
    const rows=timeline.slice(0,historyLimit).map(({id,cp,summary})=>{
      const s=cp||summary,details=[duration(s.activeMs)];
      if(cp){if(cp.trackLocation&&cp.gpsSegments>0)details.push(`${formatKm(cp.distance)} km${cp.gpsClosureIncomplete?' · parcial':''}`);
        if(cp.sport==='strength')details.push(`${cp.sets.length} ${cp.sets.length===1?'serie':'series'}`);if(cp.hrCount)details.push(`${Math.round(cp.hrSum/cp.hrCount)} lpm · media de muestras`);
      }else{if(summary.distanceMeters!==null)details.push(`${formatKm(summary.distanceMeters)} km${summary.gpsPartial?' · parcial':''}`);
        if(summary.strength)details.push(`${summary.strength.setCount} ${summary.strength.setCount===1?'serie':'series'}`);
        if(summary.heartRate)details.push(`${Math.round(summary.heartRate.meanBpm)} lpm · media de muestras`);
      }
      const origin=cloud?(cp?(cloud.conflicts.has(id)?'Local · copia remota en conflicto':cloud.confirmed.has(id)?'Local y sincronizada':'Archivo local'):'Sincronizada en IBERFIT'):'';
      return `<li><strong>${escapeHtml(SPORTS[s.sport])}</strong><span>${escapeHtml(fmt.format(s.endedAt))}</span><span>${escapeHtml(details.join(' · '))}</span>${origin?`<small class="m26-free-note">${escapeHtml(origin)}</small>`:''}</li>`;
    }).join('');
    const cloudControls=cloudAvailable()?`<div class="m26-free-note" aria-live="polite">${cloud?.status==='loading'?'Consultando actividades sincronizadas…':cloud?.status==='error'?'No se pudo confirmar la consulta remota. Tu historial local se conserva.':cloud?.status==='ready'?(cloud.next?'Historial remoto parcial; quedan páginas por consultar.':'Consulta de historial remoto completada.'): 'Puedes consultar tus actividades sincronizadas con IBERFIT.'}${cloud?.conflicts.size?` ${cloud.conflicts.size} copias incompatibles excluidas del historial remoto.`:''}</div><button type="button" data-free-action="cloud-history"${cloudRequest||busy?' disabled':''}>${cloud?'Actualizar historial sincronizado':'Consultar historial sincronizado'}</button>${cloud?.next&&cloud.seen.size<500?`<button type="button" data-free-action="cloud-history-more"${cloudRequest||busy?' disabled':''}>Cargar más actividades sincronizadas</button>`:''}${cloud?.next&&cloud.seen.size>=500?'<p class="m26-free-note">Límite de 500 registros consultados; el historial remoto es parcial.</p>':''}`:''; 
    return `<section class="m26-free-strength m26-free-history" data-free-history aria-label="${cloudAvailable()?'Mi historial deportivo':'Historial local'}"><h3>${cloudAvailable()?'Mi historial deportivo':'Mi historial local'}</h3><p class="m26-free-note">Actividades finalizadas, de más reciente a más antigua.</p>${historyInsightsMarkup()}${historyRows===null?`<button type="button" data-free-action="history"${busy?' disabled':''}>${busy?'Consultando…':'Consultar historial'}</button>`:`${rows?`<ul>${rows}</ul>`:'<p>Aún no hay actividades archivadas.</p>'}${timeline.length>historyLimit?'<button type="button" data-free-action="history-more">Ver más actividades</button>':''}<button type="button" data-free-action="history"${busy?' disabled':''}>Actualizar historial local</button>`}${historyError?'<p role="status">No se pudo consultar el historial. Tus datos no se han eliminado.</p>':''}${cloudControls}</section>`;
  }
  // Finalization and archiving share the same persistence queue. Keep the
  // completed summary on screen; a failed archive must never discard it.
  async function archiveFinished({keepSummary=false}={}){
    if(busy||archived||!owned()||!canArchive()||activity?.snapshot().status!=='finished')return false;
    const instance=recovery,actor=owner,completed=activity;busy=true;message='Guardando actividad en tu historial local…';render();
    try{
      if(await instance.persistence.archive()!==true)throw Error('M26_FREE_ARCHIVE_FAILED');
      if(disposed||recovery!==instance||activity!==completed||!same(actor,getIdentity()))return false;
      clearCloudHistory();historyRows=null;historyLimit=10;historyError=false;
      if(keepSummary){archived=true;saveState='saved';}else reset();
      message='Actividad guardada en tu historial local. Puedes comenzar otra.';
      busy=false;render({focus:true});void historySync?.archived();if(!keepSummary)queueMicrotask(()=>{if(!disposed&&recovery===instance&&same(actor,getIdentity()))void readHistory();});return true;
    }catch{
      if(!disposed&&recovery===instance&&activity===completed&&same(actor,getIdentity())){message='No se confirmó el archivo de la actividad. Se conserva el resumen. Reintenta el guardado.';}
      return false;
    }finally{if(!disposed&&recovery===instance&&same(actor,getIdentity())&&busy){busy=false;render();}}
  }
  async function readHistory(){
    const instance=recovery,actor=recoveryOwner;if(!canArchive()||busy||!same(actor,getIdentity()))return;
    clearCloudHistory();busy=true;historyError=false;render();try{const rows=await instance.persistence.history();if(disposed||recovery!==instance||!same(actor,getIdentity()))return;historyRows=rows;}
    catch{if(disposed||recovery!==instance||!same(actor,getIdentity()))return;historyRows=null;historyError=true;}
    finally{if(!disposed&&recovery===instance&&same(actor,getIdentity())){busy=false;render();}}
  }
  function render({focus=false}={}){clearTimer();if(!current()){resetAccount();if(host?.isConnected)host.replaceChildren();return;}
    if((activity&&!owned())||(recoveryOwner&&!same(recoveryOwner,getIdentity())))resetAccount();host=root.querySelector('[data-free-activity-host]');if(!host)return;
    const s=activity?.snapshot();const metrics=s?freeActivitySportMetrics(s):null;const title=s?SPORTS[s.sport]:'Tu entrenamiento, a tu ritmo';
    const prefix=`<div class="m26-free-kicker">IBERFIT · ENTRENAMIENTO LIBRE</div><h2 data-free-heading tabindex="-1">${title}</h2>`;
    const notice=historySyncFactory&&unlocked?'<p class="m26-free-note">Piloto QA · archivo cifrado en este dispositivo. La sincronización de prueba requiere una autorización independiente.</p>':recoveryFactory?'<p class="m26-free-note">Piloto QA · guardado cifrado en este dispositivo. No se sincroniza con IBERFIT ni se comparte con tu entrenador.</p>':'<p class="m26-free-note">Piloto local · los datos aún no se guardan ni se comparten con tu entrenador.</p>';
    if(recoveryFactory&&!unlocked){host.innerHTML=prefix+`<p>Protege tu actividad de prueba con una frase de recuperación de al menos 16 caracteres. Utiliza la misma frase para recuperar una actividad tras cerrar la aplicación.</p><form data-free-unlock><label>Frase de recuperación<input type="password" name="phrase" minlength="16" maxlength="256" autocomplete="off" required ${busy?'disabled':''}></label><button type="submit" class="m26-primary-action" ${busy?'disabled':''}>${busy?'Comprobando…':'Abrir actividad protegida'}</button></form>${notice}<p data-free-feedback role="status">${escapeHtml(message)}</p>`;return;}
    if(!s){host.innerHTML=prefix+`<p>Elige una actividad. No necesitas una sesión planificada ni un reloj para empezar.</p><div class="m26-free-sports" role="group" aria-label="Tipo de actividad">${FREE_ACTIVITY_SPORTS.map(k=>`<button type="button" data-free-sport="${k}" aria-pressed="${sport===k}">${SPORTS[k]}</button>`).join('')}</div>${GPS.has(sport)?`<label class="m26-free-gps-option"><input type="checkbox" data-free-gps ${trackLocation?'checked':''}> Registrar distancia con GPS</label>`:''}<button type="button" class="m26-primary-action m26-free-primary" data-free-action="start"${!exclusiveSport()&&canStart()&&!busy?'':' disabled'}>Iniciar actividad</button>${exclusiveSport()?'<p role="status">Registra esta actividad desde tu reloj vinculado.</p>':''}${canStart()?'':'<p role="status">Finaliza el entrenamiento planificado antes de iniciar otra actividad.</p>'}${notice}${historyMarkup()}`;}
    else{const terminal=s.status==='finished';host.innerHTML=prefix+`<div class="m26-free-phase">${terminal?'Actividad finalizada':s.status==='paused'?'Actividad pausada':'Actividad en curso'}</div><div class="m26-free-clock"><span>TIEMPO ACTIVO</span><strong data-free-value="time">${duration(s.activeMs)}</strong></div><div class="m26-free-metrics">${trackLocation?`<div><span>Distancia · km</span><strong data-free-value="distance">${formatKm(s.distanceMeters)}</strong></div><div><span>${metrics.speedLabel}</span><strong data-free-value="pace">${metrics.speed}</strong></div>`:''}<div><span>${terminal?'Frecuencia cardíaca media · lpm':'Frecuencia cardíaca · lpm'}</span><strong data-free-value="pulse">${(terminal?s.heartRateAverage:s.heartRateBpm)??'—'}</strong><small data-free-value="sensor">${sensorText(s)}</small></div></div>${trackLocation?`<p data-free-value="gps" role="status">${gpsText(s)}</p>`:''}${terminal?summaryMarkup(s,metrics):''}${strengthMarkup(s)}<div class="m26-free-controls">${terminal?(archived?`<button type="button" class="m26-primary-action" data-free-action="new-activity">Nueva actividad</button>`:`${canArchive()?`<button type="button" class="m26-primary-action" data-free-action="archive"${busy||saveState==='error'?' disabled':''}>${busy?'Guardando…':'Guardar en mi historial local'}</button>`:''}<button type="button" data-free-action="discard"${busy?' disabled':''}>${recoveryFactory?'Eliminar copia local y volver':'Descartar y volver'}</button>`):`<button type="button" class="m26-primary-action" data-free-action="${s.status==='paused'?'resume':'pause'}"${closing||(s.status==='paused'&&(exclusiveSport()||saveState==='error'||s.durationLimitReached||!canStart()))?' disabled':''}>${s.status==='paused'?'Reanudar':'Pausar'}</button><button type="button" data-free-action="finish"${closing?' disabled':''}>Finalizar</button>`}</div>${notice}`;}
    if(s?.gpsClosureIncomplete)host.insertAdjacentHTML('beforeend','<p class="m26-free-note" data-free-gps-partial>Registro GPS parcial: se conserva únicamente la distancia confirmada.</p>');
    if(recoveryFactory)host.insertAdjacentHTML('beforeend',`<p data-free-save role="status">${archived?'Guardado cifrado en tu historial local':SAVE_STATUS[saveState]}</p><button type="button" data-free-action="retry-save" ${saveState==='error'?'':'hidden'}>Reintentar guardado</button>`);
    if(historySyncFactory&&unlocked)host.insertAdjacentHTML('beforeend',`<p data-free-sync-status role="status">${syncLabel(syncStatus)}</p><button type="button" data-free-action="retry-sync" ${['pending','unconfirmed','retained'].includes(syncStatus?.state)?'':'hidden'}>Reintentar sincronización de prueba</button>`);
    if(unlocked&&historyRemote?.refresh)host.insertAdjacentHTML('beforeend',grantMarkup());
    host.insertAdjacentHTML('beforeend',`<p data-free-feedback role="status" aria-live="polite">${escapeHtml(message)}</p>`);
    if(focus)host.querySelector('[data-free-heading]')?.focus({preventScroll:true});
    if(s?.status==='active')timer=scope.setInterval(()=>{if(!owned()){resetAccount();render();return;}if(!visible()||!canStart()){pauseForInterruption();return;}if(!closing&&activity.snapshot().durationLimitReached){if(typeof location?.close==='function')activity.markLocationIncomplete();activity.pause();stopCapture();gpsStatus='off';message='Se ha alcanzado el límite de duración. Finaliza la actividad para conservar el resumen.';saveNow();render();return;}update();if(recovery&&clock()-lastSave>=5000)saveNow();},500);
  }
  function startLocation(){if(exclusiveSport()||!trackLocation)return;stopLocation();const native=createFreeActivityNativeGps({scope,activity,identity:owner,getIdentity,onStatus:status=>{gpsStatus=status;update();},onUpdate:update});if(native){location=native;if(!native.start())gpsStatus='unavailable';return;}location=createFreeActivityLocation({geo,clock,wallClock,canRun:()=>owned()&&visible()&&activity?.snapshot().status==='active',onSample:sample=>activity.location({...sample,...owner,activityId:activity.snapshot().id}),onStatus:status=>{gpsStatus=status;update();}});location.start();}
  function pauseForInterruption(){if(activity&&owned()&&activity.snapshot().status==='active'){if(typeof location?.close==='function'){activity.markLocationIncomplete();closing=null;}activity.pause();stopCapture();gpsStatus='off';message='Actividad pausada al salir de la pantalla. Reanuda cuando vuelvas.';saveNow();render();}}
  function onRendered(){const changed=(activity&&!owned())||(recoveryOwner&&!same(recoveryOwner,getIdentity()));if(changed)resetAccount();const next=root.querySelector('[data-free-activity-host]');if(!next){clearCloudHistory();pauseForInterruption();clearTimer();host=null;void historySync?.surfaceChanged();return;}if(next!==host||changed){render();void historySync?.surfaceChanged();}}
  function onPageHide(){clearCloudHistory();updateHistorySection();pauseForInterruption();}
  function onVisibility(){if(scope.document?.visibilityState==='hidden')onPageHide();}
  function onBeforeUnload(event){if(activity&&owned()&&!archived&&(!recovery||activity.snapshot().status==='active'||saveState!=='saved')){event.preventDefault();event.returnValue='';}}
  function onInput(event){if(!host?.contains(event.target)||!event.target?.matches?.('[data-free-exercise-search]'))return;const select=host.querySelector('[data-free-set-form] select');if(select)select.innerHTML='<option value="">Selecciona un ejercicio</option>'+exerciseOptions(event.target.value);}
  async function unlock(form){if(busy||unlocked||!current()||!recoveryFactory)return;const phrase=new scope.FormData(form).get('phrase');form.reset();busy=true;message='';const actor=Object.freeze({...getIdentity()});recoveryOwner=actor;render();let instance;try{instance=recoveryFactory({identity:actor,getIdentity,onStatus:state=>{if(recovery===instance&&same(actor,getIdentity()))setSaveStatus(state);}});recovery=instance;const checkpoint=await instance.unlock(phrase);if(disposed||recovery!==instance||!same(actor,getIdentity()))return;unlocked=true;busy=false;if(checkpoint){owner=actor;sport=checkpoint.sport;trackLocation=checkpoint.trackLocation;activity=createFreeActivity({id:checkpoint.id,sport,identity:actor,getIdentity,clock,wallClock,trackLocation,recovery:checkpoint});message=checkpoint.phase==='finished'?'Actividad finalizada recuperada del dispositivo.':'Actividad recuperada. Reanuda cuando estés listo.';}startHistorySync(instance,actor);render({focus:true});if(checkpoint?.phase==='finished'&&autoArchiveFinished&&canArchive())void archiveFinished({keepSummary:true});else if(!checkpoint&&canArchive())void readHistory();}catch{if(disposed||!same(actor,getIdentity())||(instance&&recovery!==instance))return;releaseRecovery();message='No se pudo abrir la protección local. Revisa la frase o la disponibilidad del almacenamiento. No se han eliminado datos.';render();}}
  function onSubmit(event){const form=event.target;if(host?.contains(form)&&form.matches?.('[data-free-unlock]')){event.preventDefault();void unlock(form);return;}if(!host?.contains(form)||!form.matches?.('[data-free-set-form]'))return;event.preventDefault();if(!owned()||!activity||!canStart())return;try{const data=new scope.FormData(form),exerciseId=data.get('exerciseId');if(!getCatalog()?.has?.(exerciseId))throw Error('M26_FREE_EXERCISE_REQUIRED');const num=k=>data.get(k)===''?null:Number(data.get(k));activity.addStrengthSet({exerciseId,reps:num('reps'),loadKg:num('loadKg'),rpe:num('rpe'),rir:num('rir')});message='Serie registrada en esta actividad.';saveNow();render();host.querySelector('[data-free-exercise-search]')?.focus();}catch{message='Revisa el ejercicio, repeticiones y valores introducidos.';const el=host.querySelector('[data-free-feedback]');if(el)el.textContent=message;}}
  function onChange(event){if(event.target?.matches?.('[data-free-gps]')&&host?.contains(event.target)&&!activity)trackLocation=event.target.checked===true;}
  // Close only for explicit visible pause/finish. Lifecycle loss still retires
  // immediately; no WebView background ownership is implied by this protocol.
  async function closeNativeSegment(){
    if(typeof location?.close!=='function')return true;
    const instance=activity,token={};closing=token;stopSensor();
    message='Cerrando el tramo GPS…';render();
    let confirmed=false;try{confirmed=await location.close();}catch{}
    if(closing!==token||activity!==instance||!owned())return false;
    closing=null;if(!confirmed)activity.markLocationIncomplete();return true;
  }
  async function onClick(event){const button=event.target?.closest?.('[data-free-sport],[data-free-action]');if(!button||!host?.contains(button)||!current()||button.disabled||closing)return;
    if(activity&&!owned()){resetAccount();render();return;}
    const chosen=button.dataset.freeSport;if(chosen&&!activity&&FREE_ACTIVITY_SPORTS.includes(chosen)){sport=chosen;if(!GPS.has(sport))trackLocation=false;render();host.querySelector(`[data-free-sport="${sport}"]`)?.focus();return;}
    const action=button.dataset.freeAction;message='';try{
      if(busy)return;
      if(action==='retry-sync'&&historySync){if(historyRemote?.refresh){try{await historyRemote.refresh();}catch{return;}}void historySync?.retry();return;}
      if(['remote-refresh','remote-authorize','remote-revoke'].includes(action)&&historyRemote?.refresh){const remote=historyRemote;button.disabled=true;try{if(action==='remote-refresh')await remote.refresh();else if(action==='remote-authorize'){if(scope.confirm?.('¿Autorizar el guardado de resúmenes de actividad, pulso y fuerza en IBERFIT? No autoriza compartir con tu Coach.')===true)await remote.change(true);}else await remote.change(false);}catch{if(remote===historyRemote&&current())message='No se confirmó la autorización. Tu historial local se conserva.';}finally{if(remote===historyRemote&&current())render();}return;}
      if(action==='history'&&!activity){await readHistory();return;}
      if(action==='cloud-history'&&!activity){await readCloudHistory();return;}
      if(action==='cloud-history-more'&&!activity){await readCloudHistory(true);return;}
      if(action==='history-bucket'&&!activity&&historyRows&&same(recoveryOwner,getIdentity())){
        const candidate=button.dataset.freeBucket;
        if(!/^\d{4}-\d{2}-\d{2}$/u.test(candidate||''))return;
        historyBucket=candidate;render();
        host.querySelector(`[data-free-bucket="${candidate}"]`)?.focus({preventScroll:true});return;
      }
      if(action==='history-period'&&!activity&&historyRows&&SIGNATURE_ACTIVITY_PERIODS.includes(Number(button.dataset.freeDays))){historyDays=Number(button.dataset.freeDays);historyBucket=null;render();host.querySelector(`[data-free-days="${historyDays}"]`)?.focus();return;}
      if(action==='history-more'&&!activity&&historyRows){historyLimit+=10;render();return;}
      if(action==='new-activity'&&archived&&owned()){reset();render({focus:true});void readHistory();return;}
      if(action==='archive'&&activity?.snapshot().status==='finished'&&canArchive()&&!archived){await archiveFinished({keepSummary:autoArchiveFinished});return;}
      if(action==='retry-save'&&recovery?.persistence.failed){recovery.persistence.retry();return;}
      if(['start','resume'].includes(action)&&exclusiveSport()){message='Registra esta actividad desde tu reloj vinculado.';render();return;}
      if(action==='start'&&historyRemote?.captureBusy?.()){message='Hay una solicitud de captura nativa QA en curso. Comprueba su finalización antes de iniciar otra actividad.';render();return;}
      if(action==='start'&&!activity&&!historyRemote?.captureBusy?.()&&canStart()&&(!recoveryFactory||unlocked)){clearCloudHistory();owner=Object.freeze({...getIdentity()});activity=createFreeActivity({id:newId(),sport,identity:owner,getIdentity,clock,wallClock,trackLocation});activity.start();startLocation();startSensor();}
      else if(action==='pause'&&activity?.snapshot().status==='active'){if(typeof location?.close==='function'&&!await closeNativeSegment())return;activity.pause();stopCapture();gpsStatus='off';message=activity.snapshot().gpsClosureIncomplete?'No se confirmó el cierre GPS. Se conserva la distancia ya registrada.':'';}
      else if(action==='resume'&&activity?.snapshot().status==='paused'&&canStart()&&saveState!=='error'){activity.resume();startLocation();startSensor();}
      else if(action==='finish'&&['active','paused'].includes(activity?.snapshot().status)){if(typeof location?.close==='function'&&!await closeNativeSegment())return;activity.finish();stopCapture();gpsStatus='off';message=(recoveryFactory?'Resumen finalizado. La copia local no está sincronizada con IBERFIT.':'Resumen disponible en esta pantalla. Todavía no se ha guardado en IBERFIT.')+(activity.snapshot().gpsClosureIncomplete?' No se confirmó todo el cierre GPS; distancia parcial.':'');}
      else if(action==='discard'&&!archived&&activity?.snapshot().status==='finished'){if(busy||scope.confirm?.('¿Eliminar esta actividad local que aún no está sincronizada con IBERFIT?')!==true)return;if(recovery){const instance=recovery;busy=true;button.disabled=true;try{await instance.persistence.discard({confirmed:true});}finally{busy=false;}if(disposed||recovery!==instance||!owned())return;}reset();}
      else return;
      saveNow();render({focus:true});if(action==='finish'&&autoArchiveFinished&&canArchive())await archiveFinished({keepSummary:true});
    }catch{if(!current()||(owner&&!owned()))return;message='No se pudo completar la acción. Revisa el estado e inténtalo de nuevo.';render();}}
  root.addEventListener('click',onClick);root.addEventListener('change',onChange);root.addEventListener('input',onInput);root.addEventListener('submit',onSubmit);root.addEventListener('m26:shell-rendered',onRendered);scope.document?.addEventListener('visibilitychange',onVisibility);scope.addEventListener?.('beforeunload',onBeforeUnload);scope.addEventListener?.('pagehide',onPageHide);onRendered();
  return Object.freeze({destroy(){disposed=true;clearTimer();resetAccount();root.removeEventListener('click',onClick);root.removeEventListener('change',onChange);root.removeEventListener('input',onInput);root.removeEventListener('submit',onSubmit);root.removeEventListener('m26:shell-rendered',onRendered);scope.document?.removeEventListener('visibilitychange',onVisibility);scope.removeEventListener?.('beforeunload',onBeforeUnload);scope.removeEventListener?.('pagehide',onPageHide);if(host?.isConnected)host.replaceChildren();host=null;return retiring;}});
}
