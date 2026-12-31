import {parseCivilDate} from '../domain/civil-date.js';
import {iberfitSurfaceTranslate as translate} from '../ui/i18n-surface.js';
const e=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
const WINDOW=8;
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const number=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null;
const date=value=>typeof value==='string'&&parseCivilDate(value)?.iso===value;
const tr=value=>e(translate(value));
const fmt=value=>value===null?'—':new Intl.NumberFormat('es-CL',{maximumFractionDigits:1}).format(value);

// A minimal display projection of the already authorized cycle.
// Professional metrics must never be included in Client/compact markup.
export function periodizationExplorerProjection(snapshot,{professional=false}={}){
  const source=snapshot?.weeks;
  if(!Array.isArray(source)||!source.length||source.length>104)return null;
  const weeks=[];
  for(const [index,w] of source.entries()){
    if(w?.index!==index+1||!date(w.start)||!date(w.end)||w.start>w.end||
       !['elapsed','current','future'].includes(w.phase)||!integer(w.completed)||!integer(w.scheduled))return null;
    const base={index:w.index,start:w.start,end:w.end,phase:w.phase,completed:w.phase==='future'?null:w.completed,scheduled:w.scheduled};
    if(professional){
      base.rpe=w.phase==='future'?null:number(w.rpe);
      base.rpeSamples=w.phase==='future'||!integer(w.rpeSamples)?null:w.rpeSamples;
      base.strengthVolume=w.phase==='future'?null:number(w.strengthVolume);
      base.strengthSets=w.phase==='future'||!integer(w.strengthSets)?null:w.strengthSets;
      base.observedSets=w.phase==='future'||!integer(w.observedSets)?null:w.observedSets;
      base.partial=w.phase!=='future'&&w.strengthCoverage==='partial';
    }
    weeks.push(Object.freeze(base));
  }
  const current=weeks.find(w=>w.phase==='current')?.index??null;
  const focus=current??(snapshot.asOfLocalDate<snapshot.start?1:weeks.length);
  return Object.freeze({weeks:Object.freeze(weeks),current,focus,professional:Boolean(professional),max:Math.max(1,...weeks.map(w=>w.completed??0))});
}
export function periodizationWindow(projection,requestedStart=null,requestedWeek=null){
  if(!projection?.weeks?.length)return null;
  const n=projection.weeks.length;
  const defaultStart=projection.focus-4;
  const first=Math.max(0,Math.min(Math.max(0,n-WINDOW),Number.isSafeInteger(requestedStart)?requestedStart:defaultStart));
  const weeks=projection.weeks.slice(first,first+WINDOW);
  const selected=Number.isSafeInteger(requestedWeek)&&weeks.some(w=>w.index===requestedWeek)?requestedWeek:
    weeks.some(w=>w.index===projection.focus)?projection.focus:weeks[0].index;
  return {first,weeks,selected,previous:first>0,next:first+weeks.length<n,max:projection.max};
}
function barRows(window,interactive=false){
  return window.weeks.map(w=>{
    const values=(w.phase==='future'?'<span class="m28-week-value" data-m28-week-future title="'+tr('Sin comenzar')+'"><span aria-hidden="true">—</span><span class="m28-week-label">'+tr('Sin comenzar')+'</span></span>':'<span class="m28-week-value" data-m28-week-value>'+fmt(w.completed)+'</span>')
      +'<span class="m28-week-bar m28-week-bar-level-'+Math.max(w.completed>0?1:0,Math.min(10,Math.round(10*(w.completed??0)/window.max)))+'" aria-hidden="true"></span>'
      +'<small><span class="m28-week-label">'+tr('Semana')+' </span>'+w.index+'</small>';
    const label=translate('Semana')+' '+w.index+' · '+(w.completed===null?translate('Sin comenzar'):fmt(w.completed)+' '+translate('Sesiones confirmadas'));
    return '<li class="m28-week'+(w.phase==='future'?' is-future':w.phase==='current'?' is-current':'')+(interactive?' is-selectable':'')+'" data-m28-chart-week="'+w.index+'"'+(w.phase==='current'?' aria-current="true"':'')+'>'+
      (interactive?'<button type="button" class="m28-week-select" data-m28-week-select="'+w.index+'" aria-pressed="'+(w.index===window.selected)+'" aria-label="'+e(label)+'">'+values+'</button>':values)+'</li>';
  }).join('');
}
function readout(projection,selected){
  const w=projection.weeks[selected-1];
  if(!w)return '';
  const phase=w.phase==='future'?'Sin comenzar':w.phase==='current'?'Semana actual':'Semana anterior';
  const facts='<dl><div><dt>'+tr('Sesiones confirmadas')+'</dt><dd>'+fmt(w.completed)+'</dd></div><div><dt>'+tr('Citas confirmadas visibles')+'</dt><dd>'+fmt(w.scheduled)+'</dd></div>'+
    (projection.professional?'<div><dt>RPE</dt><dd>'+fmt(w.rpe)+(w.rpeSamples===null||!w.completed?'':'<small>'+fmt(w.rpeSamples)+' / '+fmt(w.completed)+' '+tr('sesiones con RPE')+'</small>')+'</dd></div><div><dt>'+tr('Volumen registrado')+'</dt><dd>'+fmt(w.strengthVolume)+(w.strengthVolume===null?'':' kg·rep'+(w.partial?' · '+tr('Parcial'):''))+(!w.observedSets?'':'<small>'+fmt(w.strengthSets)+' / '+fmt(w.observedSets)+' '+tr('registros con kg y repeticiones')+'</small>')+'</dd></div>':'')+'</dl>';
  return '<header><span>'+tr('Semana')+' '+w.index+'</span><strong>'+e(w.start)+' — '+e(w.end)+'</strong><small>'+tr(phase)+'</small></header>'+facts;
}
export function renderPeriodizationExplorer(snapshot,options){
  const projection=periodizationExplorerProjection(snapshot,options);
  if(!projection)return '';
  const window=periodizationWindow(projection);
  return '<m28-periodization-explorer class="m28-week-figure" data-m28-explorer="'+e(JSON.stringify(projection))+'">'+
    '<div class="m28-week-chart-heading"><h3>Sesiones confirmadas por semana</h3><p data-m28-chart-range><span>Semanas mostradas</span> <span data-m28-range-value>'+window.weeks[0].index+'–'+window.weeks.at(-1).index+' / '+projection.weeks.length+'</span></p></div>'+
    '<nav class="m28-week-nav" data-m28-week-nav aria-label="'+tr('Explorar semanas del ciclo')+'" hidden><button type="button" data-m28-week-move="previous">'+tr('Semanas anteriores')+'</button><button type="button" data-m28-week-move="focus">'+tr('Volver a semana de referencia')+'</button><button type="button" data-m28-week-move="next">'+tr('Semanas siguientes')+'</button></nav>'+
    '<ol class="m28-week-chart" aria-label="Sesiones confirmadas por semana">'+barRows(window)+'</ol>'+
    '<section class="m28-week-reading" data-m28-week-reading aria-live="polite" hidden>'+readout(projection,window.selected)+'</section>'+
    '<p class="m26-data-footnote">Las barras muestran sesiones confirmadas; las semanas futuras no tienen resultados. Las citas son un conteo independiente.</p></m28-periodization-explorer>';
}
function isExplorerProjection(p){
  if(!p||!Array.isArray(p.weeks)||!p.weeks.length||p.weeks.length>104||typeof p.professional!=='boolean'||
     !integer(p.focus)||p.focus<1||p.focus>p.weeks.length||!integer(p.max)||p.max<1)return false;
  return p.weeks.every((w,i)=>w?.index===i+1&&date(w.start)&&date(w.end)&&w.start<=w.end&&
    ['elapsed','current','future'].includes(w.phase)&&integer(w.scheduled)&&
    (w.phase==='future'?w.completed===null:integer(w.completed))&&
    (!p.professional||(['rpe','strengthVolume'].every(key=>w[key]===null||number(w[key])!==null)&&
      ['rpeSamples','strengthSets','observedSets'].every(key=>w[key]===null||integer(w[key]))&&typeof w.partial==='boolean')));
}
function register(){
  if(typeof globalThis.HTMLElement!=='function'||!globalThis.customElements||globalThis.customElements.get('m28-periodization-explorer'))return;
  globalThis.customElements.define('m28-periodization-explorer',class extends HTMLElement{
    connectedCallback(){
      if(this._handler)return;
      let projection;
      try{projection=JSON.parse(this.getAttribute('data-m28-explorer')||'null');}catch{return;}
      if(!isExplorerProjection(projection))return;
      const chart=this.querySelector('.m28-week-chart'),nav=this.querySelector('[data-m28-week-nav]'),reading=this.querySelector('[data-m28-week-reading]');
      if(!chart||!nav||!reading)return;
      let window=periodizationWindow(projection);
      const refresh=(rebuild=true)=>{
        if(rebuild)chart.innerHTML=barRows(window,true);
        else for(const button of chart.querySelectorAll('[data-m28-week-select]'))button.setAttribute('aria-pressed',String(Number(button.dataset.m28WeekSelect)===window.selected));
        reading.innerHTML=readout(projection,window.selected);
        this.querySelector('[data-m28-range-value]').textContent=window.weeks[0].index+'–'+window.weeks.at(-1).index+' / '+projection.weeks.length;
        nav.querySelector('[data-m28-week-move="previous"]').disabled=!window.previous;
        nav.querySelector('[data-m28-week-move="next"]').disabled=!window.next;
      };
      this._handler=event=>{
        const choose=event.target.closest?.('[data-m28-week-select]');
        if(choose&&chart.contains(choose)){
          const selected=Number(choose.dataset.m28WeekSelect);
          if(window.weeks.some(w=>w.index===selected)){window={...window,selected};refresh(false);}
          return;
        }
        const move=event.target.closest?.('[data-m28-week-move]');
        if(!move||!nav.contains(move)||move.disabled)return;
        const direction=move.dataset.m28WeekMove;
        const next=direction==='focus'?periodizationWindow(projection):periodizationWindow(projection,window.first+(direction==='previous'?-WINDOW:WINDOW));
        if(!next)return;
        window=next;refresh();
        if(move.disabled)chart.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
      };
      this.addEventListener('click',this._handler);
      chart.classList.add('is-interactive');nav.hidden=projection.weeks.length<=WINDOW;reading.hidden=false;refresh();
    }
    disconnectedCallback(){if(this._handler){this.removeEventListener('click',this._handler);this._handler=null;}}
  });
}
register();
