import test from 'node:test';
import assert from 'node:assert/strict';
import {evolutionPeriodReading,evolutionPeriodStatus} from '../src/m26/data-experience/longitudinal-ui.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const measured={daysWithData:1,average:0,min:0,max:0,latest:0,latestDate:'2026-12-11',comparable:true};
test('one observed day retains real zero and singular copy',()=>{
 const r=evolutionPeriodReading(measured,7,'min');
 assert.equal(r.average,'0 min');assert.equal(r.daysWithData,'1 / 7');
 assert.equal(evolutionPeriodStatus(measured,7),'Ventana del gráfico: 7 días · 1 día con dato, 14 % de cobertura.');
});
test('missing coverage does not become zero coverage',()=>{
 for(const n of [null,undefined,-1,8,1.5,'1']){
  const r=evolutionPeriodReading({...measured,daysWithData:n},7);
  assert.equal(r.coverageRatio,null);assert.equal(r.daysWithData,'—');assert.equal(r.average,'—');
  assert.match(evolutionPeriodStatus({...measured,daysWithData:n},7),/Cobertura no disponible/);
 }
});
test('zero observed days does not make stale values current',()=>{
 const r=evolutionPeriodReading({...measured,daysWithData:0},7);
 assert.equal(r.coverageRatio,0);assert.equal(r.latest,'—');assert.equal(r.average,'—');
 assert.match(evolutionPeriodStatus({daysWithData:0},7),/0 días con dato, 0 %/);
});
test('non-comparable methods retain latest but suppress average and range',()=>{
 const r=evolutionPeriodReading({...measured,comparable:false},28,'min');
 assert.equal(r.latest,'0 min');assert.equal(r.average,'—');assert.equal(r.range,'—');
});
test('invalid period cannot expose stale values',()=>{
 for(const n of [0,-1,NaN,Infinity,7.5,'7']){
  const r=evolutionPeriodReading(measured,n);
  assert.equal(r.latest,'—');assert.equal(r.average,'—');assert.equal(r.coverageRatio,null);
  assert.equal(evolutionPeriodStatus(measured,n),'Cobertura no disponible.');
 }
});
test('reference context remains available in all existing languages',()=>{
 for(const label of ['Comparación de referencia · independiente del periodo del gráfico.','Comparación y tendencia de referencia · independientes del periodo del gráfico.'])
 for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate(label,{language}),label);
});
