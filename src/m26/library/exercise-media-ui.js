import {resolveExerciseMedia,resolveExerciseMediaExperience,resolveExerciseMediaMetadata,REPDB_MEDIA_ATTRIBUTION} from './exercise-media.js';
import {renderNativeExerciseVideo,renderExerciseTechnicalGuidance,stopExerciseVideo} from './exercise-video-player.js';
import {exerciseDisplayName,exerciseSearchNames} from '../exercises/names.js';
import {exerciseMeasurementProfile} from '../exercises/measurement-profiles.js';
import {iberfitTranslate} from '../ui/i18n.js';
import {iberfitSurfaceTranslate} from '../ui/i18n-surface.js';
import {animateM26Node,cancelM26NodeAnimation} from '../motion/motion-controller.js';

function e(value){
  return String(value??'')
    .replaceAll('&','&amp;')
    .replaceAll('<','&lt;')
    .replaceAll('>','&gt;')
    .replaceAll('"','&quot;')
    .replaceAll("'",'&#039;');
}

const MUSCLE_LABELS=Object.freeze({
  movilidad:'Movilidad y activación',
  gluteos:'Glúteos',
  gluteo:'Glúteos',
  cuadriceps:'Cuádriceps',
  isquiotibiales:'Isquiotibiales',
  aductores:'Aductores',
  abductores:'Abductores',
  gemelos:'Pantorrilla',
  pantorrillas:'Pantorrilla',
  soleo:'Pantorrilla',
  pectorales:'Pectoral',
  pectoral:'Pectoral',
  dorsales:'Espalda',
  dorsal:'Espalda',
  espalda:'Espalda',
  trapecio:'Espalda',
  romboides:'Espalda',
  biceps:'Bíceps',
  triceps:'Tríceps',
  hombros:'Hombros',
  deltoides:'Hombros',
  core:'Zona media',
  abdominales:'Zona media',
  oblicuos:'Zona media',
  antebrazos:'Antebrazos y agarre',
  cuerpo_completo:'Cuerpo completo',
});

function fold(value){
  return String(value??'')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g,'')
    .toLowerCase()
    .replace(/\s+/g,' ')
    .trim();
}

const FACET_TAG='m26-library-facet-controller';
const FACET_KEYS=Object.freeze(['equipment','pattern','difficulty','intent']);
const ADMIN_FACET_KEYS=Object.freeze(['difficulty','intent']);
const facetCache=Object.fromEntries(FACET_KEYS.map((key)=>[key,new Map()]));
const adminFacetState={difficulty:'',intent:''};
let lastLibraryFacetRole='';

export function normalizeLibraryFacet(value){
  return String(value??'')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g,'')
    .toLowerCase()
    .replace(/\s+/g,' ')
    .trim();
}

function humanizeFacet(value){
  const text=String(value??'').replaceAll('_',' ').trim();
  return text?`${text.slice(0,1).toLocaleUpperCase('es')}${text.slice(1)}`:'';
}

export function libraryFacetValues(items=[],key=''){
  if(!FACET_KEYS.includes(key))return Object.freeze([]);
  const values=new Map();
  for(const item of Array.isArray(items)?items:[]){
    const raw=String(item?.[key]??'').trim();
    const normalized=normalizeLibraryFacet(raw);
    if(raw&&normalized&&!values.has(normalized))values.set(normalized,raw);
  }
  return Object.freeze([...values.values()].sort((a,b)=>a.localeCompare(b,'es',{sensitivity:'base'})));
}

function facetPayload(items=[]){
  return Object.fromEntries(FACET_KEYS.map((key)=>[key,libraryFacetValues(items,key)]));
}

function mergeFacetPayload(payload={}){
  for(const key of FACET_KEYS){
    const cache=facetCache[key];
    for(const raw of Array.isArray(payload?.[key])?payload[key]:[]){
      const normalized=normalizeLibraryFacet(raw);
      if(normalized&&!cache.has(normalized))cache.set(normalized,String(raw).trim());
    }
  }
}

function cachedFacetValues(key){
  return [...(facetCache[key]?.values?.()||[])].sort((a,b)=>a.localeCompare(b,'es',{sensitivity:'base'}));
}

function parsedFacetPayload(element){
  try{return JSON.parse(element.getAttribute('data-library-facets')||'{}')||{};}catch{return {};}
}

function replaceSelectOptions(select,values,allLabel,{selectedValue=select?.value||''}={}){
  if(!select?.ownerDocument)return;
  const documentLike=select.ownerDocument;
  const normalizedSelected=normalizeLibraryFacet(selectedValue);
  const desired=[['',allLabel],...values.map(raw=>[String(raw),humanizeFacet(raw)])];
  const existing=[...select.options];
  // Keep native option nodes when the catalogue has not changed; avoid
  // disturbing the active control or triggering unnecessary DOM updates.
  const unchanged=existing.length===desired.length&&desired.every(([value,label],index)=>
    existing[index].value===value&&existing[index].textContent===label&&!existing[index].disabled);
  if(!unchanged){
    const options=desired.map(([value,label])=>{
      const option=documentLike.createElement('option');
      option.value=value;
      option.textContent=label;
      return option;
    });
    select.replaceChildren(...options);
  }
  const matching=values.find(value=>normalizeLibraryFacet(value)===normalizedSelected);
  const next=matching===undefined?'':String(matching);
  if(select.value!==next)select.value=next;
}

function ensureAdminFacetControl(controls,key,label,allLabel){
  const documentLike=controls?.ownerDocument;
  if(!documentLike)return null;
  let wrapper=controls.querySelector(`[data-library-admin-facet="${key}"]`);
  if(!wrapper){
    wrapper=documentLike.createElement('label');
    wrapper.dataset.libraryAdminFacet=key;
    wrapper.append(documentLike.createTextNode(label));
    const select=documentLike.createElement('select');
    select.dataset.libraryFilter=key;
    wrapper.append(select);
    const visualLabel=controls.querySelector('[data-library-filter="visual"]')?.closest?.('label');
    if(visualLabel)controls.insertBefore(wrapper,visualLabel);
    else controls.insertBefore(wrapper,controls.querySelector('[data-library-clear]')||null);
  }
  const select=wrapper.querySelector(`[data-library-filter="${key}"]`);
  replaceSelectOptions(select,cachedFacetValues(key),allLabel,{selectedValue:adminFacetState[key]});
  adminFacetState[key]=normalizeLibraryFacet(select?.value||'');
  return wrapper;
}

