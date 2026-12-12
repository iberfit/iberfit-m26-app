import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
const shell=readFileSync(new URL('../src/m26/shell/shell.css',import.meta.url),'utf8');
const css=readFileSync(new URL('../src/m26/design/iberfit-premium-v3.css',import.meta.url),'utf8');
test('distinct pending/offline states and status readability',()=>{
 for(const s of ['loading','success','pending','error','retry','offline'])assert.ok(shell.includes('.m26-action-state.is-'+s));
 assert.match(shell,/\.m26-action-state\{[^}]*overflow-wrap:anywhere/);
 assert.match(shell,/\.m26-action-state\.is-offline\{[^}]*dashed/);
});
test('forced colors supported for all status states',()=>{assert.match(shell,/@media\(forced-colors:active\)\{\.m26-action-state\{background:Canvas;color:CanvasText/)});
test('role-scoped Coach and Admin hierarchy',()=>{
 assert.match(css,/HX17 · Coach: glanceable facts/);assert.match(css,/HX17 · Admin: incident hierarchy/);
 assert.match(css,/m26-admin-operation-resolve>summary\{[^}]*min-block-size:44px/);
 assert.match(css,/m26-coach-home-command-actions>button\{[^}]*min-block-size:48px/);
});
