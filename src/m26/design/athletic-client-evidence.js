// U52 — only confirmed owner-scoped training and check-in data. No IRI synthesis.
import {confirmedScheduledCompletion} from '../engagement/progress-continuity.js';
import {parseCivilDate,reportCivilDate} from '../domain/civil-date.js';
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
const score=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=10;
const whole=v=>Number.isSafeInteger(v)&&v>=0?v:null;
function dial(name,value){
 if(!score(value))return '';
 const circumference=Number((2*Math.PI*31).toFixed(2));
 const actual=Number((circumference*value/10).toFixed(2));
 return `<li class="m26-athletic-dial"><svg viewBox="0 0 80 80" role="img" aria-label="${esc(name)}: ${esc(value)} de 10" focusable="false"><circle class="m26-athletic-track" cx="40" cy="40" r="31"/>${value===0?'':`<circle class="m26-athletic-value" cx="40" cy="40" r="31" stroke-dasharray="${actual} ${circumference}" transform="rotate(-90 40 40)"/>`}<text x="40" y="46" text-anchor="middle">${esc(value)}</text></svg><strong>${esc(name)}</strong></li>`;
}
function dateLabel(value){
 if(!value)return '';
 const day=reportCivilDate(value);
 if(!day)return '';
 return new Intl.DateTimeFormat('es-CL',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));
}
// Canonical comparison metadata is independent from the bounded chart window.
// Preserve the legacy finite-delta path, but require explicit evidence when a
// zero reference makes the percentage mathematically undefined.
function comparableVolumeEvidence(summary,series){
 const ev=summary?.volumeEvidence;
 const count=whole(ev?.comparableSessions),older=whole(ev?.olderSessions),recent=whole(ev?.recentSessions);
 const validMean=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
 if(count===null||count<2||ev.recordedSessions!==count||ev.completeSessions!==count||
    older!==Math.ceil(count/2)||recent!==count-older||series.length!==Math.min(count,16)||
    !validMean(ev.olderMean)||!validMean(ev.recentMean))return null;
 if(summary.confirmedWorkoutExecutions!==undefined&&summary.confirmedWorkoutExecutions!==count)return null;
 // The canonical engine rounds individual observations and means separately.
 // Check the full displayed sample where possible without inventing precision.
 if(count===series.length){
   const mean=items=>items.reduce((sum,p)=>sum+p.volume/items.length,0);
   if(Math.abs(mean(series.slice(0,older))-ev.olderMean)>.100001||
      Math.abs(mean(series.slice(older))-ev.recentMean)>.100001)return null;
 }
 return {count,older,recent,olderMean:ev.olderMean,recentMean:ev.recentMean};
}
function volumeComparisonMarkup(evidence,delta){
 if(!evidence)return '';
 const group=(label,mean,count)=>`<div><dt>${esc(label)}</dt><dd><strong>${esc(mean)}</strong> kg·rep <small>· ${count} <span>${count===1?'sesión':'sesiones'}</span></small></dd></div>`;
 return `<div class="m26-athletic-volume-comparison" data-volume-comparison><dl aria-label="Medias de volumen por grupo de sesiones">${group('Media del grupo anterior',evidence.olderMean,evidence.older)}${group('Media del grupo reciente',evidence.recentMean,evidence.recent)}</dl><small>${delta===null?'Sin porcentaje: la media del grupo anterior es cero.':'La variación compara las medias de dos grupos cronológicos de sesiones.'}</small></div>`;
}
// Every SVG point is a confirmed, strictly comparable completed execution.
// The x axis is actual time, the y axis starts at zero. No smoothed curves,
// invented data, fake targets, animated offsets or unverified interpolation.
function comparableVolumeChart(summary){
 const input=summary?.comparableVolumeSeries;
 if(!Array.isArray(input)||input.length<2||input.length>16)return '';
 const delta=typeof summary?.volumeDelta==='number'&&Number.isFinite(summary.volumeDelta)?summary.volumeDelta:null;
 const series=input.map((p)=>{
   const raw=p?.date;
   const day=typeof raw==='string'?reportCivilDate(raw):null;
   const civil=day&&parseCivilDate(raw);
   const d=day?new Date(civil?day+'T00:00:00Z':raw):new Date(NaN);
   const time=d.getTime();
   const volume=p?.volume;
   return {time,volume,date:Number.isFinite(time)?dateLabel(raw):'',civil:!!civil,datetime:civil?day:Number.isFinite(time)?d.toISOString():''};
 });
 if(series.some(p=>!Number.isFinite(p.time)||typeof p.volume!=='number'||
    !Number.isFinite(p.volume)||p.volume<0)||series.some((p,i)=>i&&p.time<=series[i-1].time))return '';
 const evidence=comparableVolumeEvidence(summary,series);
 if(summary.volumeEvidence!=null&&!evidence)return '';
 if(delta===null&&!(summary.volumeDelta===null&&evidence?.olderMean===0))return '';
 const max=Math.max(...series.map(p=>p.volume));
 const zero=max===0;
 if(zero&&(!evidence||delta!==null))return '';
 const origin=series[0].time,last=series[series.length-1].time;
 if(last<=origin)return '';
 const x0=38,x1=346,y0=zero?55:141,y1=22;
 const points=series.map(p=>({
   ...p,
   x:Number((x0+(p.time-origin)/(last-origin)*(x1-x0)).toFixed(2)),
   y:Number((y0-(zero?0:p.volume/max)*(y0-y1)).toFixed(2)),
 }));
 const line=points.map(p=>`${p.x},${p.y}`).join(' ');
 const area=`${x0},${y0} ${line} ${points[points.length-1].x},${y0}`;
 const dots=points.map((p,i)=>`${i===points.length-1?`<circle class="m26-athletic-chart-last-halo" cx="${p.x}" cy="${p.y}" r="8"/>`:''}<circle class="m26-athletic-chart-dot" cx="${p.x}" cy="${p.y}" r="${i===points.length-1?4.5:3}"><title>${esc(p.date)}: ${esc(p.volume)} kg × repeticiones</title></circle>`).join('');
 const countLabel=evidence&&evidence.count>series.length
   ?`<span>Registros mostrados</span>: ${series.length} / ${evidence.count}`
   :`${series.length} <span>ejecuciones confirmadas</span>`;
 const timeFormat=new Intl.DateTimeFormat('es-CL',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'America/Santiago'});
 const readings=points.map(p=>`<tr><td><time datetime="${esc(p.datetime)}">${esc(p.date)}${p.civil?'':' · '+esc(timeFormat.format(p.time))}</time></td><td>${esc(p.volume)}</td></tr>`).join('');
 return `<figure class="m26-athletic-chart" data-verified-volume-chart>
   <figcaption><div><span class="m26-athletic-chart-kicker">FUERZA · REGISTROS COMPARABLES</span><strong>Volumen por sesión</strong></div><span class="m26-athletic-chart-last">Último <strong>${esc(Number(points[points.length-1].volume.toFixed(1)))}</strong> kg·rep</span><small>${countLabel}</small></figcaption>
   <svg viewBox="0 0 370 ${zero?90:180}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Volumen confirmado, de ${esc(points[0].volume)} a ${esc(points[points.length-1].volume)} kg por repeticiones, con ${series.length} sesiones comparables" focusable="false">
    <line class="m26-athletic-chart-grid" x1="${x0}" y1="${y0}" x2="${x1}" y2="${y0}"/>
    ${zero?'':`<line class="m26-athletic-chart-grid" x1="${x0}" y1="${y1}" x2="${x1}" y2="${y1}"/>
    <line class="m26-athletic-chart-grid" x1="${x0}" y1="${Number((y0-(y0-y1)*.25).toFixed(2))}" x2="${x1}" y2="${Number((y0-(y0-y1)*.25).toFixed(2))}"/>
    <line class="m26-athletic-chart-grid m26-athletic-chart-midline" x1="${x0}" y1="${Number((y0-(y0-y1)*.5).toFixed(2))}" x2="${x1}" y2="${Number((y0-(y0-y1)*.5).toFixed(2))}"/>
    <line class="m26-athletic-chart-grid" x1="${x0}" y1="${Number((y0-(y0-y1)*.75).toFixed(2))}" x2="${x1}" y2="${Number((y0-(y0-y1)*.75).toFixed(2))}"/>
    <text class="m26-athletic-chart-tick" x="33" y="${Number((y0-(y0-y1)*.5+4).toFixed(2))}" text-anchor="end">${esc(Number((max*.5).toFixed(1)))}</text>
    <text class="m26-athletic-chart-tick" x="33" y="${y1+4}" text-anchor="end">${esc(Number(max.toFixed(1)))}</text>`}
    <text class="m26-athletic-chart-tick" x="33" y="${y0+4}" text-anchor="end">0</text>
    ${zero?'':`<polygon class="m26-athletic-chart-area" points="${area}"/>`}
    <polyline class="m26-athletic-chart-line" points="${line}"/>
    ${dots}
   </svg>
   <div class="m26-athletic-chart-period"><time datetime="${esc(points[0].datetime)}">${esc(points[0].date)}</time><time datetime="${esc(points[points.length-1].datetime)}">${esc(points[points.length-1].date)}</time></div>
   ${zero?'<p class="m26-athletic-chart-zero">Los registros mostrados son cero.</p>':''}
   <small class="m26-athletic-chart-source">Carga registrada × repeticiones · kg·rep · escala desde cero. Solo ejercicios y variantes comparables.</small>
   ${volumeComparisonMarkup(evidence,delta)}
   <details class="m26-athletic-chart-readings" data-verified-volume-readings>
     <summary>Ver registros de la gráfica <span aria-hidden="true">(${points.length})</span></summary>
     <table aria-label="Volumen por sesión"><thead><tr><th scope="col">Fecha y hora</th><th scope="col">kg·rep</th></tr></thead><tbody>${readings}</tbody></table>
   </details>
  </figure>`;
}

