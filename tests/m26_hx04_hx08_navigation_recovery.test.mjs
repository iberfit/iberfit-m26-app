import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const shell=readFileSync(new URL('../src/m26/shell/shell-controller.js',import.meta.url),'utf8');
const ui=readFileSync(new URL('../src/m26/workflows/session-ui.js',import.meta.url),'utf8');
const lang=readFileSync(new URL('../src/m26/ui/i18n-surface.js',import.meta.url),'utf8');
const guide=readFileSync(new URL('../src/m26/onboarding/client-contextual-guide.js',import.meta.url),'utf8');
const helpers=shell.match(/function clientMoreMenuItems\(disclosure\)\{[\s\S]*?\n\}\nfunction handleClientMoreNavigationKey\(event\)\{[\s\S]*?\n\}/u)?.[0];
assert.ok(helpers,'extract the production helper, not a parallel implementation');
const keyHandler=vm.runInNewContext(helpers+'\nhandleClientMoreNavigationKey');
function fixture(){
  let focus='',calls=0; const attrs=new Map();
  const summary={setAttribute:(k,v)=>attrs.set(k,v)};
  const disclosure={open:false,setAttribute(){},hasAttribute(){return this.open;},querySelector:()=>summary,querySelectorAll:()=>items};
  const item=(id,options={})=>({disabled:options.disabled, getAttribute:k=>k==='aria-disabled'&&options.ariaDisabled?'true':null, closest:s=>s==='[hidden]'&&options.hidden?{}:s==='[role="menuitem"]'?items.find(x=>x.id===id):s==='details.m26-client-bottom-nav-more'?disclosure:null,focus(){focus=id;},scrollIntoView(){calls++;},click(){throw Error('focus must not activate routes');},id});
  const items=[item('a'),item('hidden',{hidden:true}),item('disabled',{disabled:true}),item('ariaDisabled',{ariaDisabled:true}),item('b')];
  const trigger={closest:s=>s==='details.m26-client-bottom-nav-more'?disclosure:s.endsWith(' > summary')?summary:null};
  const fire=(key,target=trigger,extra={})=>{let prevented=false;const handled=keyHandler({key,target,preventDefault(){prevented=true;},...extra});return {handled,prevented};};
  return {disclosure,summary,attrs,items,trigger,fire,focus:()=>focus,calls:()=>calls};
}
test('HX04 arrow opens the menu with synchronized state and focuses the first accessible item',()=>{const f=fixture();assert.deepEqual(f.fire('ArrowDown'),{handled:true,prevented:true});assert.equal(f.disclosure.open,true);assert.equal(f.attrs.get('aria-expanded'),'true');assert.equal(f.focus(),'a');assert.equal(f.calls(),1);});
test('HX04 reverse opening selects the last available destination',()=>{const f=fixture();f.fire('ArrowUp');assert.equal(f.focus(),'b');});
test('HX04 navigation wraps and skips hidden and disabled controls; Home and End work',()=>{const f=fixture();f.fire('ArrowDown');f.fire('ArrowDown',f.items[0]);assert.equal(f.focus(),'b');f.fire('ArrowDown',f.items[4]);assert.equal(f.focus(),'a');f.fire('ArrowUp',f.items[0]);assert.equal(f.focus(),'b');f.fire('Home',f.items[4]);assert.equal(f.focus(),'a');f.fire('End',f.items[0]);assert.equal(f.focus(),'b');});
test('HX04 native Tab, modified keys, outside targets, and closed menu children are untouched',()=>{const f=fixture();for(const [key,target,extra] of [['Tab',f.trigger,{}],['ArrowDown',f.trigger,{ctrlKey:true}],['ArrowDown',f.trigger,{defaultPrevented:true}],['ArrowDown',{closest:()=>null},{}],['ArrowDown',f.items[0],{}]])assert.deepEqual(f.fire(key,target,extra),{handled:false,prevented:false});assert.equal(f.disclosure.open,false);});
test('HX04 existing keyboard click and Escape retain their paths and guidance is suppressed when the dock menu opens',()=>{assert.match(shell,/if\(handleClientMoreNavigationKey\(event\)\)return;\s*if\(event\?\.key!=='Escape'\)return;/u);assert.match(shell,/if\(next&&event\.detail===0\)\{\s*const first=clientMoreMenuItems\(details\)\[0\];/u);assert.match(guide,/details\.m26-client-bottom-nav-more\[open\] > summary/u);});
test('HX06 preparation copy refers to the actual start label in both roles',()=>{assert.match(ui,/Prescripción, no ejecución\. Pulsa «Comenzar entrenamiento»/u);assert.match(ui,/Objetivos planificados, no resultados\. Para empezar, pulsa «Comenzar entrenamiento»/u);assert.match(ui,/data-session-action="start">Comenzar entrenamiento<\/button>/u);});
test('HX07 missing active step exposes safe exit and sync evidence, never a fake completion',()=>{const branch=ui.match(/if\(!step\)return `<section class="m26-panel m26-session-live-hero" data-session-step-unavailable>[\s\S]*?<\/section>`;/u)?.[0];assert.ok(branch);const render=vm.runInNewContext(`(function(){${branch}})`,{step:null,professionalClientContext:'OWNER',state:'STATE',sync:'SYNC'});const html=render();assert.match(html,/OWNERSTATESYNC/u);assert.match(html,/No se ha podido mostrar el paso actual/u);assert.match(html,/data-session-action="exit-session">Guardar y salir/u);assert.doesNotMatch(html,/Sesión finalizada|data-session-action="finish"|data-session-action="start"/u);});
test('HX06/07 all new copy has four-language coverage',()=>{for(const phrase of ['Prescripción, no ejecución. Pulsa «Comenzar entrenamiento» y registra únicamente el trabajo realmente realizado.','Objetivos planificados, no resultados. Para empezar, pulsa «Comenzar entrenamiento».','No se ha podido mostrar el paso actual','Guarda y vuelve a abrir la sesión. Si el problema continúa, revisa el estado de sincronización.']){const row=lang.split('\n').find(line=>line.trim().startsWith('["'+phrase+'",'));assert.ok(row,phrase);assert.equal(JSON.parse(row.trim().replace(/,$/,'')).length,4);}});
