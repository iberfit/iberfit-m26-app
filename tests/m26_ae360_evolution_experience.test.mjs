import test from 'node:test';
import assert from 'node:assert/strict';
import {renderProgressDecisionLayer} from '../src/m26/data-experience/progress-decision-ui.js';
import {applyEvolutionMetricSelection} from '../src/m26/data-experience/longitudinal-ui.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';

const pillar=(id,status='strong',value=1)=>({id,label:id,status,value,unit:'registros',evidence:'Registro confirmado',context:'Contexto autorizado'});
test('AE360 professional retains all five areas, prioritizes review, and keeps IRI outside when requested',()=>{
 const hub={pillars:[pillar('consistency'),pillar('strength'),pillar('volume'),pillar('wellbeing'),pillar('activity','review')],actionable:['activity'],diagnosticBaseline:{available:true}};
 for(const role of ['coach','admin']){
  const html=renderProgressDecisionLayer(hub,{role,includeDiagnostic:false});
  const [main,additional]=html.split('<details class="m26-progress-additional">');
  assert.equal((html.match(/data-progress-pillar=/g)||[]).length,5);
  assert.match(main,/data-progress-pillar="activity"/);
  assert.match(additional,/data-progress-pillar="wellbeing"/);
  assert.ok(main.indexOf('Prioridad de revisión')<main.indexOf('data-progress-pillar='));
  assert.doesNotMatch(html,/data-progress-baseline/);
 }
});
test('AE360 invalid review is not prioritized; all valid review areas stay visible',()=>{
 const ids=['consistency','strength','volume','wellbeing','activity'];
 const all=ids.map(id=>pillar(id,'review'));
 const html=renderProgressDecisionLayer({pillars:all,actionable:ids},{role:'coach'});
 assert.doesNotMatch(html,/m26-progress-additional/);
 const invalid=renderProgressDecisionLayer({pillars:[pillar('invalid','review',null),...all],actionable:['invalid',...ids]},{role:'coach'});
 assert.doesNotMatch(invalid.split('<details')[0],/data-progress-pillar="invalid"/);
 assert.match(invalid.split('<details')[1],/data-progress-pillar="invalid"/);
 assert.doesNotMatch(invalid,/Prioridad de revisión:<\/strong> invalid/);
});
test('AE360 single metric uses full analysis grid; all restores comparison without duplicate cards',()=>{
 const grid={dataset:{}};
 const cards=['steps','hrvMs','sleepMinutes'].map(metric=>({dataset:{metric},hidden:false,closest:()=>grid}));
 assert.equal(applyEvolutionMetricSelection(cards,'hrvMs'),'hrvMs');
 assert.equal(grid.dataset.metricSelection,'hrvMs');
 assert.deepEqual(cards.map(x=>x.hidden),[true,false,true]);
 assert.equal(applyEvolutionMetricSelection(cards,'all'),'all');
 assert.equal(grid.dataset.metricSelection,'all');
 assert.deepEqual(cards.map(x=>x.hidden),[false,false,false]);
 assert.equal(applyEvolutionMetricSelection(cards,'invalid'),'steps');
 assert.equal(grid.dataset.metricSelection,'steps');
});
test('AE360 professional evidence disclosure localized',()=>{
 for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate('Ver todas las áreas de evidencia',{language}),'Ver todas las áreas de evidencia');
});
