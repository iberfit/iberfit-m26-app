import {escapeHtml} from '../platform/html-escape.js';
import {iberfitSurfaceTranslate as tx} from '../ui/i18n-surface.js';

// Presentation of the already deduplicated, owner-scoped activity windows.
// Counts are records in the archive, not a measurement of physical inactivity.
export function activityTimelineSelection(window,selectedStart=null){
  const buckets=Array.isArray(window?.buckets)?window.buckets:[];
  if(!buckets.length)return null;
  const index=buckets.findIndex(bucket=>bucket.startDay===selectedStart);
  let selected=index;
  if(selected<0){
    for(let index=buckets.length-1;index>=0;index--)if(buckets[index].sessions>0){selected=index;break;}
    if(selected<0)selected=buckets.length-1;
  }
  return {selected,bucket:buckets[selected],buckets,max:Math.max(1,...buckets.map(bucket=>bucket.sessions))};
}
export function renderActivityTimeline(window,selectedStart,{formatDate,formatDuration}={}){
  const timeline=activityTimelineSelection(window,selectedStart);
  if(!timeline)return '';
  const {selected,bucket,buckets,max}=timeline;
  const day=typeof formatDate==='function'?formatDate:value=>value;
  const time=typeof formatDuration==='function'?formatDuration:seconds=>seconds+' s';
  const range=item=>day(item.startDay)+(item.endDay!==item.startDay?' – '+day(item.endDay):'');
  const count=item=>item.sessions+' '+tx(item.sessions===1?'Actividad registrada':'Actividades registradas').toLocaleLowerCase();
  const controls=buckets.map((item,index)=>
    `<button type="button" data-free-action="history-bucket" data-free-bucket="${escapeHtml(item.startDay)}" aria-pressed="${index===selected}" aria-label="${escapeHtml(range(item)+' · '+count(item))}"><span>${escapeHtml(day(item.startDay))}</span><meter aria-hidden="true" min="0" max="${max}" value="${item.sessions}"></meter><strong>${item.sessions}</strong></button>`
  ).join('');
  const measured=bucket.activeSeconds===null?tx('Sin medición'):time(bucket.activeSeconds);
  return `<section class="m26-free-timeline" aria-label="Cronología de actividades registradas"><h5>Registros por intervalo</h5><div class="m26-free-timeline-intervals" role="group" aria-label="Seleccionar intervalo">${controls}</div><div class="m26-free-timeline-reading"><strong>${escapeHtml(range(bucket))}</strong><dl><div><dt>Actividades registradas</dt><dd>${bucket.sessions}</dd></div><div><dt>Tiempo activo medido</dt><dd>${escapeHtml(measured)}</dd></div></dl>${bucket.knownActive<bucket.sessions?'<small>'+escapeHtml(tx('Tiempo disponible en'))+' '+bucket.knownActive+' / '+bucket.sessions+' '+escapeHtml(tx('registros.'))+'</small>':''}${bucket.sessions===0?'<small>No hay registros propios en este intervalo. No significa que no entrenaste.</small>':''}</div></section>`;
}
