import Fuse from '../vendor/fuse-7.5.0.basic.min.js';
import {registerCoachCommandProvider,openCoachCommandPalette,closeCoachCommandPalette} from '../rc39/shell-enhancer.js';

export const COACH_PRODUCTIVITY_SCHEMA_VERSION='iberfit.coach-productivity.v2';
export const COACH_PRODUCTIVITY_MAX_TASK_SAMPLES=30;
export const COACH_PRODUCTIVITY_TASKS=Object.freeze({
  'prepare-session':Object.freeze({label:'Preparar sesión',area:'sesion'}),
  'client-agenda':Object.freeze({label:'Agenda del cliente',area:'agenda'}),
  'client-plan':Object.freeze({label:'Planificar cliente',area:'planificacion'}),
});
export const FUSE_COACH_PRODUCTIVITY_VERSION='7.5.0';
export const COACH_PRODUCTIVITY_MAX_SAVED_VIEWS=10;
export const COACH_PRODUCTIVITY_MAX_RECENTS=6;

const DEFAULT_FUSE_OPTIONS=Object.freeze({includeScore:true,ignoreLocation:true,threshold:0.36,minMatchCharLength:2});

function text(value,max=300){return String(value??'').trim().slice(0,max);}

export function foldCoachSearch(value){
  return String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/gu,'').toLowerCase().replace(/\s+/gu,' ').trim();
}

function uniqueBy(items,keyOf){
  const seen=new Set();const out=[];
  for(const item of items){const key=keyOf(item);if(!key||seen.has(key))continue;seen.add(key);out.push(item);}
  return out;
}

function safePriority(value){
  if(typeof value!=='number'&&(typeof value!=='string'||!value.trim()))return 99;
  const number=Number(value);
  return Number.isFinite(number)?number:99;
}

export function normalizeClientSearchDocument(input={},index=0){
  return Object.freeze({
    id:text(input.id??index,160)||String(index),name:text(input.name,180),text:foldCoachSearch(input.text),
    iri:foldCoachSearch(input.iri),modality:foldCoachSearch(input.modality),stage:foldCoachSearch(input.stage),
    priority:safePriority(input.priority),index:Number.isFinite(Number(index))?Number(index):0,
  });
}

export function rankCoachClientDocuments(documents=[],{query='',filters={},sort='priority'}={}){
  const normalized=(Array.isArray(documents)?documents:[]).map((item,index)=>normalizeClientSearchDocument(item,index));
  const normalizedFilters={iri:foldCoachSearch(filters?.iri),modality:foldCoachSearch(filters?.modality),stage:foldCoachSearch(filters?.stage)};
  const filtered=normalized.filter((item)=>{
    if(normalizedFilters.iri&&item.iri!==normalizedFilters.iri)return false;
    if(normalizedFilters.modality&&!item.modality.includes(normalizedFilters.modality))return false;
    if(normalizedFilters.stage&&item.stage!==normalizedFilters.stage)return false;
    return true;
  });
  const q=foldCoachSearch(query);
  if(q.length===1){
    // Fuse requires two matching characters. A single typed character is a
    // literal search, not an empty result while the user is still typing.
    const ranked=filtered.map(item=>{
      const name=foldCoachSearch(item.name);
      const rank=name.startsWith(q)?0:name.includes(q)?1:item.text.includes(q)?2:3;
      return {item,rank};
    }).filter(row=>row.rank<3);
    ranked.sort((a,b)=>a.rank-b.rank||a.item.priority-b.item.priority||a.item.name.localeCompare(b.item.name,'es',{sensitivity:'base'})||a.item.index-b.item.index);
    return Object.freeze(ranked.map(row=>row.item));
  }
  if(q){
    const fuse=new Fuse(filtered,{...DEFAULT_FUSE_OPTIONS,keys:[{name:'name',weight:0.44},{name:'text',weight:0.56}]});
    return Object.freeze(fuse.search(q).map((result)=>result.item));
  }
  const ordered=[...filtered].sort((a,b)=>sort==='name'
    ?a.name.localeCompare(b.name,'es',{sensitivity:'base'})||a.index-b.index
    :a.priority-b.priority||a.name.localeCompare(b.name,'es',{sensitivity:'base'})||a.index-b.index);
  return Object.freeze(ordered);
}

