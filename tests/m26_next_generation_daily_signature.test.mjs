import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderClientDayContext} from '../src/m26/experience/client-day-context.js';
const css=readFileSync(new URL('../src/m26/design/dark-iberfit-v2.css',import.meta.url),'utf8');
const premium=readFileSync(new URL('../src/m26/design/premium-ux.css',import.meta.url),'utf8');
const snapshot={asOf:'2026-12-12',wellbeing:{status:'today',date:'2026-12-12',metrics:{energy:7}},movement:{status:'today',date:'2026-12-12',metrics:{steps:8320},provenance:{steps:['Health Connect','Salud de Apple (HealthKit)']}},training:{completed28:12,countSource:'confirmed-execution'}};
test('NG06A daily next action and explanatory copy share one logical block',()=>{
 const html=renderClientDayContext(snapshot);
 assert.match(html,/<footer class="m26-client-day-footer"><div class="m26-client-day-footer-copy"><p class="m26-client-day-next">[^<]+<\/p><p>Bienestar percibido, actividad y entrenamiento son fuentes distintas; no cambian tu plan por sí solas\.<\/p><\/div><nav/u);
});
test('NG06A client controls target 48px and preserve visible keyboard focus',()=>{
 assert.match(css,/\.m26-shell\[data-m26-role="client"\] \.m26-client-day-context \.m26-client-day-footer nav>button\[data-m26-area\]\{\s*min-height:48px;min-width:48px;/u);
 assert.match(css,/\.m26-shell \.m26-client-day-footer button:focus-visible\{\s*outline:3px solid/u);
});
test('NG06A labels and provenance have readable 14px rem equivalent, without promoting sources to values',()=>{
 assert.match(css,/\.m26-shell \.m26-client-day-metric dt\{[^}]*font-size:\.875rem/u);
 assert.match(premium,/\.m26-shell \.m26-client-day-metric \.m26-client-day-source\{font-size:\.875rem;font-weight:400/u);
 assert.match(css,/\.m26-shell \.m26-client-day-metric dd\{[^}]*font-size:clamp\(1\.125rem,1\.8vw,1\.375rem\)/u);
});
test('NG06A metric columns reflow to available width and preserve all source values',()=>{
 assert.match(css,/\.m26-shell \.m26-client-day-metrics\{[^}]*repeat\(auto-fit,minmax\(min\(100%,8rem\),1fr\)\)/u);
 const html=renderClientDayContext(snapshot);assert.match(html,/8\.320/u);assert.match(html,/Health Connect · Salud de Apple \(HealthKit\)/u);assert.match(html,/Sesiones confirmadas · 28 días<\/dt><dd>12<\/dd>/u);
});
test('NG06A existing destinations remain unchanged and never duplicate the hero destination',()=>{
 for(const heroArea of [null,'actividad','progreso','sesion']){
  const html=renderClientDayContext(snapshot,{heroArea});const areas=[...html.matchAll(/data-m26-area="([^"]+)"/gu)].map(x=>x[1]);
  assert.deepEqual(areas,['progreso','actividad'].filter(x=>x!==heroArea));
 }
});
