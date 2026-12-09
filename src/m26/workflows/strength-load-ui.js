import {calculateSymmetricPlateLoading} from './strength-load-tools.js';
import {iberfitSurfaceTranslate} from '../ui/i18n-surface.js';
import {strengthWarmupMinutes,exerciseMeasurementProfile} from '../exercises/measurement-profiles.js';
import {PREPARATION_ROW_LIMIT,PREPARATION_LABEL,preparationLabels,validPreparationLoad,readSavedPreparationLine,readPrescribedPreparation} from './strength-preparation.js';
export {readSavedPreparationLine} from './strength-preparation.js';

// Only explicitly catalogued free, symmetrically loadable bars. A machine,
// fixed bar or landmine cannot be treated as a two-ended free bar.
const FREE_BAR_EQUIPMENT=new Set(['barra','barbell','barra hexagonal','trap bar','barra ez']);
export function supportsSymmetricPlateTool(exercise,profile){
 return profile?.kind==='strength'&&FREE_BAR_EQUIPMENT.has(String(exercise?.equipment||'').trim().toLowerCase());
}
const MASS_FIELDS=12;
const field=(key,label,mode='decimal')=>`<label><span>${label}</span><input data-plate-field="${key}" type="text" inputmode="${mode}" maxlength="7"></label>`;
function plateRows(start,end){
 return Array.from({length:end-start},(_,i)=>{
  const n=start+i+1;
  return `<div class="m26-plate-row" role="group" aria-label="${n}"><span aria-hidden="true" class="m26-plate-row-number">${n}</span>${field('mass-'+n,'Peso de un disco')}${field('pairs-'+n,'Pares disponibles','numeric')}</div>`;
 }).join('');
}
export function renderStrengthPlateTool(exercise,profile){
 if(!supportsSymmetricPlateTool(exercise,profile))return '';
 return `<details class="m26-session-options m26-plate-tool" data-strength-plate-tool>
 <summary>Calculadora de discos</summary>
 <p>Prepara la barra con el material disponible. No cambia ni registra tu carga de entrenamiento.</p>
 <div class="m26-plate-weights">
 <label><span>Unidad</span><select data-plate-field="unit"><option value="">Seleccionar</option><option value="kg">kg</option><option value="lb">lb</option></select></label>
 ${field('target','Peso total objetivo')}${field('bar','Peso real de la barra')}
 </div>
 <p>Indica el peso de cada disco y cuántos pares iguales tienes. Deja sin completar las filas que no utilices.</p>
 <div class="m26-plate-inventory">${plateRows(0,6)}</div>
 <details><summary>Más tamaños de disco</summary><div class="m26-plate-inventory">${plateRows(6,MASS_FIELDS)}</div></details>
 <small>Al cambiar la unidad se limpian los pesos y los pares para evitar conversiones involuntarias.</small>
 <button type="button" data-plate-calculate>Calcular discos</button>
 <div data-plate-result role="status" aria-live="polite" class="m26-plate-result" hidden></div>
 </details>`;
}
export function readPlateToolValues(panel){
 const value=name=>String(panel?.querySelector?.(`[data-plate-field="${name}"]`)?.value??'').trim();
 const unit=value('unit'),inventory=[];
 for(let i=1;i<=MASS_FIELDS;i++){
  const mass=value('mass-'+i),pairs=value('pairs-'+i);
  if(mass||pairs)inventory.push({unit,mass,pairs});
 }
 return {unit,targetMass:value('target'),barMass:value('bar'),inventory};
}
const messages=Object.freeze({
 'unit-required':'Selecciona kg o lb.',
 'mass-invalid':'Revisa el peso objetivo y el peso real de la barra.',
 'target-below-bar':'El peso objetivo es inferior al peso de la barra.',
 'inventory-invalid':'Revisa los pesos de los discos y el número de pares. No repitas tamaños.',
 'inventory-unit-mismatch':'Revisa la unidad de todos los discos.',
});
function showText(panel,text){
 const result=panel?.querySelector?.('[data-plate-result]');if(!result)return;
 result.hidden=false;result.textContent=text;
}
export function clearPlateToolResult(panel){
 const result=panel?.querySelector?.('[data-plate-result]');if(!result)return;
 result.hidden=true;result.textContent='';
}
export function resetPlateToolWeights(panel){
 for(const input of panel?.querySelectorAll?.('[data-plate-field]')||[]){
  if(input.getAttribute('data-plate-field')!=='unit')input.value='';
 }
 clearPlateToolResult(panel);
}
export function calculatePlateTool(panel){
 const result=calculateSymmetricPlateLoading(readPlateToolValues(panel));
 const t=iberfitSurfaceTranslate;
 if(result.status==='invalid')showText(panel,t(messages[result.reason]||'Revisa los datos introducidos.'));
 else{
  const sides=result.perSide.map(x=>`${x.count} × ${x.mass} ${x.unit}`).join(' + ')||t('Sin discos');
  const title=t(result.matchesTarget?'Combinación exacta':'No se alcanza el peso objetivo');
  const discrepancy=result.matchesTarget?'':` · ${t('Faltan')}: ${result.deficit} ${result.unit}. ${t('No es una recomendación de carga.')}`;
  showText(panel,`${title} · ${t('Peso total')}: ${result.totalMass} ${result.unit} · ${t('Por cada lado')}: ${sides}${discrepancy}`);
 }
 return result;
}

