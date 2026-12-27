import test from 'node:test';
import assert from 'node:assert/strict';
import {syncDatedQuickRpe,restoreDatedUnsubmittedFields,renderDatedActiveClock,syncDatedClockNode} from '../src/m26/workflows/occurrence-qa-ui.js';
import {readFileSync} from 'node:fs';

function fixture(){
 const input={type:'number',value:''};
 const details={open:false};
 const reason={type:'text',value:'',closest:selector=>selector==='[data-u60-skip-details]'?details:null};
 const choices=[6,7,8,9,10].map(value=>({pressed:'false',getAttribute:()=>String(value),setAttribute(key,v){if(key==='aria-pressed')this.pressed=v;}}));
 const panel={querySelector:selector=>selector==='[name="u60Rpe"]'?input:selector==='[name="u60SkipReason"]'?reason:null,querySelectorAll:()=>choices};
 return {input,details,reason,choices,panel};
}
test('RPE quick buttons follow exact observed input and clear fractional or invalid selections',()=>{
 const f=fixture();
 for(const value of ['7','8.0','7.5','','12']){
  f.input.value=value;syncDatedQuickRpe(f.panel);
  assert.deepEqual(f.choices.map(b=>b.pressed),[6,7,8,9,10].map(n=>value&&Number(value)===n?'true':'false'));
 }
});
test('same-step draft restore reopens omission and restores real effort selection',()=>{
 const f=fixture();
 restoreDatedUnsubmittedFields(f.panel,{u60Rpe:'8',u60SkipReason:'fatigue'});
 assert.equal(f.details.open,true);assert.equal(f.reason.value,'fatigue');
 assert.equal(f.choices[2].pressed,'true');
});
test('dated mobile layout separates the primary recording action from deliberate omission',()=>{
 const ui=readFileSync(new URL('../src/m26/workflows/occurrence-qa-ui.js',import.meta.url),'utf8');
 const css=readFileSync(new URL('../src/m26/design/iberfit-premium-v3.css',import.meta.url),'utf8');
 assert.match(ui,/class="m26-primary-action m26-wide" data-iberdates-action="u60-record"/u);
 assert.match(ui,/<details[^>]*data-u60-skip-details><summary>Omitir esta serie/u);
 assert.match(css,/\[data-u60-workout\][\s\S]*min-height:var\(--iberfit-size-touch-target-comfortable,48px\)/u);
 assert.match(css,/\[data-u60-workout\][\s\S]*font-size:16px/u);
});

test('confirmed active clock is immediately readable and retains the existing tick contract',()=>{
 const startedAt='2026-12-27T12:00:00.000Z';
 const view={phase:'active',executionStatus:'active',startedAt,activeSince:startedAt,accumulatedActiveMs:60000};
 const at=Date.parse(startedAt)+30000;
 const html=renderDatedActiveClock(view,at);
 assert.match(html,/role="timer" aria-live="off" data-u60-clock-start=/u);
 assert.match(html,/data-u60-accumulated-ms="60000"/u);
 assert.match(html,/>01:30<\/strong>/u);
 const attrs=Object.fromEntries([...html.matchAll(/(data-u60-[\w-]+)="([^"]*)"/gu)].map(m=>[m[1],m[2]]));
 const node={textContent:'01:30',getAttribute:key=>attrs[key]??null};
 assert.equal(syncDatedClockNode(node,at+1000),true);
 assert.equal(node.textContent,'01:31');
 for(const executionStatus of ['paused','awaiting_feedback','completed']){
  const frozen=renderDatedActiveClock({...view,executionStatus},at);
  assert.match(frozen,/>01:00<\/strong>/u);
 }
 assert.equal(renderDatedActiveClock({phase:'ready'},at),'');
 assert.equal(renderDatedActiveClock({...view,phase:'completed',completionSummary:{activeMs:0}},at),'');
});
test('clock is placed before exercise content and recording actions exactly once',()=>{
 const ui=readFileSync(new URL('../src/m26/workflows/occurrence-qa-ui.js',import.meta.url),'utf8');
 const css=readFileSync(new URL('../src/m26/design/iberfit-premium-v3.css',import.meta.url),'utf8');
 assert.match(ui,/m26-dated-workout-status">[^\n]+renderDatedActiveClock\(view\)[\s\S]*renderDatedCompletionSummary\(view\)\+stepMarkup\+stepMedia\+buttons\+pauseControls\+recordForm/u);
 assert.equal([...ui.matchAll(/renderDatedActiveClock\(view\)/gu)].length,1);
 assert.match(css,/\[data-u60-workout\] \.m26-dated-workout-status\{[^}]*flex-wrap:wrap/u);
 assert.match(css,/\.m26-dated-active-clock>strong\{[^}]*font-variant-numeric:tabular-nums/u);
});