function removeAdminFacetControls(controls){
  for(const node of controls?.querySelectorAll?.('[data-library-admin-facet]')||[])node.remove?.();
  for(const key of ADMIN_FACET_KEYS)adminFacetState[key]='';
}

function allowedFilterKeys(role){
  if(role==='admin')return new Set(['equipment','pattern','difficulty','intent','visual']);
  if(role==='coach')return new Set(['equipment','pattern','visual']);
  return new Set();
}

function syncControlVisibility(controls,role){
  const allowed=allowedFilterKeys(role);
  for(const select of controls?.querySelectorAll?.('[data-library-filter]')||[]){
    const key=String(select.getAttribute('data-library-filter')||'');
    const wrapper=select.closest?.('label')||select;
    const visible=allowed.has(key);
    wrapper.hidden=!visible;
    if(!visible)select.value='';
  }
  const clear=controls?.querySelector?.('[data-library-clear]');
  if(clear)clear.textContent=role==='client'?'Limpiar búsqueda':'Limpiar filtros';
}

function bindFacetState(controls){
  if(!controls||controls.__iberfitLibraryFacetBound)return;
  controls.__iberfitLibraryFacetBound=true;
  controls.addEventListener('change',(event)=>{
    const select=event.target?.closest?.('[data-library-filter="difficulty"],[data-library-filter="intent"]');
    if(!select)return;
    const key=String(select.getAttribute('data-library-filter')||'');
    if(ADMIN_FACET_KEYS.includes(key))adminFacetState[key]=normalizeLibraryFacet(select.value);
  });
  controls.addEventListener('click',(event)=>{
    if(!event.target?.closest?.('[data-library-clear]'))return;
    for(const key of ADMIN_FACET_KEYS)adminFacetState[key]='';
  });
}

// Use the exact published, role-visible media resolver for discovery. A
// pending, hidden or unsafe clip must not count as available to a Coach.
export function libraryMediaMatches(manifest,id,filter='',role='coach'){
  if(!filter)return true;
  if(filter==='with-image'||filter==='without-image'){
    const has=Boolean(resolveExerciseMedia(manifest,id,{role}));
    return filter==='with-image'?has:!has;
  }
  if(['with-video','without-video','with-both'].includes(filter)){
    const hasVideo=Boolean(resolveExerciseMediaExperience(manifest,id,{role})?.video);
    if(filter==='with-video')return hasVideo;
    if(filter==='without-video')return !hasVideo;
    return hasVideo&&Boolean(resolveExerciseMedia(manifest,id,{role}));
  }
  return true;
}

export function libraryCardMatchesFacets(dataset={},filters={}){
  const difficulty=normalizeLibraryFacet(dataset.libraryDifficulty??dataset.difficulty);
  const intent=normalizeLibraryFacet(dataset.libraryIntent??dataset.intent);
  const selectedDifficulty=normalizeLibraryFacet(filters.difficulty);
  const selectedIntent=normalizeLibraryFacet(filters.intent);
  if(selectedDifficulty&&difficulty!==selectedDifficulty)return false;
  if(selectedIntent&&intent!==selectedIntent)return false;
  return true;
}

function applyAdminDomFacets(element){
  if(String(element.getAttribute('data-library-role')||'')!=='admin')return;
  const grid=element.closest?.('[data-library-grid]');
  const panel=element.closest?.('.m26-panel');
  if(!grid||!panel)return;
  const filters={...adminFacetState};
  let visibleCount=0;
  for(const card of grid.querySelectorAll?.('.m26-library-card')||[]){
    const visible=libraryCardMatchesFacets(card.dataset,filters);
    if(card.hidden===visible)card.hidden=!visible;
    if(visible)visibleCount+=1;
  }
  for(const group of grid.querySelectorAll?.('.m26-library-group')||[]){
    const visible=[...(group.querySelectorAll?.('.m26-library-card')||[])].filter((card)=>!card.hidden).length;
    const hidden=visible===0;
    if(group.hidden!==hidden)group.hidden=hidden;
    const count=group.querySelector?.('.m26-library-group-heading span');
    const countText=`${visible} ${visible===1?'ejercicio':'ejercicios'}`;
    if(count&&count.textContent!==countText)count.textContent=countText;
  }
  let empty=grid.querySelector?.('[data-library-admin-empty]');
  if(visibleCount===0){
    if(!empty&&grid.ownerDocument){
      empty=grid.ownerDocument.createElement('p');
      empty.className='m26-empty-copy';
      empty.dataset.libraryAdminEmpty='';
      empty.textContent='No hay ejercicios que coincidan con estos filtros.';
      grid.append(empty);
    }
    if(empty?.hidden)empty.hidden=false;
  }else if(empty&&!empty.hidden)empty.hidden=true;
  const status=panel.querySelector?.('[data-library-status]');
  const statusText=`${visibleCount} ${visibleCount===1?'ejercicio visible':'ejercicios visibles'} con los filtros actuales.`;
  if(status&&status.textContent!==statusText)status.textContent=statusText;
}

function syncLibraryFacetController(element){
  const role=String(element.getAttribute('data-library-role')||'coach').trim().toLowerCase();
  if(lastLibraryFacetRole&&lastLibraryFacetRole!==role){
    for(const key of ADMIN_FACET_KEYS)adminFacetState[key]='';
  }
  lastLibraryFacetRole=role;
  mergeFacetPayload(parsedFacetPayload(element));
  const panel=element.closest?.('.m26-panel');
  const controls=panel?.querySelector?.('.m26-library-controls');
  if(!controls)return;
  controls.dataset.libraryRole=role;
  bindFacetState(controls);

  const equipment=controls.querySelector?.('[data-library-filter="equipment"]');
  const pattern=controls.querySelector?.('[data-library-filter="pattern"]');
  if(equipment)replaceSelectOptions(equipment,cachedFacetValues('equipment'),'Todo el material');
  if(pattern)replaceSelectOptions(pattern,cachedFacetValues('pattern'),'Todos los patrones');

  if(role==='admin'){
    ensureAdminFacetControl(controls,'difficulty','Dificultad','Todas');
    ensureAdminFacetControl(controls,'intent','Objetivo','Todos');
  }else removeAdminFacetControls(controls);

  syncControlVisibility(controls,role);
  globalThis.queueMicrotask?.(()=>{if(element.isConnected)applyAdminDomFacets(element);});
}

if(globalThis.customElements&&globalThis.HTMLElement&&!globalThis.customElements.get(FACET_TAG)){
  class LibraryFacetControllerElement extends globalThis.HTMLElement{
    connectedCallback(){syncLibraryFacetController(this);}
  }
  globalThis.customElements.define(FACET_TAG,LibraryFacetControllerElement);
}

