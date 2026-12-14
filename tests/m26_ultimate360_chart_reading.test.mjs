import test from 'node:test';
import assert from 'node:assert/strict';
import {buildLongitudinalLineOption} from '../src/m26/data-experience/echarts-element.js';
const points=[{date:'2026-12-01',value:12345},{date:'2026-12-03',value:0}];
for(const locale of ['es-CL','en-GB','fr-FR','pt-BR']){
 test(`chart axes, references and tooltips use ${locale} without changing data`,()=>{
  const option=buildLongitudinalLineOption({points,calendarStart:'2026-12-01',calendarEnd:'2026-12-03',unit:'kg',referenceValue:12345.2,locale});
  const value=new Intl.NumberFormat(locale,{maximumFractionDigits:1}).format(12345.2);
  assert.equal(option.yAxis.axisLabel.formatter(12345.2),value);
  assert.equal(option.tooltip.valueFormatter(12345.2),value+' kg');
  assert.ok(option.series[0].markLine.data[0].label.formatter.endsWith(value+' kg'));
  assert.deepEqual(option.series[0].data,[12345,null,0]);
  assert.equal(option.tooltip.valueFormatter(null),'—');
  assert.equal(option.grid.containLabel,true);
 });
}
test('unknown locale safely falls back to Chile; small axis increments remain distinct',()=>{
 const option=buildLongitudinalLineOption({locale:'invalid_locale'});
 assert.equal(option.yAxis.axisLabel.formatter(12345),'12.345');
 assert.notEqual(option.yAxis.axisLabel.formatter(0.001),option.yAxis.axisLabel.formatter(0.002));
});
