import {unambiguousTrainingRecordOwner} from '../domain/training-operational-truth.js';
import {evidenceNumber,stableEvidenceJson} from '../domain/evidence-signal.js';
import {iberfitSurfaceTranslate as translate} from '../ui/i18n-surface.js';

const GROUPS=Object.freeze({biserie:['Biserie',2,2],triserie:['Triserie',3,3],circuito:['Circuito',2,12],amrap:['AMRAP',1,12],tabata:['Tabata',1,12]});
const clean=(v,max=120)=>typeof v==='string'?v.trim().slice(0,max):'';
const validId=v=>typeof v==='string'&&v.length>0&&v.length<=200&&v.trim()===v;
const e=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
const tr=v=>e(translate(v));

function exactDuration(session){
  const values=[session,session?.body].flatMap(row=>['durationMinutes','duration_minutes'].map(k=>row?.[k])).filter(v=>v!==undefined&&v!==null&&v!=='');
  const parsed=values.map(v=>evidenceNumber(v,{min:1,max:1440,integer:true}));
  return parsed.length&&parsed.every(v=>v!==null&&v===parsed[0])?parsed[0]:null;
}
function exerciseLabel(id,source,lookup){
  let resolved='';
  try{if(typeof lookup==='function')resolved=clean(lookup(id));}catch{}
  const stored=clean(source?.name??source?.exerciseName??source?.exercise_name);
  return resolved&&resolved!==id?resolved:stored&&stored!==id?stored:null;
}