export function renderLibraryFacetController(items=[],{role='coach'}={}){
  const payload=facetPayload(items);
  return `<${FACET_TAG} hidden data-library-role="${e(role)}" data-library-facets="${e(JSON.stringify(payload))}"></${FACET_TAG}>`;
}

const VIEWER_TAG='m26-exercise-media-viewer';
const VIEWER_STYLE_HREF='/src/m26/library/exercise-media-viewer.css';
const VIEWER_STYLE_TIMEOUT_MS=1200;
const VIEWER_IMAGE_TIMEOUT_MS=12_000;
const viewerFrameDisposers=new WeakMap();
const viewerState={dialog:null,opener:null,stylePromise:null};
// Each pending request belongs to one connected trigger. Later taps or route
// teardown invalidate the previous request before it can open an overlay.
let viewerRequest=0;
let pendingViewerTrigger=null;

function ensureExerciseMediaViewerStyle(documentLike=globalThis.document){
  if(!documentLike?.head)return Promise.resolve(false);
  let existing=documentLike.querySelector?.('link[data-iberfit-exercise-media-viewer-style]')||null;
  if(existing?.sheet)return Promise.resolve(true);
  if(existing&&['error','timeout'].includes(existing.dataset?.state||'')){
    existing.remove?.();
    existing=null;
  }
  if(viewerState.stylePromise)return viewerState.stylePromise;

  const link=existing||documentLike.createElement('link');
  if(!existing){
    link.rel='stylesheet';
    link.href=VIEWER_STYLE_HREF;
    link.dataset.iberfitExerciseMediaViewerStyle='';
    link.dataset.state='loading';
  }

  viewerState.stylePromise=new Promise((resolve)=>{
    let settled=false;
    let timer=null;
    const settle=(state,ready)=>{
      if(settled)return;
      settled=true;
      if(timer!==null)globalThis.clearTimeout?.(timer);
      link.dataset.state=state;
      viewerState.stylePromise=null;
      resolve(ready);
    };
    link.addEventListener?.('load',()=>settle('ready',true),{once:true});
    link.addEventListener?.('error',()=>settle('error',false),{once:true});
    timer=globalThis.setTimeout?.(()=>settle('timeout',false),VIEWER_STYLE_TIMEOUT_MS)??null;
    if(!existing)documentLike.head.append(link);
    else if(link.sheet)settle('ready',true);
  });

  return viewerState.stylePromise;
}

function restoreViewerFocus(){
  const opener=viewerState.opener;
  viewerState.opener=null;
  if(opener?.isConnected)opener.focus?.({preventScroll:true});
}
function clearViewerBody(body){
  if(!body)return;
  for(const frame of body.children||[])viewerFrameDisposers.get(frame)?.();
  body.replaceChildren();
  body.scrollTop=0;
}
function closeExerciseMediaViewer(){
  viewerRequest++;
  pendingViewerTrigger?.removeAttribute?.('aria-busy');
  pendingViewerTrigger=null;
  const dialog=viewerState.dialog;
  if(!dialog)return;
  if(typeof dialog.close==='function'&&dialog.open)dialog.close();
  else dialog.removeAttribute?.('open');
  // Native close events may be queued. Restore immediately and never let a
  // delayed close event clear the focus target of a newly opened dialog.
  restoreViewerFocus();
  clearViewerBody(dialog.querySelector?.('[data-exercise-media-viewer-body]'));
}

function viewerFrame(documentLike,sourceImage,label){
  const frame=documentLike.createElement('figure');
  frame.className='m26-exercise-media-viewer-frame';
  frame.dataset.state='loading';

  const image=documentLike.createElement('img');
  image.className='m26-exercise-media-viewer-image';
  const src=sourceImage.currentSrc||sourceImage.getAttribute?.('src')||'';
  image.alt=sourceImage.alt||'';
  image.decoding='async';
  image.loading='eager';

  const fallback=documentLike.createElement('p');
  fallback.className='m26-exercise-media-viewer-error';
  fallback.setAttribute('role','status');
  fallback.setAttribute('aria-live','polite');
  fallback.textContent=iberfitTranslate('media.viewer.loading',{fallback:'Cargando referencia visual…'});
  image.hidden=true;

  const retry=documentLike.createElement('button');
  retry.type='button';
  retry.className='m26-exercise-media-viewer-retry';
  retry.textContent=iberfitTranslate('media.viewer.retry',{fallback:'Reintentar imagen'});
  retry.hidden=true;
  let timer=null,disposed=false;
  const cancelTimer=()=>{if(timer!==null){globalThis.clearTimeout(timer);timer=null;}};
  const ready=()=>{
    if(disposed||frame.dataset.state!=='loading'||!image.naturalWidth)return;
    cancelTimer();
    frame.dataset.state='ready';image.hidden=false;fallback.hidden=true;
    // If retry was activated by keyboard, do not strand focus on a hidden button.
    if(documentLike.activeElement===retry){
      frame.closest?.('dialog')?.querySelector?.('[data-exercise-media-viewer-close]')?.focus?.({preventScroll:true});
    }
    retry.hidden=true;retry.removeAttribute('aria-disabled');
  };
  const failed=()=>{
    if(disposed||frame.dataset.state!=='loading')return;
    cancelTimer();
    frame.dataset.state='error';image.hidden=true;fallback.hidden=false;
    fallback.textContent=iberfitTranslate('media.viewer.error',{fallback:'No fue posible cargar esta referencia visual.'});
    retry.hidden=!src;retry.removeAttribute('aria-disabled');
  };
  const startAttempt=()=>{
    if(disposed)return;
    cancelTimer();
    frame.dataset.state='loading';
    image.hidden=true;fallback.hidden=false;
    fallback.textContent=iberfitTranslate('media.viewer.loading',{fallback:'Cargando referencia visual…'});
    retry.setAttribute('aria-disabled','true');
    // Request only the original, authorized URL; never create a cache-busting URL.
    if(!src){failed();return;}
    timer=globalThis.setTimeout(()=>{
      failed();
      // Release the stalled request. An explicit retry still uses the same URL.
      image.removeAttribute('src');
    },VIEWER_IMAGE_TIMEOUT_MS);
    image.src=src;
    if(image.complete){if(image.naturalWidth>0)ready();else failed();}
  };
  retry.addEventListener('click',()=>{
    if(!src||frame.dataset.state!=='error'||!frame.isConnected)return;
    startAttempt();
  });
  image.addEventListener?.('load',ready);
  image.addEventListener?.('error',failed);
  frame.append(image,fallback,retry);
  viewerFrameDisposers.set(frame,()=>{
    disposed=true;cancelTimer();
    image.removeEventListener?.('load',ready);
    image.removeEventListener?.('error',failed);
    if(frame.dataset.state==='loading')image.removeAttribute('src');
  });
  // Register listeners before the first request; cached images can already be complete.
  startAttempt();
  if(label){
    const caption=documentLike.createElement('figcaption');
    caption.textContent=label;
    frame.append(caption);
  }
  return frame;
}

