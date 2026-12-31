import {intervalClockConfig,startIntervalClock,intervalClockView,settleIntervalClock,pauseIntervalClock,resumeIntervalClock,markIntervalRecovery,intervalTimeText} from './interval-clock.js';
const TEXT=Object.freeze({
  window:'Ventana EMOM',work:'Trabajo',recovery:'Recuperación',finished:'Tiempo completado',
  idle:'Reloj preparado',running:'Reloj en marcha',paused:'Reloj en pausa',suspended:'Reloj pausado al salir de la pantalla',
  invalid:'Revisa las rondas y los segundos. La duración total no puede superar 120 minutos.',
});
const escape=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');
const defaults=mode=>({mode,rounds:mode==='emom'?'10':'8',workSeconds:'30',restSeconds:'30'});
function scopeOf(context){
  const x=context?.execution,s=context?.session,a=context?.actor;
  const role=String(a?.role||'').trim().toLowerCase(),owner=String(a?.userId||'').trim();
  const id=String(x?.id||'').trim(),client=String(x?.clientId||'').trim(),sessionId=String(x?.sessionId||'').trim();
  if(!owner||!['coach','entrenador','client','cliente'].includes(role)||!id||!client||!sessionId||
    String(s?.id||'')!==sessionId||String(s?.clientId??s?.client_id??s?.body?.clientId??'')!==client||
    !['active','paused'].includes(x?.status)||!['clean','pending'].includes(x?.syncStatus))return null;
  if(['client','cliente'].includes(role)&&String(a?.clientId||'')!==client)return null;
  return JSON.stringify([owner,role,client,sessionId,id]);
}
function panelScope(execution){return JSON.stringify([String(execution?.clientId||''),String(execution?.sessionId||''),String(execution?.id||'')]);}
export function renderIntervalClock(execution){
  if(!execution?.id||!execution?.clientId||!execution?.sessionId||execution.status!=='active')return '';
  return `<details class="m26-interval-clock" data-session-interval-panel="${escape(panelScope(execution))}" hidden>
    <summary>Reloj de intervalos <span data-interval-summary aria-live="off"></span></summary>
    <div class="m26-interval-clock-body">
      <p class="m26-data-footnote">Marca el ritmo, no registra series ni modifica tu planificación. Se pausa al salir de la pantalla. Al recargar, debes iniciarlo de nuevo.</p>
      <fieldset data-interval-config>
        <legend>Configurar ritmo</legend>
        <label>Modalidad<select data-interval-field="mode"><option value="emom">EMOM · 60 s por ronda</option><option value="tabata">Tabata · 20 / 10 s</option><option value="custom">Trabajo y descanso</option></select></label>
        <label>Rondas<input data-interval-field="rounds" type="number" min="1" max="60" step="1" value="10" inputmode="numeric"></label>
        <div class="m26-interval-clock-custom" data-interval-custom hidden>
          <label>Trabajo (s)<input data-interval-field="workSeconds" type="number" min="5" max="600" step="1" value="30" inputmode="numeric"></label>
          <label>Descanso (s)<input data-interval-field="restSeconds" type="number" min="0" max="600" step="1" value="30" inputmode="numeric"></label>
        </div>
        <p class="m26-data-footnote"><span>Duración del reloj</span> · <strong data-interval-plan></strong></p>
      </fieldset>
      <div class="m26-interval-clock-display" data-interval-display hidden>
        <div class="m26-interval-clock-heading">
          <div><span data-interval-state role="status" aria-live="polite" aria-atomic="true"></span><strong data-interval-phase aria-live="polite"></strong></div>
          <div class="m26-interval-clock-round"><span>Ronda</span> <strong data-interval-round></strong></div>
        </div>
        <strong class="m26-interval-clock-time" data-interval-time role="timer" aria-live="off">00:00</strong>
        <div class="m26-interval-clock-total"><span>Tiempo total restante</span><span data-interval-total role="timer" aria-live="off"></span></div>
        <progress data-interval-progress max="100" value="0" aria-label="Tiempo de intervalos transcurrido"></progress>
      </div>
      <div class="m26-interval-actions">
        <button type="button" data-interval-action="interval-start" class="m26-primary-action">Iniciar reloj</button>
        <button type="button" data-interval-action="interval-pause" hidden>Pausar reloj</button>
        <button type="button" data-interval-action="interval-resume" hidden>Reanudar reloj</button>
        <button type="button" data-interval-action="interval-recovery" hidden>Marcar recuperación</button>
        <button type="button" data-interval-action="interval-stop" hidden>Cerrar reloj</button>
      </div>
      <p data-interval-error role="alert" aria-live="assertive" aria-atomic="true" hidden></p>
    </div>
  </details>`;
}
function setText(node,value){if(node&&node.textContent!==value)node.textContent=value;}
function setHidden(node,value){if(node&&node.hidden!==value)node.hidden=value;}
function setValue(node,value){if(node&&node.value!==String(value))node.value=String(value);}
function setDisabled(node,value){if(node&&node.disabled!==value)node.disabled=value;if(node?.tagName==='BUTTON'&&node.getAttribute?.('aria-disabled')!==(value?'true':'false'))node.setAttribute?.('aria-disabled',value?'true':'false');}
// Mounted in the existing session controller, using its ticker and delegated
// events. No second background loop, network request, storage or mutation.
export function createIntervalClockSurface({root,authorize=()=>false,translate=s=>s,now=()=>globalThis.performance?.now?.()??Date.now()}={}){
  let state=null,scope=null,config=defaults('emom'),panel=null,open=false,lastAt=0,error='',dirty=true;
  const clock=()=>{const value=Number(now());if(Number.isFinite(value)&&value>=0)lastAt=Math.max(lastAt,value);return lastAt;};
  const locate=()=>root?.querySelector?.('[data-session-interval-panel]')||null;
  function reset(){state=null;scope=null;config=defaults('emom');panel=null;open=false;error='';dirty=true;}
  function suspend(){if(state){const next=pauseIntervalClock(state,clock(),'suspended');if(next!==state){state=next;dirty=true;}}}
  function current(context){
    const next=scopeOf(context);let valid=false;
    try{valid=Boolean(next&&authorize(context));}catch{}
    if(!valid){reset();return null;}
    if(scope!==next){reset();scope=next;}
    return next;
  }
  function apply(context,at=clock()){
    const found=locate();
    if(!current(context)){
      setHidden(found,true);
      return false;
    }
    const active=context.execution.status==='active'&&!context.execution.reviewingHistory;
    const matches=found?.getAttribute?.('data-session-interval-panel')===panelScope(context.execution);
    if(!active||!matches){suspend();setHidden(found,true);panel=null;return false;}
    if(found!==panel){
      panel=found;panel.open=open;dirty=true;
      for(const [key,value] of Object.entries(config))setValue(panel.querySelector?.('[data-interval-field="'+key+'"]'),value);
    }else open=Boolean(panel.open);
    setHidden(panel,false);
    // Idle, paused and finished surfaces need no per-second DOM work.
    if(!dirty&&state?.status!=='running')return true;
    state=settleIntervalClock(state,at);
    dirty=false;
    const view=intervalClockView(state,at),q=selector=>panel.querySelector?.(selector),t=translate;
    const planned=intervalClockConfig(config);
    const busy=view?.status==='running'||view?.status==='paused';
    setHidden(q('[data-interval-config]'),Boolean(busy));
    setDisabled(q('[data-interval-config]'),Boolean(busy));
    setDisabled(q('[data-interval-field="rounds"]'),config.mode==='tabata');
    setHidden(q('[data-interval-custom]'),config.mode!=='custom');
    setText(q('[data-interval-plan]'),planned?intervalTimeText(planned.totalMs/1000):'—');
    const phase=view?t(TEXT[view.phase]):'';
    const status=view?t(TEXT[view.status==='paused'&&view.suspendReason==='suspended'?'suspended':view.status]):'';
    setText(q('[data-interval-summary]'),view?phase+' · '+intervalTimeText(view.remainingSeconds):'');
    for(const [key,value] of [['data-interval-phase',view?.phase||'idle'],['data-interval-status',view?.status||'idle']]){
      if(panel.getAttribute?.(key)!==value)panel.setAttribute?.(key,value);
    }
    setHidden(q('[data-interval-display]'),!view);
    if(view){
      setText(q('[data-interval-state]'),status);
      setText(q('[data-interval-phase]'),phase);
      setText(q('[data-interval-round]'),view.round+' / '+view.rounds);
      setText(q('[data-interval-time]'),intervalTimeText(view.remainingSeconds));
      setText(q('[data-interval-total]'),intervalTimeText(view.totalRemainingSeconds));
      const progress=q('[data-interval-progress]');if(progress&&progress.value!==view.progress)progress.value=view.progress;
    }
    for(const [action,visible] of Object.entries({start:!busy,pause:view?.status==='running',resume:view?.status==='paused',recovery:view?.canMarkRecovery,stop:Boolean(view)})){
      const button=q('[data-interval-action="interval-'+action+'"]');
      setHidden(button,!visible);
      if(action==='start')setDisabled(button,!planned);
    }
    const notice=q('[data-interval-error]');
    const invalid=Boolean(error||(!planned&&!busy));
    setHidden(notice,!invalid);setText(notice,invalid?t(TEXT.invalid):'');
    return true;
  }
  function eventPanel(node,context){
    const found=locate();
    return Boolean(current(context)&&context.execution.status==='active'&&!context.execution.reviewingHistory&&found&&root?.contains?.(node)&&
      node?.closest?.('[data-session-interval-panel]')===found&&
      found.getAttribute?.('data-session-interval-panel')===panelScope(context.execution));
  }
  function updateField(node,context){
    if(!eventPanel(node,context)||node.disabled)return false;
    const field=node.getAttribute?.('data-interval-field');
    if(!Object.hasOwn(config,field)||state&&['running','paused'].includes(state.status))return false;
    if(field==='mode'){
      if(!['emom','tabata','custom'].includes(node.value))return false;
      config=defaults(node.value);
      for(const [key,value] of Object.entries(config))setValue(locate()?.querySelector?.('[data-interval-field="'+key+'"]'),value);
    }else config={...config,[field]:String(node.value).slice(0,8)};
    error='';dirty=true;apply(context);return true;
  }
  function activate(node,context){
    if(!eventPanel(node,context)||node.disabled||node.hidden||!locate()?.open)return false;
    const action=node.getAttribute?.('data-interval-action'),at=clock();
    state=settleIntervalClock(state,at);
    switch(action){
      case 'interval-start':
        if(state&&['running','paused'].includes(state.status))return false;
        if(!intervalClockConfig(config)){error='invalid';break;}
        state=startIntervalClock(config,at);error='';break;
      case 'interval-pause':state=pauseIntervalClock(state,at);break;
      case 'interval-resume':state=resumeIntervalClock(state,at);break;
      case 'interval-recovery':state=markIntervalRecovery(state,at);break;
      case 'interval-stop':state=null;error='';break;
      default:return false;
    }
    dirty=true;apply(context,at);
    // The previous control can become hidden after activation. Move focus
    // only if the user was using it; never interfere with set-entry inputs.
    if(node.hidden&&root?.ownerDocument?.activeElement===node){
      const target=panel?.querySelector?.('[data-interval-action]:not([hidden]):not(:disabled)');
      try{target?.focus?.({preventScroll:true});}catch{}
    }
    return true;
  }
  function toggle(node,context){if(eventPanel(node,context)){open=Boolean(node.open);return true;}return false;}
  return Object.freeze({sync:apply,suspend,reset,activate,updateField,toggle});
}
