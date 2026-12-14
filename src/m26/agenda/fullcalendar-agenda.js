import {appointmentStatusLabel} from '../domain/appointment.js';
import {appointmentModalityLabel} from '../domain/modality.js';

export const FULLCALENDAR_STANDARD_VERSION='7.0.2';
export const FULLCALENDAR_SOURCE_KIND='npm-registry-pinned-7.0.2';
export const RC62_AGENDA_TIME_ZONE='America/Santiago';

const ASSETS=Object.freeze({
  core:'/src/m26/vendor/fullcalendar-7.0.2/all.global.js',
  skeleton:'/src/m26/vendor/fullcalendar-7.0.2/skeleton.css',
  themeScript:'/src/m26/vendor/fullcalendar-7.0.2/monarch.global.js',
  themeCss:'/src/m26/vendor/fullcalendar-7.0.2/monarch.theme.css',
  palette:'/src/m26/vendor/fullcalendar-7.0.2/monarch.purple.css',
  locale:'/src/m26/vendor/fullcalendar-7.0.2/es.global.js',
});

const assetPromises=new WeakMap();

function text(value,max=240){
  return String(value??'').replace(/\s+/gu,' ').trim().slice(0,max);
}

function field(record,...keys){
  const body=record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)
    ?record.body
    :{};
  for(const key of keys){
    const value=record?.[key]??body?.[key];
    if(value!==undefined&&value!==null&&value!=='')return value;
  }
  return null;
}

function safeDate(value){
  const time=value?new Date(value).getTime():NaN;
  return Number.isFinite(time)?new Date(time).toISOString():null;
}

function safeClass(value){
  return text(value,80).toLowerCase().replace(/[^a-z0-9_-]+/gu,'-').replace(/^-+|-+$/gu,'');
}

