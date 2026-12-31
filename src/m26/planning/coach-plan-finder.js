import {iberfitSurfaceTranslate as translate} from '../ui/i18n-surface.js';

const e=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
const t=value=>translate(value);
const tr=value=>e(t(value));
const text=(value,max=300)=>typeof value==='string'?value.trim().slice(0,max):'';
const fold=value=>text(value,20000).normalize('NFD').replace(/[\u0300-\u036f]/gu,'').toLowerCase().replace(/\s+/gu,' ').trim();
const STATES=new Set(['draft','review','approved','published','withdrawn','archived']);
const FILTERS=new Set(['all','draft','review','approved','published','retired']);
export const COACH_PLAN_FINDER_PAGE=8;
const recordSelector='[data-plan-finder-record]';
const selectedCards=new WeakMap();

export function filterCoachPlanRecords(records,{query='',status='all',page=0}={}){
  const q=fold(text(query,160)).split(' ').filter(Boolean);
  const filter=FILTERS.has(status)?status:'all';
  const matched=(Array.isArray(records)?records:[]).filter(r=>{
    if(!r||typeof r.search!=='string')return false;
    if(filter==='retired'?!['withdrawn','archived'].includes(r.status):filter!=='all'&&r.status!==filter)return false;
    return q.every(word=>r.search.includes(word));
  });
  const pages=Math.max(1,Math.ceil(matched.length/COACH_PLAN_FINDER_PAGE));
  const index=Number.isSafeInteger(page)?Math.max(0,Math.min(pages-1,page)):0;
  return Object.freeze({total:matched.length,page:index,pages,records:Object.freeze(matched.slice(index*COACH_PLAN_FINDER_PAGE,(index+1)*COACH_PLAN_FINDER_PAGE))});
}

// One index of the exact already-projected cards, including inert history.
// No raw source records, credentials, notes, mutation commands or new queries.
export function collectCoachPlanRecords(scope){
  const list=[];
  function add(card,batch=null){
    const heading=card.querySelector('.m26-publication-card-main h3,header h3');
    const dateNode=card.querySelector('.m26-publication-card-main p.m26-eyebrow');
    const statusNode=card.querySelector('.m26-publication-card-main .m26-badge');
    if(!heading)return;
    const title=text(heading.textContent,180),date=text(dateNode?.textContent||card.dataset.planFinderDateLabel,180),statusLabel=text(t(statusNode?.textContent||card.dataset.planFinderLabel||''),150);
    const status=STATES.has(card.dataset.planFinderState)?card.dataset.planFinderState:'unknown';
    const visibleExercises=[...card.querySelectorAll('.m26-client-content-sections li strong,.m26-session-preview-exercise-body h5')].map(n=>text(n.textContent,120)).filter(Boolean);
    const search=fold([title,date,statusLabel,status,card.dataset.planFinderDate,...visibleExercises].filter(Boolean).join(' '));
    list.push(Object.freeze({card,batch,heading,title,date,statusLabel,status,search}));
  }
  // Active records are first, followed by historical and retired groups, in
  // their established display order. Hydrated batches remain indexable.
  for(const child of scope.querySelectorAll(recordSelector+',details[data-coach-planning-batch]')){
    if(child.matches(recordSelector)){
      if(!child.closest('details[data-coach-planning-batch]'))add(child);
      continue;
    }
    const template=child.querySelector(':scope > template[data-coach-planning-template]');
    const target=child.querySelector(':scope > [data-coach-planning-content]');
    const content=template?.content||target;
    for(const card of content?.querySelectorAll(recordSelector)||[])add(card,child);
  }
  return Object.freeze(list);
}

