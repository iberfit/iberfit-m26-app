import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderClientBottomNav} from '../src/m26/modules/route-render.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('AE01 navigation typography has one owner; legacy progress and planning rules do not replace translated labels',()=>{
 const css=read('src/m26/ui/client-bottom-nav.css');
 for(const path of ['src/m26/rc39/rc39.css','src/m26/design/runtime-static.css','src/m26/ui/client-360.js'])assert.doesNotMatch(read(path),/\.m26-client-bottom-nav-item\[data-m26-area="(?:planificacion|progreso)"\]\s+\.m26-client-bottom-nav-label/u,path);
 assert.match(css,/@media \(max-width: 1100px\)\s*\{\s*button\.m26-client-bottom-nav-item \.m26-client-bottom-nav-label-full\s*\{\s*display:none;/u);
});
test('AE01 exact source labels and accessible names are translated in all supported languages',()=>{
 for(const [source,expected] of [['Hoy',['Today','Aujourd’hui','Hoje']],['Mensajes',['Messages','Messages','Mensagens']],['Mi actividad',['My activity','Mon activité','A minha atividade']]])assert.deepEqual(['en','fr','pt'].map(language=>iberfitSurfaceTranslate(source,{language})),expected);
 for(const source of ['Navegación principal de la aplicación cliente','Preferencias y privacidad','Explica esta pantalla cuando lo necesites'])for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate(source,{language}),source);
});
test('AE01 training and IRI-only navigation preserve destinations and accessible current-page semantics',()=>{
 const all=renderClientBottomNav({kind:'progreso'});
 assert.equal((all.match(/aria-current="page"/g)||[]).length,1);
 assert.match(all,/data-m26-area="progreso"[^>]*aria-label="Progreso" aria-current="page"/u);
 const iri=renderClientBottomNav({kind:'informes',clientNavigationAreas:['hoy','informes','mensajes','ajustes']});
 assert.deepEqual([...iri.matchAll(/data-m26-area="([^"]+)"/g)].map(m=>m[1]),['hoy','informes','mensajes','ajustes']);
 assert.equal((iri.match(/aria-current="page"/g)||[]).length,1);
});
test('AE01 professional navigation retains readable mobile and tablet labels and matching runtime CSS',()=>{
 const compact=read('src/m26/rc39/rc39.css');
 assert.match(compact,/\.m26-sidebar-logout\{\s*min-height:44px;[^}]*font-size:\.75rem;line-height:1\.2;/u);
 const premium=read('src/m26/design/premium-ux.css');
 assert.match(premium,/\.m26-mobile-more > summary \{[^}]*font-size: \.75rem;/u);
 for(const path of ['src/m26/design/runtime-static.css','src/m26/ui/progress-continuity.js']){
  assert.match(read(path),/\.m27-progress-quicknav a\{[^}]*min-height:2\.75rem;[^}]*font-size:\.875rem;[^}]*line-height:1\.2;/u,path);
 }
});
