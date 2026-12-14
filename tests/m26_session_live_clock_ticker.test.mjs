import test from 'node:test';
import assert from 'node:assert/strict';

import {createSessionController} from '../src/m26/workflows/session-controller.js';

class FakeTarget{
  constructor(){
    this.listeners=new Map();
    this.visibilityState='visible';
  }
  addEventListener(type,listener){
    const set=this.listeners.get(type)||new Set();
    set.add(listener);
    this.listeners.set(type,set);
  }
  removeEventListener(type,listener){
    this.listeners.get(type)?.delete(listener);
  }
  emit(type){
    for(const listener of this.listeners.get(type)||[])listener();
  }
}

function makeNode(initial='stale'){
  return {textContent:initial};
}

function makeRoot(nodes){
  const target=new FakeTarget();
  target.ownerDocument={activeElement:null};
  target.querySelector=(selector)=>nodes[selector]||null;
  target.querySelectorAll=()=>[];
  return target;
}

function makeClock(){
  let nextId=1;
  const intervals=new Map();
  const cleared=[];
  return {
    intervals,
    cleared,
    setInterval(fn,ms){
      const id=nextId++;
      intervals.set(id,{fn,ms});
      return id;
    },
    clearInterval(id){
      cleared.push(id);
      intervals.delete(id);
    },
  };
}

const telemetryStub={start:async()=>{},pause:async()=>{},resume:async()=>{},stop:async()=>{}};

test('Session Live clock ticker updates elapsed and rest text without rerendering',()=>{
  const elapsed=makeNode();
  const rest=makeNode();
  const countdown=makeNode();
  const ringValue={dash:null,setAttribute(name,value){if(name==='stroke-dasharray')this.dash=value;}};
  const ring={hidden:false,setAttribute(name){if(name==='hidden')this.hidden=true;},removeAttribute(name){if(name==='hidden')this.hidden=false;},querySelector(){return ringValue;}};
  const root=makeRoot({
    '[data-session-elapsed]':elapsed,
    '[data-session-rest]':rest,
    '[data-session-rest-countdown-value]':countdown,
    '[data-session-rest-ring]':ring,
  });
  const visibility=new FakeTarget();
  const lifecycle=new FakeTarget();
  const clock=makeClock();
  let renders=0;
  const now=Date.now();
  const context={
    actor:{role:'client',userId:'client-clock'},
    execution:{
      id:'execution-clock',
      status:'active',
      accumulatedActiveMs:0,
      activeSince:new Date(now-5000).toISOString(),
      restUntil:new Date(now+5000).toISOString(),
      events:[{type:'REST_STARTED',at:new Date(now-5000).toISOString(),payload:{seconds:10}}],
      syncStatus:'clean',
    },
  };
  const controller=createSessionController({
    root,
    getContext:()=>context,
    render:()=>{renders+=1;},
    liveTelemetryController:telemetryStub,
    lifecycleTarget:lifecycle,
    visibilityTarget:visibility,
    clockTarget:clock,
  });

  controller.mount();

  assert.match(elapsed.textContent,/^00:0[45]$/);
  assert.match(rest.textContent,/^[45] s$/);
  assert.match(countdown.textContent,/^[45] s$/);
  assert.match(ringValue.dash,/^(?:4[0-9]|50) 100$/);
  assert.equal(ring.hidden,false);
  assert.equal(clock.intervals.size,1);
  assert.equal([...clock.intervals.values()][0].ms,1000);
  assert.equal(renders,0);

  elapsed.textContent='stale';
  rest.textContent='stale';
  countdown.textContent='stale';
  [...clock.intervals.values()][0].fn();

  assert.notEqual(elapsed.textContent,'stale');
  assert.notEqual(rest.textContent,'stale');
  assert.notEqual(countdown.textContent,'stale');
  context.execution.events=[];
  [...clock.intervals.values()][0].fn();
  assert.equal(ring.hidden,true);
  assert.equal(renders,0);

  controller.destroy();
  assert.equal(clock.intervals.size,0);
  assert.equal(clock.cleared.length,1);
});

