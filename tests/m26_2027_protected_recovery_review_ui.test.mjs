import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {webcrypto} from 'node:crypto';
import {createProtectedRecoveryReviewUi,protectedRecoveryReviewQaEnabled,renderProtectedRecoveryReview} from '../src/m26/workflows/protected-recovery-review-ui.js';
import {createProtectedRecoveryReview,createEncryptedRecoveryArchive} from '../src/m26/workflows/encrypted-recovery-archive.js';
import {createOccurrenceOwnerKeyVault} from '../src/m26/workflows/occurrence-owner-key.js';
import {createExecutionSnapshot} from '../src/m26/workflows/session-recovery.js';
import {renderSessionsRoute} from '../src/m26/modules/route-render.js';
import {auditInteractiveMarkup,assertActionAllowed} from '../src/m26/ui/interactive-audit.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const ownerId='10000000-0000-4000-8000-000000000001',projectRef='gjztkdwfmunnzhtvxrsu',phrase='synthetic recovery phrase only 2026';
const validRuntime={qaOnly:true,canary:true,projectRef};
const opts={runtime:validRuntime,config:{protectedRecoveryReviewQa:true},email:'qa.rc74.client-a@iberfit.cl'};
const vm={role:'coach',clientId:'client-a',serviceKind:'training',serviceActive:true,sessions:[],executions:[],sessionCounts:{published:0},detachedReviewAvailable:true,protectedRecoveryReviewAvailable:true};
const activeResult={status:'available',copies:3,sessions:2};
const next=()=>new Promise(r=>setImmediate(r));
const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};
function target(){const handlers=new Map();return {handlers,addEventListener:(type,fn)=>handlers.set(type,fn),removeEventListener:(type,fn)=>{if(handlers.get(type)===fn)handlers.delete(type);},emit:(type,event={})=>handlers.get(type)?.(event)};}
function harness({review=async()=>activeResult,makeStore,makeReview,authorize=()=>true,timeoutMs=15000}={}){
 const root=target(),life=target(),visibility=target(),status={textContent:''},attrs=new Map(),field={value:'',disabled:false,focus(){this.focused=true;}},button={disabled:false,setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),focus(){this.focused=true;}},cancel={hidden:true};
 const panel={open:true,matches:s=>s==='[data-protected-recovery-review]',querySelector:s=>s.includes('phrase')?field:s.includes('status')?status:s.includes('review-protected-copies')?button:s.includes('cancel-protected-review')?cancel:null};
 field.closest=s=>s.includes('review]')?panel:field;button.closest=cancel.closest=()=>panel;
 let present=true,scope={ownerId,projectRef,role:'coach',clientId:'client-a'},invalidator=null,opens=0,closes=0,destroys=0,calls=0,lastReviewOptions=null;
 root.contains=node=>present&&node===panel;root.querySelectorAll=()=>present?[panel]:[];
 const ui=createProtectedRecoveryReviewUi({root,ownerId,projectRef,getScope:()=>scope,canReviewSnapshot:authorize,subscribe:f=>{invalidator=f;return()=>{invalidator=null;};},
  createStore:()=>{opens++;return makeStore?.()||{close(){closes++;}};},createReview:o=>{lastReviewOptions=o;return makeReview?.(o)||{review:p=>{calls++;assert.equal(p,phrase);assert.equal(field.value,'');return review();},destroy(){destroys++;}};},
  lifecycleTarget:life,visibilityTarget:visibility,timeoutMs,translate:x=>x});
 ui.mount();const press=b=>root.emit('click',{target:{closest:()=>b},preventDefault(){},stopImmediatePropagation(){}});
 return {ui,root,life,visibility,field,button,cancel,status,attrs,panel,press,submit(){field.value=phrase;press(button);},invalidate:()=>invalidator?.(),change:(patch,notify=true)=>{scope={...scope,...patch};if(notify)invalidator?.();},remove:()=>{present=false;root.emit('m26:shell-rendered');},get opens(){return opens;},get closes(){return closes;},get destroys(){return destroys;},get calls(){return calls;},get options(){return lastReviewOptions;},get subscribed(){return Boolean(invalidator);}};
}
test('EX37 QA flag and synthetic identities only; default, production, wrong project and real account denied',()=>{
 assert.equal(protectedRecoveryReviewQaEnabled(opts),true);assert.equal(protectedRecoveryReviewQaEnabled({...opts,email:'qa.rc74.coach@iberfit.cl'}),true);
 for(const patch of [{config:{}},{runtime:{...validRuntime,qaOnly:false}},{runtime:{...validRuntime,canary:false}},{runtime:{...validRuntime,projectRef:'pjhmrhejsoofmouedavw'}},{runtime:{...validRuntime,datedTrainingProductionReleased:true}},{email:'real-user@example.test'}])assert.equal(protectedRecoveryReviewQaEnabled({...opts,...patch}),false);
});
test('EX37 route feature is absent by default and restricted to training clients and coach',()=>{
 for(const role of ['coach','client'])assert.match(renderSessionsRoute({...vm,role}),/data-protected-recovery-review/u);
 for(const patch of [{protectedRecoveryReviewAvailable:false},{protectedRecoveryReviewAvailable:undefined},{detachedReviewAvailable:false},{role:'admin'},{serviceActive:false},{clientId:null}])assert.doesNotMatch(renderSessionsRoute({...vm,...patch}),/data-protected-recovery-review/u);
});
test('EX37 accessible markup registers both actions, masked non-submit input without name',()=>{
 const markup=renderProtectedRecoveryReview();assert.deepEqual(auditInteractiveMarkup(markup),{ok:true,errors:[]});assert.match(markup,/<label[^>]*>[^<]+<input type="password"/u);assert.doesNotMatch(markup,/<form|name="|type="submit"|value="/u);assert.match(markup,/role="status" aria-live="polite"/u);
 for(const action of ['review-protected-copies','cancel-protected-review'])for(const role of ['client','coach'])assert.equal(assertActionAllowed(action,role),true);
 for(const action of ['review-protected-copies','cancel-protected-review'])assert.equal(assertActionAllowed(action,'admin'),false);
});
test('EX37 no store opened on mount or invalid phrase; no read outside scope',async()=>{const h=harness();try{assert.equal(h.opens,0);h.field.value='short';h.press(h.button);await next();assert.equal(h.opens,0);assert.equal(h.field.value,'');assert.match(h.status.textContent,/16 y 256/);h.change({role:'admin'});h.submit();await next();assert.equal(h.opens,0);assert.equal(h.field.value,'');}finally{h.ui.destroy();}});
test('EX37 explicit review displays authorized counts, clears phrase, closes store and releases controls',async()=>{const h=harness();try{h.submit();await next();assert.match(h.status.textContent,/Copias protegidas encontradas: 3 Sesiones con copias encontradas: 2/);assert.equal(h.field.value,'');assert.equal(h.field.disabled,false);assert.equal(h.button.disabled,false);assert.equal(h.cancel.hidden,true);assert.equal(h.opens,1);assert.equal(h.closes,1);assert.equal(h.destroys,1);assert.equal(h.attrs.has('aria-busy'),false);}finally{h.ui.destroy();}});
test('EX37 empty review does not authenticate passphrase',async()=>{const h=harness({review:async()=>({status:'empty',copies:0,sessions:0})});try{h.submit();await next();assert.match(h.status.textContent,/Esto no confirma que la clave sea correcta/);}finally{h.ui.destroy();}});
test('EX37 errors sanitized and retry remains available',async()=>{let count=0;const h=harness({review:async()=>{if(!count++)throw Error('private details '+phrase);return activeResult;}});try{h.submit();await next();assert.match(h.status.textContent,/Vuelve a intentarlo/);assert.doesNotMatch(h.status.textContent,/private details|synthetic/);h.submit();await next();assert.match(h.status.textContent,/encontradas: 3/);}finally{h.ui.destroy();}});
test('EX37 duplicate clicks and Enter cannot open concurrent review',async()=>{const d=deferred(),h=harness({review:()=>d.promise});try{h.submit();assert.equal(h.field.disabled,true);h.press(h.button);h.root.emit('keydown',{key:'Enter',target:h.field,preventDefault(){},stopImmediatePropagation(){}});assert.equal(h.calls,1);d.resolve(activeResult);await next();assert.equal(h.field.disabled,false);}finally{h.ui.destroy();}});
for(const [label,retire] of [['selection A→B→A',h=>{h.change({clientId:'client-b'});h.change({clientId:'client-a'});}],['identity change',h=>h.change({ownerId:'different'})],['authorization invalidation',h=>h.invalidate()],['pagehide',h=>h.life.emit('pagehide')],['background',h=>{h.visibility.hidden=true;h.visibility.emit('visibilitychange');}],['closed details',h=>{h.panel.open=false;h.root.emit('toggle',{target:h.panel});}],['rerender',h=>h.remove()],['logout',h=>h.ui.destroy()]]){
 test(`EX37 ${label} retires in-flight result and clears sensitive field`,async()=>{const d=deferred(),h=harness({review:()=>d.promise});try{h.submit();retire(h);d.resolve(activeResult);await next();assert.doesNotMatch(h.status.textContent,/encontradas: 3/);assert.equal(h.field.value,'');assert.equal(h.button.disabled,false);assert.ok(h.destroys>=1);}finally{h.ui.destroy();}});
}
test('EX37 expired authorization without invalidation suppresses result',async()=>{const d=deferred(),h=harness({review:()=>d.promise});try{h.submit();h.change({role:'admin'},false);d.resolve(activeResult);await next();assert.equal(h.status.textContent,'');assert.equal(h.button.disabled,false);}finally{h.ui.destroy();}});
test('EX37 cancel permits immediate retry and old result cannot replace new one',async()=>{const d=deferred();let n=0;const h=harness({review:()=>++n===1?d.promise:Promise.resolve({...activeResult,copies:7})});try{h.submit();h.press(h.cancel);assert.match(h.status.textContent,/Consulta cancelada/);h.submit();await next();d.resolve(activeResult);await next();assert.match(h.status.textContent,/encontradas: 7/);assert.equal(h.opens,2);}finally{h.ui.destroy();}});
test('EX37 stalled request times out and permits retry',async()=>{const d=deferred(),h=harness({review:()=>d.promise,timeoutMs:10});try{h.submit();await new Promise(r=>setTimeout(r,40));assert.match(h.status.textContent,/Vuelve a intentarlo/);assert.equal(h.button.disabled,false);d.resolve(activeResult);await next();assert.doesNotMatch(h.status.textContent,/encontradas: 3/);}finally{h.ui.destroy();}});
test('EX37 destroy unsubscribes and removes all lifecycle listeners',()=>{const h=harness();h.ui.destroy();assert.equal(h.subscribed,false);for(const t of [h.root,h.life,h.visibility])assert.equal(t.handlers.size,0);assert.equal(h.ui.available(),false);});
test('EX37 real Web Crypto read through UI preserves seeded archive and filters authorization',async()=>{
 const data=new Map(),storage={capability:'persistent-owner-isolated-atomic',get:async k=>data.get(k)??null,putIfAbsent:async(k,v)=>{if(data.has(k))return false;data.set(k,v);return true;},replaceIfEqual:async(k,o,v)=>{if(data.get(k)!==o)return false;data.set(k,v);return true;},close(){}};
 const vault=createOccurrenceOwnerKeyVault({ownerId,projectRef,cryptoImpl:webcrypto});await vault.unlock(phrase);
 const archive=createEncryptedRecoveryArchive({ownerId,projectRef,store:storage,vault,cryptoImpl:webcrypto,isAuthorized:()=>true});
 const snapshot=(id)=>createExecutionSnapshot({ownerId,sessionRevision:2,savedAt:new Date(),session:{id,clientId:'client-a'},execution:{id:'execution-'+id,sessionId:id,clientId:'client-a',status:'active',queue:[{blockId:'b',exerciseId:'squat',sets:2}],index:0,setIndex:1,revision:2,accumulatedActiveMs:0,results:[{reps:8,load:40}]}});
 for(const [i,id] of ['session-a','session-b'].entries())await archive.archiveBranch({clientId:'client-a',record:{branchId:`10000000-0000-4000-8000-00000000000${i+1}`,snapshot:snapshot(id)}});
 const before=[...data];let done;const ready=new Promise(r=>{done=r;});
 const h=harness({makeStore:()=>storage,makeReview:o=>{const reviewer=createProtectedRecoveryReview({...o,cryptoImpl:webcrypto});return {...reviewer,review:async p=>{try{return await reviewer.review(p);}finally{done();}}};},authorize:s=>s.execution.sessionId==='session-a'});
 try{h.submit();await ready;await next();assert.match(h.status.textContent,/encontradas: 1 Sesiones con copias encontradas: 1/);assert.deepEqual([...data],before);assert.equal(vault.isUnlocked(),true);}finally{h.ui.destroy();vault.destroy();}
});
test('EX37 all new copy translated and application mount has explicit auth and cleanup gates',()=>{
 for(const lang of ['en','fr','pt'])for(const text of ['Consultar copias protegidas','Prueba de recuperación local. No restaura entrenamientos ni modifica las copias.','Cancelar consulta protegida','Introduce una clave privada de entre 16 y 256 caracteres.','Comprobando copias protegidas…','No se pudo consultar las copias protegidas. Vuelve a intentarlo.','Copias protegidas encontradas:','No se encontraron copias protegidas autorizadas. Esto no confirma que la clave sea correcta.','Consulta cancelada. No se ha modificado ninguna copia.'])assert.notEqual(iberfitSurfaceTranslate(text,{language:lang}),text);
 const source=readFileSync(new URL('../src/m26/app/application.js',import.meta.url),'utf8');assert.match(source,/if\(protectedRecoveryReviewQaEnabled\(/);assert.match(source,/hydrationLeaseFor\(session\)!==operationOwnerLease\|\|!currentToken\(\)/);assert.match(source,/protectedRecoveryReviewUi\?\.destroy\(\);protectedRecoveryReviewUi=null/);assert.match(source,/subscribe:store.subscribeInvalidation/);
});