function ensureExerciseMediaViewer(documentLike=globalThis.document){
  if(!documentLike?.body)return null;
  if(viewerState.dialog?.isConnected)return viewerState.dialog;

  const dialog=documentLike.createElement('dialog');
  dialog.className='iberfit-dialog m26-exercise-media-viewer-dialog';
  dialog.setAttribute('aria-labelledby','m26-exercise-media-viewer-title');
  dialog.setAttribute('aria-describedby','m26-exercise-media-viewer-description');

  const shell=documentLike.createElement('div');
  shell.className='m26-exercise-media-viewer-shell';

  const header=documentLike.createElement('header');
  header.className='m26-exercise-media-viewer-head';

  const copy=documentLike.createElement('div');
  const eyebrow=documentLike.createElement('p');
  eyebrow.className='m26-eyebrow';
  eyebrow.textContent=iberfitTranslate('media.viewer.title');
  eyebrow.dataset.exerciseMediaViewerEyebrow='';
  const title=documentLike.createElement('h2');
  title.id='m26-exercise-media-viewer-title';
  title.dataset.exerciseMediaViewerTitle='';
  const description=documentLike.createElement('p');
  description.id='m26-exercise-media-viewer-description';
  description.className='m26-exercise-media-viewer-description';
  description.textContent=iberfitTranslate('media.viewer.description');
  copy.append(eyebrow,title,description);

  const close=documentLike.createElement('button');
  close.type='button';
  close.className='m26-icon-button m26-exercise-media-viewer-close';
  close.setAttribute('aria-label',iberfitTranslate('media.viewer.close'));
  close.dataset.exerciseMediaViewerClose='';
  close.textContent='×';
  header.append(copy,close);

  const body=documentLike.createElement('div');
  body.className='iberfit-dialog-body m26-exercise-media-viewer-body';
  body.dataset.exerciseMediaViewerBody='';

  shell.append(header,body);
  dialog.append(shell);
  documentLike.body.append(dialog);

  close.addEventListener('click',()=>closeExerciseMediaViewer());
  dialog.addEventListener('click',(event)=>{
    if(event.target===dialog)closeExerciseMediaViewer();
  });
  dialog.addEventListener('keydown',(event)=>{
    if(event.key==='Escape'&&typeof dialog.close!=='function')closeExerciseMediaViewer();
  });
  dialog.addEventListener('close',()=>{
    if(dialog.open)return;
    restoreViewerFocus();
    clearViewerBody(body);
  });

  viewerState.dialog=dialog;
  return dialog;
}

async function openExerciseMediaViewer(trigger){
  if(!trigger?.isConnected)return false;
  const documentLike=trigger.ownerDocument||globalThis.document;
  const request=++viewerRequest;
  pendingViewerTrigger?.removeAttribute?.('aria-busy');
  pendingViewerTrigger=trigger;
  trigger.setAttribute?.('aria-busy','true');
  try{await ensureExerciseMediaViewerStyle(documentLike);}catch{/* Native dialog remains available without enhanced styling. */}
  finally{if(request===viewerRequest){trigger.removeAttribute?.('aria-busy');pendingViewerTrigger=null;}}
  if(request!==viewerRequest||!trigger.isConnected)return false;

  const dialog=ensureExerciseMediaViewer(documentLike);
  if(!dialog)return false;
  const sourceImages=[...trigger.querySelectorAll?.('.m26-exercise-media-image')||[]];
  if(!sourceImages.length)return false;

  const title=dialog.querySelector('[data-exercise-media-viewer-title]');
  const body=dialog.querySelector('[data-exercise-media-viewer-body]');
  if(!title||!body)return false;
  title.textContent=trigger.getAttribute('data-exercise-media-name')||iberfitTranslate('media.viewer.exercise');
  // Dialog lives outside #app: refresh its own chrome on every open.
  dialog.querySelector('[data-exercise-media-viewer-eyebrow]').textContent=iberfitTranslate('media.viewer.title');
  dialog.querySelector('#m26-exercise-media-viewer-description').textContent=iberfitTranslate('media.viewer.description');
  dialog.querySelector('[data-exercise-media-viewer-close]').setAttribute('aria-label',iberfitTranslate('media.viewer.close'));
  clearViewerBody(body);
  body.dataset.frameCount=String(sourceImages.length);

  for(const [index,sourceImage] of sourceImages.entries()){
    const label=sourceImages.length===2?iberfitTranslate(index===0?'media.viewer.start':'media.viewer.end'):iberfitTranslate('media.viewer.title');
    body.append(viewerFrame(documentLike,sourceImage,label));
  }

  viewerState.opener=trigger;
  try{
    if(typeof dialog.showModal==='function'){
      if(!dialog.open)dialog.showModal();
    }else{
      dialog.setAttribute('open','');
    }
  }catch{
    closeExerciseMediaViewer();
    return false;
  }
  dialog.scrollTop=0;body.scrollTop=0;
  dialog.querySelector?.('[data-exercise-media-viewer-close]')?.focus?.({preventScroll:true});
  return true;
}

if(globalThis.customElements&&globalThis.HTMLElement&&!globalThis.customElements.get(VIEWER_TAG)){
  class ExerciseMediaViewerElement extends globalThis.HTMLElement{
    connectedCallback(){
      if(this.__iberfitViewerBound)return;
      this.__iberfitViewerBound=true;
      this.__iberfitViewerClick=(event)=>{
        const trigger=event.target?.closest?.('[data-exercise-media-open]');
        if(!trigger||!this.contains(trigger))return;
        event.preventDefault?.();
        void openExerciseMediaViewer(trigger);
      };
      this.addEventListener('click',this.__iberfitViewerClick);
    }
    disconnectedCallback(){
      if(this.__iberfitViewerClick)this.removeEventListener('click',this.__iberfitViewerClick);
      this.__iberfitViewerBound=false;
      if(pendingViewerTrigger&&this.contains(pendingViewerTrigger)){
        viewerRequest++;
        pendingViewerTrigger.removeAttribute?.('aria-busy');
        pendingViewerTrigger=null;
      }
      if(viewerState.opener&&this.contains(viewerState.opener))closeExerciseMediaViewer();
    }
  }
  globalThis.customElements.define(VIEWER_TAG,ExerciseMediaViewerElement);
}