export function buildCoachCommandEntries({areas=[],clients=[],selectedClientId=null,role=null}={}){
  const areaEntries=uniqueBy((Array.isArray(areas)?areas:[]).map((item)=>({
    id:`area:${text(item?.area,100)}`,type:'area',target:text(item?.area,100),label:text(item?.label,160)||text(item?.area,100),group:'Navegación',
    keywords:foldCoachSearch(`${item?.label||''} ${item?.area||''} abrir ir módulo`),
  })).filter((item)=>item.target&&item.label),(item)=>item.id);
  const safeClients=Array.isArray(clients)?clients:[];
  const clientEntries=uniqueBy(safeClients.map((client)=>({
    id:`client:${text(client?.id,160)}`,type:'client',target:text(client?.id,160),label:`Abrir ${text(client?.name,160)||'cliente'}`,group:'Clientes',
    keywords:foldCoachSearch([client?.name,client?.modality,client?.profile?.primaryObjective,client?.experience?.stageLabel,client?.id===selectedClientId?'expediente activo':''].filter(Boolean).join(' ')),
  })).filter((item)=>item.target),(item)=>item.id);
  const actionEntries=String(role||'').toLowerCase()==='coach'?uniqueBy(safeClients.flatMap((client)=>{
    const clientId=text(client?.id,160);const clientName=text(client?.name,160)||'cliente';
    if(!clientId)return [];
    return Object.entries(COACH_PRODUCTIVITY_TASKS).map(([taskKey,definition])=>({
      id:`task:${taskKey}:${clientId}`,
      type:'coach-action',
      target:clientId,
      area:definition.area,
      taskKey,
      label:`${definition.label} · ${clientName}`,
      group:'Acciones Coach',
      keywords:foldCoachSearch([
        clientName,client?.modality,client?.profile?.primaryObjective,
        client?.experience?.stageLabel,definition.label,taskKey,
      ].filter(Boolean).join(' ')),
    }));
  }),(item)=>item.id):[];
  return Object.freeze([...areaEntries,...clientEntries,...actionEntries].map(Object.freeze));
}

export function rankCoachCommandEntries(entries=[],query='',{limit=12}={}){
  const safeEntries=Array.isArray(entries)?entries:[];const q=foldCoachSearch(query);
  const requestedLimit=Number(limit);
  const safeLimit=Number.isFinite(requestedLimit)&&requestedLimit!==0?Math.max(1,Math.trunc(requestedLimit)):12;
  if(!q)return Object.freeze(safeEntries.slice(0,safeLimit));
  if(q.length===1){
    // Match only the already authorized catalogue. Fuse's two-character
    // minimum must not create a false empty state while the user types.
    const ranked=safeEntries.map((item,index)=>{
      const keywords=foldCoachSearch(item?.keywords),label=foldCoachSearch(item?.label);
      const group=foldCoachSearch(item?.group);
      const rank=keywords.startsWith(q)?0:label.startsWith(q)?1:keywords.split(' ').some(word=>word.startsWith(q))?2:label.includes(q)||keywords.includes(q)?3:group.includes(q)?4:5;
      return {item,index,rank};
    }).filter(row=>row.rank<5);
    ranked.sort((a,b)=>a.rank-b.rank||a.index-b.index);
    return Object.freeze(ranked.slice(0,safeLimit).map(row=>row.item));
  }
  const fuse=new Fuse(safeEntries,{...DEFAULT_FUSE_OPTIONS,threshold:0.4,keys:[{name:'label',weight:0.56},{name:'keywords',weight:0.32},{name:'group',weight:0.12}]});
  return Object.freeze(fuse.search(q,{limit:safeLimit}).map((result)=>result.item));
}