test('Session Live clock ticker stops while document is hidden and resumes when visible',()=>{
  const elapsed=makeNode();
  const root=makeRoot({'[data-session-elapsed]':elapsed});
  const visibility=new FakeTarget();
  const lifecycle=new FakeTarget();
  const clock=makeClock();
  const context={
    actor:{role:'client',userId:'client-clock'},
    execution:{
      id:'execution-clock-hidden',
      status:'active',
      accumulatedActiveMs:0,
      activeSince:new Date(Date.now()-3000).toISOString(),
      restUntil:null,
      syncStatus:'clean',
    },
  };
  const controller=createSessionController({
    root,
    getContext:()=>context,
    render:()=>{},
    liveTelemetryController:telemetryStub,
    lifecycleTarget:lifecycle,
    visibilityTarget:visibility,
    clockTarget:clock,
  });

  controller.mount();
  assert.equal(clock.intervals.size,1);

  visibility.visibilityState='hidden';
  visibility.emit('visibilitychange');
  assert.equal(clock.intervals.size,0);

  visibility.visibilityState='visible';
  visibility.emit('visibilitychange');
  assert.equal(clock.intervals.size,1);

  controller.destroy();
  assert.equal(clock.intervals.size,0);
});


test('SIGNATURE rest feedback requires same confirmed foreground deadline and is not replayed after background',()=>{
  const root=makeRoot({'[data-session-elapsed]':makeNode(),'[data-session-rest]':makeNode(),'[data-session-live-state]':makeNode()});
  const events=[];
  root.ownerDocument.defaultView={CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}}};
  root.dispatchEvent=event=>events.push(event.detail.kind);
  const visibility=new FakeTarget(),lifecycle=new FakeTarget(),clock=makeClock();
  const originalNow=Date.now;
  let now=Date.parse('2026-12-03T12:00:00Z');
  Date.now=()=>now;
  const context={actor:{role:'client',userId:'client-clock'},execution:{id:'e',status:'active',syncStatus:'clean',activeSince:new Date(now).toISOString(),restUntil:new Date(now+3000).toISOString()}};
  const controller=createSessionController({root,getContext:()=>context,render:()=>{},liveTelemetryController:telemetryStub,lifecycleTarget:lifecycle,visibilityTarget:visibility,clockTarget:clock});
  try{
    controller.mount();
    now+=3000;[...clock.intervals.values()][0].fn();
    assert.deepEqual(events,['restComplete']);
    [...clock.intervals.values()][0].fn();
    assert.deepEqual(events,['restComplete']);
    context.execution.restUntil=new Date(now+3000).toISOString();
    [...clock.intervals.values()][0].fn();
    visibility.visibilityState='hidden';visibility.emit('visibilitychange');
    now+=4000;visibility.visibilityState='visible';visibility.emit('visibilitychange');
    assert.deepEqual(events,['restComplete']);
    context.execution.restUntil=new Date(now+4000).toISOString();
    [...clock.intervals.values()][0].fn();
    context.execution.restUntil=new Date(now).toISOString();
    [...clock.intervals.values()][0].fn();
    assert.deepEqual(events,['restComplete'],'manual correction is not natural expiry');
  }finally{controller.destroy();Date.now=originalNow;}
});

test('SIGNATURE expiry changes the rest heading and status without rebuilding the form',()=>{
  const countdown=makeNode(),phase=makeNode(),label=makeNode(),notice={hidden:true};
  const root=makeRoot({'[data-session-rest-countdown-value]':countdown,'[data-session-rest-phase-label]':phase,'[data-session-rest-timer-label]':label,'[data-session-rest-expired]':notice});
  const visibility=new FakeTarget(),lifecycle=new FakeTarget(),clock=makeClock();
  const originalNow=Date.now;let now=Date.parse('2026-12-04T10:00:00Z');Date.now=()=>now;
  const context={actor:{role:'client',userId:'clock'},execution:{id:'e',status:'active',syncStatus:'clean',activeSince:new Date(now).toISOString(),restUntil:new Date(now+2000).toISOString()}};
  let renders=0;const controller=createSessionController({root,getContext:()=>context,render:()=>{renders++;},liveTelemetryController:telemetryStub,lifecycleTarget:lifecycle,visibilityTarget:visibility,clockTarget:clock});
  try{controller.mount();assert.equal(phase.textContent,'Descanso activo');assert.equal(notice.hidden,true);
    now+=2000;[...clock.intervals.values()][0].fn();
    assert.equal(countdown.textContent,'0 s');assert.equal(phase.textContent,'Serie registrada');assert.equal(label.textContent,'Listo');assert.equal(notice.hidden,false);assert.equal(renders,0);
    context.execution.restUntil=new Date(now+1000).toISOString();[...clock.intervals.values()][0].fn();assert.equal(notice.hidden,true);assert.equal(phase.textContent,'Descanso activo');
  }finally{controller.destroy();Date.now=originalNow;}
});