export function renderAthleticClientEvidence(summary){
 if(!summary||typeof summary!=='object')return '';
 const sessions=whole(summary.completedSessions),planned=whole(summary.plannedSessions),checkins=whole(summary.checkins);
 const adherence=typeof summary.adherence==='number'&&summary.adherence>=0&&summary.adherence<=1&&Number.isFinite(summary.adherence)?Math.round(summary.adherence*100):null;
 const delta=typeof summary.volumeDelta==='number'&&Number.isFinite(summary.volumeDelta)?summary.volumeDelta:null;
 const latest=summary.latestCheckin&&typeof summary.latestCheckin==='object'?summary.latestCheckin:null;
 const dials=latest?[dial('Energía',latest.energy),dial('Sueño',latest.sleep),dial('Estrés',latest.stress),dial('Motivación',latest.motivation)].filter(Boolean):[];
 const trained=sessions!==null&&sessions>0,registered=checkins!==null&&checkins>0&&dials.length>0;
 const scheduled=confirmedScheduledCompletion(summary);
 if(!trained&&!registered&&!scheduled)return '';
 const facts=[];
 if(trained)facts.push(`<div class="m26-athletic-fact"><strong>${esc(sessions)}</strong><span>Sesiones completadas</span></div>`);
 if(scheduled)facts.push(`<div class="m26-athletic-fact"><strong>${esc(scheduled.completed)} / ${esc(scheduled.planned)}</strong><span>Citas cumplidas</span><span>${esc(Math.round(scheduled.adherence*100))}% · Adherencia confirmada</span><meter min="0" max="100" value="${esc(Math.round(scheduled.adherence*100))}" aria-label="Adherencia confirmada: ${esc(Math.round(scheduled.adherence*100))} por ciento"></meter></div>`);
 if(!scheduled&&summary.scheduledCompletedSessions===undefined&&trained&&adherence!==null&&planned!==null&&planned>0)facts.push(`<div class="m26-athletic-fact"><strong>${esc(adherence)}%</strong><span>Adherencia confirmada</span><meter min="0" max="100" value="${esc(adherence)}" aria-label="Adherencia confirmada: ${esc(adherence)} por ciento"></meter></div>`);
 if(trained&&delta!==null)facts.push(`<div class="m26-athletic-fact" data-trend="${delta>0?'up':delta<0?'down':'stable'}"><strong>${delta>0?'+':''}${esc(Number(delta.toFixed(1)))}%</strong><span>Volumen comparable</span></div>`);
 if(registered)facts.push(`<div class="m26-athletic-fact"><strong>${esc(checkins)}</strong><span>Registros de bienestar</span></div>`);
 const when=dateLabel(summary.latestCheckinAt);
 return `<section class="m26-athletic-evidence" aria-label="Tu progreso confirmado" data-client-confirmed-evidence>
 <header class="m26-athletic-evidence-head"><div><p class="m26-eyebrow">Evolución real</p><h2>Tu progreso</h2><small>Registros confirmados · últimos 28 días</small></div><button type="button" data-m26-area="progreso">Ver mi progreso <span aria-hidden="true">↗</span></button></header>
 <div class="m26-athletic-facts">${facts.join('')}</div>
 ${trained?comparableVolumeChart(summary):''}
 ${registered?`<div class="m26-athletic-wellbeing"><div class="m26-athletic-wellbeing-head"><strong>Bienestar registrado</strong><small>Último registro${when?' · '+esc(when):''}</small></div><ul class="m26-athletic-dials">${dials.join('')}</ul></div>`:''}
 </section>`;
}
