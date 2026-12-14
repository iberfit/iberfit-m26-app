import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync(new URL('../qa/signature-u26-authenticated-professional-routes.mjs',import.meta.url),'utf8');
const start=source.indexOf('export function installCoachExpedienteProbe');
const end=source.indexOf('async function auditCoachExpediente',start);
const auditEnd=source.indexOf('export async function auditAuthenticatedProfessionalRoutes',end);
const probe=source.slice(start,end),audit=source.slice(end,auditEnd),main=source.slice(auditEnd);

test('WC01H is part of the existing authenticated professional audit, after real directory navigation',()=>{
 assert.ok(start>=0&&end>start&&auditEnd>end);
 assert.match(main,/await installTrustedRoutePaintProbe\(page,role\)/u);
 assert.match(main,/if\(role==='coach'&&area==='clientes'\)\{\s*coachExpediente=await auditCoachExpediente\(page\)/u);
 assert.match(main,/fullFunctionalAcceptance:false/u);
 assert.match(main,/coachExpediente:coachExpediente\|\|\{kind:'not-exposed'\}/u);
});
test('WC01H preserves the selected client and cannot submit a history demand',()=>{
 assert.match(audit,/CSS\.escape\(id\)/u);
 assert.match(audit,/button\[data-m26-select-client=/u);
 assert.match(audit,/target\.tap\(/u);
 assert.match(audit,/target\.click\(/u);
 assert.match(audit,/correctClient:selected===expected/u);
 assert.doesNotMatch(audit,/fetch\(|\.rpc\(|dispatchEvent\(|history-load.*\.click\(|\.fill\(/u);
});
test('WC01H distinguishes exact owner, current route, full workspace, and explicit history recovery',()=>{
 for(const condition of ["state.identity.id!==pending.actor","state.activeArea!=='expediente'","workspace.getAttribute('data-client-id')!==clientId","['idle','error'].includes(gateStatus)","'history-retry':'history-demand'","kind:'workspace'",".m26-route-placeholder"])
  assert.ok(probe.includes(condition),condition);
 assert.match(probe,/event\.isTrusted!==true/u);
 assert.match(probe,/aria-disabled/u);
 assert.match(probe,/aria-busy/u);
});
test('WC01H uses two frame opportunities and does not measure host polling or full-history clones',()=>{
 assert.equal((probe.match(/frame=requestAnimationFrame\(/gu)||[]).length,2);
 assert.match(probe,/last\.root!==first\.root\|\|last\.control!==first\.control/u);
 assert.match(probe,/frameProxy:true/u);
 assert.match(probe,/performance\.now\(\)/u);
 assert.doesNotMatch(probe,/getState\(|Date\.now\(|fetch\(/u);
 assert.match(audit,/toBeLessThanOrEqual\(5000\)/u);
});
test('WC01H removes listeners and exports only technical timing evidence',()=>{
 assert.match(probe,/\{kind:last\.kind,elapsedMs,trusted:true,frameProxy:true\}/u);
 assert.match(probe,/removeEventListener\('pointerdown',onPointer,true\)/u);
 assert.match(probe,/observer\.disconnect\(\)/u);
 assert.match(probe,/cancelAnimationFrame\(frame\)/u);
 assert.match(audit,/finally\{/u);
 assert.match(audit,/delete globalThis\.__IBERFIT_QA_WC01H_EXPEDIENTE__/u);
});