// Structural reading of the exact prepared record. No defaults for missing
// sets or rounds, no automatic exercise selection, no clinical or start grant.
// Conflicting copies are discarded instead of choosing a convenient wrapper.
export function buildPreparedSessionOutline(session,{clientId,exerciseName,exerciseEquipment}={}){
  if(!validId(clientId)||!session||unambiguousTrainingRecordOwner(session)!==clientId)return null;
  const canonical=[session,session.body].filter(r=>r&&typeof r==='object'&&!Array.isArray(r));
  const blockSources=canonical.filter(r=>Object.hasOwn(r,'blocks')).map(r=>r.blocks);
  if(!blockSources.length||!blockSources.every(Array.isArray))return null;
  const blocks=blockSources[0];
  if(!blocks.length||blocks.length>100||blockSources.some(rows=>rows.length!==blocks.length||rows.length>100))return null;
  try{if(blockSources.slice(1).some(rows=>rows!==blocks&&stableEvidenceJson(rows)!==stableEvidenceJson(blocks)))return null;}catch{return null;}
  const seenBlocks=new Set(),uniqueExercises=new Set(),rows=[];
  let occurrences=0;
  for(const block of blocks){
    if(!block||!validId(block.id)||seenBlocks.has(block.id))return null;
    seenBlocks.add(block.id);
    const type=block.type;
    if(type==='exercise'){
      const id=block.exerciseId;
      if(!validId(id))return null;
      const sets=evidenceNumber(block.sets,{min:1,max:100,integer:true});
      const label=exerciseLabel(id,block,exerciseName);
      rows.push(Object.freeze({order:rows.length+1,type,label:null,quantity:sets,movements:Object.freeze([label])}));
      uniqueExercises.add(id);occurrences++;
      continue;
    }
    if(typeof type!=='string'||!Object.hasOwn(GROUPS,type))return null;
    const [label,min,max]=GROUPS[type],ids=block.exerciseIds;
    if(!Array.isArray(ids)||ids.length<min||ids.length>max||!ids.every(validId)||new Set(ids).size!==ids.length)return null;
    const rounds=evidenceNumber(block.rounds,{min:1,max:100,integer:true});
    const movements=ids.map(id=>{
      uniqueExercises.add(id);
      const source=block.prescriptions&&Object.hasOwn(block.prescriptions,id)?block.prescriptions[id]:null;
      return exerciseLabel(id,source,exerciseName);
    });
    rows.push(Object.freeze({order:rows.length+1,type,label,quantity:rounds,movements:Object.freeze(movements)}));
    occurrences+=ids.length;
  }
  // Catalog labels are references, not confirmed available equipment or
  // quantities. Read each unique exercise once, without assuming a load.
  let equipment=null;
  if(typeof exerciseEquipment==='function'){
    const groups=new Map();let covered=0;
    for(const id of uniqueExercises){
      let label=null;try{const raw=exerciseEquipment(id);if(typeof raw==='string'&&raw.trim().length<=140)label=raw.trim();}catch{}
      if(!label)continue;
      covered++;
      groups.set(label,(groups.get(label)||0)+1);
    }
    equipment=Object.freeze({covered,total:uniqueExercises.size,labels:Object.freeze([...groups].map(([label,count])=>Object.freeze({label,count})))});
  }
  return Object.freeze({durationMinutes:exactDuration(session),blockCount:rows.length,movementOccurrences:occurrences,distinctExercises:uniqueExercises.size,rows:Object.freeze(rows),equipment});
}
export function renderPreparedSessionOutline(outline){
  if(!outline?.rows?.length)return '';
  const renderRow=row=>'<li><span class="m26-prepared-order" aria-hidden="true">'+e(row.order)+'</span><div><strong'+(row.type==='exercise'?' data-m26-user-content':'')+'>'+e(row.type==='exercise'?row.movements[0]||translate('Ejercicio sin nombre registrado'):translate(row.label))+'</strong>'+
    (row.type==='exercise'?'':'<ul>'+row.movements.map(name=>'<li data-m26-user-content>'+e(name||translate('Ejercicio sin nombre registrado'))+'</li>').join('')+'</ul>')+'</div>'+
    '<small>'+ (row.quantity===null?tr('Cantidad sin verificar'):e(row.quantity)+' '+tr(row.type==='exercise'?(row.quantity===1?'serie':'series'):(row.quantity===1?'ronda':'rondas')))+'</small></li>';
  const first=outline.rows.slice(0,4),rest=outline.rows.slice(4);
  const equipment=outline.equipment;
  const equipmentMarkup=equipment?'<div class="m26-prepared-material"><h4>'+tr('Material de referencia del catálogo')+'</h4>'+
    (equipment.labels.length?'<ul>'+equipment.labels.map(item=>'<li><span data-m26-user-content>'+e(item.label)+'</span><small>'+e(item.count)+' '+tr(item.count===1?'ejercicio':'ejercicios')+'</small></li>').join('')+'</ul>':'')+
    '<p>'+e(equipment.covered)+' / '+e(equipment.total)+' · '+tr('Ejercicios distintos con material identificado. No confirma disponibilidad ni cantidades.')+'</p></div>':'';
  return '<section class="m26-prepared-outline" data-coach-prepared-outline aria-label="'+tr('Estructura del entrenamiento preparado')+'"><div class="m26-prepared-outline-head"><div><h3>'+tr('Estructura del entrenamiento preparado')+'</h3><p>'+tr('Lectura de la sesión prevista. No confirma ejecución ni sustituye la revisión de la prescripción.')+'</p></div>'+
    '<dl><div><dt>'+tr('Bloques')+'</dt><dd>'+e(outline.blockCount)+'</dd></div><div><dt>'+tr('Ejercicios distintos')+'</dt><dd>'+e(outline.distinctExercises)+'</dd></div><div><dt>'+tr('Duración prevista')+'</dt><dd>'+(outline.durationMinutes===null?'—':e(outline.durationMinutes)+' min')+'</dd></div></dl></div>'+
    equipmentMarkup+'<ol class="m26-prepared-outline-list">'+first.map(renderRow).join('')+'</ol>'+
    (rest.length?'<details><summary>'+tr('Consultar los bloques restantes')+' · '+rest.length+'</summary><ol class="m26-prepared-outline-list" start="5">'+rest.map(renderRow).join('')+'</ol></details>':'')+
    (outline.distinctExercises!==outline.movementOccurrences?'<p class="m26-field-help">'+e(outline.movementOccurrences)+' · '+tr('Apariciones de ejercicios, incluidas las repeticiones en diferentes bloques.')+'</p>':'')+'</section>';
}