export function exerciseMuscleGroupLabel(exercise={},manifest=null){
  const name=fold(exercise.name_es||exercise.name||'');
  const explicit=name.includes('abduccion')||name.includes('abductor')?'abductores':name.includes('aduccion')||name.includes('aductor')?'aductores':null;
  const mapped=resolveExerciseMediaMetadata(manifest,exercise.id)?.muscle_group;
  const raw=explicit||mapped||exercise.primary_muscles?.[0]||exercise.pattern||exercise.intent||'Otros';
  const key=fold(raw).replace(/\s+/g,'_');
  return MUSCLE_LABELS[key]||String(raw||'Otros');
}

export function renderExerciseMediaCredit({compact=false,attribution=REPDB_MEDIA_ATTRIBUTION}={}){
  if(!attribution?.url)return '';
  const label=attribution.label||attribution.text||'Fuente visual';
  return `<p class="m26-exercise-media-credit${compact?' is-compact':''}">Datos e ilustraciones de ejercicios: <a href="${e(attribution.url)}" target="_blank" rel="noopener noreferrer">${e(label)}</a></p>`;
}


const MEDIA_CHOICE_TAG='m26-exercise-media-choice';
export function selectExerciseMediaMode(host,mode){
  if(!['image','video','both'].includes(mode))return false;
  const image=host.querySelector('[data-exercise-choice-image]');
  const panel=host.querySelector('[data-exercise-choice-video]');
  const template=host.querySelector('template[data-exercise-choice-template]');
  if(!panel||!template||((mode==='image'||mode==='both')&&!image))return false;
  if(image)image.hidden=mode==='video';
  if(mode==='image'){
    const video=panel.querySelector('video');
    stopExerciseVideo(video);
    panel.replaceChildren();
    panel.hidden=true;
  }else{
    if(!panel.querySelector('video'))panel.append(template.content.cloneNode(true));
    panel.hidden=false;
  }
  for(const button of host.querySelectorAll('[data-exercise-media-mode]')){
    button.setAttribute('aria-pressed',String(button.dataset.exerciseMediaMode===mode));
  }
  return true;
}
if(globalThis.customElements&&globalThis.HTMLElement&&!globalThis.customElements.get(MEDIA_CHOICE_TAG)){
  class ExerciseMediaChoiceElement extends globalThis.HTMLElement{
    connectedCallback(){
      if(this.__iberfitMediaChoiceClick)return;
      this.__iberfitMediaChoiceClick=event=>{
        const button=event.target?.closest?.('[data-exercise-media-mode]');
        if(!button||!this.contains(button))return;
        selectExerciseMediaMode(this,button.dataset.exerciseMediaMode);
      };
      this.addEventListener('click',this.__iberfitMediaChoiceClick);
      // Restore only an explicit, caller-scoped selection. Video remains manual and preload-free.
      const initialMode=this.getAttribute('data-exercise-media-initial-mode');
      if(initialMode==='video'||initialMode==='both')selectExerciseMediaMode(this,initialMode);
    }
    disconnectedCallback(){
      this.removeEventListener('click',this.__iberfitMediaChoiceClick);
      this.__iberfitMediaChoiceClick=null;
      stopExerciseVideo(this.querySelector('video'));
    }
  }
  globalThis.customElements.define(MEDIA_CHOICE_TAG,ExerciseMediaChoiceElement);
}

function renderExerciseMediaChoice({visual,video,guidance,exerciseId,initialMode}){
  const modes=visual?[['image','Imagen'],['video','Vídeo'],['both','Ambos']]:[['video','Ver vídeo']];
  const controls=modes.map(([mode,label])=>`<button type="button" data-exercise-media-mode="${mode}" aria-pressed="${mode==='image'}">${label}</button>`).join('');
  const restore=modes.some(([mode])=>mode===initialMode)&&initialMode!=='image'?` data-exercise-media-initial-mode="${e(initialMode)}"`:'';
  return `<${MEDIA_CHOICE_TAG} class="m26-exercise-media-experience" data-exercise-media-experience="${e(exerciseId)}"${restore}><div class="m26-exercise-media-choice-controls" role="group" aria-label="Demostración del ejercicio">${controls}</div>${visual?`<div data-exercise-choice-image>${visual}</div>`:''}<div data-exercise-choice-video hidden></div><template data-exercise-choice-template>${video}</template>${guidance}</${MEDIA_CHOICE_TAG}>`;
}

export function renderExerciseMedia({
  manifest,
  exercise,
  exerciseId=exercise?.id,
  role='client',
  compact=false,
  showCredit=false,
  showQuality=false,
  fallback=true,
  priority=!compact,
  enableViewer=false,
  selectable=!compact||enableViewer,
  initialMode=null,
}={}){
  const media=resolveExerciseMedia(manifest,exerciseId,{role});
  const experience=resolveExerciseMediaExperience(manifest,exerciseId,{role});
  const name=exerciseDisplayName(exercise);

  if(!media&&!experience){
    if(!fallback)return '';
    return `<div class="m26-exercise-media-fallback${compact?' is-compact':''}" role="img" aria-label="Sin referencia visual validada para ${e(name)}"><span>Sin referencia visual</span><small>Consulta la ejecución escrita</small></div>`;
  }

  let visual='';
  if(media){
    const labels=media.mode==='start_peak'
      ?['Posición inicial','Posición final']
      :['Referencia visual'];
    const imageLoading=priority
      ?'loading="eager" fetchpriority="high"'
      :compact
        ?'loading="lazy" fetchpriority="low"'
        :'loading="lazy"';

    const frames=media.images.map((src,index)=>`<span class="m26-exercise-media-frame"><img class="m26-exercise-media-image" src="${e(src)}" alt="${e(`${name} · ${labels[index]||'referencia visual'}`)}" ${imageLoading} decoding="async"><small>${e(labels[index]||'Referencia')}</small></span>`).join('');
    const frameGroup=`<div class="m26-exercise-media-frames">${frames}</div>`;
    const interactiveFrames=enableViewer
      ?`<${VIEWER_TAG}><button type="button" class="m26-exercise-media-open" data-exercise-media-open aria-haspopup="dialog" data-exercise-media-name="${e(name)}" aria-label="Ver ${e(name)} en grande">${frameGroup}<span class="m26-exercise-media-open-label" aria-hidden="true">Ver en grande</span></button></${VIEWER_TAG}>`
      :frameGroup;

    const quality=showQuality&&media.quality.startsWith('C')
      ?'<p class="m26-exercise-media-quality" role="status">Referencia visual pendiente de validación individual por el entrenador.</p>'
      :'';

    const credit=showCredit?renderExerciseMediaCredit({compact,attribution:media.attribution}):'';
    visual=`<figure class="m26-exercise-media${compact?' is-compact':''}" data-exercise-media="${e(exerciseId)}" data-exercise-media-source="${e(media.provider||'')}">${interactiveFrames}${quality}${credit}</figure>`;
  }

  if(!experience)return visual;
  // Thumbnail-only consumers include exercise-add buttons. Never nest a
  // player or another button inside those controls, nor fetch future videos.
  if(!selectable)return visual;

  const video=experience.video
    ?renderNativeExerciseVideo({video:experience.video,title:experience.title,alt:experience.alt,provenance:experience.provenance})
    :'';
  const guidance=renderExerciseTechnicalGuidance(experience);
  if(video)return renderExerciseMediaChoice({visual,video,guidance,exerciseId,initialMode});
  return `<div class="m26-exercise-media-experience" data-exercise-media-experience="${e(exerciseId)}">${visual}${guidance}</div>`;
}

