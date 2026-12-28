import {formatSleepDuration} from './duration-format.js';

// A disclosure, not a simulated connection. Native buttons may only be attached
// by the wearable controller when the actual bridge AND production policy permit it.
const SOURCE_LABELS=Object.freeze({
  apple_health:'Apple Watch y Salud',
  health_connect:'Android y Samsung',
  garmin_connect:'Garmin',
  strava:'Strava',
});
const MAIN_SOURCES=Object.freeze(Object.keys(SOURCE_LABELS));
const escapeHtml=(value)=>String(value??'')
  .replaceAll('&','&amp;').replaceAll('<','&lt;')
  .replaceAll('>','&gt;').replaceAll('"','&quot;')
  .replaceAll("'",'&#039;');

export function deviceSourceChoice(item){
  const enabled=Boolean(item?.nativeReady&&item?.usableNow);
  const nativeCompatible=item?.productionNativeReady===true;
  const key=String(item?.key||'');
  const title=SOURCE_LABELS[key]||item?.label||'Otra fuente';
  const cloud=item?.mode==='server_oauth';
  const samsungGuide=key==='health_connect'?(item?.certifiedAutomatic===true?'<details class="m26-samsung-guide-help"><summary>Ayuda de conexión Samsung</summary>'+renderSamsungConnectionGuide(nativeCompatible)+'</details>':renderSamsungConnectionGuide(nativeCompatible)):'';
  return `<article class="m26-device-choice m26-wearable-source" data-provider="${escapeHtml(key)}">
    <div><h3>${escapeHtml(title)}</h3>
    <p>${item?.certifiedAutomatic===true?'La actividad se ha sincronizado anteriormente con IBERFIT.':nativeCompatible?'Aplicación Android compatible detectada. Autoriza tu actividad para sincronizarla.':enabled?'Disponible: autoriza los datos en la pantalla oficial.':cloud?'Vinculación de cuenta aún no certificada.':'La conexión directa requiere una aplicación y permisos certificados.'}</p>${samsungGuide}</div>
    <span class="m26-device-availability ${enabled||nativeCompatible?'is-ready':'is-pending'}">${item?.certifiedAutomatic===true?'Sincronización confirmada':nativeCompatible?'Compatible · requiere autorización':enabled?'Disponible':'No disponible por ahora'}</span>
  </article>`;
}
export function renderSamsungConnectionGuide(nativeReady=false){
  return `<div class="m26-samsung-guide" data-m26-samsung-guide>
    <p class="m26-samsung-guide-intro"><strong>Tu reloj, tu actividad.</strong> Registra una carrera con tu Galaxy Watch y consulta los datos disponibles en IBERFIT sin anotarlos a mano.</p>
    ${nativeReady?'':'<p class="m26-samsung-guide-warning"><strong>Estás en la versión web.</strong> Necesitas la aplicación Android oficial de IBERFIT; un acceso directo del navegador no puede leer los datos de salud. Solicita la aplicación a tu entrenador si aún no la tienes.</p>'}
    <ol class="m26-samsung-guide-steps">
      <li><strong>Comprueba Samsung Health</strong><span>Tu entrenamiento debe aparecer en Samsung Health en el teléfono.</span></li>
      <li><strong>Permite compartir la actividad</strong><span>En Samsung Health, abre Ajustes → Health Connect y permite escribir los entrenamientos. Abre Samsung Health después de conceder el permiso.</span></li>
      <li><strong>${nativeReady?'Autoriza en IBERFIT':'Abre la aplicación Android de IBERFIT'}</strong><span>${nativeReady?'Selecciona Actividades y entrenamientos y confirma los permisos de Android abajo.':'Inicia sesión como Cliente, entra en Mi actividad y autoriza las categorías que quieres compartir.'}</span></li>
    </ol>
    <p class="m26-data-footnote">Una vez autorizada, la aplicación Android consulta los datos disponibles al abrirla o volver a ella. Comprueba que tu carrera aparece en Mi actividad. La sincronización depende de los permisos y de los datos que Samsung Health haya compartido.</p>
  </div>`;
}
export function deviceConfirmedStats(summary){
  if(!summary||Number(summary.daysWithData||0)<=0)return '';
  const steps=summary.metrics?.steps;
  const sleep=formatSleepDuration(summary.metrics?.sleepMinutes);
  const resting=summary.metrics?.restingHeartRate;
  return `<div class="m26-device-confirmed-stats" aria-label="Resumen confirmado de los últimos siete días">
    <div><span>Pasos medios</span><strong>${escapeHtml(steps==null?'Sin dato':Math.round(steps).toLocaleString('es-CL'))}</strong></div>
    <div><span>Sueño medio</span><strong>${escapeHtml(sleep??'Sin dato')}</strong></div>
    <div><span>FC en reposo media</span><strong>${escapeHtml(resting==null?'Sin dato':`${resting} lpm`)}</strong></div>
  </div>`;
}
export function renderClientDeviceHub(wearable,{importer='',deviceSummary='',dailyRecords='',connectionActions='',coveragePanel=''}={}){
  const summary=wearable?.summary||{};
  const providers=Array.isArray(wearable?.providers)?wearable.providers:[];
  const connections=Array.isArray(wearable?.connections)?wearable.connections:[];
  const active=connections.filter(item=>['conectado','connected'].includes(String(item?.status||item?.state||'')));
  // An imported file or an unverified legacy row must never be marketed as an automatically synced wearable.
  // Health Connect uses a signed native channel whose generic provider policy
  // deliberately stays closed to arbitrary web bridges. Trust the verified
  // per-owner native receipt, not the generic zero-cost provider flag.
  const automatic=active.filter(item=>item.certifiedAutomatic===true
    ||(item.mode==='certified_oauth'&&item.policy?.productionAllowed===true
      &&Number.isFinite(Date.parse(item.lastSyncedAt||''))
      &&providers.some(p=>p.key===item.provider&&p.usableNow===true)));
  const importCount=active.length-automatic.length;
  const historicalDate=/^\d{4}-\d{2}-\d{2}$/.test(String(wearable?.lastHistoricalDate||''))
    ?wearable.lastHistoricalDate:null;
  const status=automatic.length
    ?`${automatic.length} fuente${automatic.length===1?'':'s'} vinculada${automatic.length===1?'':'s'}`
    :importCount?'Datos incorporados · sin enlace automático'
    :Number(summary.daysWithData||0)>0?'Datos de salud recibidos · enlace automático no confirmado'
      :historicalDate?'Último dato '+historicalDate+' · enlace automático no confirmado':'Sin mediciones confirmadas';
  const primary=MAIN_SOURCES.map(key=>providers.find(item=>item.key===key)).filter(Boolean).map(item=>item.key==='health_connect'&&wearable?.productionNativeReady===true?{...item,productionNativeReady:true}:item);
  const healthConnection=automatic.find(item=>item.provider==='health_connect'&&item.certifiedAutomatic===true);
  if(healthConnection){const index=primary.findIndex(item=>item.key==='health_connect');if(index>=0)primary[index]={...primary[index],certifiedAutomatic:true};}
  if(wearable?.productionNativeReady===true)primary.sort((a,b)=>Number(b.key==='health_connect')-Number(a.key==='health_connect'));
  const others=providers.filter(item=>item.key!=='normalized_file'&&!MAIN_SOURCES.includes(item.key));
  const directAvailable=wearable?.productionNativeReady===true||providers.some(item=>item.usableNow&&item.nativeReady);
  const stats=deviceConfirmedStats(summary);
  return `<section class="m26-device-hub" data-m26-device-hub aria-labelledby="m26-device-hub-heading">
    <header class="m26-device-hub-heading">
      <div><p class="m26-eyebrow">Tu actividad · IBERFIT</p>
      <h2 id="m26-device-hub-heading" tabindex="-1">Tus dispositivos</h2>
      <p>Conecta tu reloj y controla qué datos compartes con IBERFIT.</p></div>
      <span class="m26-device-link-state" role="status">${escapeHtml(status)}</span>
    </header>
    ${healthConnection?`<div class="m26-connected360-current"><strong>Health Connect</strong><p>La actividad se actualiza al abrir IBERFIT cuando el teléfono y los permisos lo permiten. No necesitas volver a conectar el reloj para cada entrenamiento.</p>${Number.isFinite(Date.parse(healthConnection.lastSyncedAt||''))?`<p>Última sincronización confirmada: <time datetime="${escapeHtml(healthConnection.lastSyncedAt)}">${escapeHtml(new Intl.DateTimeFormat('es-CL',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Santiago'}).format(new Date(healthConnection.lastSyncedAt)))}</time></p>`:''}${wearable?.productionNativeReady===true?'<button type="button" class="m26-primary-action" data-wearable-action="prod-connected360-sync-now">Sincronizar ahora</button><p role="status" aria-live="polite" data-prod-connected360-sync-feedback></p>':''}</div>`:''}
    <div data-m26-coach-sharing-host></div>
    ${stats||(historicalDate
      ?'<p class="m26-device-hub-empty">Hay mediciones anteriores del '+escapeHtml(historicalDate)+'. No hay datos de los últimos siete días: consulta el historial y revisa la conexión antes de interpretar tu estado actual.</p>'
      :'<p class="m26-device-hub-empty">Aquí verás tus pasos, sueño y recuperación cuando existan datos confirmados. No es obligatorio conectar nada.</p>')}
    ${stats?`<p class="m26-data-footnote">Medias de los últimos siete días · ${escapeHtml(summary.daysWithData||0)} día(s) con datos. El reloj físico no está verificado.</p>`:''}
    <p class="m26-data-footnote" data-wearable-data-trust>
      La fecha de una medición no demuestra conexión actual. ${escapeHtml(summary.freshness==='reciente'?'Hay registros recientes.':summary.freshness==='atrasada'?'La información reciente es limitada.':'No hay información actual suficiente para orientar decisiones.')}
      Los datos del fabricante pueden ser estimaciones. El Coach comprueba fuente, calidad y contexto; la prescripción no cambia automáticamente.
    </p>
    <details class="m26-device-link-picker" data-m26-device-link-picker${wearable?.productionNativeReady===true&&automatic.length===0?' open':''}>
      <summary class="m26-device-link-cta">${stats?'Conexión y otras fuentes':'Conectar mi actividad'} <span aria-hidden="true">↗</span></summary>
      <div class="m26-device-hub-body">
        <h3>¿Dónde registras tu actividad?</h3>
        ${wearable?.productionNativeReady===true?'<p class="m26-device-native-explanation">IBERFIT ha detectado una aplicación Android compatible. Puedes elegir las categorías que compartirás; después se sincronizarán al abrir IBERFIT. La autorización de Android se solicita por separado y puedes revocarla.</p>':''}
        <p>${directAvailable?'La compatibilidad del teléfono no significa que IBERFIT ya esté autorizado. Elige las categorías en la integración oficial, si está habilitada, y concede los permisos del sistema.':'La sincronización directa aún no está disponible en esta versión web. Estas opciones muestran el estado real; no solicitaremos claves, datos ni permisos hasta que exista una integración certificada.'}</p>
        <div class="m26-device-choice-list">${primary.map(deviceSourceChoice).join('')}</div>
        <details class="m26-device-more-sources"><summary>Otras fuentes</summary><div class="m26-device-choice-list">${others.map(deviceSourceChoice).join('')}</div></details>
      </div>
    </details>
    <details class="m26-device-import-advanced">
      <summary>Importar un archivo (opción avanzada)</summary>
      <div class="m26-device-hub-body"><p>Un archivo permite incorporar registros manualmente, pero no conecta el reloj ni activa una sincronización automática.</p>${importer}</div>
    </details>
    <details class="m26-device-data-management">
      <summary>Historial de datos y permisos</summary>
      <div class="m26-device-hub-body">${deviceSummary}${dailyRecords}${connectionActions}${coveragePanel}</div>
    </details>
  </section>`;
}
