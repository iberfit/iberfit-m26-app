const runtime=globalThis.__IBERFIT_M26_RUNTIME__||Object.freeze({
  enabled:false,
  qaOnly:true,
});

const root=document.querySelector('#app');
if(!root)throw new Error('M26_APP_ROOT_REQUIRED');
// The independent entry watchdog hands ownership over only when this module runs.
globalThis.__IBERFIT_M26_ENTRY_STARTED__=true;
const entryFallback=root.querySelector?.('[data-entry-fallback]');
if(entryFallback&&!entryFallback.hidden){
  const title=root.querySelector?.('#m26-auth-title');
  const copy=root.querySelector?.('.m26-auth-copy>p:last-child');
  if(title)title.textContent='Preparando tu espacio';
  if(copy)copy.textContent='Reconociendo este dispositivo y recuperando tu sesión de forma segura.';
}
entryFallback?.setAttribute('hidden','');
const entryProgress=root.querySelector?.('.m26-entry-progress');
if(entryProgress)entryProgress.hidden=false;
root.querySelector?.('[data-static-auth-bootstrap] .m26-auth-card')?.setAttribute('aria-busy','true');

let fullAppPromise=null;

const BOOTSTRAP_UPDATE_RELOAD_KEY='m26:bootstrap-update-reload-v1';
const BOOTSTRAP_AUTO_REPAIR_PREFIX='m26:bootstrap-auto-repair-v1:';
const BOOTSTRAP_PHASE_TIMEOUTS=Object.freeze({module:8000,create:4000,mount:18000,enhancement:5000,repair:5000});
const IBERFIT_SHELL_CACHE_PREFIX='iberfit-m26-';
const IBERFIT_CANONICAL_SW='/m26/iberfit-sw.js';
let bootstrapRecoveryMounted=false;
let bootstrapWatchdogTimer=null;
let bootstrapAutoRepairTimer=null;
let bootstrapPhase='initial';

const BOOTSTRAP_PHASES=new Set(['initial','auth-ready','auth-transport','auth-first-factor','styles','module','create','mount','enhancement','repair','ready']);
function safeBootstrapPhase(){
  const phase=String(bootstrapPhase||'initial').trim().toLowerCase();
  return BOOTSTRAP_PHASES.has(phase)?phase:'unknown';
}
function safeBootstrapRelease(){
  return String(runtime?.version||'unknown')
    .replace(/[^A-Za-z0-9._:-]/g,'_')
    .slice(0,72)||'unknown';
}
function bootstrapDiagnosticText(){
  return `Fase: ${safeBootstrapPhase()} · Release: ${safeBootstrapRelease()}`;
}

function safeBootstrapIncident(error){
  // Never echo arbitrary exception text, which may contain account or URL data.
  const code=String(error?.message||error||'').match(/^M26_[A-Z0-9_]{1,80}(?=[:\s]|$)/u)?.[0];
  return code||'M26_BOOTSTRAP_FAILED';
}

function clearBootstrapReloadGuard(){
  try{globalThis.sessionStorage?.removeItem?.(BOOTSTRAP_UPDATE_RELOAD_KEY);}catch{}
}
function bootstrapAutoRepairKey(){
  const version=String(runtime?.version||'unknown').replace(/[^A-Za-z0-9._:-]/g,'_').slice(0,96)||'unknown';
  return `${BOOTSTRAP_AUTO_REPAIR_PREFIX}${version}`;
}
function clearBootstrapAutoRepairGuard(){
  try{globalThis.sessionStorage?.removeItem?.(bootstrapAutoRepairKey());}catch{}
}
function bootstrapDeadline(promise,timeoutMs,code){
  let timer=null;
  return Promise.race([
    Promise.resolve(promise),
    new Promise((_,reject)=>{
      timer=globalThis.setTimeout?.(
        ()=>reject(new Error(`${code}:${bootstrapPhase}`)),
        Math.max(1000,Number(timeoutMs)||5000),
      )??null;
    }),
  ]).finally(()=>{
    if(timer!==null)globalThis.clearTimeout?.(timer);
  });
}


let minimalEmailPreference=null;
let minimalAuthInstalled=false;
let minimalAuthBusy=false;
let minimalLoginDuringRecovery=null;