export function coachProductivityStorageKey(ownerId){
  const owner=text(ownerId,180).replace(/[^a-zA-Z0-9._-]/gu,'_');
  if(!owner)throw new Error('M26_COACH_PRODUCTIVITY_OWNER_REQUIRED');
  return `iberfit-m26:coach-productivity:${owner}`;
}

export function normalizeCoachSavedView(input={}){
  const name=text(input.name,60);if(!name)throw new Error('M26_COACH_SAVED_VIEW_NAME_REQUIRED');
  return Object.freeze({
    id:text(input.id,120)||`view-${Date.now()}`,name,query:text(input.query,160),iri:text(input.iri,40),modality:text(input.modality,60),stage:text(input.stage,60),
    sort:['priority','name'].includes(String(input.sort||''))?String(input.sort):'priority',updatedAt:text(input.updatedAt,60)||new Date().toISOString(),
  });
}

// Only actual numeric durations are evidence. JSON null, booleans, empty
// strings and malformed legacy entries must never become zero-time samples.
function isTaskDuration(value){return typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=3_600_000;}
function readTimingClock(now){
  try{const value=now();return typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null;}
  catch{return null;}
}
function normalizeTaskMetrics(value){
  const source=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
  const output={};
  for(const taskKey of Object.keys(COACH_PRODUCTIVITY_TASKS)){
    output[taskKey]=(Array.isArray(source[taskKey])?source[taskKey]:[])
      .filter(isTaskDuration)
      .slice(-COACH_PRODUCTIVITY_MAX_TASK_SAMPLES);
  }
  return output;
}
function median(values=[]){
  const rows=(Array.isArray(values)?values:[]).filter(isTaskDuration).sort((a,b)=>a-b);
  if(!rows.length)return null;
  const mid=Math.floor(rows.length/2);
  return rows.length%2?rows[mid]:(rows[mid-1]+rows[mid])/2;
}
function emptyWorkspace(){return {schemaVersion:COACH_PRODUCTIVITY_SCHEMA_VERSION,savedViews:[],recents:[],taskMetrics:normalizeTaskMetrics({})};}

function readWorkspace(storage,key){
  if(!storage?.getItem)return emptyWorkspace();
  try{
    const parsed=JSON.parse(storage.getItem(key)||'null');if(!parsed||typeof parsed!=='object')return emptyWorkspace();
    const savedViews=(Array.isArray(parsed.savedViews)?parsed.savedViews:[]).map((item)=>{try{return normalizeCoachSavedView(item);}catch{return null;}}).filter(Boolean).slice(0,COACH_PRODUCTIVITY_MAX_SAVED_VIEWS);
    const recents=uniqueBy((Array.isArray(parsed.recents)?parsed.recents:[]).map((value)=>text(value,160)).filter(Boolean),(value)=>value).slice(0,COACH_PRODUCTIVITY_MAX_RECENTS);
    const taskMetrics=normalizeTaskMetrics(parsed.taskMetrics);
    return {schemaVersion:COACH_PRODUCTIVITY_SCHEMA_VERSION,savedViews,recents,taskMetrics};
  }catch{return emptyWorkspace();}
}

function writeWorkspace(storage,key,workspace){
  if(!storage?.setItem)return false;
  try{
    storage.setItem(key,JSON.stringify({
      schemaVersion:COACH_PRODUCTIVITY_SCHEMA_VERSION,
      savedViews:(workspace.savedViews||[]).slice(0,COACH_PRODUCTIVITY_MAX_SAVED_VIEWS),
      recents:(workspace.recents||[]).slice(0,COACH_PRODUCTIVITY_MAX_RECENTS),
      taskMetrics:normalizeTaskMetrics(workspace.taskMetrics),
    }));
    return true;
  }catch{return false;}
}