test('EX25 live expiry clears the active rest panel marker and restores it on extension without rerender',()=>{
  const attrs=new Map([['data-session-rest-active','true']]);
  const classes=new Set(['is-active']);
  const panel={getAttribute:key=>attrs.get(key),setAttribute:(key,value)=>attrs.set(key,value),classList:{toggle(key,on){if(on)classes.add(key);else classes.delete(key);}}};
  const root=makeRoot({'[data-session-rest-countdown-value]':makeNode(),'[data-session-rest-focus]':panel});
  const visibility=new FakeTarget(),lifecycle=new FakeTarget(),clock=makeClock();
  const originalNow=Date.now;let now=Date.parse('2026-12-04T10:00:00Z');Date.now=()=>now;
  const context={actor:{role:'client',userId:'clock'},execution:{id:'e',status:'active',syncStatus:'clean',activeSince:new Date(now).toISOString(),restUntil:new Date(now+2000).toISOString()}};
  let renders=0;const controller=createSessionController({root,getContext:()=>context,render:()=>{renders++;},liveTelemetryController:telemetryStub,lifecycleTarget:lifecycle,visibilityTarget:visibility,clockTarget:clock});
  try{controller.mount();now+=2000;[...clock.intervals.values()][0].fn();
    assert.equal(attrs.get('data-session-rest-active'),'false');assert.equal(classes.has('is-active'),false);
    context.execution.restUntil=new Date(now+15000).toISOString();[...clock.intervals.values()][0].fn();
    assert.equal(attrs.get('data-session-rest-active'),'true');assert.equal(classes.has('is-active'),true);assert.equal(renders,0);
  }finally{controller.destroy();Date.now=originalNow;}
});

test('EX25 live rest labels stay in selected language during countdown and expiry',()=>{
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const originalNow=Date.now;let now=Date.parse('2026-12-04T10:00:00Z');Date.now=()=>now;
  try{
    for(const [lang,active,rest,recorded,ready] of [
      ['en','Rest active','Rest','Set recorded','Ready'],
      ['fr','Repos actif','Repos','Série enregistrée','Prêt'],
      ['pt','Descanso ativo','Descanso','Série registada','Pronto'],
      ['es','Descanso activo','Descanso','Serie registrada','Listo'],
    ]){
      Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>key==='iberfit:m26:ui-language'?lang:null}});
      const phase=makeNode(),label=makeNode();
      const root=makeRoot({'[data-session-rest-countdown-value]':makeNode(),'[data-session-rest-phase-label]':phase,'[data-session-rest-timer-label]':label});
      const visibility=new FakeTarget(),lifecycle=new FakeTarget(),clock=makeClock();
      const context={actor:{role:'client',userId:'clock'},execution:{id:'e',status:'active',syncStatus:'clean',activeSince:new Date(now).toISOString(),restUntil:new Date(now+2000).toISOString()}};
      const controller=createSessionController({root,getContext:()=>context,render:()=>assert.fail('must not rerender'),liveTelemetryController:telemetryStub,lifecycleTarget:lifecycle,visibilityTarget:visibility,clockTarget:clock});
      try{controller.mount();assert.equal(phase.textContent,active,lang);assert.equal(label.textContent,rest,lang);
        now+=2000;[...clock.intervals.values()][0].fn();assert.equal(phase.textContent,recorded,lang);assert.equal(label.textContent,ready,lang);
        [...clock.intervals.values()][0].fn();assert.equal(phase.textContent,recorded,lang);
      }finally{controller.destroy();}
    }
  }finally{Date.now=originalNow;if(descriptor)Object.defineProperty(globalThis,'localStorage',descriptor);else delete globalThis.localStorage;}
});