function minimalAuthForm(){
  return root.querySelector?.('[data-auth-form="login"]')||null;
}
function minimalAuthCard(){
  return root.querySelector?.('.m26-auth-card')||null;
}
function setMinimalAuthNotice(message='',noticeKind='status'){
  const card=minimalAuthCard();
  if(!card)return false;
  let notice=card.querySelector?.('[data-minimal-auth-notice]');
  if(!notice){
    notice=card.querySelector?.('.m26-notice');
    if(notice)notice.setAttribute?.('data-minimal-auth-notice','');
  }
  if(!notice){
    notice=document.createElement('p');
    notice.className='m26-notice';
    notice.setAttribute('data-minimal-auth-notice','');
    card.append(notice);
  }
  notice.setAttribute?.('role',noticeKind==='error'?'alert':'status');
  notice.setAttribute?.('aria-live',noticeKind==='error'?'assertive':'polite');
  notice.setAttribute?.('aria-atomic','true');
  notice.textContent=String(message||'Acceso seguro listo.');
  notice.classList?.toggle?.('is-warning',noticeKind==='warning');
  notice.classList?.toggle?.('is-error',noticeKind==='error');
  if(noticeKind==='error')notice.classList?.add?.('m26-auth-notice');
  else notice.classList?.remove?.('m26-auth-notice');
  return true;
}
function setMinimalAuthBusy(busy){
  const form=minimalAuthForm();
  const card=minimalAuthCard();
  if(!form)return false;
  minimalAuthBusy=Boolean(busy);
  card?.setAttribute?.('aria-busy',busy?'true':'false');
  for(const control of form.querySelectorAll?.('input,button')||[]){
    if(control.matches?.('[data-password-toggle]')){
      control.disabled=Boolean(busy);
      continue;
    }
    if(control.type==='submit'){
      control.disabled=Boolean(busy);
      control.setAttribute?.('aria-disabled',busy?'true':'false');
      continue;
    }
    control.disabled=Boolean(busy);
  }
  return true;
}
function minimalAuthFailureMessage(error){
  const code=String(error?.message||error||'');
  if(/M26_AUTH_(?:EMAIL|PASSWORD)_INVALID/u.test(code))return 'Revisa el correo y la contraseña e inténtalo de nuevo.';
  if(Number(error?.status||0)===400||/invalid login credentials|invalid_credentials/i.test(code))return 'El correo o la contraseña no son correctos.';
  if(/M26_TIMEOUT|AbortError|Failed to fetch|NetworkError|fetch failed/i.test(code))return 'No fue posible conectar con el acceso seguro. Puedes reintentar sin borrar tus datos.';
  return 'No fue posible completar el acceso. Puedes reintentar sin borrar tus datos.';
}
function surfaceDeferredFullAppFailure(error){
  bootstrapPhase='auth-ready';
  setMinimalAuthBusy(false);
  minimalEmailPreference?.applyRememberedEmail(minimalAuthForm());
  enableMinimalAuthShell({reveal:true});
  setMinimalAuthNotice(
    'El acceso sigue disponible. La aplicación completa no terminó de cargar; al entrar IBERFIT reintentará el arranque sin borrar tu sesión ni tus datos.',
    'warning',
  );
  const card=minimalAuthCard();
  if(card&&!card.querySelector?.('[data-minimal-auth-repair]')){
    const repair=document.createElement('button');
    repair.type='button';
    repair.className='m26-auth-link';
    repair.setAttribute('data-bootstrap-action','repair');
    repair.setAttribute('data-minimal-auth-repair','');
    repair.textContent='Reparar archivos temporales y recargar';
    card.append(repair);
  }
  try{console.warn('[IBERFIT:bootstrap] '+safeBootstrapIncident(error));}catch{}
}
function enableMinimalAuthShell({reveal=false}={}){
  const form=minimalAuthForm();
  if(!form)return false;
  bootstrapPhase='auth-ready';
  if(!reveal)return true;
  form.hidden=false;
  form.removeAttribute?.('hidden');
  form.removeAttribute?.('aria-hidden');
  const card=minimalAuthCard();
  card?.setAttribute?.('data-auth-mode','login');
  card?.setAttribute?.('data-auth-state','ready');
  card?.setAttribute?.('aria-busy','false');
  const actions=card?.querySelector?.('.m26-auth-actions');
  if(actions)actions.hidden=true;
  const page=root.querySelector?.('.m26-auth-page');
  page?.setAttribute?.('data-auth-mode','login');
  page?.setAttribute?.('data-auth-state','ready');
  const title=card?.querySelector?.('#m26-auth-title');
  if(title)title.textContent='Tu espacio IBERFIT';
  const copy=card?.querySelector?.('.m26-auth-copy>p:last-child');
  if(copy)copy.textContent='Entra para continuar con tu planificación, tus sesiones y tu evolución.';
  const submit=form.querySelector?.('button[type="submit"]');
  if(submit){
    submit.disabled=false;
    submit.setAttribute?.('aria-disabled','false');
  }
  return true;
}
function removeMinimalAuthBootstrap({force=false}={}){
  if(!minimalAuthInstalled)return true;
  if(minimalAuthBusy&&!force)return false;
  root.removeEventListener('submit',onMinimalAuthSubmit,true);
  root.removeEventListener('click',onMinimalAuthClick,true);
  root.removeEventListener('change',onMinimalAuthPreferenceChange,true);
  minimalAuthInstalled=false;
  minimalAuthBusy=false;
  return true;
}
function minimalRecoveryForm(){
  return root.querySelector?.('[data-minimal-recovery][data-auth-form="request-recovery"]')||null;
}
function showMinimalRecovery(){
  const login=minimalAuthForm(),card=minimalAuthCard();
  const template=card?.querySelector('template[data-minimal-recovery-template]');
  const recovery=template?.content?.firstElementChild?.cloneNode(true);
  if(!recovery||!login||!card||minimalLoginDuringRecovery)return false;
  const password=login.querySelector('input[name="password"]');
  if(password){password.value='';password.type='password';}
  const toggle=login.querySelector('[data-password-toggle]');
  if(toggle){
    toggle.setAttribute('aria-pressed','false');
    toggle.setAttribute('aria-label','Mostrar contraseña');
    toggle.textContent='Mostrar';
  }
  const email=login.querySelector('input[name="email"]');
  const recoveryEmail=recovery.querySelector('input[name="email"]');
  if(email&&recoveryEmail&&!recoveryEmail.value)recoveryEmail.value=String(email.value||'').slice(0,254);
  minimalLoginDuringRecovery=login;
  login.replaceWith(recovery);
  const page=root.querySelector?.('.m26-auth-page');
  for(const node of [card,page]){
    node?.setAttribute('data-auth-mode','request-recovery');
    node?.setAttribute('data-auth-state','ready');
  }
  const title=card.querySelector('#m26-auth-title');
  if(title)title.textContent='Crear o recuperar contraseña';
  const kicker=card.querySelector('.m26-auth-kicker');
  if(kicker)kicker.textContent='Recuperación segura';
  const copy=card.querySelector('.m26-auth-copy>p:last-child');
  if(copy)copy.textContent='Introduce el correo asociado a tu cuenta. Te enviaremos un enlace seguro para crear una contraseña nueva.';
  setMinimalAuthNotice('Solicita un enlace seguro para recuperar tu acceso.');
  recovery.querySelector('input[name="email"]')?.focus();
  return true;
}
function closeMinimalRecovery(){
  const recovery=minimalRecoveryForm();
  if(!recovery||!minimalLoginDuringRecovery)return false;
  recovery.reset();
  recovery.replaceWith(minimalLoginDuringRecovery);
  minimalLoginDuringRecovery=null;
  enableMinimalAuthShell({reveal:true});
  const kicker=minimalAuthCard()?.querySelector('.m26-auth-kicker');
  if(kicker)kicker.textContent='Acceso privado';
  setMinimalAuthNotice('Acceso seguro listo.');
  minimalAuthForm()?.querySelector('input[name="email"]')?.focus();
  return true;
}
async function submitMinimalRecovery(event,form){
  event.preventDefault();
  event.stopImmediatePropagation();
  if(minimalAuthBusy||form.hidden||!form.reportValidity())return;
  const email=new FormData(form).get('email');
  minimalAuthBusy=true;
  const controls=[...form.querySelectorAll('input,button')];
  for(const control of controls)control.disabled=true;
  minimalAuthCard()?.setAttribute('aria-busy','true');
  setMinimalAuthNotice('Enviando enlace de recuperación…');
  let policy=null;
  let resolvedRuntime=null;
  try{
    const [transportModule,recoveryPolicy]=await bootstrapDeadline(Promise.all([
      import('/src/m26/supabase-transport.js'),
      import('/src/m26/app/recovery-request-policy.js'),
    ]),6000,'M26_MINIMAL_RECOVERY_MODULE_TIMEOUT');
    policy=recoveryPolicy;
    resolvedRuntime=transportModule.resolveM26Runtime(runtime,globalThis.location);
    const redirect=policy.recoveryRedirectForRuntime(resolvedRuntime,globalThis.location);
    await transportModule.createM26Transport(resolvedRuntime).requestPasswordRecovery(email,redirect);
    if(root.contains(form)&&!form.hidden)setMinimalAuthNotice(policy.recoveryRequestConfirmation(resolvedRuntime));
  }catch(error){
    if(root.contains(form)&&!form.hidden){
      if(policy&&resolvedRuntime&&/QA_ACCOUNT_REQUIRED/u.test(String(error?.message||error||''))){
        setMinimalAuthNotice(policy.recoveryRequestConfirmation(resolvedRuntime));
      }else{
        setMinimalAuthNotice(policy?policy.recoveryNetworkError(error):'No fue posible conectar. Comprueba tu conexión e inténtalo de nuevo.','error');
      }
    }
  }finally{
    minimalAuthBusy=false;
    for(const control of controls)control.disabled=false;
    if(root.contains(form))minimalAuthCard()?.setAttribute('aria-busy','false');
  }
}
async function onMinimalAuthSubmit(event){
  const recovery=event.target?.closest?.('[data-minimal-recovery][data-auth-form="request-recovery"]');
  if(recovery&&root.contains?.(recovery)&&!globalThis.__IBERFIT_M26_APP__){
    await submitMinimalRecovery(event,recovery);
    return;
  }
  const form=event.target?.closest?.('[data-auth-form="login"]');
  if(!form||!root.contains?.(form))return;
  if(globalThis.__IBERFIT_M26_APP__&&!minimalAuthBusy)return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if(minimalAuthBusy)return;
  if(typeof form.reportValidity==='function'&&!form.reportValidity())return;

  const data=new FormData(form);
  minimalEmailPreference?.saveRememberedEmail(form);
  setMinimalAuthBusy(true);
  setMinimalAuthNotice('Confirmando identidad…');
  let firstFactorAccepted=false;

  try{
    bootstrapPhase='auth-transport';
    const [transportModule,vaultModule]=await bootstrapDeadline(
      Promise.all([
        import('/src/m26/supabase-transport.js'),
        import('/src/m26/app/session-vault.js'),
      ]),
      6000,
      'M26_MINIMAL_AUTH_MODULE_TIMEOUT',
    );
    const resolvedRuntime=transportModule.resolveM26Runtime(runtime,globalThis.location);
    const transport=transportModule.createM26Transport(resolvedRuntime);

    bootstrapPhase='auth-first-factor';
    const session=await transport.login(data.get('email'),data.get('password'));
    firstFactorAccepted=true;
    vaultModule.createSessionVault().save(session);
    setMinimalAuthNotice('Identidad confirmada. Cargando tu espacio seguro…');

    const readyApp=globalThis.__IBERFIT_M26_APP__;
    if(readyApp?.resume){
      await readyApp.resume();
      return;
    }

    const loadedApp=await loadFullApplication();
    const identityReady=Boolean(loadedApp?.getState?.()?.identity?.id);
    if(firstFactorAccepted&&!identityReady){
      await loadedApp.resume();
      return;
    }
    const continuationAlreadySurfaced=Boolean(
      root.querySelector?.('[data-auth-action="mfa-continue-webauthn"],[data-auth-action="retry-session"]')
    );
    if(!identityReady&&!continuationAlreadySurfaced){
      await loadedApp.resume();
    }
  }catch(error){
    if(firstFactorAccepted){
      clearBootstrapWatchdog();
      renderBootstrapRecovery(error);
      return;
    }
    bootstrapPhase='auth-ready';
    setMinimalAuthNotice(minimalAuthFailureMessage(error),'error');
  }finally{
    if(globalThis.__IBERFIT_M26_APP__){
      minimalAuthBusy=false;
      removeMinimalAuthBootstrap({force:true});
    }else if(!bootstrapRecoveryMounted){
      setMinimalAuthBusy(false);
    }
  }
}
async function onMinimalAuthClick(event){
  if(globalThis.__IBERFIT_M26_APP__&&!minimalAuthBusy)return;
  if(minimalAuthBusy){
    const blocked=event.target?.closest?.('[data-auth-action],[data-password-toggle]');
    if(blocked){
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    return;
  }
  const toggle=event.target?.closest?.('[data-password-toggle]');
  if(toggle){
    event.preventDefault();
    event.stopImmediatePropagation();
    const id=String(toggle.getAttribute?.('aria-controls')||'');
    const input=id?document.getElementById?.(id):minimalAuthForm()?.querySelector?.('input[name="password"]');
    if(!input)return;
    const reveal=input.type==='password';
    input.type=reveal?'text':'password';
    toggle.setAttribute?.('aria-pressed',reveal?'true':'false');
    toggle.setAttribute?.('aria-label',reveal?'Ocultar contraseña':'Mostrar contraseña');
    toggle.textContent=reveal?'Ocultar':'Mostrar';
    return;
  }

  const back=event.target?.closest?.('[data-auth-action="back-to-login"]');
  if(back&&minimalRecoveryForm()&&minimalLoginDuringRecovery){
    event.preventDefault();
    event.stopImmediatePropagation();
    closeMinimalRecovery();
    return;
  }
  const forgot=event.target?.closest?.('[data-auth-action="forgot-password"]');
  if(!forgot)return;
  event.preventDefault();
  event.stopImmediatePropagation();
  // Opening a password request needs neither a session nor the workspace
  // module graph. Preserve the full-app path for older cached entry markup.
  if(showMinimalRecovery())return;
  setMinimalAuthNotice('Cargando recuperación segura…');
  try{
    await loadFullApplication();
    root.querySelector?.('[data-auth-action="forgot-password"]')?.click?.();
  }catch(error){
    surfaceDeferredFullAppFailure(error);
  }
}
function onMinimalAuthPreferenceChange(event){
  const remember=event.target?.closest?.('input[name="rememberEmail"]');
  if(remember&&minimalAuthForm()?.contains(remember)&&!remember.checked)minimalEmailPreference?.forgetRememberedEmail();
}
function installMinimalAuthBootstrap(){
  if(minimalAuthInstalled)return enableMinimalAuthShell({reveal:false});
  minimalAuthInstalled=true;
  root.addEventListener('submit',onMinimalAuthSubmit,true);
  root.addEventListener('click',onMinimalAuthClick,true);
  root.addEventListener('change',onMinimalAuthPreferenceChange,true);
  return enableMinimalAuthShell({reveal:false});
}

function settleDisabledAuthShell(){
  const card=minimalAuthCard();
  const form=minimalAuthForm();
  if(form){
    form.hidden=true;
    form.setAttribute?.('hidden','');
    form.setAttribute?.('aria-hidden','true');
  }
  card?.setAttribute?.('data-auth-mode','login');
  card?.setAttribute?.('data-auth-state','unavailable');
  card?.setAttribute?.('aria-busy','false');
  const title=card?.querySelector?.('#m26-auth-title');
  if(title)title.textContent='Acceso privado';
  const copy=card?.querySelector?.('.m26-auth-copy>p:last-child');
  if(copy)copy.textContent='Este entorno no tiene el acceso de cuenta habilitado.';
  const actions=card?.querySelector?.('.m26-auth-actions');
  if(actions){
    actions.setAttribute?.('role','status');
    actions.setAttribute?.('aria-live','polite');
    actions.textContent='Acceso no disponible temporalmente.';
  }
  const page=root.querySelector?.('.m26-auth-page');
  page?.setAttribute?.('data-auth-mode','login');
  page?.setAttribute?.('data-auth-state','unavailable');
  // A stable pre-auth shell completes a navigation too: a stale reload guard
  // must not suppress the next installed-PWA release after an earlier upgrade.
  clearBootstrapReloadGuard();
  return true;
}

async function prepareInstalledPwaUpdate(){
  const sw=globalThis.navigator?.serviceWorker;
  if(!sw?.register)return null;
  const registration=await sw.register(IBERFIT_CANONICAL_SW,{scope:'/',updateViaCache:'none'});
  // Download and install new versions automatically. Do not force activation
  // or reload on controllerchange: another tab may have unsaved training,
  // a pending command or an authentication ceremony. The browser's normal
  // service-worker lifecycle activates the release when its old clients close.
  const publishWaiting=()=>{
    const waiting=Boolean(registration.waiting);
    globalThis.__IBERFIT_M26_PWA_WAITING__=waiting;
    for(const node of globalThis.document?.querySelectorAll?.('[data-m26-pwa-waiting]')||[]){
      node.hidden=!waiting;
    }
  };
  const observed=new WeakSet();
  const observeInstalling=()=>{
    const worker=registration.installing;
    if(worker&&!observed.has(worker)){
      observed.add(worker);
      worker.addEventListener?.('statechange',publishWaiting);
    }
    publishWaiting();
  };
  registration.addEventListener?.('updatefound',observeInstalling);
  sw.addEventListener?.('controllerchange',publishWaiting);
  observeInstalling();
  // Keep the update check outside the critical launch path, catching both
  // synchronous browser errors and rejected update promises.
  void Promise.resolve().then(()=>registration.update?.()).catch(()=>{});
  return registration;
}

function warmReleaseCacheInBackground(){
  const sw=globalThis.navigator?.serviceWorker;
  if(!sw?.ready)return false;
  void Promise.resolve(sw.ready)
    .then((registration)=>{
      registration?.active?.postMessage?.({type:'WARM_RELEASE'});
    })
    .catch(()=>{});
  return true;
}

function isIberfitWorkerRegistration(registration){
  const workers=[registration?.active,registration?.waiting,registration?.installing].filter(Boolean);
  return workers.some((worker)=>{
    try{
      const url=new URL(String(worker.scriptURL||''),globalThis.location?.origin);
      return url.origin===globalThis.location?.origin&&
        ['/m26/iberfit-sw.js','/m26/sw.js'].includes(url.pathname);
    }catch{return false;}
  });
}

async function repairInstalledAppShell(){
  const sw=globalThis.navigator?.serviceWorker;
  if(sw?.getRegistrations){
    const registrations=await sw.getRegistrations().catch(()=>[]);
    await Promise.all(
      registrations
        .filter(isIberfitWorkerRegistration)
        .map((registration)=>registration.unregister?.().catch?.(()=>false)??false),
    );
  }
  if(globalThis.caches?.keys){
    const keys=await globalThis.caches.keys().catch(()=>[]);
    await Promise.all(
      keys
        .filter((key)=>String(key).startsWith(IBERFIT_SHELL_CACHE_PREFIX))
        .map((key)=>globalThis.caches.delete(key).catch(()=>false)),
    );
  }
}

function bootstrapRecoveryMarkup(incident){
  return `
    <div class="m26-auth-shell">
      <main class="m26-auth-page">
        <section class="m26-auth-card" data-entry-recovery-card aria-labelledby="m26-bootstrap-recovery-title">
          <header class="m26-auth-brand">
            <img class="m26-auth-logo" src="/m26/assets/brand/2027/iberfit-firma-oscuro.png" srcset="/m26/assets/brand/2027/iberfit-firma-oscuro.svg 1x" width="660" height="140" alt="IBERFIT">
          </header>
          <div class="m26-auth-copy">
            <p class="m26-auth-kicker">Continuidad de acceso</p>
            <h1 id="m26-bootstrap-recovery-title">La aplicación no terminó de cargar</h1>
            <p>Tu cuenta, tu sesión y los datos locales de entrenamiento se conservan. No necesitas desinstalar IBERFIT.</p>
          </div>
          <div class="m26-auth-actions">
            <button type="button" class="m26-primary-action" data-bootstrap-action="retry">Reintentar carga</button>
            <button type="button" class="m26-auth-link" data-bootstrap-action="repair">Reparar la app y recargar</button>
          </div>
          <p class="m26-notice is-warning">La reparación solo limpia archivos temporales de la aplicación y el Service Worker. No borra tus datos de cuenta ni los borradores locales.</p>
          <details class="m26-entry-diagnostics">
            <summary>Detalles técnicos</summary>
            <small data-bootstrap-phase>${bootstrapDiagnosticText()}</small>
            <small>Código: ${String(incident||'M26_BOOTSTRAP_FAILED')}</small>
          </details>
        </section>
      </main>
    </div>
  `;
}

function clearBootstrapWatchdog(){
  if(bootstrapWatchdogTimer!==null){
    globalThis.clearTimeout?.(bootstrapWatchdogTimer);
    bootstrapWatchdogTimer=null;
  }
  if(bootstrapAutoRepairTimer!==null){
    globalThis.clearTimeout?.(bootstrapAutoRepairTimer);
    bootstrapAutoRepairTimer=null;
  }
  root.querySelector?.('[data-bootstrap-slow-recovery]')?.remove?.();
}

async function autoRepairBootstrapOnce(){
  if(globalThis.__IBERFIT_M26_APP__||bootstrapRecoveryMounted)return false;
  const key=bootstrapAutoRepairKey();
  try{
    if(globalThis.sessionStorage?.getItem?.(key)==='1')return false;
    globalThis.sessionStorage?.setItem?.(key,'1');
    // Without a durable one-shot marker, automatic reload could loop.
    if(globalThis.sessionStorage?.getItem?.(key)!=='1')return false;
  }catch{return false;}
  try{
    bootstrapPhase='repair';
    await bootstrapDeadline(
      repairInstalledAppShell(),
      BOOTSTRAP_PHASE_TIMEOUTS.repair,
      'M26_BOOTSTRAP_AUTO_REPAIR_TIMEOUT',
    );
  }catch{}
  if(globalThis.__IBERFIT_M26_APP__||bootstrapRecoveryMounted)return false;
  globalThis.location?.reload?.();
  return true;
}

function startBootstrapWatchdog(){
  clearBootstrapWatchdog();
  bootstrapWatchdogTimer=globalThis.setTimeout?.(()=>{
    bootstrapWatchdogTimer=null;
    if(globalThis.__IBERFIT_M26_APP__||bootstrapRecoveryMounted)return;
    const card=root.querySelector?.('.m26-auth-card');
    if(!card||card.querySelector?.('[data-bootstrap-slow-recovery]'))return;
    const notice=document.createElement('div');
    notice.className='m26-notice is-warning';
    notice.setAttribute('data-bootstrap-slow-recovery','');
    notice.innerHTML=`<strong>La carga está tardando más de lo normal.</strong><p>Puedes reintentar o reparar los archivos temporales si el arranque no termina. Tu cuenta, sesión y borradores se conservan.</p><small data-bootstrap-phase>${bootstrapDiagnosticText()}</small><button type="button" class="m26-auth-link" data-bootstrap-action="repair">Reparar ahora y recargar</button>`;
    card.append(notice);
  },8000)??null;
  bootstrapAutoRepairTimer=globalThis.setTimeout?.(()=>{
    bootstrapAutoRepairTimer=null;
    void autoRepairBootstrapOnce();
  },12000)??null;
}

function renderBootstrapRecovery(error){
  bootstrapRecoveryMounted=true;
  root.innerHTML=bootstrapRecoveryMarkup(safeBootstrapIncident(error));
}

async function retryFullApplicationFromRecovery(){
  if(!bootstrapRecoveryMounted)return false;
  bootstrapRecoveryMounted=false;
  fullAppPromise=null;
  try{
    const app=await loadFullApplication();
    clearBootstrapReloadGuard();
    clearBootstrapAutoRepairGuard();
    root.removeEventListener('click',onBootstrapRecoveryClick);
    return Boolean(app);
  }catch(error){
    renderBootstrapRecovery(error);
    return false;
  }
}

async function onBootstrapRecoveryClick(event){
  const action=event.target?.closest?.('[data-bootstrap-action]')?.getAttribute?.('data-bootstrap-action');
  if(!action)return;
  event.preventDefault();
  const button=event.target?.closest?.('button');
  if(button){button.disabled=true;button.setAttribute?.('aria-busy','true');}
  if(action==='repair'){
    await bootstrapDeadline(repairInstalledAppShell(),BOOTSTRAP_PHASE_TIMEOUTS.repair,'M26_BOOTSTRAP_MANUAL_REPAIR_TIMEOUT').catch(()=>{});
    globalThis.location?.reload?.();
    return;
  }
  if(!globalThis.__IBERFIT_M26_RUNTIME__){globalThis.location?.reload?.();return;}
  await retryFullApplicationFromRecovery();
}

root.addEventListener('click',onBootstrapRecoveryClick);
void prepareInstalledPwaUpdate().catch(()=>{});

function scheduleQualityRuntimeObservability(){
  const start=async()=>{
    const {installQualityRuntimeObservability}=await import('/src/m26/quality/runtime-observability.js');
    const collector=installQualityRuntimeObservability({scope:globalThis});
    globalThis.__IBERFIT_M26_QUALITY_OBSERVABILITY__=collector;
    return collector;
  };

  const ready=new Promise((resolve,reject)=>{
    const run=()=>start().then(resolve,reject);
    if(typeof globalThis.requestIdleCallback==='function'){
      globalThis.requestIdleCallback(run,{timeout:2000});
    }else{
      globalThis.setTimeout(run,0);
    }
  });

  globalThis.__IBERFIT_M26_QUALITY_OBSERVABILITY_READY__=ready;
  // Keep the original promise for diagnostic consumers, but handle an unavailable
  // optional module even when no consumer attaches a rejection handler.
  void ready.catch(()=>{});
}

scheduleQualityRuntimeObservability();

async function activateFullStyles(){
  const links=[...document.querySelectorAll('link[data-iberfit-full-style]')];

  const results=await Promise.allSettled(links.map((link)=>new Promise((resolve,reject)=>{
    const pendingHref=link.getAttribute('data-href');
    const activeHref=link.getAttribute('href');
    const targetHref=activeHref||pendingHref;
    if(!targetHref){
      reject(new Error('M26_STYLE_HREF_REQUIRED'));
      return;
    }

    let settled=false;
    const finish=(error)=>{
      if(settled)return;
      settled=true;
      clearTimeout(timer);
      link.removeEventListener('load',onLoad);
      link.removeEventListener('error',onError);
      if(error)reject(error);
      else resolve();
    };
    const onLoad=()=>finish();
    const onError=()=>finish(new Error(`M26_STYLE_LOAD_FAILED:${targetHref}`));
    const timer=setTimeout(()=>{
      if(link.sheet)finish();
      else finish(new Error(`M26_STYLE_LOAD_TIMEOUT:${targetHref}`));
    },5000);

    link.addEventListener('load',onLoad,{once:true});
    link.addEventListener('error',onError,{once:true});
    if(!activeHref)link.setAttribute('href',targetHref);
    link.media='all';
    if(link.sheet)queueMicrotask(()=>finish());
  })));

  const failed=results.filter((result)=>result.status==='rejected');
  if(failed.length){
    try{console.warn('[IBERFIT:bootstrap] M26_STYLE_RECOVERY_ACTIVE');}catch{}
  }
  return Object.freeze({ok:failed.length===0,failed:failed.length});
}

function ensureAdaptiveLayoutStyle(){
  const existing=document.querySelector(
    'link[data-iberfit-adaptive-style],link[data-href="/src/m26/design/adaptive-layout.css"],link[href="/src/m26/design/adaptive-layout.css"]'
  );
  if(existing){
    existing.setAttribute('data-iberfit-adaptive-style','true');
    return existing;
  }

  const link=document.createElement('link');
  link.rel='stylesheet';
  link.href='/src/m26/design/adaptive-layout.css';
  link.media='not all';
  link.setAttribute('data-iberfit-full-style','');
  link.setAttribute('data-iberfit-adaptive-style','true');

  const signature=document.querySelector(
    'link[data-iberfit-signature-v2-style],link[data-href="/src/m26/design/signature-ux-v2.css"],link[href="/src/m26/design/signature-ux-v2.css"]'
  );
  const brand=document.querySelector(
    'link[data-href="/src/m26/design/brand-vision.css"],link[href="/src/m26/design/brand-vision.css"]'
  );
  const anchor=signature||brand;
  if(anchor?.parentNode)anchor.parentNode.insertBefore(link,anchor);
  else document.head.append(link);

  return link;
}

function ensureSignatureUxV2Style(){
  const existing=document.querySelector('link[data-iberfit-signature-v2-style]');
  if(existing)return existing;

  const link=document.createElement('link');
  link.rel='stylesheet';
  link.href='/src/m26/design/signature-ux-v2.css';
  link.media='not all';
  link.setAttribute('data-iberfit-full-style','');
  link.setAttribute('data-iberfit-signature-v2-style','true');
  document.head.append(link);

  return link;
}

const SESSION_VALUE_STYLE_ID='m28-session-value-loop-styles';
const SESSION_VALUE_STYLES=`
.m28-training-value{display:flex;flex-wrap:wrap;gap:.38rem;margin:.18rem 0 .08rem}
.m28-training-value>span{display:inline-flex;align-items:center;min-height:1.65rem;padding:.28rem .48rem;border:1px solid rgba(169,133,52,.2);border-radius:999px;background:rgba(216,185,111,.055);color:var(--m26-text-muted,#6b675f);font-size:.64rem;font-weight:700;line-height:1.2}
.m28-training-value>span[data-entry-state="normal"]{border-color:rgba(60,116,84,.24);color:var(--m26-success,#356f50)}
.m28-training-value>span[data-entry-state="hold"],.m28-training-value>span[data-entry-state="reduced"],.m28-training-value>span[data-entry-state="simplified"],.m28-training-value>span[data-entry-state="unknown"]{border-color:rgba(169,133,52,.3);color:var(--m26-gold,#8f7028)}
.m28-post-session-value{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.55rem;margin:.72rem 0}
.m28-post-session-value>article{display:grid;gap:.2rem;padding:.68rem .74rem;border:1px solid rgba(216,185,111,.16);border-radius:.78rem;background:rgba(216,185,111,.045)}
.m28-post-session-value span{color:var(--m26-gold,#8f7028);font-size:.61rem;font-weight:800;letter-spacing:.075em;text-transform:uppercase}
.m28-post-session-value strong{color:var(--m26-text,#17231d);font-size:.86rem;line-height:1.3}
.m28-post-session-value small{color:var(--m26-text-muted,#6b675f);font-size:.68rem;line-height:1.42}
.m28-set-validation{margin:.52rem 0 0;color:var(--m26-text-muted,#6b675f);font-size:.68rem;line-height:1.4}
.m28-set-validation[data-valid="false"]{color:var(--m26-danger,#8f4035);font-weight:700}
[data-session-live-entry] [data-set-field][aria-invalid="true"]{outline:2px solid rgba(143,64,53,.38);outline-offset:1px}
[data-session-action="complete-set"][aria-disabled="true"]{cursor:not-allowed;opacity:.58}
@media (max-width:560px){.m28-post-session-value{grid-template-columns:1fr}}
`;

function installSessionValueStyles(document){
  return Boolean(document?.head);
}

function sessionRecordBody(record){
  return record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)
    ?record.body
    :record||{};
}

