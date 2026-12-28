import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderAthleticClientEvidence} from '../src/m26/design/athletic-client-evidence.js';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const css=read('src/m26/design/iberfit-premium-v3.css');
const start='/* SIGNATURE DESIGN & ERGONOMICS 360';
const end='/* END SIGNATURE DESIGN & ERGONOMICS 360 */';
const block=css.slice(css.indexOf(start),css.indexOf(end));

test('Signature 360 is confined to existing authenticated role surfaces and asset',()=>{
  assert.equal(css.split(start).length,2);
  assert.equal(css.split(end).length,2);
  assert.ok(block.includes('[data-m26-role="client"]'));
  assert.ok(block.includes('[data-m26-role="coach"]'));
  assert.ok(block.includes('[data-m26-role="admin"]'));
  assert.doesNotMatch(block,/!important|position\s*:\s*(?:fixed|sticky)|display\s*:\s*none|@import|url\(/u);
  assert.match(read('public/m26/index.html'),/data-href="\/src\/m26\/design\/iberfit-premium-v3\.css"/u);
});

test('effort sizing uses content width and preserves focus and forced-colors',()=>{
  assert.match(block,/repeat\(auto-fit,minmax\(min\(100%,max\(44px/u);
  assert.match(block,/min-block-size:48px/u);
  assert.match(block,/prefers-reduced-motion:reduce/u);
  assert.match(block,/forced-colors:active/u);
  const markup=read('src/m26/workflows/session-ui.js');
  for(const [id,action] of [['m26-live-effort-scale','set-rpe-quick'],['m26-final-effort-scale','set-session-rpe-quick']]){
    assert.equal(markup.split('aria-describedby="'+id+'"').length,2);
    assert.equal(markup.split('id="'+id+'"').length,2);
    assert.match(markup,new RegExp('data-session-action="'+action+'"'));
  }
});

test('evidence remains factual: zero, unavailable data and exact records',()=>{
  assert.equal(renderAthleticClientEvidence({completedSessions:0,checkins:0}),'');
  const zero=renderAthleticClientEvidence({checkins:1,latestCheckinAt:'2026-12-26',latestCheckin:{energy:0}});
  assert.match(zero,/Energía: 0 de 10/u);
  assert.doesNotMatch(zero,/class="m26-athletic-value"/u);
  const chart=renderAthleticClientEvidence({completedSessions:2,plannedSessions:2,scheduledCompletedSessions:2,
    adherence:1,volumeDelta:12.5,comparableVolumeSeries:[{date:'2026-12-01',volume:320},{date:'2026-12-26',volume:360}]});
  assert.match(chart,/data-verified-volume-readings/u);
  assert.match(chart,/<td>360<\/td>/u);
  assert.match(chart,/Último <strong>360<\/strong> kg·rep/u);
  assert.doesNotMatch(chart,/NaN|Infinity/u);
});

test('component audit is included in the existing device gate',()=>{
  assert.match(read('playwright.device-experience.config.mjs'),/'signature-ergonomics360\.spec\.mjs'/u);
  const spec=read('qa/device-experience/signature-ergonomics360.spec.mjs');
  assert.match(spec,/renderAthleticClientEvidence/u);
  assert.match(spec,/authorized-synthetic/u);
  assert.match(spec,/forcedColors:'active'/u);
});

test('Signature 360 preserves the opaque Client surface and bounds Admin KPI decoration',()=>{
  const primary=block.match(/\.m26-client-home-primary-zone\s*\{([^}]+)\}/u)?.[1];
  assert.ok(primary);
  assert.doesNotMatch(primary,/\bbackground(?:-color|-image)?\s*:/u);
  assert.doesNotMatch(block,/gradient\(/u);
  assert.match(block,/\.m30-admin-kpis \.m26-admin-stat::after\s*\{\s*content:none;\s*\}/u);
  assert.match(block,/\.m30-admin-kpis \.m26-admin-stat\s*\{[^}]*grid-template-columns:minmax\(0,1fr\)/u);
});
