// A waiting release must not replace a running document. This classic script
// remains a compatible entry point for cached HTML; app.js performs the normal
// registration/update check. The browser activates the waiting worker when no
// clients of the previous worker remain. Never request SKIP_WAITING here.

// The main module cannot handle its own download failure. Only expose a
// manual reload here; never force activation, clear storage or reload itself.
(()=>{
  const doc=globalThis.document;
  if(!doc)return;
  const fallback=doc.querySelector('[data-entry-fallback]');
  if(!fallback)return;
  const show=()=>{
    if(globalThis.__IBERFIT_M26_ENTRY_STARTED__)return;
    fallback.hidden=false;
    const progress=doc.querySelector('.m26-entry-progress');
    if(progress)progress.hidden=true;
    doc.querySelector('[data-static-auth-bootstrap] .m26-auth-card')?.setAttribute('aria-busy','false');
    const title=doc.querySelector('[data-static-auth-bootstrap] #m26-auth-title');
    if(title)title.textContent='No se completó el inicio';
    const copy=doc.querySelector('[data-static-auth-bootstrap] .m26-auth-copy>p:last-child');
    if(copy)copy.textContent='Tu cuenta y los datos del dispositivo se conservan.';
  };
  fallback.querySelector('[data-entry-retry]')?.addEventListener('click',()=>globalThis.location?.reload?.());
  doc.addEventListener('error',(event)=>{
    const src=event.target?.getAttribute?.('src');
    if(src==='/m26/app.js')show();
  },true);
  globalThis.setTimeout?.(show,8000);
})();