function sessionRecordClientId(record){
  const body=sessionRecordBody(record);
  return String(record?.clientId||record?.client_id||body?.clientId||body?.client_id||'').trim();
}

function sessionRecordId(record){
  const body=sessionRecordBody(record);
  return String(record?.id||body?.id||'').trim();
}

function sessionDisplaySnapshot(state,clientId,sessionId){
  const record=(state?.collections?.sessions||[]).find((item)=>
    sessionRecordId(item)===sessionId&&sessionRecordClientId(item)===clientId
  );
  if(!record)return null;
  const body=sessionRecordBody(record);
  const title=String(body?.title||body?.name||'').trim().slice(0,120)||null;
  const rawDuration=Number(body?.durationMinutes??body?.duration_minutes);
  const durationMinutes=Number.isFinite(rawDuration)&&rawDuration>=5&&rawDuration<=300
    ?Math.round(rawDuration)
    :null;
  const goal=String(body?.goal||body?.objective||'').trim().replace(/\s+/gu,' ').slice(0,180)||null;
  if(!title&&!durationMinutes&&!goal)return null;
  return Object.freeze({title,durationMinutes,goal});
}

function createTextNode(document,tag,className,text){
  const node=document.createElement(tag);
  if(className)node.className=className;
  node.textContent=String(text||'');
  return node;
}