const clockInSantiago=new Intl.DateTimeFormat('en-GB',{
  timeZone:RC62_AGENDA_TIME_ZONE,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',
});
const dayInSantiago=new Intl.DateTimeFormat('en-CA',{
  timeZone:RC62_AGENDA_TIME_ZONE,year:'numeric',month:'2-digit',day:'2-digit',
});
function agendaCivilDay(date){
  const parts=Object.fromEntries(dayInSantiago.formatToParts(date).map(part=>[part.type,part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
function agendaLocalHour(value){
  const date=value?new Date(value):null;
  if(!date||!Number.isFinite(date.getTime()))return null;
  const hour=Number(clockInSantiago.formatToParts(date).find((part)=>part.type==='hour')?.value);
  return Number.isInteger(hour)&&hour>=0&&hour<24?hour:null;
}
export function agendaVisibleHourWindow(events=[]){
  let min=6,max=22;
  for(const event of Array.isArray(events)?events:[]){
    const start=event?.start?new Date(event.start):null;
    const end=event?.end?new Date(event.end):null;
    const validInterval=start&&end&&Number.isFinite(start.getTime())&&
      Number.isFinite(end.getTime())&&end>start;
    const startDay=validInterval?agendaCivilDay(start):null;
    const endDay=validInterval?agendaCivilDay(end):null;
    const crossesDay=validInterval&&startDay!==endDay;
    const midnightEnd=crossesDay&&clockInSantiago.format(end)==='00:00:00'&&end.getUTCMilliseconds()===0;
    // A next-day midnight endpoint is exclusive; an interval extending
    // beyond it occupies the early hours as well as the preceding evening.
    if(crossesDay){
      max=24;
      const nextDay=new Date(Date.parse(startDay+'T00:00:00Z')+86400000);
      const endsAtNextMidnight=midnightEnd&&Number.isFinite(nextDay.getTime())&&nextDay.toISOString().slice(0,10)===endDay;
      if(!endsAtNextMidnight)min=0;
    }
    for(const [kind,value] of [['start',event?.start],['end',event?.end]]){
      const hour=agendaLocalHour(value);
      if(hour===null)continue;
      // End at next-day 00:00 is the previous day's 24:00 boundary.
      // Do not force the whole week to begin at 00:00 for that one endpoint.
      if(kind==='end'&&midnightEnd){max=24;continue;}
      if(hour<6)min=Math.min(min,Math.max(0,hour-1));
      if(hour>=22)max=Math.max(max,Math.min(24,hour+2));
    }
  }
  const clock=(hour)=>`${String(hour).padStart(2,'0')}:00:00`;
  return Object.freeze({slotMinTime:clock(min),slotMaxTime:clock(max)});
}

function agendaEventSignature(events){
  return JSON.stringify(events.map(({id,title,start,end,classNames})=>({
    id,title,start,end,classNames,
  })).sort((a,b)=>a.id.localeCompare(b.id)));
}

export function agendaRoleEligible(role){
  return text(role,40).toLowerCase()==='coach';
}

export function buildRc62AgendaEvents(records=[]){
  return Object.freeze(
    (Array.isArray(records)?records:[])
      .map((record)=>{
        const id=text(field(record,'id','entityId','entity_id'),160);
        const start=safeDate(field(record,'startAt','start_at','scheduledAt','scheduled_at','date'));
        const end=safeDate(field(record,'endAt','end_at'));
        if(!id||!start||!end||new Date(end).getTime()<=new Date(start).getTime())return null;
        const status=safeClass(field(record,'status','estado'))||'sin-estado';
        const modality=safeClass(field(record,'modality','modalidad'))||'sin-modalidad';
        return Object.freeze({
          id,
          title:text(field(record,'title','titulo','name','nombre')||'Sesión IBERFIT',180),
          start,
          end,
          classNames:Object.freeze([
            `m26-fc-status-${status}`,
            `m26-fc-modality-${modality}`,
          ]),
          extendedProps:Object.freeze({
            appointmentId:id,
            status,
            modality,
          }),
        });
      })
      .filter(Boolean)
  );
}

function addStyle(documentLike,path){
  if(documentLike.querySelector?.(`link[data-rc62-fullcalendar="${path}"]`))return;
  const link=documentLike.createElement('link');
  link.rel='stylesheet';
  link.href=path;
  link.dataset.rc62Fullcalendar=path;
  documentLike.head.append(link);
}

function addScript(documentLike,path,timeoutMs=8_000){
  return new Promise((resolve,reject)=>{
    let existing=documentLike.querySelector?.(`script[data-rc62-fullcalendar="${path}"]`);
    if(existing?.dataset?.failed==='true'){
      existing.remove?.();
      existing=null;
    }
    if(existing?.dataset?.loaded==='true'){resolve();return;}
    const script=existing||documentLike.createElement('script');
    let settled=false;
    let timer=null;
    const cleanup=()=>{
      if(timer!==null)clearTimeout(timer);
      script.removeEventListener?.('load',onLoad);
      script.removeEventListener?.('error',onError);
    };
    const fail=(reason)=>{
      if(settled)return;
      settled=true;
      cleanup();
      // A script that timed out or errored must not trap the next retry
      // waiting for a browser event that can never arrive.
      if(script.dataset)script.dataset.failed='true';
      script.remove?.();
      reject(new Error(reason));
    };
    const onLoad=()=>{
      if(settled)return;
      settled=true;
      cleanup();
      if(script.dataset)script.dataset.loaded='true';
      resolve();
    };
    const onError=()=>fail('M26_RC62_FULLCALENDAR_ASSET_FAILED');
    script.addEventListener?.('load',onLoad,{once:true});
    script.addEventListener?.('error',onError,{once:true});
    timer=setTimeout(()=>fail('M26_RC62_FULLCALENDAR_ASSET_TIMEOUT'),timeoutMs);
    if(existing)return;
    script.src=path;
    script.async=false;
    script.dataset.rc62Fullcalendar=path;
    try{documentLike.head.append(script);}catch{fail('M26_RC62_FULLCALENDAR_ASSET_FAILED');}
  });
}

export async function loadFullCalendarStandard({
  scope=globalThis,
  documentLike=globalThis.document,
  scriptTimeoutMs=8_000,
}={}){
  if(scope?.FullCalendar?.Calendar)return scope.FullCalendar;
  if(!documentLike?.createElement||!documentLike?.head)throw new Error('M26_RC62_FULLCALENDAR_DOCUMENT_REQUIRED');
  const owner=scope&&(typeof scope==='object'||typeof scope==='function')?scope:globalThis;
  const pending=assetPromises.get(owner);
  if(pending)return pending;
  const deadline=Math.max(20,Math.min(20_000,Number(scriptTimeoutMs)||8_000));
  const promise=(async()=>{
    addStyle(documentLike,ASSETS.skeleton);
    addStyle(documentLike,ASSETS.themeCss);
    addStyle(documentLike,ASSETS.palette);
    await addScript(documentLike,ASSETS.core,deadline);
    await addScript(documentLike,ASSETS.themeScript,deadline);
    await addScript(documentLike,ASSETS.locale,deadline);
    if(!scope?.FullCalendar?.Calendar)throw new Error('M26_RC62_FULLCALENDAR_UNAVAILABLE');
    return scope.FullCalendar;
  })();
  assetPromises.set(owner,promise);
  try{
    return await promise;
  }finally{
    // No fulfilled or rejected loader may be shared with another document
    // later; only parallel requests in the same context should deduplicate.
    if(assetPromises.get(owner)===promise)assetPromises.delete(owner);
  }
}

function fallbackCard(root,appointmentId){
  const id=text(appointmentId,160);
  if(!id)return null;
  for(const node of root?.querySelectorAll?.('[data-appointment-card]')||[]){
    if(String(node.getAttribute?.('data-appointment-card')||'')===id)return node;
  }
  return null;
}

// Keep the canonical appointment projection intact; add presentation labels
// only to the vendor's visible event title. No status inferred from colour,
// time elapsed or an imported wearable activity.
export function agendaEventDisplayTitle(event){
  const status=appointmentStatusLabel(event?.extendedProps?.status);
  const modality=appointmentModalityLabel(event?.extendedProps?.modality);
  return [text(event?.title,180)||'Sesión IBERFIT',status,modality].join(' · ');
}
function displayEvents(events){
  return events.map(event=>({...event,title:agendaEventDisplayTitle(event)}));
}

export function fullCalendarCoachOptions({
  events=[],
  compact=false,
  initialDate=null,
  onAppointmentFocus=()=>{},
}={}){
  const window=agendaVisibleHourWindow(events);
  const validatedDate=initialDate&&safeDate(initialDate);
  return Object.freeze({
    initialView:compact?'timeGridDay':'timeGridWeek',
    ...(validatedDate?{initialDate:validatedDate}:{}),
    locale:'es',
    timeZone:RC62_AGENDA_TIME_ZONE,
    themeSystem:'monarch',
    firstDay:1,
    allDaySlot:false,
    nowIndicator:true,
    expandRows:true,
    height:'auto',
    slotMinTime:window.slotMinTime,
    slotMaxTime:window.slotMaxTime,
    editable:false,
    selectable:false,
    eventStartEditable:false,
    eventDurationEditable:false,
    eventInteractive:true,
    navLinks:false,
    headerToolbar:Object.freeze({
      left:'prev,next today',
      center:'title',
      right:'timeGridWeek,timeGridDay',
    }),
    buttonText:Object.freeze({
      today:'Hoy',
      week:'Semana',
      day:'Día',
    }),
    events:displayEvents(events),
    eventClick(info){
      info?.jsEvent?.preventDefault?.();
      onAppointmentFocus(info?.event?.id||info?.event?.extendedProps?.appointmentId||'');
    },
  });
}

export function createRc62AgendaCalendarController({
  root,
  store,
  scope=globalThis,
}={}){
  if(!root?.querySelector||!store?.getState)throw new Error('M26_RC62_AGENDA_CONTEXT_REQUIRED');

  let observer=null;
  let mediaQuery=null;
  let compactMediaQuery=null;
  let calendar=null;
  let calendarHost=null;
  let generation=0;
  let mounted=false;
  let lastEventSignature=null;
  let pendingCalendarHost=null;
  let pendingCalendarSignature=null;
  let lastCalendarDate=null;
  let failedHost=null;
  let failedSignature=null;
  let refreshQueued=false;
  let scheduleGeneration=0;

  function destroyCalendar(){
    generation++;
    pendingCalendarHost=null;
    pendingCalendarSignature=null;
    try{
      const displayed=calendar?.getDate?.();
      const date=safeDate(displayed);
      if(date)lastCalendarDate=date;
    }catch{}
    try{calendar?.destroy?.();}catch{}
    calendar=null;
    calendarHost=null;
    lastEventSignature=null;
  }

  function showFallback(host,signature){
    failedHost=host;
    failedSignature=signature;
    try{
      host.dataset.calendarStatus='fallback';
      const doc=host.ownerDocument||root.ownerDocument||scope?.document;
      if(!doc?.createElement||!host.replaceChildren)return;
      const panel=doc.createElement('div');
      panel.className='m45-agenda-fallback';
      panel.setAttribute('role','status');
      const description=doc.createElement('p');
      description.textContent='No pudimos mostrar el calendario visual. La lista de citas sigue disponible.';
      const button=doc.createElement('button');
      button.type='button';
      button.className='m26-primary-action';
      button.dataset.rc62AgendaRetry='true';
      button.textContent='Reintentar calendario';
      panel.append(description,button);
      host.replaceChildren(panel);
    }catch{}
  }

  function desktopEligible(){
    try{
      const result=scope?.matchMedia?.('(min-width: 720px)');
      return !result||result.matches!==false;
    }catch{
      return true;
    }
  }

  async function refresh(){
    const state=store.getState();
    const role=text(state?.identity?.role,40).toLowerCase();
    const host=root.querySelector('[data-rc62-agenda-calendar]');
    if(!agendaRoleEligible(role)||!host||!desktopEligible()){
      destroyCalendar();
      failedHost=null;
      failedSignature=null;
      return;
    }

    const events=buildRc62AgendaEvents(state?.collections?.appointments||[]);
    const signature=agendaEventSignature(events);
    // A vendor failure must not schedule itself forever via MutationObserver.
    // Changed appointments, explicit retry or reconnect are recovery signals.
    if(failedHost===host&&failedSignature===signature)return;
    if(pendingCalendarHost===host&&pendingCalendarSignature===signature)return;
    if(calendar&&calendarHost===host){
      // FullCalendar mutates the DOM; without the signature fence, our own
      // MutationObserver can trigger an unbounded remove/re-add/render loop.
      if(lastEventSignature===signature)return;
      try{
        calendar.removeAllEvents?.();
        calendar.addEventSource?.(displayEvents(events));
        const window=agendaVisibleHourWindow(events);
        calendar.setOption?.('slotMinTime',window.slotMinTime);
        calendar.setOption?.('slotMaxTime',window.slotMaxTime);
        lastEventSignature=signature;
      }catch{
        // A partially updated third-party calendar must never leave a broken
        // overlay or runaway observer; the accessible appointment cards remain.
        destroyCalendar();
        showFallback(host,signature);
      }
      return;
    }

    destroyCalendar();
    const request=++generation;
    pendingCalendarHost=host;
    pendingCalendarSignature=signature;
    try{host.dataset.calendarStatus='loading';}catch{}
    try{
      const FullCalendar=await loadFullCalendarStandard({scope,documentLike:scope?.document||globalThis.document});
      if(request!==generation||host.isConnected===false)return;
      // A role/route switch can happen during the shared vendor load, before
      // the next scheduled observer refresh. Do not mount stale scoped data.
      const latest=store.getState();
      if(!mounted||!agendaRoleEligible(latest?.identity?.role)||root.querySelector('[data-rc62-agenda-calendar]')!==host||!desktopEligible())return;
      const latestEvents=buildRc62AgendaEvents(latest?.collections?.appointments||[]);
      if(agendaEventSignature(latestEvents)!==signature){
        scheduleRefresh();
        return;
      }
      const focusAppointment=(appointmentId)=>{
        const card=fallbackCard(root,appointmentId);
        // Calendar navigation must also reveal a historical card in the
        // native disclosure. Open only its containing agenda group.
        const group=card?.closest?.('details[data-coach-agenda-group]');
        if(group)group.open=true;
        card?.scrollIntoView?.({block:'center',behavior:'auto'});
        card?.focus?.({preventScroll:true});
      };
      calendar=new FullCalendar.Calendar(
        host,
        fullCalendarCoachOptions({
          events,
          compact:compactMediaQuery?.matches===true,
          initialDate:lastCalendarDate,
          onAppointmentFocus:focusAppointment,
        })
      );
      calendarHost=host;
      lastEventSignature=signature;
      calendar.render();
      failedHost=null;
      failedSignature=null;
      try{host.dataset.calendarStatus='ready';}catch{}
    }catch{
      if(request!==generation)return;
      try{calendar?.destroy?.();}catch{}
      calendar=null;
      calendarHost=null;
      lastEventSignature=null;
      showFallback(host,signature);
    }finally{
      if(request===generation){
        pendingCalendarHost=null;
        pendingCalendarSignature=null;
      }
    }
  }

  function scheduleRefresh(){
    if(!mounted||refreshQueued)return;
    refreshQueued=true;
    const request=++scheduleGeneration;
    const run=()=>{
      if(request!==scheduleGeneration)return;
      refreshQueued=false;
      if(mounted)void refresh();
    };
    if(typeof scope?.requestAnimationFrame==='function')scope.requestAnimationFrame(run);
    else queueMicrotask(run);
  }

  function onMediaChange(){scheduleRefresh();}
  function onRetry(event){
    if(!event?.target?.closest?.('[data-rc62-agenda-retry]'))return;
    event.preventDefault?.();
    failedHost=null;
    failedSignature=null;
    scheduleRefresh();
  }
  function onReconnect(){
    if(!failedHost)return;
    failedHost=null;
    failedSignature=null;
    scheduleRefresh();
  }
  function onCompactChange(){
    // View density is a construction-time option; recreate only on breakpoint
    // transition, never on each MutationObserver delivery.
    destroyCalendar();
    failedHost=null;
    failedSignature=null;
    scheduleRefresh();
  }

  return Object.freeze({
    mount(){
      if(mounted)return;
      try{
        mediaQuery=scope?.matchMedia?.('(min-width: 720px)')||null;
        compactMediaQuery=scope?.matchMedia?.('(max-width: 1099px)')||null;
        mediaQuery?.addEventListener?.('change',onMediaChange);
        compactMediaQuery?.addEventListener?.('change',onCompactChange);
      }catch{
        mediaQuery=null;
      }
      if(typeof scope?.MutationObserver==='function'){
        observer=new scope.MutationObserver(()=>scheduleRefresh());
        observer.observe(root,{childList:true,subtree:true});
      }
      mounted=true;
      root.addEventListener?.('click',onRetry);
      scope?.addEventListener?.('online',onReconnect);
      scheduleRefresh();
    },
    destroy(){
      if(!mounted)return;
      mounted=false;
      root.removeEventListener?.('click',onRetry);
      scope?.removeEventListener?.('online',onReconnect);
      scheduleGeneration++;
      refreshQueued=false;
      observer?.disconnect?.();
      observer=null;
      mediaQuery?.removeEventListener?.('change',onMediaChange);
      mediaQuery=null;
      compactMediaQuery?.removeEventListener?.('change',onCompactChange);
      compactMediaQuery=null;
      destroyCalendar();
      lastCalendarDate=null;
      failedHost=null;
      failedSignature=null;
    },
    refresh:()=>refresh(),
  });
}