test('NG02F expiry synchronizes semantic guidance, preserves layout and never claims an unconfirmed save',()=>{
  const attrNode=(attrs={})=>({attrs:{...attrs},getAttribute(key){return this.attrs[key]??null;},setAttribute(key,value){this.attrs[key]=value;}});
  const panel=attrNode({'data-session-rest-active':'true','data-session-rest-has-next':'true'});
  const cue=attrNode({'data-signature-live-cue':'rest'}),primary=attrNode({'aria-label':'Descanso activo'});
  const hero=makeNode(),guidance=makeNode(),kicker=makeNode(),title=makeNode(),detail=makeNode();
  const root=makeRoot({'[data-session-rest-countdown-value]':makeNode(),'[data-session-rest-focus]':panel,'[data-signature-live-cue]':cue,'[data-session-rest-primary]':primary,'[data-session-rest-hero-phase]':hero,'[data-session-rest-guidance]':guidance,'[data-session-live-cue-kicker]':kicker,'[data-session-live-cue-title]':title,'[data-session-live-cue-detail]':detail});
  const clock=makeClock(),originalNow=Date.now;let now=Date.parse('2026-12-04T10:00:00Z');Date.now=()=>now;
  const execution={id:'e',status:'active',syncStatus:'clean',activeSince:new Date(now).toISOString(),restUntil:new Date(now+2000).toISOString()};
  const controller=createSessionController({root,getContext:()=>({actor:{role:'client',userId:'clock'},execution}),render:()=>assert.fail('must not rebuild the workbench'),liveTelemetryController:telemetryStub,lifecycleTarget:new FakeTarget(),visibilityTarget:new FakeTarget(),clockTarget:clock});
  try{controller.mount();assert.equal(hero.textContent,'Descanso entre series');assert.equal(title.textContent,'Recupera y continúa');
    const tick=[...clock.intervals.values()][0].fn;now+=2000;tick();
    assert.equal(hero.textContent,'En entrenamiento');assert.equal(cue.attrs['data-signature-live-cue'],'advance');assert.equal(kicker.textContent,'Siguiente paso');assert.equal(title.textContent,'Serie registrada');assert.equal(detail.textContent,'Revisa el resultado y continúa con la siguiente serie.');assert.equal(primary.attrs['aria-label'],'Serie registrada');assert.equal(guidance.textContent,'Tu serie ya está guardada. Continúa cuando estés preparado.');
    execution.syncStatus='pending';tick();assert.match(guidance.textContent,/estado de sincronización/);assert.doesNotMatch(guidance.textContent,/ya está guardada/);
    execution.syncStatus='clean';execution.restUntil=new Date(now+15000).toISOString();tick();assert.equal(cue.attrs['data-signature-live-cue'],'rest');assert.equal(hero.textContent,'Descanso entre series');assert.equal(primary.attrs['aria-label'],'Descanso activo');assert.match(guidance.textContent,/Descansa/);
  }finally{controller.destroy();Date.now=originalNow;}
});

test('NG02F rest hero and guidance remain translated across supported languages',async()=>{
  const {iberfitSurfaceTranslate}=await import('../src/m26/ui/i18n-surface.js');
  const labels=['Descanso entre series','En entrenamiento','Serie registrada en este dispositivo. Comprueba el estado de sincronización.','Tu serie ya está guardada. Continúa cuando estés preparado.','Última serie guardada. Revísala o continúa al cierre.','Tu serie ya está guardada. Descansa o continúa cuando estés preparado.','Siguiente paso','Recuperación','Serie registrada','Preparar siguiente serie','Recupera y continúa','Revisa el resultado y continúa con la siguiente serie.','La última serie está resuelta. Continúa al cierre de la sesión.','Revisa el resultado anterior y prepara el siguiente ejercicio.','Descansa el tiempo necesario. Continúa cuando estés listo.'];
  for(const language of ['en','fr','pt'])for(const label of labels)assert.notEqual(iberfitSurfaceTranslate(label,{language}),label,language+': '+label);
});

// A cleared callback can already be queued; it must not touch a later mount or
// restart a clock on a page that has not received pageshow yet.
test('ULTIMATE pagehide fences shell renders, visible events and stale callbacks until pageshow',async()=>{
  const elapsed=makeNode(),root=makeRoot({'[data-session-elapsed]':elapsed});
  const visibility=new FakeTarget(),lifecycle=new FakeTarget(),clock=makeClock();
  const now=Date.now();
  const context={actor:{role:'client',userId:'clock'},execution:{id:'e',status:'active',syncStatus:'clean',activeSince:new Date(now).toISOString()}};
  const controller=createSessionController({root,getContext:()=>context,render:()=>{},liveTelemetryController:telemetryStub,lifecycleTarget:lifecycle,visibilityTarget:visibility,clockTarget:clock});
  try{
    controller.mount();const stale=[...clock.intervals.values()][0].fn;
    lifecycle.emit('pagehide');assert.equal(clock.intervals.size,0);
    elapsed.textContent='suspended';stale();assert.equal(elapsed.textContent,'suspended');
    root.emit('m26:shell-rendered');visibility.emit('visibilitychange');
    assert.equal(clock.intervals.size,0);assert.equal(elapsed.textContent,'suspended');
    lifecycle.emit('pageshow');assert.equal(clock.intervals.size,1);
    elapsed.textContent='fresh mount';stale();assert.equal(elapsed.textContent,'fresh mount');assert.equal(clock.intervals.size,1);
    const live=[...clock.intervals.values()][0].fn;live();assert.notEqual(elapsed.textContent,'fresh mount');
    controller.destroy();elapsed.textContent='destroyed';live();assert.equal(elapsed.textContent,'destroyed');
  }finally{controller.destroy();}
});