function readinessLabel(level){
  return ({
    normal:'Contexto de hoy: listo para empezar',
    hold:'Contexto de hoy: revisar antes de empezar',
    reduced:'Contexto de hoy: revisar antes de empezar',
    simplified:'Contexto de hoy: revisar antes de empezar',
  })[level]||'Contexto de hoy: revisar antes de empezar';
}

function numericFieldValue(value){
  const raw=String(value??'').trim();
  if(!raw)return null;
  const number=Number(raw);
  return Number.isFinite(number)?number:NaN;
}

export function validateLiveSetInput(values={},profile={}){
  const reps=numericFieldValue(values.reps);
  const seconds=numericFieldValue(values.seconds);
  const rpe=numericFieldValue(values.rpe);
  const rir=numericFieldValue(values.rir);
  const invalidFields=[];
  // Match the existing execution contract: cardio uses minutes/distance;
  // carries use metres, and interval workouts may record completed intervals.
  const metrics={};
  const limits={durationMinutes:[0,1440],distanceKm:[0,1000],distanceM:[0,100000],intervalsCompleted:[1,1000]};
  for(const [field,[min,max]] of Object.entries(limits)){
    const raw=values[field];
    const value=numericFieldValue(typeof raw==='string'?raw.replace(',','.'):raw);
    metrics[field]=value;
    if(value!==null&&(!Number.isFinite(value)||value<min||value>max||(field==='intervalsCompleted'&&!Number.isInteger(value)))){
      return Object.freeze({valid:false,invalidFields:Object.freeze([field]),
        message:field==='durationMinutes'?'Revisa el tiempo: debe estar entre 0 y 1.440 minutos.':
          field==='intervalsCompleted'?'Indica un número entero de intervalos entre 1 y 1.000.':'Revisa la distancia realizada: debe estar dentro del rango permitido.'});
    }
  }
  if(metrics.durationMinutes!==null&&seconds!==null&&Math.abs(seconds-metrics.durationMinutes*60)>0.01){
    return Object.freeze({valid:false,invalidFields:Object.freeze(['durationMinutes','seconds']),message:'Los minutos y segundos realizados deben representar el mismo tiempo.'});
  }
  const cardio=profile.cardio===true,carry=profile.kind==='carry';
  const hasDuration=cardio&&metrics.durationMinutes!==null;
  const hasDistance=(cardio||carry)&&(metrics.distanceKm>0||metrics.distanceM>0);
  const hasIntervals=profile.kind==='intervals'&&metrics.intervalsCompleted>0;
  if(reps===null&&seconds===null&&!hasDuration&&!hasDistance&&!hasIntervals){
    invalidFields.push(...(cardio?['durationMinutes','distanceKm','distanceM',...(profile.kind==='intervals'?['intervalsCompleted']:[])]:carry?['distanceM','seconds']:['reps','seconds']));
    return Object.freeze({
      valid:false,
      invalidFields:Object.freeze(invalidFields),
      message:cardio?(profile.kind==='intervals'?'Indica tiempo, distancia o intervalos realizados antes de completar la serie.':'Indica tiempo o distancia realizados antes de completar la serie.'):carry?'Indica distancia o tiempo realizado antes de completar la serie.':'Indica repeticiones o tiempo realizado antes de completar la serie.',
    });
  }
  if(reps!==null&&(!Number.isFinite(reps)||reps<0||reps>10000)){
    invalidFields.push('reps');
    return Object.freeze({
      valid:false,
      invalidFields:Object.freeze(invalidFields),
      message:'Revisa las repeticiones: deben estar entre 0 y 10.000.',
    });
  }
  if(seconds!==null&&(!Number.isFinite(seconds)||seconds<0||seconds>86400)){
    invalidFields.push('seconds');
    return Object.freeze({
      valid:false,
      invalidFields:Object.freeze(invalidFields),
      message:'Revisa el tiempo: debe estar entre 0 y 86.400 segundos.',
    });
  }
  if(rpe===null||!Number.isFinite(rpe)||rpe<1||rpe>10){
    invalidFields.push('rpe');
    return Object.freeze({
      valid:false,
      invalidFields:Object.freeze(invalidFields),
      message:'Indica un RPE válido entre 1 y 10 para completar la serie.',
    });
  }
  if(rir!==null&&(!Number.isFinite(rir)||rir<0||rir>10)){
    invalidFields.push('rir');
    return Object.freeze({
      valid:false,
      invalidFields:Object.freeze(invalidFields),
      message:'Revisa el RIR: debe estar entre 0 y 10.',
    });
  }

  return Object.freeze({
    valid:true,
    invalidFields:Object.freeze([]),
    message:'Serie lista para completar y guardar.',
  });
}