// SIGNATURE: schematic anatomical regions, never EMG or inferred recruitment.
// Exact catalogue aliases only; broad or deep muscle labels stay in the text.
const ANATOMY_REGIONS=Object.freeze({
  pectoral:['chest'],pectorales:['chest'],
  biceps:['biceps'],triceps:['triceps'],
  deltoides:['shoulder-front','shoulder-back'], 'deltoides anterior':['shoulder-front'], 'deltoides posterior':['shoulder-back'],
  cuadriceps:['quad'],isquiotibiales:['hamstring'],aductores:['adductor'],
  gluteos:['glute'],gluteo:['glute'],
  'dorsal ancho':['lat'],dorsales:['lat'],
  gemelos:['calf'],pantorrilla:['calf'],pantorrillas:['calf'],
  abdominales:['abdomen'],oblicuos:['oblique']
});
const ANATOMY_SHAPES=Object.freeze({
  front:Object.freeze({
    chest:'M48 53 Q57 47 69 52 L69 77 Q54 82 43 71 Z',
    'shoulder-front':'M47 49 Q32 48 29 66 L41 72 L48 57 Z',
    biceps:'M30 72 Q25 88 25 103 L36 106 L42 76 Z',
    abdomen:'M60 82 L69 81 L69 119 L59 115 Z',
    oblique:'M44 79 L57 83 L56 113 L48 120 L42 102 Z',
    quad:'M48 145 L60 149 L65 171 L58 204 L44 200 L43 176 Z',
    adductor:'M62 148 L69 151 L66 183 L61 197 L60 173 Z'
  }),
  back:Object.freeze({
    'shoulder-back':'M48 49 Q32 48 29 66 L41 73 L48 57 Z',
    triceps:'M30 73 L41 75 L37 104 L25 106 Q24 90 30 73 Z',
    lat:'M44 72 L67 61 L67 105 L50 120 L43 99 Z',
    glute:'M48 122 Q60 117 69 123 L69 145 Q55 156 45 145 Z',
    hamstring:'M46 151 L59 151 L65 159 L60 201 L45 204 L42 179 Z',
    calf:'M46 217 Q58 209 61 222 L56 250 L50 260 L43 243 Z'
  })
});
const ANATOMY_OUTLINE='M59 11 Q70 3 81 11 Q90 20 85 35 L79 43 L79 49 Q96 46 106 58 L113 86 L119 114 L124 140 L122 154 L115 156 L110 144 L107 119 L99 94 L97 82 L94 104 L92 119 L98 144 L98 174 L94 208 L97 230 L91 263 L96 276 L94 282 L77 282 L76 270 L79 234 L76 207 L70 159 L64 207 L61 234 L64 270 L63 282 L46 282 L44 276 L49 263 L43 230 L46 208 L42 174 L42 144 L48 119 L46 104 L43 82 L41 94 L33 119 L30 144 L25 156 L18 154 L16 140 L21 114 L27 86 L34 58 Q44 46 61 49 L61 43 L55 35 Q50 20 59 11 Z';
export function exerciseAnatomyRegions(exercise={},role='coach'){
  const groups=values=>new Set((Array.isArray(values)?values:[]).flatMap(value=>{
    const key=fold(value);
    return Object.hasOwn(ANATOMY_REGIONS,key)?ANATOMY_REGIONS[key]:[];
  }));
  const primary=groups(exercise.primary_muscles);
  const secondary=role==='client'?new Set():groups(exercise.secondary_muscles);
  for(const key of primary)secondary.delete(key);
  return {primary:[...primary],secondary:[...secondary]};
}
export function exerciseAnatomyViewStates(regions,view='front'){
  const shapes=ANATOMY_SHAPES[view==='back'?'back':'front'];
  const keys=Object.keys(shapes);
  return {
    primary:keys.some(key=>regions.primary.includes(key)),
    secondary:keys.some(key=>!regions.primary.includes(key)&&regions.secondary.includes(key)),
  };
}
const ANATOMY_REGION_NAMES=Object.freeze({
  chest:'Pectoral','shoulder-front':'Deltoides anterior',biceps:'Bíceps',
  abdomen:'Abdominales',oblique:'Oblicuos',quad:'Cuádriceps',adductor:'Aductores',
  'shoulder-back':'Deltoides posterior',triceps:'Tríceps',lat:'Dorsal ancho',
  glute:'Glúteos',hamstring:'Isquiotibiales',calf:'Pantorrilla',
});
/** Only identified catalogue groups can be explored; neutral regions never masquerade as evidence. */
export function exerciseAnatomyRegionOptions(regions,view='front'){
  const primary=new Set(Array.isArray(regions?.primary)?regions.primary:[]);
  const secondary=new Set(Array.isArray(regions?.secondary)?regions.secondary:[]);
  return Object.freeze(Object.keys(ANATOMY_SHAPES[view==='back'?'back':'front'])
    .flatMap(key=>primary.has(key)||secondary.has(key)?[Object.freeze({
      key,label:ANATOMY_REGION_NAMES[key],state:primary.has(key)?'primary':'secondary',
    })]:[]));
}
export function renderExerciseAnatomySvg(regions,view='front'){
  const shapes=ANATOMY_SHAPES[view==='back'?'back':'front'];
  const paths=Object.entries(shapes).map(([key,d])=>{
    const state=regions.primary.includes(key)?'primary':regions.secondary.includes(key)?'secondary':'neutral';
    return '<g data-anatomy-region="'+key+'" data-anatomy-state="'+state+'"><path d="'+d+'"/><path transform="translate(140 0) scale(-1 1)" d="'+d+'"/></g>';
  }).join('');
  return '<svg viewBox="0 0 140 290" width="140" height="290" aria-hidden="true" focusable="false" class="m26-anatomy-svg"><path class="m26-anatomy-outline" d="'+ANATOMY_OUTLINE+'"/>'+paths+'</svg>';
}
function renderExerciseAnatomyDisclosure(item,role){
  const regions=exerciseAnatomyRegions(item,role);
  if(!regions.primary.length&&!regions.secondary.length)return '';
  return '<details class="m26-anatomy-disclosure"><summary>Explorar mapa muscular</summary><m26-exercise-anatomy data-anatomy-regions="'+e(JSON.stringify(regions))+'"></m26-exercise-anatomy></details>';
}
if(globalThis.customElements&&globalThis.HTMLElement&&!globalThis.customElements.get('m26-exercise-anatomy')){
  class ExerciseAnatomyElement extends globalThis.HTMLElement{
    connectedCallback(){
      this.disclosure=this.parentElement;
      this.onToggle=()=>{if(this.disclosure?.open&&!this.firstElementChild)this.mount();};
      this.disclosure?.addEventListener('toggle',this.onToggle);
      this.onToggle();
    }
    disconnectedCallback(){
      this.disclosure?.removeEventListener('toggle',this.onToggle);
      cancelM26NodeAnimation(this.querySelector?.('.m26-anatomy-figure'));
      this.disclosure=null;
    }
    mount(){
      let regions;
      try{regions=JSON.parse(this.getAttribute('data-anatomy-regions'));}catch{return;}
      if(!Array.isArray(regions?.primary)||!Array.isArray(regions?.secondary))return;
      const front=Object.keys(ANATOMY_SHAPES.front);
      const initial=[...regions.primary,...regions.secondary].some(key=>front.includes(key))?'front':'back';
      const tx=value=>iberfitSurfaceTranslate(value);
      this.innerHTML='<div class="m26-anatomy-controls"><button type="button" data-anatomy-view="front" aria-pressed="false">Vista anterior</button><button type="button" data-anatomy-view="back" aria-pressed="false">Vista posterior</button></div><div class="m26-anatomy-explorer"><div class="m26-anatomy-figure"></div><div class="m26-anatomy-regions" role="group" aria-label="'+e(tx('Grupos musculares de esta vista'))+'"></div></div><div class="m26-anatomy-legend" role="status" aria-atomic="true"></div><p class="m26-data-footnote">Esquema orientativo según el catálogo. No mide activación muscular. Consulta también la descripción del ejercicio.</p>';
      const figure=this.querySelector('.m26-anatomy-figure');
      const legend=this.querySelector('.m26-anatomy-legend');
      const regionControls=this.querySelector('.m26-anatomy-regions');
      const buttons=[...this.querySelectorAll('[data-anatomy-view]')];
      let currentView=null,selectedRegion=null;
      const focusRegion=key=>{
        selectedRegion=selectedRegion===key?null:key;
        // Retain actual primary/secondary classifications; "focus" is merely an exploration state.
        for(const node of figure.querySelectorAll('[data-anatomy-region]')){
          node.setAttribute('data-anatomy-focus',selectedRegion===null?'all':node.dataset.anatomyRegion===selectedRegion?'selected':'other');
        }
        for(const button of regionControls.querySelectorAll('[data-anatomy-select-region]')){
          button.setAttribute('aria-pressed',String(button.dataset.anatomySelectRegion===selectedRegion));
        }
      };
      const select=view=>{
        if(!['front','back'].includes(view)||view===currentView)return;
        const changed=currentView!==null;
        currentView=view;selectedRegion=null;
        figure.innerHTML=renderExerciseAnatomySvg(regions,view);
        const visible=exerciseAnatomyViewStates(regions,view);
        legend.innerHTML=(visible.primary?'<span data-anatomy-state="primary">Principal</span>':'')+
          (visible.secondary?'<span data-anatomy-state="secondary">Secundario</span>':'')+
          (!visible.primary&&!visible.secondary?'<p class="m26-anatomy-view-empty">No hay grupos musculares destacados en esta vista.</p>':'');
        const options=exerciseAnatomyRegionOptions(regions,view);
        regionControls.hidden=!options.length;
        regionControls.innerHTML=options.map(option=>'<button type="button" data-anatomy-select-region="'+e(option.key)+'" data-anatomy-state="'+option.state+'" aria-pressed="false"><strong>'+e(tx(option.label))+'</strong><small>'+e(tx(option.state==='primary'?'Principal':'Secundario'))+'</small></button>').join('');
        for(const button of regionControls.querySelectorAll('[data-anatomy-select-region]')){
          button.addEventListener('click',()=>focusRegion(button.dataset.anatomySelectRegion));
        }
        for(const button of buttons)button.setAttribute('aria-pressed',String(button.dataset.anatomyView===view));
        if(changed)animateM26Node(figure,'status');
      };
      for(const button of buttons)button.addEventListener('click',()=>select(button.dataset.anatomyView));
      select(initial);
    }
  }
  globalThis.customElements.define('m26-exercise-anatomy',ExerciseAnatomyElement);
}