// Same lazy hydration function used by the application's existing toggle
// delegation. Move the actual card, never clone controls or duplicate IDs.
export function hydrateCoachPlanningBatchOnToggle(event){
  const batch=event?.target;
  if(batch?.tagName!=='DETAILS'||batch?.open!==true||!batch.hasAttribute?.('data-coach-planning-batch'))return false;
  const template=batch.querySelector?.(':scope > template[data-coach-planning-template]');
  const mount=batch.querySelector?.(':scope > [data-coach-planning-content]');
  if(!template?.content||!mount)return false;
  mount.append(template.content);template.remove();return true;
}
export function revealCoachPlanRecord(scope,record){
  if(!scope?.isConnected||!record?.card||!record.heading)return false;
  const {card,batch,heading}=record;
  if(batch){
    if(!scope.contains(batch))return false;
    batch.open=true;
    hydrateCoachPlanningBatchOnToggle({target:batch});
  }
  if(!scope.contains(card)||!card.contains(heading))return false;
  for(let node=card.parentElement;node&&node!==scope;node=node.parentElement)if(node.tagName==='DETAILS')node.open=true;
  const old=selectedCards.get(scope);if(old&&old!==card)old.removeAttribute?.('data-plan-finder-selected');
  card.setAttribute('data-plan-finder-selected','true');selectedCards.set(scope,card);
  heading.tabIndex=-1;
  try{heading.focus({preventScroll:true});}catch{heading.focus?.();}
  try{heading.scrollIntoView({block:'start',behavior:'instant'});}catch{heading.scrollIntoView?.({block:'start',behavior:'auto'});}
  return true;
}
export function renderCoachPlanFinder(entity,count,{publicationFilters=true}={}){
  if(count<3||!['session','planning'].includes(entity))return '';
  const label=entity==='planning'?'Buscar ciclos':'Buscar sesiones';
  const filters=[['all','Todas las etapas'],['draft','Borrador'],['review','En revisión'],['approved','Aprobado'],['published','Publicado'],['retired','Retirados o archivados']];
  return '<m26-coach-plan-finder class="m26-plan-finder" data-plan-finder-total="'+count+'" hidden>'+
    '<div class="m26-plan-finder-controls"><label>'+tr(label)+'<input type="search" maxlength="160" data-plan-finder-query autocomplete="off" placeholder="'+tr(publicationFilters?'Nombre, fecha o estado':'Nombre, fecha o ejercicio')+'"></label>'+
    (publicationFilters?'<label>'+tr('Estado de publicación')+'<select data-plan-finder-status>'+filters.map(([key,name])=>'<option value="'+key+'">'+tr(name)+'</option>').join('')+'</select></label>':'')+
    '<button type="button" data-plan-finder-clear>'+tr('Limpiar búsqueda')+'</button></div>'+
    '<p class="m26-plan-finder-count" data-plan-finder-count role="status" aria-live="polite"></p>'+
    '<div data-plan-finder-results hidden><ol class="m26-plan-finder-matches" data-plan-finder-list></ol>'+
    '<div class="m26-plan-finder-pages" data-plan-finder-pages hidden><button type="button" data-plan-finder-prev>'+tr('Anterior')+'</button><span data-plan-finder-page></span><button type="button" data-plan-finder-next>'+tr('Siguiente')+'</button></div></div>'+
    '</m26-coach-plan-finder>';
}