async function installSessionValueLoop({root,getState}={}){
  if(!root?.addEventListener||typeof getState!=='function')throw new Error('M26_SESSION_VALUE_LOOP_CONTEXT_REQUIRED');
  const [continuity,appointments,civilDates,selectors]=await Promise.all([
    import('/src/m26/engagement/progress-continuity.js'),
    import('/src/m26/domain/appointment.js'),
    import('/src/m26/domain/civil-date.js'),
    import('/src/m26/modules/domain-selectors.js'),
  ]);
  const {buildAdherenceWindows}=continuity;
  const {isClientVisibleAppointment,normalizeAppointmentRecord}=appointments;
  const {civilDateInTimeZone,formatIberfitDate}=civilDates;
  const {recordsForClient}=selectors;
  installSessionValueStyles(root.ownerDocument||document);

  function clientId(state){
    const role=String(state?.identity?.role||'').trim().toLowerCase();
    if(role!=='client')return '';
    return String(state?.identity?.clientId||'').trim();
  }

  function enhanceTrainingToday(state,id){
    const card=root.querySelector?.('[data-m27-client-home] [data-home-kind="train-now"]');
    const button=card?.querySelector?.('[data-workflow-action="start-published-session"]');
    const sessionId=String(button?.getAttribute?.('data-entity-id')||'').trim();
    if(!card||!button||!sessionId)return false;
    const value=sessionDisplaySnapshot(state,id,sessionId);
    if(!value)return false;

    const heading=card.querySelector?.('strong');
    if(heading&&value.title)heading.textContent=value.title;

    card.querySelector?.('[data-m28-training-value]')?.remove?.();
    const meta=root.ownerDocument.createElement('div');
    meta.className='m28-training-value';
    meta.setAttribute('data-m28-training-value','true');
    if(value.durationMinutes){
      meta.append(createTextNode(root.ownerDocument,'span','',`Duración prevista · ${value.durationMinutes} min`));
    }
    if(value.goal){
      meta.append(createTextNode(root.ownerDocument,'span','',`Objetivo · ${value.goal}`));
    }
    const level=String(button.getAttribute('data-session-entry-level')||'unknown').trim().toLowerCase()||'unknown';
    const readiness=createTextNode(root.ownerDocument,'span','',readinessLabel(level));
    readiness.setAttribute('data-entry-state',level);
    meta.append(readiness);
    card.insertBefore(meta,button);
    return true;
  }

  function syncFeedbackRequirements(){
    const panel=root.querySelector?.('[data-session-live-state="feedback"] [data-session-live-feedback]');
    if(!panel)return false;
    const comment=panel.querySelector?.('[data-session-feedback-comment]');
    const pain=panel.querySelector?.('[data-session-feedback-pain]');
    const painNotes=panel.querySelector?.('[data-session-feedback-pain-notes]');
    if(comment&&!comment.getAttribute('placeholder')){
      comment.setAttribute('placeholder','Qué fue bien, qué costó o qué debería saber tu Entrenador.');
    }
    if(painNotes&&!painNotes.getAttribute('placeholder')){
      painNotes.setAttribute('placeholder','Indica dónde apareció la molestia, en qué momento o ejercicio y cualquier detalle útil.');
    }
    if(painNotes){
      const required=Boolean(pain?.checked);
      painNotes.required=required;
      painNotes.setAttribute('aria-required',required?'true':'false');
      if(required)painNotes.setAttribute('required','');
      else painNotes.removeAttribute('required');
    }
    return true;
  }

  function syncLiveSetRequirements(){
    const panel=root.querySelector?.('[data-session-live-state="active"] [data-session-live-entry]');
    if(!panel)return false;
    const button=panel.querySelector?.('[data-session-action="complete-set"]');
    if(!button)return false;

    const fields={};
    for(const node of panel.querySelectorAll?.('[data-set-field]')||[]){
      const name=String(node.getAttribute?.('data-set-field')||'').trim();
      if(name)fields[name]=node;
    }
    const result=validateLiveSetInput({
      reps:fields.reps?.value,
      seconds:fields.seconds?.value,
      rpe:fields.rpe?.value,
      rir:fields.rir?.value,
      durationMinutes:fields.durationMinutes?.value,
      distanceKm:fields.distanceKm?.value,
      distanceM:fields.distanceM?.value,
      intervalsCompleted:fields.intervalsCompleted?.value,
    },{
      cardio:Boolean(panel.querySelector?.('[data-session-cardio-entry]')),
      kind:panel.querySelector?.('[data-session-cardio-entry]')?.getAttribute('data-session-metric-kind')||
        (panel.querySelector?.('[data-session-carry-entry]')?'carry':'strength'),
    });

    let message=panel.querySelector?.('[data-m28-set-validation]');
    if(!message){
      message=createTextNode(root.ownerDocument,'p','m28-set-validation','');
      message.id='m28-live-set-validation';
      message.setAttribute('data-m28-set-validation','true');
      message.setAttribute('role','status');
      message.setAttribute('aria-live','polite');
      button.insertAdjacentElement?.('beforebegin',message);
    }
    message.textContent=result.message;
    message.setAttribute('data-valid',result.valid?'true':'false');

    const invalid=new Set(result.invalidFields);
    for(const [name,node] of Object.entries(fields)){
      const isInvalid=invalid.has(name);
      if(isInvalid)node.setAttribute('aria-invalid','true');
      else node.removeAttribute('aria-invalid');
      if(['reps','seconds','rpe','rir','durationMinutes','distanceKm','distanceM','intervalsCompleted'].includes(name)){
        const existing=String(node.getAttribute('aria-describedby')||'').split(/\s+/u).filter(Boolean);
        const described=new Set(existing);
        described.add(message.id);
        node.setAttribute('aria-describedby',[...described].join(' '));
      }
    }

    button.disabled=!result.valid;
    button.setAttribute('aria-disabled',result.valid?'false':'true');
    if(result.valid)button.removeAttribute('title');
    else button.setAttribute('title',result.message);
    return true;
  }

  function nextConfirmedAppointment(state,id,now){
    const today=civilDateInTimeZone(now);
    return recordsForClient(state,'appointments',id)
      .filter((record)=>isClientVisibleAppointment(record))
      .map((record)=>normalizeAppointmentRecord(record))
      .filter((appointment)=>appointment.status==='confirmada')
      .filter((appointment)=>{
        const date=civilDateInTimeZone(appointment.startAt);
        return Boolean(date&&today&&date>today);
      })
      .sort((a,b)=>(new Date(a.startAt).getTime()||0)-(new Date(b.startAt).getTime()||0))[0]||null;
  }

  function continuationSnapshot(state,id,{now=new Date()}={}){
    const window=buildAdherenceWindows(state,id,{now}).find((item)=>item.days===28)||null;
    const next=nextConfirmedAppointment(state,id,now);
    return Object.freeze({
      constancy:window,
      nextAppointment:next,
    });
  }

  function enhanceCompleted(state,id){
    const completed=root.querySelector?.('[data-session-live-state="completed"]');
    const continuityNode=completed?.querySelector?.('[data-m27-session-continuity]');
    if(!completed||!continuityNode)return false;
    completed.querySelector?.('[data-m28-post-session-value]')?.remove?.();

    const completionState=continuityNode.getAttribute('data-m27-session-continuity');
    const confirmed=completionState==='confirmed';
    const pending=completionState==='pending';
    const snapshot=continuationSnapshot(state,id,{now:new Date()});
    const panel=root.ownerDocument.createElement('div');
    panel.className='m28-post-session-value';
    panel.setAttribute('data-m28-post-session-value',confirmed?'confirmed':pending?'pending':'unconfirmed');
    panel.setAttribute('aria-label','Valor y siguiente paso después del entrenamiento');

    const constancy=root.ownerDocument.createElement('article');
    constancy.append(createTextNode(root.ownerDocument,'span','','Constancia confirmada · 28 días'));
    if(!confirmed){
      constancy.append(
        createTextNode(root.ownerDocument,'strong','',pending?'Pendiente de sincronización':'Requiere revisión de sincronización'),
        createTextNode(root.ownerDocument,'small','','Esta sesión no se suma al progreso confirmado hasta que la sincronización termine.'),
      );
    }else if(Number.isFinite(snapshot.constancy?.adherence)){
      const percent=Math.round(snapshot.constancy.adherence*100);
      constancy.append(
        createTextNode(root.ownerDocument,'strong','',`${percent}% de constancia`),
        createTextNode(root.ownerDocument,'small','',`${snapshot.constancy.completedSessions} de ${snapshot.constancy.plannedSessions} sesiones confirmadas en la ventana disponible.`),
      );
    }else{
      constancy.append(
        createTextNode(root.ownerDocument,'strong','','Ventana todavía insuficiente'),
        createTextNode(root.ownerDocument,'small','','IBERFIT mostrará la constancia cuando exista planificación confirmada suficiente; no convierte ausencia de datos en cero.'),
      );
    }

    const next=root.ownerDocument.createElement('article');
    next.append(createTextNode(root.ownerDocument,'span','','Siguiente paso'));
    if(snapshot.nextAppointment){
      const date=formatIberfitDate(snapshot.nextAppointment.startAt,{locale:'es-CL',includeTime:true})||'Próxima cita confirmada';
      next.append(
        createTextNode(root.ownerDocument,'strong','',date),
        createTextNode(root.ownerDocument,'small','',String(snapshot.nextAppointment.title||'Próximo entrenamiento confirmado')),
      );
    }else{
      next.append(
        createTextNode(root.ownerDocument,'strong','','Revisa tu planificación'),
        createTextNode(root.ownerDocument,'small','','Cuando exista otro entrenamiento confirmado aparecerá aquí. Cliente 360 mantiene el seguimiento de esta sesión.'),
      );
    }

    panel.append(constancy,next);
    const actions=completed.querySelector?.('.m26-session-live-actions');
    if(actions)completed.querySelector?.('.m26-session-live-hero')?.insertBefore(panel,actions);
    else continuityNode.insertAdjacentElement?.('afterend',panel);
    return true;
  }

  function refresh(){
    try{
      const state=getState()||{};
      const b=syncFeedbackRequirements();
      const d=syncLiveSetRequirements();
      const id=clientId(state);
      if(!id)return Boolean(b||d);
      const a=enhanceTrainingToday(state,id);
      const c=enhanceCompleted(state,id);
      return Boolean(a||b||c||d);
    }catch(error){
      try{console.error('[IBERFIT:session-value-loop] M26_SESSION_VALUE_LOOP_REFRESH_FAILED');}catch{}
      return false;
    }
  }

  function onShellRendered(){
    refresh();
    // The workflow controller restores the active set draft immediately AFTER
    // shell rendering. Validate again in the next microtask, once the real
    // observed reps/RPE have been hydrated, or a valid completed set can stay
    // disabled with stale "reps or time required" feedback.
    // No event loop, timer, server command or optimistic success is involved.
    queueMicrotask(syncLiveSetRequirements);
  }
  function onChange(event){
    if(event.target?.matches?.('[data-session-feedback-pain]'))syncFeedbackRequirements();
  }
  function onInput(event){
    if(event.target?.matches?.('[data-session-live-entry] [data-set-field]'))syncLiveSetRequirements();
  }

  root.addEventListener('m26:shell-rendered',onShellRendered);
  root.addEventListener('change',onChange);
  root.addEventListener('input',onInput);
  refresh();

  return Object.freeze({
    refresh,
    destroy(){
      root.removeEventListener('m26:shell-rendered',onShellRendered);
      root.removeEventListener('change',onChange);
      root.removeEventListener('input',onInput);
    },
  });
}