function escapeHtml(value){return String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');}

function setHtmlIfChanged(node,markup){
  if(!node)return false;
  const next=String(markup??'');
  if(node.innerHTML===next)return false;
  node.innerHTML=next;
  return true;
}

function currentClientFilterState(root){
  const value=(selector)=>text(root.querySelector?.(selector)?.value,160);
  return {query:value('[data-client-search]'),iri:value('[data-client-filter="iri"]'),modality:value('[data-client-filter="modality"]'),stage:value('[data-client-filter="stage"]'),sort:value('[data-client-sort]')||'priority'};
}

function dispatchInput(node){if(!node?.dispatchEvent)return;const EventCtor=globalThis.Event;if(typeof EventCtor==='function')node.dispatchEvent(new EventCtor('input',{bubbles:true}));}

function renderCommandResult(entry){
  const action=entry.type==='client'
    ?`data-m26-select-client="${escapeHtml(entry.target)}"`
    :entry.type==='coach-action'
      ?`data-m26-coach-action="true" data-m26-client-id="${escapeHtml(entry.target)}" data-m26-target-area="${escapeHtml(entry.area)}" data-coach-task-key="${escapeHtml(entry.taskKey)}"`
      :`data-m26-area="${escapeHtml(entry.target)}"`;
  return `<button type="button" class="m26-coach-command-result" data-coach-command-result="${escapeHtml(entry.id)}" ${action}><span>${escapeHtml(entry.label)}</span><small>${escapeHtml(entry.group)}</small></button>`;
}

export function createCoachProductivityController({root,store,ownerId,storage=globalThis.localStorage,now=()=>globalThis.performance?.now?.()??Date.now()}={}){
  if(!root?.addEventListener||!store?.getState)throw new Error('M26_COACH_PRODUCTIVITY_REQUIRED');
  const storageKey=coachProductivityStorageKey(ownerId);
  let mounted=false;let hydrationQueued=false;let unsubscribeStore=null;let paletteOpenedAt=null;
  let unregisterPalette=null;let generation=0;
  const documentLike=root.ownerDocument;

  function workspace(){return readWorkspace(storage,storageKey);}
  function persist(next){return writeWorkspace(storage,storageKey,next);}
  // Presentation needs only verified role and the authorized Client directory.
  // Never copy the full U38 execution archive for a key, route or shell event.
  // Legacy lightweight store implementations keep their previous API.
  function directorySnapshot(){
    return typeof store.getRouteAuthorizationSnapshot==='function'
      ?store.getRouteAuthorizationSnapshot()
      :store.getState();
  }
  function role(){
    const snapshot=typeof store.getNavigationSnapshot==='function'
      ?store.getNavigationSnapshot()
      :directorySnapshot();
    return String(snapshot?.identity?.role||'').toLowerCase();
  }
  function enabled(){return ['coach','admin'].includes(role());}

  function commandAreas(){
    const items=[];
    for(const node of root.querySelectorAll?.('[data-m26-area]')||[]){if(node.closest?.('[data-coach-command-palette]'))continue;const area=text(node.getAttribute?.('data-m26-area'),100);const label=text(node.textContent,160);if(area&&label)items.push({area,label});}
    return uniqueBy(items,(item)=>item.area);
  }

  function commandEntries(){const state=directorySnapshot();return buildCoachCommandEntries({areas:commandAreas(),clients:state?.collections?.clients||[],selectedClientId:state?.selectedClientId||null,role:String(state?.identity?.role||'').toLowerCase()});}

  function renderPalette(query=''){
    const host=root.querySelector?.('[data-coach-command-results]');if(!host||!enabled())return [];
    const results=rankCoachCommandEntries(commandEntries(),query,{limit:14});
    setHtmlIfChanged(host,results.length?results.map(renderCommandResult).join(''):'<p class="m26-coach-command-empty">Sin coincidencias dentro de tu alcance actual.</p>');
    const statusNode=root.querySelector?.('[data-coach-command-status]');if(statusNode)statusNode.textContent=`${results.length} ${results.length===1?'resultado':'resultados'}.`;
    return results;
  }
  function taskInsightRows(){
    const metrics=workspace().taskMetrics||{};
    return Object.entries(COACH_PRODUCTIVITY_TASKS).map(([taskKey,definition])=>{
      const samples=Array.isArray(metrics[taskKey])?metrics[taskKey]:[];
      const value=median(samples);
      return Object.freeze({taskKey,label:definition.label,samples:samples.length,medianMs:value});
    }).filter((item)=>Number.isFinite(item.medianMs));
  }
  function renderTaskInsights(){
    const host=root.querySelector?.('[data-coach-command-insights]');
    if(!host)return [];
    const rows=taskInsightRows();
    const duration=value=>value<50?'&lt; 0,1 s':`${new Intl.NumberFormat('es-CL',{maximumFractionDigits:1}).format(value/1000)} s`;
    const markup=rows.length
      ?`<span>Tiempo para elegir un atajo · mediana local</span>${rows.map((item)=>`<span><b>${escapeHtml(item.label)}</b>: ${duration(item.medianMs)} · ${item.samples} ${item.samples===1?'muestra':'muestras'}</span>`).join('')}`
      :'Se mide el tiempo para elegir un atajo, no para completar la tarea. Solo en este dispositivo, sin nombres ni datos de salud.';
    setHtmlIfChanged(host,markup);
    return rows;
  }
  function recordTaskSample(taskKey,elapsedMs){
    if(!Object.prototype.hasOwnProperty.call(COACH_PRODUCTIVITY_TASKS,taskKey)||!isTaskDuration(elapsedMs)||!enabled())return false;
    const elapsed=elapsedMs;
    const current=workspace();
    const metrics=normalizeTaskMetrics(current.taskMetrics);
    metrics[taskKey]=[...(metrics[taskKey]||[]),Math.round(elapsed)].slice(-COACH_PRODUCTIVITY_MAX_TASK_SAMPLES);
    const saved=persist({...current,taskMetrics:metrics});
    if(saved)renderTaskInsights();
    return saved;
  }


  function startPaletteTiming(){
    paletteOpenedAt=documentLike?.visibilityState==='hidden'?null:readTimingClock(now);
  }
  function onVisibilityChange(){if(documentLike?.visibilityState==='hidden')paletteOpenedAt=null;}
  function finishPaletteTiming(taskKey){
    const started=paletteOpenedAt;
    paletteOpenedAt=null; // One selection per opening, even on duplicate events.
    if(!taskKey||started===null||documentLike?.visibilityState==='hidden')return;
    const ended=readTimingClock(now);
    if(ended!==null&&ended>=started)recordTaskSample(taskKey,ended-started);
  }

  function openPalette(){
    if(!enabled())return false;
    if(unregisterPalette)return openCoachCommandPalette(documentLike);
    const palette=root.querySelector?.('[data-coach-command-palette]');const input=root.querySelector?.('[data-coach-command-search]');if(!palette||!input)return false;
    if(!palette.hidden)return true;
    startPaletteTiming();palette.hidden=false;palette.setAttribute('data-open','true');input.value='';renderPalette('');renderTaskInsights();queueMicrotask(()=>input.focus?.({preventScroll:false}));return true;
  }
  function closePalette(){if(unregisterPalette)return closeCoachCommandPalette(documentLike);const palette=root.querySelector?.('[data-coach-command-palette]');if(!palette)return false;palette.hidden=true;palette.removeAttribute('data-open');paletteOpenedAt=null;return true;}
  function status(message,kind='info'){const node=root.querySelector?.('[data-coach-productivity-status]');if(!node)return;node.textContent=String(message||'');node.dataset.status=kind;}

  function savedViewOptions(){
    const select=root.querySelector?.('[data-coach-saved-view]');if(!select)return;
    const current=String(select.value||'');const views=workspace().savedViews;
    setHtmlIfChanged(select,'<option value="">Seleccionar vista…</option>'+views.map((item)=>`<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)}</option>`).join(''));
    if(views.some((item)=>item.id===current))select.value=current;
  }

  function renderRecents(){
    const host=root.querySelector?.('[data-coach-recents]');if(!host)return;
    const state=directorySnapshot();const byId=new Map((state?.collections?.clients||[]).map((client)=>[String(client.id),client]));
    const recentClients=workspace().recents.map((id)=>byId.get(id)).filter(Boolean);
    setHtmlIfChanged(host,recentClients.length
      ?`<span>Recientes</span>${recentClients.map((client)=>`<button type="button" data-m26-select-client="${escapeHtml(client.id)}">${escapeHtml(client.name||'Cliente')}</button>`).join('')}`
      :'<span>Recientes</span><small>Aparecerán al abrir expedientes.</small>');
  }

  function hydrate(){hydrationQueued=false;if(!mounted||!enabled())return;savedViewOptions();renderRecents();renderTaskInsights();}
  function queueHydrate(){if(hydrationQueued)return;hydrationQueued=true;const version=generation;queueMicrotask(()=>{if(version===generation)hydrate();});}
  function onShellRendered(){queueHydrate();}

  function rememberClient(clientId){
    const id=text(clientId,160);if(!id)return;const state=workspace();const recents=[id,...state.recents.filter((item)=>item!==id)].slice(0,COACH_PRODUCTIVITY_MAX_RECENTS);
    persist({...state,recents});renderRecents();
  }

  function saveView(){
    const name=text(root.querySelector?.('[data-coach-view-name]')?.value,60);if(!name){status('Escribe un nombre para guardar esta vista.','error');return false;}
    const filters=currentClientFilterState(root);const current=workspace();const existing=current.savedViews.find((item)=>foldCoachSearch(item.name)===foldCoachSearch(name));const saved=normalizeCoachSavedView({...filters,name,id:existing?.id});
    const savedViews=[saved,...current.savedViews.filter((item)=>item.id!==saved.id)].slice(0,COACH_PRODUCTIVITY_MAX_SAVED_VIEWS);
    if(!persist({...current,savedViews})){status('No fue posible guardar la vista en este dispositivo.','error');return false;}
    const nameInput=root.querySelector?.('[data-coach-view-name]');if(nameInput)nameInput.value='';savedViewOptions();const select=root.querySelector?.('[data-coach-saved-view]');if(select)select.value=saved.id;status(`Vista “${saved.name}” guardada en este dispositivo.`,'success');return true;
  }

  function applyView(id){
    const view=workspace().savedViews.find((item)=>item.id===String(id||''));if(!view)return false;
    for(const [selector,value] of [['[data-client-search]',view.query],['[data-client-filter="iri"]',view.iri],['[data-client-filter="modality"]',view.modality],['[data-client-filter="stage"]',view.stage],['[data-client-sort]',view.sort]]){const node=root.querySelector?.(selector);if(node)node.value=value;}
    dispatchInput(root.querySelector?.('[data-client-search]'));status(`Vista “${view.name}” aplicada.`,'success');return true;
  }

  function deleteView(){
    const select=root.querySelector?.('[data-coach-saved-view]');const id=String(select?.value||'');if(!id){status('Selecciona una vista guardada para eliminarla.','error');return false;}
    const current=workspace();const target=current.savedViews.find((item)=>item.id===id);if(!persist({...current,savedViews:current.savedViews.filter((item)=>item.id!==id)})){status('No fue posible eliminar la vista en este dispositivo.','error');return false;}savedViewOptions();if(select)select.value='';status(target?`Vista “${target.name}” eliminada.`:'Vista eliminada.','success');return true;
  }

  function onClick(event){
    const open=event.target.closest?.('[data-coach-command-open]');if(open){if(!unregisterPalette){event.preventDefault?.();openPalette();}return;}
    const close=event.target.closest?.('[data-coach-command-close]');if(close){if(!unregisterPalette){event.preventDefault?.();closePalette();}return;}
    const save=event.target.closest?.('[data-coach-save-view]');if(save){event.preventDefault?.();saveView();return;}
    const remove=event.target.closest?.('[data-coach-delete-view]');if(remove){event.preventDefault?.();deleteView();return;}
    const client=event.target.closest?.('[data-m26-select-client]');if(client&&enabled())rememberClient(client.getAttribute?.('data-m26-select-client'));
    const result=event.target.closest?.('[data-coach-command-result]');
    if(result){
      const taskKey=String(result.getAttribute?.('data-coach-task-key')||'').trim();
      finishPaletteTiming(taskKey);
      if(!unregisterPalette)closePalette();
    }
  }
  function onInput(event){const input=event.target.closest?.('[data-coach-command-search]');if(input&&!unregisterPalette)renderPalette(input.value);}
  function onChange(event){const saved=event.target.closest?.('[data-coach-saved-view]');if(saved&&saved.value)applyView(saved.value);}
  function onKeydown(event){
    if(!enabled()||event.defaultPrevented||event.isComposing)return;const key=String(event.key||'').toLowerCase();
    const editable=event.target?.isContentEditable||['input','textarea','select'].includes(String(event.target?.tagName||'').toLowerCase())||event.target?.closest?.('input,textarea,select,[contenteditable="true"]');
    if(key==='k'&&(event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey&&!event.repeat&&!editable){if(openPalette())event.preventDefault?.();return;}
    const palette=root.querySelector?.('[data-coach-command-palette]');if(!palette||palette.hidden)return;
    if(key==='escape'){event.preventDefault?.();closePalette();return;}
    if(key==='enter'&&event.target.closest?.('[data-coach-command-search]')){const first=root.querySelector?.('[data-coach-command-result]');if(first){event.preventDefault?.();first.click?.();}}
  }

  return Object.freeze({
    mount(){
      if(mounted)return;mounted=true;generation++;
      unregisterPalette=registerCoachCommandProvider(documentLike,{
        render:renderPalette,
        opened(){startPaletteTiming();renderTaskInsights();},
        closed(){paletteOpenedAt=null;},
      });
      root.addEventListener('click',onClick);root.addEventListener('input',onInput);root.addEventListener('change',onChange);root.addEventListener('m26:shell-rendered',onShellRendered);
      documentLike?.addEventListener?.('visibilitychange',onVisibilityChange);
      if(!unregisterPalette)globalThis.addEventListener?.('keydown',onKeydown);
      // Invalidation carries no historical payload. Legacy stores without
      // this API retain the historical subscription behavior.
      if(typeof store.subscribeInvalidation==='function')unsubscribeStore=store.subscribeInvalidation(queueHydrate);
      else if(typeof store.subscribe==='function')unsubscribeStore=store.subscribe(queueHydrate);
      queueHydrate();
    },
    destroy(){
      if(!mounted)return;
      mounted=false;generation++;hydrationQueued=false;
      if(unregisterPalette){closeCoachCommandPalette(documentLike,{restoreFocus:false});unregisterPalette();unregisterPalette=null;}
      paletteOpenedAt=null;
      documentLike?.removeEventListener?.('visibilitychange',onVisibilityChange);
      root.removeEventListener('click',onClick);root.removeEventListener('input',onInput);root.removeEventListener('change',onChange);root.removeEventListener('m26:shell-rendered',onShellRendered);globalThis.removeEventListener?.('keydown',onKeydown);unsubscribeStore?.();unsubscribeStore=null;
    },
    openPalette,closePalette,renderPalette,renderTaskInsights,recordTaskSample,
    clearOwner(){try{storage?.removeItem?.(storageKey);return true;}catch{return false;}},
  });
}

export const __coachProductivityInternals=Object.freeze({readWorkspace,writeWorkspace,currentClientFilterState,uniqueBy,safePriority,setHtmlIfChanged,normalizeTaskMetrics,median,renderCommandResult});
