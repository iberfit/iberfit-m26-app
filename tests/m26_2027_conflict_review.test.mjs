import test from 'node:test';
import assert from 'node:assert/strict';
import {createMemoryKeyValueStore} from '../src/m26/platform/key-value-store.js';
import {createExecutionRecoveryStore,createExecutionRecoveryCoordinator} from '../src/m26/workflows/session-recovery.js';
import * as freshness from '../src/m26/workflows/session-entry-freshness.js';
import {createCanonicalStore} from '../src/m26/canonical-store.js';
import {createSessionController} from '../src/m26/workflows/session-controller.js';
import {renderGuidedExecution} from '../src/m26/workflows/session-ui.js';
import {assertActionAllowed} from '../src/m26/ui/interactive-audit.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const day=86400000, initial=Date.parse('2026-01-01T00:00:00Z');
const context=(reps=8)=>({session:{id:'s',clientId:'c',revision:4,status:'disponible',deliveryOwnership:'guided_in_app',deliveryModality:'guiada_en_app',clientVisibilityLevel:'full',title:'Fuerza'},sessionRevision:4,execution:{id:'e',sessionId:'s',clientId:'c',status:'active',syncStatus:'pending',queue:[{blockId:'b',exerciseId:'x',sets:2,prescription:{}}],index:0,setIndex:1,revision:4,accumulatedActiveMs:0,activeSince:'2026-01-01T00:00:00Z',restUntil:null,results:{'b:1':{reps}},feedback:{comment:'private sample'},pendingOperationIds:['op']}});
const scope={clientId:'c',sessionId:'s',executionId:'e'};
const deny=/M26_RECOVERY_REVIEW_UNAVAILABLE/u;
async function fixture(){
  let time=initial;const now=()=>new Date(time),storage=createMemoryKeyValueStore();
  const store=createExecutionRecoveryStore({ownerId:'o',storage,now}),active=context();
  await store.save(active);await store.saveConflict(context(15));
  let current=active,authorized='coach',ownerCurrent=true;
  const coordinator=adapter=>createExecutionRecoveryCoordinator({store:adapter||store,getActiveContext:()=>current,canReviewConflict:()=>authorized,isCurrentOwner:()=>ownerCurrent,commandBus:new Proxy({},{get:()=>assert.fail('review must not access the command bus')})});
  return {store,storage,active,coordinator,setRole:v=>{authorized=v;},setContext:v=>{current=v;},retire:()=>{ownerCurrent=false;},advance:d=>{time+=d*day;}};
}
test('review returns only scoped counts and differences, without writes, raw data or ACK replay',async()=>{
  const f=await fixture(),other=context(19);other.execution.id='other';await f.store.saveConflict(other);
  const before=await f.storage.entries();
  const out=await f.coordinator().reviewConflicts();
  assert.deepEqual(out,{canonicalAvailable:true,canonicalResults:1,copies:[{recordedResults:1,differs:true}]});
  assert.deepEqual(await f.storage.entries(),before);
  assert.doesNotMatch(JSON.stringify(out),/private sample|branchId|pendingOperationIds|"reps"/u);
});
test('review distinguishes matching data, including real zero, from material differences',async()=>{
  const f=await fixture();await f.store.saveConflict(context());const zero=context(0);await f.store.saveConflict(zero);
  const out=await f.coordinator().reviewConflicts();assert.equal(out.copies.length,3);assert.equal(out.copies.filter(x=>x.differs).length,2);
});
test('missing canonical never turns a divergent copy into the principal or declares equality',async()=>{
  const f=await fixture();await f.store.remove('e',await f.store.load('e'));
  const out=await f.coordinator().reviewConflicts();assert.deepEqual(out,{canonicalAvailable:false,canonicalResults:null,copies:[{recordedResults:1,differs:null}]});assert.equal(await f.store.load('e'),null);
});
test('read-only review ignores expired evidence without deleting it',async()=>{
  const f=await fixture();f.advance(31);const before=await f.storage.entries();
  assert.deepEqual(await f.coordinator().reviewConflicts(),{canonicalAvailable:false,canonicalResults:null,copies:[]});assert.deepEqual(await f.storage.entries(),before);
});
test('missing permission, owner retirement or absent workspace fails closed before local reads',async()=>{
  const f=await fixture();let reads=0;const adapter={...f.store,inspectConflicts:async()=>{reads++;return f.store.inspectConflicts(scope);}};
  await assert.rejects(createExecutionRecoveryCoordinator({store:adapter,getActiveContext:()=>f.active}).reviewConflicts(),deny);
  f.setRole(false);await assert.rejects(f.coordinator(adapter).reviewConflicts(),deny);
  f.setRole('client');f.setContext(null);await assert.rejects(f.coordinator(adapter).reviewConflicts(),deny);
  f.setContext(f.active);f.retire();await assert.rejects(f.coordinator(adapter).reviewConflicts(),deny);assert.equal(reads,0);
});
for(const [name,invalidate] of [['owner retirement',f=>f.retire()],['role switch',f=>f.setRole('client')],['client withdrawal',f=>f.setRole(false)],['workspace replacement',f=>f.setContext(context())],['execution identity mutation',f=>{f.active.execution.id='other';}]]){
  test(`${name} during asynchronous inspection cannot return old evidence`,async()=>{
    const f=await fixture();const coordinator=f.coordinator({...f.store,inspectConflicts:async()=>{const out=await f.store.inspectConflicts(scope);invalidate(f);return out;}});await assert.rejects(coordinator.reviewConflicts(),deny);
  });
}
test('mismatched canonical scope is rejected rather than compared',async()=>{
  const f=await fixture();const other=context();other.execution.clientId='other';other.session.clientId='other';await f.store.save(other);await assert.rejects(f.coordinator().reviewConflicts(),deny);
});
test('configured production raw listing requires exact workspace scope and current permission',async()=>{
  const f=await fixture(),c=f.coordinator();assert.deepEqual(await c.listConflicts({clientId:'c'}),[]);assert.equal((await c.listConflicts(scope)).length,1);f.setRole(false);assert.deepEqual(await c.listConflicts(scope),[]);
});
test('authorization uses current confirmed role, selected client and unchanged visible prescription',()=>{
  const ctx=context();const state={identity:{id:'o',role:'coach',clientId:'c'},selectedClientId:'c',collections:{clients:[{id:'c'}],sessions:[ctx.session]},applicationAccess:{authorizedRoles:['coach','client'],roleChoiceConfirmed:true}};
  const check=(s=state)=>freshness.sessionConflictReviewAuthorization({state:s,context:ctx,ownerId:'o'});
  assert.equal(check(),'coach');assert.equal(check({...state,identity:{...state.identity,role:'client'}}),'client');
  for(const s of [{...state,identity:{...state.identity,role:'admin'}},{...state,identity:{...state.identity,id:'other'}},{...state,selectedClientId:'other'},{...state,applicationAccess:{...state.applicationAccess,roleChoiceConfirmed:false}},{...state,collections:{...state.collections,clients:[]}},{...state,collections:{...state.collections,sessions:[{...ctx.session,status:'retirada'}]}},{...state,collections:{...state.collections,sessions:[{...ctx.session,revision:5}]}},{...state,collections:{...state.collections,sessions:[ctx.session,ctx.session]}},{...state,identity:{...state.identity,role:'client',clientId:'other'}}])assert.equal(check(s),false);
});
test('canonical scoped authorization snapshot omits history and retains duplicate candidate IDs',()=>{
  const ctx=context(),initial={identity:{id:'o',role:'coach'},selectedClientId:'c',applicationAccess:{roleChoiceConfirmed:true},collections:{clients:[{id:'c',private:'hidden'},{id:'other'}],sessions:[ctx.session,{body:{id:'s',clientId:'other'}},{id:'other'}],sessionExecutions:[{private:'history'}]}};
  const store=createCanonicalStore(initial),out=store.getSessionReviewScopeSnapshot('c','s');assert.deepEqual(out.collections.clients,[{id:'c'}]);assert.equal(out.collections.sessions.length,2);assert.equal(out.collections.sessionExecutions,undefined);out.collections.sessions[0].revision=99;assert.equal(store.getSessionReviewScopeSnapshot('c','s').collections.sessions[0].revision,4);
});
test('recovery disclosure is explicit and execution roles only, with registered action',()=>{
  const c=context();const props={...c,catalog:{get:()=>({name:'Ejercicio'}),list:()=>[],search:()=>[]},conflictReviewAvailable:true};
  for(const role of ['coach','client']){const html=renderGuidedExecution({...props,role});assert.match(html,/data-session-conflict-review/u);assert.match(html,/data-session-action="review-local-copies"/u);assert.match(html,/aria-live="polite" data-session-conflict-review-status/u);assert.equal(assertActionAllowed('review-local-copies',role),true);}
  assert.doesNotMatch(renderGuidedExecution({...props,role:'admin'}),/data-session-conflict-review/u);
  assert.doesNotMatch(renderGuidedExecution({...props,conflictReviewAvailable:false}),/data-session-conflict-review/u);
  assert.doesNotMatch(renderGuidedExecution({...props,execution:{...c.execution,status:'ready'}}),/data-session-conflict-review/u);
});
test('all review copy is localized in EN, FR, PT',()=>{
  for(const lang of ['en','fr','pt'])for(const value of ['Revisar copias locales','Consulta las copias encontradas en este dispositivo, sin modificar el entrenamiento.','Comprobar copias','Comprobando copias locales…','No se encontraron copias divergentes en la lectura local.','Copias divergentes encontradas:','Copias con diferencias respecto al registro principal:','No se encontró el registro principal.','Registros de resultados en la copia principal:','Registros de resultados por copia:','No se ha modificado ni sincronizado ninguna copia.','No se pudo comprobar las copias locales. Mantén abierta la sesión y vuelve a intentarlo.'])assert.notEqual(iberfitSurfaceTranslate(value,{language:lang}),value,`${lang} ${value}`);
});
function controllerHarness(review){
  const listeners=[],status={textContent:''},panel={querySelector:()=>status},attrs=new Map(),button={disabled:false,getAttribute:key=>key==='data-session-action'?'review-local-copies':attrs.get(key),setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),closest:()=>panel};
  let active=context(),present=true,renders=0,calls=0,errors=0;
  const recoveryCoordinator={persist:async()=>{},settle:async()=>{},reviewConflicts:async()=>{calls++;return review();}};
  const root={addEventListener:(type,fn,capture=false)=>listeners.push({type,fn,capture}),removeEventListener(){},querySelector:()=>null,querySelectorAll:()=>[],contains:node=>present&&node===panel};
  const controller=createSessionController({root,getContext:()=>({...active,actor:{userId:'o',role:'coach'},recoveryCoordinator}),render:()=>{renders++;},onError:()=>{errors++;},liveTelemetryController:{start:async()=>{},pause:async()=>{},resume:async()=>{},stop:async()=>{}},lifecycleTarget:{addEventListener(){},removeEventListener(){}},visibilityTarget:{visibilityState:'visible',addEventListener(){},removeEventListener(){}}});
  controller.mount();const click=listeners.find(x=>x.type==='click'&&!x.capture).fn;const event={target:{closest:selector=>selector==='[data-session-action]'?button:null},preventDefault(){}};
  return {controller,status,attrs,button,click:()=>click(event),replace:()=>{active=context();present=false;},get calls(){return calls;},get renders(){return renders;},get errors(){return errors;}};
}
test('controller displays counts without rerendering live form or performing writes',async()=>{
  const h=controllerHarness(async()=>({canonicalAvailable:true,canonicalResults:1,copies:[{recordedResults:2,differs:true}]}));try{await h.click();assert.equal(h.calls,1);assert.equal(h.renders,0);assert.equal(h.errors,0);assert.match(h.status.textContent,/Copias divergentes encontradas: 1/u);assert.match(h.status.textContent,/Registros de resultados por copia: 2/u);assert.equal(h.button.disabled,false);assert.equal(h.attrs.has('aria-busy'),false);}finally{h.controller.destroy();}
});
test('controller does not project a delayed review into a replaced workspace',async()=>{
  let resolve;const h=controllerHarness(()=>new Promise(r=>{resolve=r;}));try{const pending=h.click();assert.equal(h.button.disabled,true);h.replace();resolve({canonicalAvailable:true,canonicalResults:1,copies:[{recordedResults:2,differs:true}]});await pending;assert.doesNotMatch(h.status.textContent,/Copias divergentes encontradas/u);assert.equal(h.renders,0);assert.equal(h.errors,0);}finally{h.controller.destroy();}
});
test('equal results do not hide divergent timer or appointment evidence',async()=>{
  const f=await fixture(),timer=context(),appointment=context();timer.execution.accumulatedActiveMs=12000;appointment.appointmentId='a';await f.store.saveConflict(timer);await f.store.saveConflict(appointment);assert.equal((await f.coordinator().reviewConflicts()).copies.filter(x=>x.differs).length,3);
});
test('controller gives a retry message rather than a false empty or saved state on read error',async()=>{
  const h=controllerHarness(async()=>{throw Error('STORAGE');});try{await h.click();assert.match(h.status.textContent,/No se pudo comprobar las copias locales/u);assert.equal(h.button.disabled,false);assert.equal(h.renders,0);assert.equal(h.errors,0);}finally{h.controller.destroy();}
});