async function loadFullApplication(){
  if(fullAppPromise)return fullAppPromise;

  fullAppPromise=(async()=>{
    bootstrapPhase='styles';
    ensureAdaptiveLayoutStyle();
    ensureSignatureUxV2Style();
    // U48: download and evaluate the authenticated application module while
    // the many full-theme stylesheets are activating. The app is NOT mounted
    // before CSS settles, so its visual/authorization contract is unchanged.
    // Attach rejection handling immediately to avoid unhandled import errors
    // while the independent style phase is still pending.
    const preloadedModule=import('/src/m26/app/application.js').then(
      module=>({module,error:null}),
      error=>({module:null,error}),
    );
    await activateFullStyles();

    bootstrapPhase='module';
    const loadedModule=await bootstrapDeadline(
      preloadedModule,
      BOOTSTRAP_PHASE_TIMEOUTS.module,
      'M26_BOOTSTRAP_MODULE_TIMEOUT',
    );
    if(loadedModule.error)throw loadedModule.error;
    const {createM26Application}=loadedModule.module;

    bootstrapPhase='create';
    // Hosted free-activity history pilot is opt-in on the exact QA origin only.
    // The application still checks the authenticated synthetic Client A / Coach
    // identities, and the backend independently enforces its scoped release gate.
    const hostedSportsPilot=runtime.connectedLive360HostedPilot===true
      &&runtime.connectedLive360HistoryQaCertified===true
      &&runtime.enabled===true&&runtime.qaOnly===true
      &&globalThis.location?.origin==='https://m26-canary.iberfit.cl'
      &&runtime.projectRef==='gjztkdwfmunnzhtvxrsu'
      &&runtime.url==='https://gjztkdwfmunnzhtvxrsu.supabase.co';
    const app=await bootstrapDeadline(
      hostedSportsPilot?createM26Application({connectedLive360PilotHarness:true}):createM26Application(),
      BOOTSTRAP_PHASE_TIMEOUTS.create,
      'M26_BOOTSTRAP_CREATE_TIMEOUT',
    );

    bootstrapPhase='mount';
    await bootstrapDeadline(
      app.mount(),
      BOOTSTRAP_PHASE_TIMEOUTS.mount,
      'M26_BOOTSTRAP_MOUNT_TIMEOUT',
    );

    globalThis.__IBERFIT_M26_APP__=app;
    removeMinimalAuthBootstrap();
    clearBootstrapWatchdog();
    clearBootstrapReloadGuard();
    clearBootstrapAutoRepairGuard();
    bootstrapRecoveryMounted=false;
    root.removeEventListener('click',onBootstrapRecoveryClick);

    bootstrapPhase='enhancement';
    try{
      globalThis.__IBERFIT_M26_SESSION_VALUE_LOOP__?.destroy?.();
      globalThis.__IBERFIT_M26_SESSION_VALUE_LOOP__=await bootstrapDeadline(
        installSessionValueLoop({
          root,
          getState:()=>app.getState(),
        }),
        BOOTSTRAP_PHASE_TIMEOUTS.enhancement,
        'M26_BOOTSTRAP_ENHANCEMENT_TIMEOUT',
      );
    }catch{
      globalThis.__IBERFIT_M26_SESSION_VALUE_LOOP__=null;
    }
    bootstrapPhase='ready';
    warmReleaseCacheInBackground();
    return app;
  })();

  try{
    return await fullAppPromise;
  }catch(error){
    fullAppPromise=null;
    throw error;
  }
}

