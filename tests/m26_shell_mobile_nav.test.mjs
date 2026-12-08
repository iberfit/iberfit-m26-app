import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {closeUnavailableMobileMore} from '../src/m26/shell/mobile-more-disclosure.js';
import {createProductionState} from '../src/m26/production-state.js';
import {createShellViewModel} from '../src/m26/shell/shell-view-model.js';
import {renderM26Shell} from '../src/m26/shell/shell-render.js';
import {bindMobileOverflowEscapeSupport,bindShellDisclosureDismissSupport,dismissOpenMobileOverflow} from '../src/m26/rc39/shell-enhancer.js';

const runtimeCss=fs.readFileSync(new URL('../src/m26/design/runtime-static.css',import.meta.url),'utf8');
const clientId='57339e70-7a99-48d6-820f-7d4a51f89d9d';

function readyState(role,{selectedClientId=clientId,activeArea='hoy'}={}){
  const identity=role==='client'
    ? {id:'61227666-d8b4-4d1e-aa08-2405ad2000db',role,clientId,name:'Cliente QA M26'}
    : {id:'2425747b-93aa-44ed-86f3-334919a1f832',role,name:'Coach QA M26'};
  return createProductionState({
    hydration:{status:'ready',error:null,confirmedAt:'2026-07-18T21:00:00Z',serverTime:'2026-07-18T21:00:00Z'},
    identity,
    environment:'PRODUCTION',
    canary:{active:true,scope:'allowlist',version:'M26-SHELL-MOBILE'},
    selectedClientId,
    activeArea,
    collections:{
      ...createProductionState().collections,
      clients:[{id:clientId,name:'Cliente Prueba IBERFIT',modalidad:'Híbrido'}],
    },
  });
}

function mobileOverflow(html){
  const match=String(html).match(/<div\b[^>]*class="m26-mobile-more-menu"[^>]*>([\s\S]*?)<\/div><\/details>/u);
  assert.ok(match,'debe renderizar el menú móvil Más');
  return match[1];
}

test('Más resalta la sección activa sin marcar el disclosure como página actual',()=>{
  const vm=createShellViewModel(readyState('client',{activeArea:'informes'}));
  const html=renderM26Shell(vm);
  assert.match(html,/<details class="m26-mobile-more is-active" data-m26-more-active="true"><summary\b[^>]*>/u);
  assert.doesNotMatch(html,/<details class="m26-mobile-more is-active"[^>]*><summary aria-current="page">/u);
  assert.match(mobileOverflow(html),/data-m26-area="informes" aria-current="page"/u);
});

test('Más bloquea contexto Coach sin cliente y conserva accesos globales',()=>{
  const vm=createShellViewModel(readyState('coach',{selectedClientId:null,activeArea:'hoy'}));
  const menu=mobileOverflow(renderM26Shell(vm));
  assert.doesNotMatch(menu,/data-m26-area="expediente"/u);
  assert.match(menu,/disabled aria-disabled="true" aria-label="Expediente"/u);
  assert.doesNotMatch(menu,/data-m26-area="iri"/u);
  assert.match(menu,/class="m26-nav-item is-disabled" type="button" disabled aria-disabled="true"/u);
  assert.match(menu,/data-m26-area="biblioteca"/u);
  assert.match(menu,/data-m26-area="ajustes"/u);
});

