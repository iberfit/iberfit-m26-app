import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {iberfitSurfaceTranslate,iberfitSurfaceSpanishCatalog} from '../src/m26/ui/i18n-surface.js';
import {actionReceiptStatusText} from '../src/m26/engagement/engagement-controller.js';
import {stageActionReceiptBundle} from '../scripts/ex60_stage_action_receipts.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const controller=read('src/m26/engagement/engagement-controller.js');
const catalog=read('src/m26/ui/i18n-surface.js');
const rows=catalog.split('// EX65 professional recovery messages (canonical Spanish).')[1].split("['Guardar contacto'")[0].trim().split('\n').filter(x=>x.trim().startsWith('[')).map(x=>JSON.parse(x.trim().replace(/,$/,'')));
const messages=[...controller.matchAll(/messages\.push\('([^']+)'\)/g)].map(x=>x[1]);
test('EX65 all 25 new recovery and follow-up labels are distinct, localized, Spanish unchanged',()=>{
 assert.equal(rows.length,25);const all=iberfitSurfaceSpanishCatalog();
 for(const row of rows){assert.equal(all.filter(x=>x===row[0]).length,1);assert.equal(iberfitSurfaceTranslate(row[0],{language:'es'}),row[0]);for(const [i,language] of ['en','fr','pt'].entries())assert.equal(iberfitSurfaceTranslate(row[0],{language}),row[i+1],row[0]);}
});
test('EX65 all recovery notices translate in combination without exposing data or dropping warning',()=>{
 assert.equal(messages.length,6);for(const language of ['es','en','fr','pt']){
 const text=actionReceiptStatusText(messages,{language});assert.equal(text,messages.map(m=>iberfitSurfaceTranslate(m,{language})).join(' '));
 if(language!=='es')for(const m of messages)assert.notEqual(iberfitSurfaceTranslate(m,{language}),m);
 assert.equal(actionReceiptStatusText([],{language}),iberfitSurfaceTranslate('No hay recibos de guardado pendientes de comprobar.',{language}));}
});
test('EX65 real controller uses composed translated recovery status and preserves pending guard',()=>{
 assert.match(controller,/setStatus\(manager,'action-manager',actionReceiptStatusText\(messages\),checked\.unverified\?'pending':'info'\)/);
 assert.match(controller,/if\(checked\.unverified\)messages\.push/);
});
test('EX65 CI is read-only, no remote credentials or deployment, both real gates fail closed',()=>{
 const workflow=read('.github/workflows/product-excellence-recovery-isolated.yml');assert.match(workflow,/contents: read/);assert.match(workflow,/persist-credentials: false/g);assert.match(workflow,/python qa\/ex64\/verify_receipts_browser\.py/);assert.match(workflow,/node qa\/ex65\/verify_sql_isolated\.mjs/);assert.equal((workflow.match(/set -euo pipefail/g)||[]).length,2);assert.doesNotMatch(workflow,/secrets\.|continue-on-error|pull_request_target|supabase db push|deploy/);
});
test('EX65 candidate SQL is generated from reviewed exact definitions; no activation or changes to remote SQL',()=>{
 const bundle=stageActionReceiptBundle(),runner=read('qa/ex65/verify_sql_isolated.mjs');assert.equal(bundle.activation,'NO_GO');for(const key of ['validator','preflight','execute'])assert.notEqual(bundle[key].definition,bundle[key].rollback);assert.match(runner,/--network','none'/);assert.match(runner,/HostConfig\.NetworkMode/);assert.match(runner,/run\(\['port',name\]\)/);assert.match(runner,/definitions\('definition'\)\+verifyDefinitions\('definition'\)/);assert.match(runner,/definitions\('rollback'\)\+verifyDefinitions\('rollback'\)/);assert.match(runner,/Promise\.all\(\[parallel/);assert.match(runner,/finally\{if\(started\)run\(\['rm','-f',name\]\)/);assert.doesNotMatch(runner,/process\.env|supabase\.co|DATABASE_URL/);
});