if(runtime.enabled){
  installMinimalAuthBootstrap();
  let preauthDecisionKnown=false;
  try{
    // Do not download the entire Client/Coach/Admin graph merely to display
    // sign-in. Existing sessions and Auth/deep-link callbacks keep the
    // original complete, secured bootstrap and account recovery.
    const [{createSessionVault},preauthPolicy]=await bootstrapDeadline(Promise.all([
      import('/src/m26/app/session-vault.js'),
      import('/src/m26/app/preauth-start-policy.js'),
    ]),6000,'M26_PREAUTH_MODULE_TIMEOUT');
    minimalEmailPreference=preauthPolicy;
    const {shouldLoadFullApplicationImmediately}=preauthPolicy;
    const savedSession=createSessionVault().load();
    preauthDecisionKnown=true;
    if(shouldLoadFullApplicationImmediately({
      session:savedSession,
      locationLike:globalThis.location,
    })){
      startBootstrapWatchdog();
      await loadFullApplication();
    }else{
      minimalEmailPreference.applyRememberedEmail(minimalAuthForm());
      enableMinimalAuthShell({reveal:true});
    }
  }catch(error){
    clearBootstrapWatchdog();
    if(preauthDecisionKnown&&minimalAuthInstalled&&!minimalAuthBusy)surfaceDeferredFullAppFailure(error);
    else renderBootstrapRecovery(error);
  }
}else{
  if(!globalThis.__IBERFIT_M26_RUNTIME__)renderBootstrapRecovery(new Error('M26_RUNTIME_CONFIG_UNAVAILABLE'));
  else settleDisabledAuthShell();
  async function elevateDisabledAuth(event){
    const action=event.target.closest?.('[data-auth-action]')?.getAttribute?.('data-auth-action');
    if(action!=='forgot-password')return;

    event.preventDefault();
    event.stopImmediatePropagation();
    root.removeEventListener('click',elevateDisabledAuth,true);

    try{
      await loadFullApplication();
      root.querySelector?.('[data-auth-action="forgot-password"]')?.click();
    }catch(error){
      root.addEventListener('click',elevateDisabledAuth,true);
      throw error;
    }
  }

  root.addEventListener('click',elevateDisabledAuth,true);

  if(globalThis.__IBERFIT_M26_RUNTIME__)globalThis.__IBERFIT_M26_APP__=Object.freeze({
    runtime,
    mount:async()=>false,
    resume:async()=>false,
    login:async()=>{throw new Error('M26_BACKEND_DISABLED');},
    getState:()=>Object.freeze({}),
    destroy:()=>root.removeEventListener('click',elevateDisabledAuth,true),
  });
}