test('ULTIMATE hidden callbacks do not touch timer DOM or the next foreground clock',()=>{
  const elapsed=makeNode(),root=makeRoot({'[data-session-elapsed]':elapsed});
  const visibility=new FakeTarget(),lifecycle=new FakeTarget(),clock=makeClock();
  const context={actor:{role:'client',userId:'clock'},execution:{id:'e',status:'active',syncStatus:'clean',activeSince:new Date().toISOString()}};
  const controller=createSessionController({root,getContext:()=>context,render:()=>{},liveTelemetryController:telemetryStub,lifecycleTarget:lifecycle,visibilityTarget:visibility,clockTarget:clock});
  try{controller.mount();const stale=[...clock.intervals.values()][0].fn;
    visibility.visibilityState='hidden';visibility.emit('visibilitychange');elapsed.textContent='hidden';stale();
    assert.equal(elapsed.textContent,'hidden');
    visibility.visibilityState='visible';visibility.emit('visibilitychange');elapsed.textContent='new';stale();
    assert.equal(elapsed.textContent,'new');assert.equal(clock.intervals.size,1);
  }finally{controller.destroy();}
});

test('ULTIMATE rest expiry feedback belongs to the same client, step and command workspace',()=>{
  const root=makeRoot({'[data-session-elapsed]':makeNode(),'[data-session-rest]':makeNode(),'[data-session-live-state]':makeNode()});
  const events=[];root.ownerDocument.defaultView={CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}}};root.dispatchEvent=event=>events.push(event.detail.kind);
  const clock=makeClock(),originalNow=Date.now;let now=Date.parse('2026-12-04T10:00:00Z');Date.now=()=>now;
  const execution={id:'e',clientId:'a',index:0,setIndex:0,status:'active',syncStatus:'clean',activeSince:new Date(now).toISOString(),restUntil:new Date(now+1000).toISOString()};
  const context={actor:{role:'client',userId:'clock'},execution,commandBus:{}};
  const controller=createSessionController({root,getContext:()=>context,render:()=>{},liveTelemetryController:telemetryStub,lifecycleTarget:new FakeTarget(),visibilityTarget:new FakeTarget(),clockTarget:clock});
  try{controller.mount();const tick=[...clock.intervals.values()][0].fn;
    for(const change of [()=>{execution.setIndex++},()=>{execution.clientId='b'},()=>{context.commandBus={}}]){
      execution.restUntil=new Date(now+1000).toISOString();tick();change();now+=1000;tick();
      assert.deepEqual(events,[]);
    }
    execution.restUntil=new Date(now+1000).toISOString();tick();now+=1000;tick();assert.deepEqual(events,['restComplete']);
  }finally{controller.destroy();Date.now=originalNow;}
});

test('ULTIMATE equal clock samples avoid redundant text mutations',()=>{
  let writes=0;const counted=()=>{let text='';return {get textContent(){return text;},set textContent(value){writes++;text=value;}};};
  const root=makeRoot({'[data-session-elapsed]':counted(),'[data-session-rest]':counted()});
  const clock=makeClock(),originalNow=Date.now;let now=Date.parse('2026-12-04T10:00:00Z');Date.now=()=>now;
  const context={actor:{role:'client',userId:'clock'},execution:{id:'e',status:'active',syncStatus:'clean',activeSince:new Date(now).toISOString(),restUntil:new Date(now+1000).toISOString()}};
  const controller=createSessionController({root,getContext:()=>context,render:()=>{},liveTelemetryController:telemetryStub,lifecycleTarget:new FakeTarget(),visibilityTarget:new FakeTarget(),clockTarget:clock});
  try{controller.mount();const initial=writes;const tick=[...clock.intervals.values()][0].fn;tick();tick();assert.equal(writes,initial);now+=1000;tick();assert.equal(writes,initial+2);}
  finally{controller.destroy();Date.now=originalNow;}
});