// Only volatile UI state; the caller must fence restoration to the identical
// authenticated owner, execution, block, exercise and set. No web storage.
export function capturePlateToolState(root){
 const panel=root?.querySelector?.('[data-strength-plate-tool]');
 if(!panel)return null;
 const values=Object.freeze([...panel.querySelectorAll('[data-plate-field]')].map(input=>
  Object.freeze([input.getAttribute('data-plate-field'),String(input.value||'').slice(0,7)])));
 const active=panel.ownerDocument?.activeElement;
 const focus=panel.contains?.(active)&&active?.hasAttribute?.('data-plate-field')
  ?Object.freeze({key:active.getAttribute('data-plate-field'),start:active.selectionStart,end:active.selectionEnd}):null;
 const result=panel.querySelector('[data-plate-result]');
 return Object.freeze({values,focus,open:panel.open===true,extraOpen:panel.querySelector('details')?.open===true,result:result&&!result.hidden?String(result.textContent||'').slice(0,1200):null});
}
export function restorePlateToolState(root,snapshot){
 const panel=root?.querySelector?.('[data-strength-plate-tool]');
 if(!panel||!snapshot)return false;
 const fields=new Map(snapshot.values);
 let focused=null;
 for(const input of panel.querySelectorAll('[data-plate-field]')){
  const key=input.getAttribute('data-plate-field');
  if(fields.has(key))input.value=fields.get(key);
  if(snapshot.focus?.key===key)focused=input;
 }
 if(snapshot.open===true)panel.open=true;
 const extra=panel.querySelector('details');if(extra&&snapshot.extraOpen===true)extra.open=true;
 if(snapshot.result!==null)showText(panel,snapshot.result);
 if(panel.open&&focused){
  try{focused.focus({preventScroll:true});}catch{}
  try{if(Number.isInteger(snapshot.focus.start)&&Number.isInteger(snapshot.focus.end))focused.setSelectionRange(snapshot.focus.start,snapshot.focus.end);}catch{}
 }
 return true;
}

// Same preparatory presentation in legacy and dated players. The caller
// establishes the current step and immutable exercise identity.
export function renderStrengthPreparation(step,profile,{originalExercise=true}={}){
 const planned=step?.prescription||{};
 const minutes=strengthWarmupMinutes(planned,profile);
 if(step?.setNumber!==1||minutes===null||!originalExercise||step.substitutedFromExerciseId)return '';
 const escape=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
 const breakdown=readPrescribedPreparation(planned,profile);
 const notes=breakdown?breakdown.prefix:String(planned.prescriptionNotes||'').trim().slice(0,1000);
 return `<section class="m26-session-strength-preparation" data-session-strength-preparation>
    <h4>Preparación antes de la primera serie</h4>
    <p><strong>${escape(minutes)} min</strong> · <span>Calentamiento planificado</span></p>
    ${renderStrengthPreparationRows(breakdown)}
    ${notes?`<p><strong>Indicaciones del entrenador</strong></p><p>${escape(notes)}</p>`:''}
    <small>La preparación no se registra como serie efectiva. Sigue las indicaciones de tu entrenador.</small>
  </section>`;
}

// Shared visual projection, not a work-set recorder. Use a semantic list;
// numeric repetitions and the coach's exact load text are never interpreted.
export function renderStrengthPreparationRows(preparation){
 if(!preparation?.rows?.length)return '';
 return `<div class="m26-preparation-prescribed" data-preparation-prescribed><p><strong>Series de aproximación</strong></p><ol class="m26-preparation-prescribed-list">${preparation.rows.map(row=>`<li><span>${preparationEscape(row.reps)} × ${preparationEscape(row.load)}</span></li>`).join('')}</ol><small>Preparación prevista, no trabajo efectivo.</small></div>`;
}