export function renderLibraryExerciseCard(item,manifest,{role='coach'}={}){
  const searchText=[
    ...exerciseSearchNames(item),item.pattern,item.equipment,item.difficulty,item.intent,
    ...(item.primary_muscles||[]),
    ...(item.secondary_muscles||[]),
    ...(item.tags||[]),
    ...(item.aliases||[]),
  ].join(' ').toLowerCase();

  const media=renderExerciseMedia({
    manifest,
    exercise:item,
    role,
    compact:true,
    showQuality:role!=='client',
    fallback:true,
    enableViewer:true,
  });

  const instructions=(item.instructions_es||item.cues||[]).slice(0,6);
  const precautions=(item.precautions||[]).slice(0,4);
  const primary=(item.primary_muscles||[]).join(' · ')||exerciseMuscleGroupLabel(item,manifest);
  const secondary=(item.secondary_muscles||[]).join(' · ');
  const measurement=exerciseMeasurementProfile(item);
  const metricNames={
    strength:'Repeticiones · carga opcional · RPE',
    isometric:'Tiempo de sostén · carga opcional',
    endurance:'Distancia · duración · intensidad',
    intervals:'Intervalos · trabajo · recuperación',
    carry:'Metros · tiempo · carga',
    mobility:'Movilidad · tiempo · control',
    power:'Repeticiones · potencia · descanso',
  };
  const units=metricNames[measurement.kind]||(item.units||[]).join(' · ');
  const facts=(role==='client'
    ?[
      item.equipment?`<span><strong>Material</strong>${e(item.equipment)}</span>`:'',
      units?`<span><strong>Registro</strong>${e(units)}</span>`:'',
    ]
    :[
      item.difficulty?`<span><strong>Dificultad</strong>${e(item.difficulty)}</span>`:'',
      item.pattern?`<span><strong>Patrón</strong>${e(item.pattern)}</span>`:'',
      item.equipment?`<span><strong>Material</strong>${e(item.equipment)}</span>`:'',
      item.intent?`<span><strong>Objetivo</strong>${e(item.intent)}</span>`:'',
      units?`<span><strong>Registro</strong>${e(units)}</span>`:'',
    ]).filter(Boolean).join('');
  const detailLabel=role==='client'?'Cómo hacerlo':'Protocolo y detalles';
  const detail=`<details class="m26-library-details"><summary><span>${detailLabel}</span><span class="m26-library-details-action" aria-hidden="true"></span></summary><div class="m26-library-details-panel"><div class="m26-library-facts">${facts}</div><p><strong>Músculos principales:</strong> ${e(primary)}</p>${role!=='client'&&secondary?`<p><strong>Músculos secundarios:</strong> ${e(secondary)}</p>`:''}${renderExerciseAnatomyDisclosure(item,role)}${instructions.length?`<h4>Ejecución</h4><ol>${instructions.map((line)=>`<li>${e(line)}</li>`).join('')}</ol>`:'<p class="m26-notice is-warning">Este ejercicio necesita un protocolo de ejecución más detallado antes de utilizarse con clientes.</p>'}${precautions.length?`<p><strong>Precauciones:</strong> ${e(precautions.join(' · '))}</p>`:'<p><strong>Precauciones:</strong> Detener ante dolor, mareo o pérdida de control técnico.</p>'}</div></details>`;

  const adminMeasurement=role==='admin'
    ?`<form data-exercise-measurement-form data-exercise-id="${e(item.id)}" data-expected-revision="${e(item.measurementProfileRevision??0)}">
      <label>Perfil de registro del ejercicio
      <select name="measurementProfile">
        <option value=""${!item.measurement_profile?' selected':''}>Detección automática (${e(measurement.kind)})</option>
        ${[
          ['strength','Fuerza · repeticiones y carga'],
          ['isometric','Isométrico · tiempo'],
          ['endurance','Resistencia · distancia y duración'],
          ['intervals','Intervalos · trabajo y recuperación'],
          ['carry','Transporte · metros y carga'],
          ['mobility','Movilidad · rango y control'],
          ['power','Potencia · repeticiones de calidad'],
        ].map(([value,label])=>`<option value="${value}"${item.measurement_profile===value?' selected':''}>${e(label)}</option>`).join('')}
      </select></label>
      <p class="m26-data-footnote">Define qué indicadores tienen prioridad en planificación y registro. El historial anterior se conserva. Solo Admin puede guardar cambios.</p>
      <button type="submit" class="m26-primary-action">Guardar perfil de registro</button>
      <p class="m26-data-footnote" data-exercise-measurement-status role="status" aria-live="polite"></p>
    </form>`:'';
  const adminRename=role==='admin'
    ?`<details class="m26-library-details m26-library-admin-edit">
        <summary><span>Editar nombre global y perfil de registro</span><span class="m26-library-details-action" aria-hidden="true"></span></summary>
        <div class="m26-library-details-panel">
          <form data-exercise-rename-form data-exercise-id="${e(item.id)}" data-expected-revision="${e(item.revision||0)}">
            <label>
              Nombre canónico en español
              <input name="nameEs" value="${e(item.name_es||'')}" minlength="2" maxlength="160" autocomplete="off" required>
            </label>
            <p class="m26-data-footnote">El ID del ejercicio permanece estable. IBERFIT actualizará el nombre global y generará automáticamente inglés, francés y portugués antes de confirmar el cambio.</p>
            <div class="m26-inline-actions">
              <button type="submit" class="m26-primary-action">Guardar nombre global</button>
            </div>
            <p class="m26-data-footnote" data-exercise-rename-status role="status" aria-live="polite"></p>
          </form>
          ${adminMeasurement}
        </div>
      </details>`
    :'';

  const subtitle=role==='client'
    ?e(item.equipment||'Sin material')
    :`${e(item.pattern||'Patrón por definir')} · ${e(item.equipment||'Sin material')}`;

  return `<article class="m26-library-card" data-library-text="${e(searchText)}" data-library-difficulty="${e(item.difficulty||'')}" data-library-intent="${e(item.intent||'')}" data-exercise-id="${e(item.id)}">${media}<div class="m26-library-copy"><h3>${e(exerciseDisplayName(item))}</h3><p>${subtitle}</p><small>${e(primary)}</small>${detail}${adminRename}</div></article>`;
}

export function renderExerciseLibraryGroups(items=[],manifest,{role='coach'}={}){
  const groups=new Map();
  for(const item of items){
    const label=exerciseMuscleGroupLabel(item,manifest);
    if(!groups.has(label))groups.set(label,[]);
    groups.get(label).push(item);
  }

  const controller=renderLibraryFacetController(items,{role});
  const content=[...groups.entries()]
    .sort(([a],[b])=>a.localeCompare(b,'es',{sensitivity:'base'}))
    .map(([label,records])=>`<section class="m26-library-group" data-muscle-group="${e(label)}"><div class="m26-library-group-heading"><h3>${e(label)}</h3><span>${records.length} ${records.length===1?'ejercicio':'ejercicios'}</span></div><div class="m26-library-grid">${records.map((item)=>renderLibraryExerciseCard(item,manifest,{role})).join('')}</div></section>`)
    .join('');
  return `${controller}${content||'<p class="m26-empty-copy">No hay coincidencias.</p>'}`;
}