test('pulido móvil mantiene safe-area y objetivos táctiles en el shell',()=>{
  assert.match(runtimeCss,/\.m26-mobile-nav \{ padding-bottom: max\(\.55rem, env\(safe-area-inset-bottom\)\);/u);
  assert.match(runtimeCss,/\.m26-mobile-nav \.m26-nav-item, \.m26-mobile-more > summary \{ min-height: 3\.25rem; touch-action: manipulation;/u);
  assert.match(runtimeCss,/\.m26-main \{ scroll-padding-bottom: calc\(5rem \+ env\(safe-area-inset-bottom\)\); \}/u);
});

test('Más abierto funciona como sheet móvil descartable por toque exterior',()=>{
  assert.match(runtimeCss,/\.m26-mobile-more\[open\] > summary \{ position: fixed; inset: 0; z-index: 999;/u);
  assert.match(runtimeCss,/background: rgba\(2,10,7,\.58\); box-shadow: none; font-size: 0; cursor: pointer; backdrop-filter: blur\(2px\);/u);
  assert.match(runtimeCss,/\.m26-mobile-more\[open\] \.m26-mobile-more-menu \{ max-height: calc\(100dvh - 5\.75rem - max\(1rem, env\(safe-area-inset-top\)\)\);/u);
  assert.match(runtimeCss,/-webkit-overflow-scrolling: touch; scrollbar-gutter: stable;/u);
});

test('Escape cierra Más, evita el evento y restaura foco sin duplicar listeners',async()=>{
  let open=true;
  let focused=false;
  let keydown=null;
  let listenerCount=0;
  const summary={focus(options){focused=options?.preventScroll===true;}};
  const details={
    removeAttribute(name){if(name==='open')open=false;},
    querySelector(selector){return selector==='summary'?summary:null;},
    contains(){return false;},
  };
  const documentLike={
    addEventListener(type,listener){
      if(type==='keydown'){
        listenerCount+=1;
        keydown=listener;
      }
    },
    querySelector(selector){return open&&String(selector).includes('.m26-mobile-more[open]')?details:null;},
  };

  assert.equal(bindMobileOverflowEscapeSupport(documentLike),true);
  assert.equal(bindMobileOverflowEscapeSupport(documentLike),false);
  assert.equal(listenerCount,1);

  let prevented=false;
  keydown({key:'Enter',preventDefault(){prevented=true;}});
  assert.equal(open,true);
  assert.equal(prevented,false);

  keydown({key:'Escape',preventDefault(){prevented=true;}});
  assert.equal(open,false);
  assert.equal(prevented,true);
  await Promise.resolve();
  assert.equal(focused,true);
  assert.equal(dismissOpenMobileOverflow(documentLike),false);
});

test('disclosures del topbar cierran al pulsar fuera o Escape sin cerrar por clic interior',async()=>{
  let open=true;
  let focused=false;
  const listeners={};
  const inside={id:'inside'};
  const outside={id:'outside'};
  const summary={focus(options){focused=options?.preventScroll===true;}};
  const details={
    removeAttribute(name){if(name==='open')open=false;},
    querySelector(selector){return selector==='summary'?summary:null;},
    contains(target){return target===inside;},
  };
  const documentLike={
    addEventListener(type,listener){listeners[type]=listener;},
    querySelector(selector){return open&&String(selector).includes('.m26-settings-menu[open]')?details:null;},
  };

  assert.equal(bindShellDisclosureDismissSupport(documentLike),true);
  listeners.click({target:inside});
  assert.equal(open,true);
  listeners.click({target:outside});
  assert.equal(open,false);
  assert.equal(focused,false);

  open=true;
  let prevented=false;
  listeners.keydown({key:'Escape',preventDefault(){prevented=true;}});
  assert.equal(open,false);
  assert.equal(prevented,true);
  await Promise.resolve();
  assert.equal(focused,true);
});

test('formularios móviles conservan separación del teclado sin ocultar la navegación inferior',()=>{
  assert.match(runtimeCss,/\.m26-main :is\(input,textarea,select,\[contenteditable="true"\]\) \{ scroll-margin-bottom: calc\(6\.5rem \+ env\(safe-area-inset-bottom\)\); \}/u);
  assert.doesNotMatch(runtimeCss,/\.m26-shell:has\(\.m26-main :is\(input,textarea,select,\[contenteditable="true"\]\):focus\) \.m26-mobile-nav/u);
  assert.doesNotMatch(runtimeCss,/\[data-m26-text-entry-active="true"\] \.m26-mobile-nav/u);
  assert.doesNotMatch(runtimeCss,/\.m26-mobile-nav \{[^}]*pointer-events: none;/su);
  assert.match(runtimeCss,/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.m26-mobile-nav \{ transition: none; \}/u);
});

test('topbar estrecho conserva solo contexto de trabajo y deja la cuenta en Más',()=>{
  const vm=createShellViewModel(readyState('coach'));
  const html=renderM26Shell(vm);
  assert.match(runtimeCss,/@media \(max-width: 580px\) \{[\s\S]*?\.m26-topbar-actions \{ width: 100%; display: grid; grid-template-columns: minmax\(0,1fr\);/u);
  assert.match(runtimeCss,/\.m26-topbar-actions \.m26-client-selector, \.m26-topbar-actions \.m26-client-context \{ width: 100%; max-width: none; min-width: 0; \}/u);
  assert.match(runtimeCss,/\.m26-topbar-actions \.m26-coach-command-launcher \{ width: 100%; min-width: 0; max-width: 100%;/u);
  assert.match(runtimeCss,/\.m26-topbar-actions \.m26-coach-command-launcher kbd \{ display: none; \}/u);
  assert.doesNotMatch(html,/\.m26-topbar-actions \[data-m26-action="logout"\]/u);
  assert.match(runtimeCss,/@media\(max-width:900px\)\{\.m26-sidebar\{display:none\}/u);
  assert.equal((html.match(/data-m26-action="logout"/gu)||[]).length,1);
});

test('sidebar marca el grupo activo y permanece utilizable en escritorio',()=>{
  const vm=createShellViewModel(readyState('coach',{activeArea:'agenda'}));
  const html=renderM26Shell(vm);
  assert.match(html,/<section class="m26-nav-group is-active-group">[\s\S]*?data-m26-area="agenda" aria-current="page"[\s\S]*?<\/section>/u);
  assert.match(runtimeCss,/@media \(min-width: 901px\) \{[\s\S]*?\.m26-sidebar \{ position: sticky; top: 0; height: 100dvh; max-height: 100dvh; overscroll-behavior: contain; \}/u);
});

function unavailableMoreHarness({client=false,visible=false,focused=true,foreignInert=false}={}){
 const attributes=new Set(),attrs=new Map();
 const element=()=>({dataset:{},hasAttribute:k=>attributes.has(k),setAttribute(k){attributes.add(k);},removeAttribute(k){attributes.delete(k);}});
 const main=element(),topbar=element();
 // This separate pre-existing lock must survive dismissal.
 const topAttrs=new Set(foreignInert?['inert']:[]);
 topbar.hasAttribute=k=>topAttrs.has(k);
 topbar.setAttribute=k=>topAttrs.add(k);
 topbar.removeAttribute=k=>topAttrs.delete(k);
 main.dataset.m26MobileMoreInert='true';main.setAttribute('inert');
 if(!foreignInert){topbar.dataset.m26MobileMoreInert='true';topbar.setAttribute('inert');}
 let focusCount=0;
 main.closest=()=>main.hasAttribute('inert')?main:null;
 main.focus=()=>{focusCount++;};
 const workspace={dataset:{m26MobileMoreOpen:'true'},querySelector:s=>s.endsWith('.m26-main')?main:topbar};
 const shell={dataset:{m26MobileMoreOpen:'true'},querySelector:()=>workspace};
 const document={activeElement:null,defaultView:{getComputedStyle:()=>({visibility:'visible'})}};
 const summary={ownerDocument:document,getClientRects:()=>visible?[{}]:[],setAttribute:(k,v)=>attrs.set(k,v)};
 document.activeElement=focused?summary:{};
 const details={open:true,querySelector:()=>summary,contains:n=>n===summary,closest:()=>shell,matches:s=>!client&&s==='details.m26-mobile-more',removeAttribute(k){if(k==='open')this.open=false;}};
 const root={querySelectorAll:()=>details.open?[details]:[],querySelector:()=>main};
 return {root,details,main,topbar,shell,workspace,attrs,focusCount:()=>focusCount};
}
test('UX08E hidden professional dock releases its own inert lock and restores usable focus',()=>{
 const h=unavailableMoreHarness({foreignInert:true});
 assert.equal(closeUnavailableMobileMore(h.root),1);
 assert.equal(h.details.open,false);
 assert.equal(h.attrs.get('aria-expanded'),'false');
 assert.equal(h.main.hasAttribute('inert'),false);
 assert.equal(h.topbar.hasAttribute('inert'),true);
 assert.equal(h.shell.dataset.m26MobileMoreOpen,undefined);
 assert.equal(h.workspace.dataset.m26MobileMoreOpen,undefined);
 assert.equal(h.focusCount(),1);
 assert.equal(closeUnavailableMobileMore(h.root),0);
});
test('UX08E visible drawer remains open; hidden client drawer closes without stealing unrelated focus',()=>{
 const visible=unavailableMoreHarness({visible:true});
 assert.equal(closeUnavailableMobileMore(visible.root),0);
 assert.equal(visible.details.open,true);
 assert.equal(visible.main.hasAttribute('inert'),true);
 const client=unavailableMoreHarness({client:true,focused:false});
 assert.equal(closeUnavailableMobileMore(client.root),1);
 assert.equal(client.details.open,false);
 assert.equal(client.attrs.get('aria-expanded'),'false');
 assert.equal(client.focusCount(),0);
});
test('UX08E adaptive layout keeps professional synchronization visible and checks drawer availability',()=>{
 const css=fs.readFileSync('src/m26/design/adaptive-layout.css','utf8');
 const controller=fs.readFileSync('src/m26/shell/shell-controller.js','utf8');
 assert.match(css,/\[data-m26-layout="compact-touch"\] \.m26-topbar-actions \.m26-operation-status/u);
 assert.doesNotMatch(css,/\[data-m26-layout="compact-touch"\] \.m26-operation-status\s*\{/u);
 assert.match(controller,/function syncAdaptiveLayout\(\)[\s\S]*?closeUnavailableMobileMore\(root\);\s*return layout;/u);
});