// Authoring aid only: publish readable professional instructions through the
// existing scalar notes contract. No new execution or measurement semantics.
const preparationEscape=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
const preparationMessages=Object.freeze({
  scope:'Revisa el ejercicio y su borrador actual.',
  duration:'Indica primero la duración de la preparación.',
  rows:'Completa las repeticiones y la carga de cada serie utilizada.',
  duplicate:'Ya existen indicaciones de aproximación. Edítalas antes de añadir otras.',
  capacity:'Las indicaciones superarían el límite de 1000 caracteres. Revísalas primero.',
  success:'Preparación añadida a las indicaciones del borrador.',
  updated:'Series de aproximación actualizadas en el borrador.',
});
export function prepareStrengthNote({draft,catalog,blockId,exerciseId,rows,existingNotes,replaceLine=null}={}){
  const invalid=reason=>Object.freeze({ok:false,reason});
  if(!draft?.id||!draft.clientId||draft.status!=='draft'||draft.previewAccepted===true||!Array.isArray(draft.blocks))return invalid('scope');
  const matches=draft.blocks.filter(b=>b.id===blockId);
  if(matches.length!==1)return invalid('scope');
  const block=matches[0];
  const p=block.type==='exercise'?(block.exerciseId===exerciseId?block:null):
    (block.exerciseIds?.filter(id=>id===exerciseId).length===1?block.prescriptions?.[exerciseId]:null);
  const exercise=catalog?.get?.(exerciseId);
  if(!p||!exercise||exerciseMeasurementProfile({...exercise,measurementProfile:p.measurementProfile||exercise.measurementProfile||exercise.measurement_profile}).kind!=='strength')return invalid('scope');
  const notes=String(p.prescriptionNotes??'').trim();
  if(typeof existingNotes!=='string'||existingNotes.trim()!==notes)return invalid('scope');
  if(strengthWarmupMinutes(p,{kind:'strength'})===null)return invalid('duration');
  if(!Array.isArray(rows)||rows.length>PREPARATION_ROW_LIMIT)return invalid('rows');
  const work=[];
  for(const row of rows){
    if(!row||typeof row.reps!=='string'||typeof row.load!=='string')return invalid('rows');
    const reps=row.reps.trim(),load=row.load.trim();
    if(!reps&&!load)continue;
    if(!/^\d{1,3}$/u.test(reps)||Number(reps)<1||Number(reps)>100||!validPreparationLoad(load))return invalid('rows');
    work.push(`${Number(reps)} × ${load}`);
  }
  if(!work.length)return invalid('rows');
  const labels=preparationLabels();
  const previous=replaceLine===null?null:readSavedPreparationLine(notes);
  if(replaceLine!==null&&(!previous||previous.line!==replaceLine))return invalid('scope');
  if(replaceLine===null&&notes.split('\n').some(line=>labels.some(label=>line.trim().startsWith(label+':'))))return invalid('duplicate');
  const line=`${previous?.label||iberfitSurfaceTranslate(PREPARATION_LABEL)}: ${work.join('; ')}.`;
  const prefix=previous?previous.prefix:notes;
  const value=prefix?`${prefix}\n${line}`:line;
  if(value.length>1000)return invalid('capacity');
  return Object.freeze({ok:true,value});
}
export function renderStrengthPreparationAuthoring({blockId,exerciseId,exercise,prescription,role}={}){
  if(role!=='coach'||!blockId||!exerciseId||!exercise||exerciseMeasurementProfile({...exercise,measurementProfile:prescription?.measurementProfile||exercise.measurementProfile||exercise.measurement_profile}).kind!=='strength')return '';
  const saved=readSavedPreparationLine(prescription?.prescriptionNotes);
  const rows=Array.from({length:PREPARATION_ROW_LIMIT},(_,i)=>`<div class="m26-preparation-author-row" role="group" aria-label="${i+1}"><span aria-hidden="true">${i+1}</span><label><span>Repeticiones</span><input type="text" inputmode="numeric" maxlength="3" value="${preparationEscape(saved?.rows[i]?.reps||'')}" data-preparation-reps></label><label><span>Carga de aproximación</span><input type="text" maxlength="48" value="${preparationEscape(saved?.rows[i]?.load||'')}" data-preparation-load></label></div>`).join('');
  return `<details class="m26-preparation-author m26-wide" data-preparation-author data-preparation-block-id="${preparationEscape(blockId)}" data-preparation-exercise-id="${preparationEscape(exerciseId)}">
    <summary>Series de aproximación</summary>
    <p>Define hasta cuatro series de preparación. Se añadirán como indicaciones, no como series efectivas.</p>
    <p>Indica la carga y su unidad o material. Deja vacías las filas que no utilices.</p>
    <small>Usa las indicaciones para aclaraciones que requieran punto y coma.</small>
    ${rows}
    <button type="button" data-preparation-append${saved?` data-preparation-replace-line="${preparationEscape(saved.line)}"`: ''}>${saved?'Actualizar series de aproximación':'Añadir a las indicaciones'}</button>
    <div data-preparation-status role="status" aria-live="polite"></div>
    <small>Los campos auxiliares no se guardan hasta añadirlos al borrador.</small>
  </details>`;
}
export function readPreparationRows(panel){
  return [...(panel?.querySelectorAll?.('.m26-preparation-author-row')||[])].map(row=>({
    reps:String(row.querySelector('[data-preparation-reps]')?.value??''),
    load:String(row.querySelector('[data-preparation-load]')?.value??''),
  }));
}
export function showPreparationStatus(panel,reason){
  const status=panel?.querySelector?.('[data-preparation-status]');
  if(status)status.textContent=iberfitSurfaceTranslate(preparationMessages[reason]||preparationMessages.scope);
}
export function refreshPreparationAuthoring(panel,value){
 const saved=readSavedPreparationLine(value),button=panel?.querySelector?.('[data-preparation-append]');
 if(!saved||!button)return false;
 button.setAttribute('data-preparation-replace-line',saved.line);
 button.textContent=iberfitSurfaceTranslate('Actualizar series de aproximación');
 const inputs=[...panel.querySelectorAll('[data-preparation-reps],[data-preparation-load]')];
 inputs.forEach((input,index)=>{const row=saved.rows[Math.floor(index/2)];input.value=(index%2?row?.load:row?.reps)||'';});
 return true;
}