function register(){
  if(typeof globalThis.HTMLElement!=='function'||!globalThis.customElements||globalThis.customElements.get('m26-coach-plan-finder'))return;
  globalThis.customElements.define('m26-coach-plan-finder',class extends HTMLElement{
    connectedCallback(){
      // innerHTML inserts the finder before its sibling archive.
      const generation=(this._generation||0)+1;this._generation=generation;
      queueMicrotask(()=>{
        if(!this.isConnected||this._generation!==generation||this._cleanup)return;
        const scope=this.closest('[data-plan-finder-scope]');
        if(!scope)return;
        // Do not traverse the inert archive during initial route rendering.
        let records=null;
        const declaredTotal=Number(this.dataset.planFinderTotal);
        const query=this.querySelector('[data-plan-finder-query]'),status=this.querySelector('[data-plan-finder-status]'),clear=this.querySelector('[data-plan-finder-clear]');
        const count=this.querySelector('[data-plan-finder-count]'),results=this.querySelector('[data-plan-finder-results]'),list=this.querySelector('[data-plan-finder-list]');
        const pages=this.querySelector('[data-plan-finder-pages]'),pageLabel=this.querySelector('[data-plan-finder-page]'),prev=this.querySelector('[data-plan-finder-prev]'),next=this.querySelector('[data-plan-finder-next]');
        if(!query||!clear||!count||!results||!list||!pages||!pageLabel||!prev||!next)return;
        let page=0,last=null,frame=null,composition=false;
        const win=this.ownerDocument.defaultView;
        const refresh=()=>{
          frame=null;
          const filter=status?.value||'all';
          const active=Boolean(query.value.trim()||filter!=='all');
          results.hidden=!active;clear.disabled=!active;list.replaceChildren();
          if(!active){pages.hidden=true;count.textContent=(records?.length??declaredTotal)+' · '+t('Registros disponibles en esta lista');return;}
          records??=collectCoachPlanRecords(scope);
          last=filterCoachPlanRecords(records,{query:query.value,status:filter,page});
          page=last.page;count.textContent=last.total+' / '+records.length+' · '+t('Coincidencias en esta lista');
          if(!last.total){
            const li=this.ownerDocument.createElement('li');li.textContent=t('Sin coincidencias. Cambia la búsqueda o el estado.');list.append(li);
          }
          for(const record of last.records){
            const li=this.ownerDocument.createElement('li'),button=this.ownerDocument.createElement('button'),title=this.ownerDocument.createElement('strong'),meta=this.ownerDocument.createElement('small'),action=this.ownerDocument.createElement('span');
            button.type='button';button.className='m26-plan-finder-match';
            title.setAttribute('data-m26-user-content','');title.textContent=record.title;
            meta.textContent=[record.date,record.statusLabel].filter(Boolean).join(' · ');
            action.textContent=t('Ir al registro');
            button.append(title,meta,action);li.append(button);list.append(li);
            button.addEventListener('click',()=>{if(!revealCoachPlanRecord(scope,record))count.textContent=t('El registro ya no está disponible. Actualiza esta vista.');});
          }
          pages.hidden=last.pages<=1;pageLabel.textContent=(page+1)+' / '+last.pages;prev.disabled=page===0;next.disabled=page+1>=last.pages;
        };
        const cancel=()=>{if(frame!==null){win?.cancelAnimationFrame?.(frame);frame=null;}};
        const change=()=>{page=0;if(composition)return;cancel();if(typeof win?.requestAnimationFrame==='function')frame=win.requestAnimationFrame(refresh);else refresh();};
        const compositionStart=()=>{composition=true;cancel();};
        const compositionEnd=()=>{composition=false;change();};
        const reset=()=>{cancel();query.value='';if(status)status.value='all';page=0;refresh();query.focus();};
        const move=delta=>{cancel();page+=delta;refresh();if((delta<0&&prev.disabled)||(delta>0&&next.disabled))list.querySelector('button')?.focus({preventScroll:true});};
        const previous=()=>move(-1),following=()=>move(1);
        query.addEventListener('input',change);query.addEventListener('compositionstart',compositionStart);query.addEventListener('compositionend',compositionEnd);status?.addEventListener('change',change);clear.addEventListener('click',reset);prev.addEventListener('click',previous);next.addEventListener('click',following);
        this._cleanup=()=>{cancel();query.removeEventListener('input',change);query.removeEventListener('compositionstart',compositionStart);query.removeEventListener('compositionend',compositionEnd);status?.removeEventListener('change',change);clear.removeEventListener('click',reset);prev.removeEventListener('click',previous);next.removeEventListener('click',following);list.replaceChildren();};
        refresh();this.hidden=false;
      });
    }
    disconnectedCallback(){this._generation=(this._generation||0)+1;this._cleanup?.();this._cleanup=null;}
  });
}
register();
