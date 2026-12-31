import {buildSessionTimeBudget} from './session-time-budget.js';
import {compileIntervalSchedule,intervalBlockShape} from './interval-prescription.js';
import {applyIberfitSurfaceTranslations} from '../ui/i18n-surface.js';
import {exerciseDisplayName} from '../exercises/names.js';
const e=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
const groupNames=Object.freeze({biserie:'Biserie',triserie:'Triserie',circuito:'Circuito',amrap:'AMRAP',tabata:'Tabata'});
const labels=Object.freeze({
  duration:'Duración objetivo explícita',
  'interval-work-only':'Trabajo por intervalos; recuperación sin confirmar',
  'interval-work-and-between':'Trabajo y recuperación entre intervalos',
  'between-sets-only':'Solo descansos entre series',
  'multi-set-ambiguous':'Duración por serie no confirmada',
  'no-explicit-time':'Sin duración explícita',
  'group-time-not-defined':'Tiempo del grupo sin definir',
});
function durationText(seconds){
  if(typeof seconds!=='number'||!Number.isFinite(seconds)||seconds<0)return '—';
  // Display fractional seconds when the source explicitly provides them.
  const n=Math.round(seconds*10)/10;
  const rem=n%60;
  return String(Math.floor(n/60))+':'+(rem<10?'0':'')+String(Math.round(rem*10)/10);
}
function blockTitle(block,catalog){
  if(block.type==='exercise')return exerciseDisplayName(catalog.get(block.exerciseId)||{id:block.exerciseId})||block.exerciseId;
  return groupNames[block.type]||'Grupo';
}
export function renderSessionTimeBudget(draft,catalog){
  const budget=buildSessionTimeBudget(draft,catalog);
  if(!budget)return '';
  const usage=Math.min(budget.allocatedSeconds,budget.knownSeconds);
  const rows=budget.rows.map(row=>`<li data-time-budget-kind="${e(row.kind)}"><span><strong>${row.index+1}. ${e(blockTitle(draft.blocks[row.index],catalog))}</strong><small>${e(labels[row.reason]||labels['no-explicit-time'])}</small></span><strong class="m26-time-budget-value">${row.seconds===null?'—':e(durationText(row.seconds))}</strong></li>`).join('');
  const conflicts=budget.issues.map(issue=>`<li><strong>${issue.index+1}. ${e(blockTitle(draft.blocks[issue.index],catalog))}</strong> <span>El trabajo y los descansos internos explícitos superan la duración declarada.</span> <strong>${e(durationText(issue.intervalSeconds))} / ${e(durationText(issue.durationSeconds))}</strong></li>`).join('');
  const difference=budget.knownBlocks?(budget.overBudget?'Tiempo explícito por encima del plan':'Margen antes de tiempos no contabilizados'):'Sin componentes de tiempo contabilizables';
  return `<section class="m26-time-budget" data-session-time-budget aria-label="Distribución temporal del plan">
    <h4>Distribución temporal del plan</h4>
    <div class="m26-time-budget-top"><div><span>Tiempo explícito contabilizado</span><strong>${budget.knownBlocks?e(durationText(budget.knownSeconds)):'—'} <small>/ ${e(durationText(budget.allocatedSeconds))}</small></strong></div><div><span>Bloques sin duración global explícita</span><strong>${e(budget.unaccountedBlocks)} <small>/ ${e(budget.totalBlocks)}</small></strong></div></div>
    ${budget.knownBlocks?`<meter min="0" max="${e(budget.allocatedSeconds)}" value="${e(usage)}" aria-label="Tiempo explícito contabilizado"></meter>`:''}
    <p class="m26-time-budget-difference" data-time-budget-over="${budget.overBudget}">${e(difference)}${budget.knownBlocks?` <strong>${e(durationText(budget.differenceSeconds))}</strong>`:''}</p>
    ${conflicts?`<ul class="m26-time-budget-conflicts">${conflicts}</ul>`:''}
    <details><summary>Consultar tiempo por bloque</summary><ol class="m26-time-budget-rows">${rows}</ol></details>
    <p class="m26-field-help">Suma únicamente duraciones explícitas y descansos internos identificables. No estima repeticiones, transiciones, tiempos de grupos, calentamientos o recuperaciones no confirmadas. No es una estimación del tiempo real de sesión.</p>
  </section>`;
}
const errorText=Object.freeze({
  'invalid-block':'El bloque no tiene una estructura temporal verificable.',
  'too-many-windows':'El ensayo admite hasta 60 ventanas. Revisa el número de series o rondas.',
  'tabata-eight-windows':'Tabata requiere exactamente ocho ventanas. El ensayo no cambia las rondas del plan.',
  'invalid-timing':'Revisa los segundos de trabajo y descanso; el total no puede superar 120 minutos.',
});
function compactSource(draft,catalog){
  if(!Array.isArray(draft?.blocks)||draft.blocks.length>100)return [];
  return draft.blocks.flatMap((block,index)=>{
    const shape=intervalBlockShape(block);
    if(!shape)return [];
    const names=shape.exerciseIds.map(id=>String(exerciseDisplayName(catalog.get(id)||{id})||id).slice(0,160));
    return [{shape,label:String(index+1)+'. '+String(blockTitle(block,catalog)).slice(0,160),names}];
  });
}
function rowMarkup(window,names){
  const phase=window.workEndSeconds===null?'':`<small><span>Fin del trabajo</span> ${e(durationText(window.workEndSeconds))}</small>`;
  return `<li data-interval-plan-window="${window.ordinal}"><span class="m26-interval-plan-ordinal">${window.ordinal}</span><span><strong>${e(names[window.exerciseIndex]||window.exerciseId)}</strong><small><span>Serie</span> ${window.setNumber}</small></span><span class="m26-interval-plan-time"><strong>${e(durationText(window.startSeconds))}–${e(durationText(window.endSeconds))}</strong>${phase}</span></li>`;
}
export function renderIntervalScheduleResult(source,settings){
  if(!source||!Array.isArray(source.names))return '<p role="status" aria-live="polite">El bloque no tiene una estructura temporal verificable.</p>';
  const result=compileIntervalSchedule(source.shape,settings);
  if(!result.ok)return `<p role="status" aria-live="polite" data-interval-plan-invalid="${e(result.code)}">${e(errorText[result.code]||errorText['invalid-block'])}</p>`;
  const plan=result.value,all=plan.windows,initial=all.slice(0,6),rest=all.slice(6);
  const modeDetail=plan.mode==='emom'?'Cada minuto corresponde a un ejercicio. La recuperación ocupa el tiempo restante de la ventana; no se prescribe una duración fija de trabajo.':'Cada ventana tiene un tramo explícito de trabajo y otro de recuperación, incluida la recuperación final del ensayo.';
  return `<div class="m26-interval-plan-result" data-interval-plan-mode="${e(plan.mode)}">
    <dl><div><dt>Duración del ensayo</dt><dd>${e(durationText(plan.timing.totalSeconds))}</dd></div><div><dt>Ventanas</dt><dd>${all.length}</dd></div><div><dt>Ciclos sobre el bloque</dt><dd>${plan.source.cycles}</dd></div></dl>
    <p>${e(modeDetail)}</p>
    <ol class="m26-interval-plan-windows">${initial.map(w=>rowMarkup(w,source.names)).join('')}</ol>
    ${rest.length?`<details><summary>Ver ventanas restantes <strong>(${rest.length})</strong></summary><ol class="m26-interval-plan-windows" start="7">${rest.map(w=>rowMarkup(w,source.names)).join('')}</ol></details>`:''}
  </div>`;
}
export function renderIntervalPrescriptionPreview(draft,catalog,role){
  if(role!=='coach'||draft?.status!=='draft'||draft.previewAccepted!==true||typeof catalog?.get!=='function')return '';
  const sources=compactSource(draft,catalog);
  if(!sources.length)return '';
  const first=Math.max(0,sources.findIndex(source=>source.shape.windowCount<=60));
  const serialized=JSON.stringify(sources);
  if(serialized.length>240000)return '';
  return `<details class="m26-interval-plan-preview" data-interval-plan-preview>
    <summary>Ensayar intervalos del plan</summary>
    <p>Prueba una distribución temporal de las series y rondas existentes. Este ensayo no cambia ni publica la prescripción, no guarda resultados y no se envía al reloj.</p>
    <m26-interval-plan-preview data-interval-plan-sources="${e(serialized)}">
      <fieldset data-interval-plan-inputs disabled>
        <legend>Configurar ensayo</legend>
        <label>Bloque del plan<select data-interval-plan-field="block">${sources.map((item,index)=>`<option value="${index}"${index===first?' selected':''}>${e(item.label)}</option>`).join('')}</select></label>
        <label>Modalidad<select data-interval-plan-field="mode"><option value="emom">EMOM · 60 s por ventana</option><option value="tabata">Tabata · 20 / 10 s</option><option value="custom">Trabajo y descanso</option></select></label>
        <div data-interval-plan-custom hidden><label>Trabajo (s)<input data-interval-plan-field="work" type="number" min="5" max="600" step="1" value="30" inputmode="numeric"></label><label>Descanso (s)<input data-interval-plan-field="rest" type="number" min="0" max="600" step="1" value="30" inputmode="numeric"></label></div>
      </fieldset>
      <div data-interval-plan-result>${renderIntervalScheduleResult(sources[first],{mode:'emom'})}</div>
    </m26-interval-plan-preview>
  </details>`;
}
// Browser-side native controls only. The projection contains names/coordinates,
// no user data, targets or server authority. The preview never modifies draft.
export function registerIntervalPrescriptionPreview(){
  if(!globalThis.customElements||!globalThis.HTMLElement||globalThis.customElements.get('m26-interval-plan-preview'))return;
  globalThis.customElements.define('m26-interval-plan-preview',class extends HTMLElement{
    connectedCallback(){
      if(this._timingPlanChange)return;
      let sources;
      try{const raw=this.getAttribute('data-interval-plan-sources')||'';if(raw.length>240000)return;sources=JSON.parse(raw);}catch{return;}
      if(!Array.isArray(sources)||!sources.length||sources.length>100||sources.some(x=>!x?.shape||!Array.isArray(x.names)||x.names.length>12||x.names.some(n=>typeof n!=='string'||n.length>160)))return;
      const q=k=>this.querySelector('[data-interval-plan-field="'+k+'"]');
      const fields=this.querySelector('[data-interval-plan-inputs]'),custom=this.querySelector('[data-interval-plan-custom]'),result=this.querySelector('[data-interval-plan-result]');
      if(!q('block')||!q('mode')||!q('work')||!q('rest')||!fields||!custom||!result)return;
      const refresh=()=>{
        const block=q('block').value,mode=q('mode').value;
        const index=/^\d{1,3}$/u.test(block)?Number(block):-1;
        custom.hidden=mode!=='custom';
        // Safe markup generator escapes all labels and accepts only validated
        // coordinates and bounded values. Focus remains on the native input.
        result.innerHTML=renderIntervalScheduleResult(sources[index],{mode,workSeconds:q('work').value,restSeconds:q('rest').value});
        applyIberfitSurfaceTranslations(result);
      };
      this._timingPlanChange=event=>{
        if(event.target.matches?.('[data-interval-plan-field]'))refresh();
      };
      this.addEventListener('input',this._timingPlanChange);
      this.addEventListener('change',this._timingPlanChange);
      fields.disabled=false;
      refresh();
    }
    disconnectedCallback(){
      if(!this._timingPlanChange)return;
      this.removeEventListener('input',this._timingPlanChange);
      this.removeEventListener('change',this._timingPlanChange);
      this._timingPlanChange=null;
    }
  });
}
registerIntervalPrescriptionPreview();