// Only retain uncommitted helper fields across a render of the same draft.
// Caller owns the authenticated workspace identity check; note or duration
// changes invalidate the snapshot instead of merging stale helper inputs.
function preparationPanelKey(panel){return JSON.stringify([panel.getAttribute('data-preparation-block-id'),panel.getAttribute('data-preparation-exercise-id')]);}
function preparationPanelAnchor(panel){
 const parent=panel.parentElement;
 return JSON.stringify([parent?.querySelector?.('[data-session-block-field="prescriptionNotes"]')?.value??null,parent?.querySelector?.('[data-session-block-field="plannedWarmupMinutes"]')?.value??null,panel.querySelector?.('[data-preparation-append]')?.getAttribute?.('data-preparation-replace-line')??null]);
}
export function capturePreparationAuthoring(root,draft){
 const builder=root?.querySelector?.('[data-session-builder-workbench-v2]');
 if(!draft?.id||!builder||builder.getAttribute('data-preparation-draft-id')!==draft.id||builder.getAttribute('data-preparation-client-id')!==draft.clientId)return null;
 const panels=new Map();
 for(const panel of builder.querySelectorAll('[data-preparation-author]')){
  if(panels.size>=120)break;
  if(!panel.open)continue;
  const inputs=[...panel.querySelectorAll('[data-preparation-reps],[data-preparation-load]')];
  if(inputs.length!==2*PREPARATION_ROW_LIMIT)continue;
  const active=panel.ownerDocument?.activeElement,focus=inputs.indexOf(active);
  const key=preparationPanelKey(panel);
  if(panels.has(key)){panels.delete(key);continue;}
  panels.set(key,{anchor:preparationPanelAnchor(panel),values:inputs.map((input,index)=>String(input.value??'').slice(0,index%2?48:3)),focus});
 }
 return panels;
}
export function restorePreparationAuthoring(root,draft,snapshot){
 const builder=root?.querySelector?.('[data-session-builder-workbench-v2]');
 if(!snapshot?.size||!draft?.id||!builder||builder.getAttribute('data-preparation-draft-id')!==draft.id||builder.getAttribute('data-preparation-client-id')!==draft.clientId)return 0;
 let restored=0;
 for(const panel of builder.querySelectorAll('[data-preparation-author]')){
  const key=preparationPanelKey(panel),saved=snapshot.get(key);
  if(!saved||saved.anchor!==preparationPanelAnchor(panel))continue;
  const inputs=[...panel.querySelectorAll('[data-preparation-reps],[data-preparation-load]')];
  if(inputs.length!==saved.values.length)continue;
  inputs.forEach((input,index)=>{input.value=saved.values[index];});
  panel.open=true;
  if(saved.focus>=0&&saved.focus<inputs.length)try{inputs[saved.focus].focus?.({preventScroll:true});}catch{}
  restored++;
 }
 return restored;
}
