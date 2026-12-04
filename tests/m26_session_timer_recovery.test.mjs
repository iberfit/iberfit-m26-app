import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

import {
  advanceExpiredRest,
  createExecution,
  recordSet,
  startExecution,
} from '../src/m26/workflows/session-execution.js';
import {
  recoverExecutionTimers,
  restRemainingSeconds,
  restCountdownProgress,
} from '../src/m26/workflows/session-timer.js';

const session={
  id:'session-timer-recovery',
  blocks:[{
    id:'block-1',
    type:'exercise',
    exerciseId:'exercise-1',
    sets:2,
    reps:'8-10',
    restSeconds:60,
    targetRpe:7,
    targetRir:3,
  }],
};

const coach={role:'coach',userId:'coach-1'};

function activeExecution(){
  const execution=createExecution({
    session,
    clientId:'client-1',
    executionId:'execution-timer-recovery',
  });
  startExecution(execution,{actor:coach});
  return execution;
}

test('recovery preserves an expired rest deadline for an active execution until auto-advance consumes it',()=>{
  const execution=activeExecution();
  recordSet(execution,session,{reps:10,load:'40 kg',rpe:7,rir:3,actor:coach});
  const deadline=Date.parse('2026-09-29T23:59:00.000Z');
  const recoveredAt=deadline+30_000;
  execution.restUntil=new Date(deadline).toISOString();

  recoverExecutionTimers(execution,recoveredAt);

  assert.equal(execution.restUntil,new Date(deadline).toISOString());
  assert.equal(restRemainingSeconds(execution,recoveredAt),0);

  advanceExpiredRest(execution,session,{actor:coach,nowMs:recoveredAt});

  assert.equal(execution.index,0);
  assert.equal(execution.setIndex,1);
  assert.equal(execution.restUntil,null);
  assert.equal(
    execution.events.filter((event)=>event.type==='REST_COMPLETED_AUTO_ADVANCE').length,
    1,
  );
});

test('recovery keeps a future rest deadline for active execution',()=>{
  const execution=activeExecution();
  const recoveredAt=Date.parse('2026-09-29T23:58:00.000Z');
  const deadline=recoveredAt+45_000;
  execution.restUntil=new Date(deadline).toISOString();

  recoverExecutionTimers(execution,recoveredAt);

  assert.equal(execution.restUntil,new Date(deadline).toISOString());
  assert.equal(restRemainingSeconds(execution,recoveredAt),45);
});

test('recovery clears stale rest state outside active execution',()=>{
  for(const status of ['ready','paused','awaiting_feedback','completed','cancelled']){
    const execution=activeExecution();
    execution.status=status;
    execution.restUntil='2026-09-30T00:30:00.000Z';

    recoverExecutionTimers(execution,Date.parse('2026-09-29T23:58:00.000Z'));

    assert.equal(execution.restUntil,null,`restUntil must be cleared for ${status}`);
    assert.equal(execution.activeSince,null,`activeSince must be cleared for ${status}`);
  }
});


test('SIGNATURE rest ring follows the canonical deadline and verified adjustments',()=>{
  const start=Date.parse('2026-12-03T18:00:00Z');
  const stamp=ms=>new Date(ms).toISOString();
  const execution={status:'active',restUntil:stamp(start+60000),events:[
    {type:'REST_STARTED',at:stamp(start),payload:{seconds:60}}
  ]};
  assert.equal(restCountdownProgress(execution,start),100);
  assert.equal(restCountdownProgress(execution,start+30000),50);
  assert.equal(restCountdownProgress(execution,start+65000),0);
  execution.events.push({type:'REST_ADJUSTED',at:stamp(start+30000),payload:{deltaSeconds:15}});
  execution.restUntil=stamp(start+75000);
  assert.equal(restCountdownProgress(execution,start+30000),60);
  execution.events.push({type:'REST_ADJUSTED',at:stamp(start+45000),payload:{deltaSeconds:-15}});
  execution.restUntil=stamp(start+60000);
  assert.equal(restCountdownProgress(execution,start+45000),25);
  assert.equal(restCountdownProgress(execution,start+60000),0);
});

test('SIGNATURE rest ring refuses absent, contradictory, future or inactive evidence',()=>{
  const start=Date.parse('2026-12-03T18:00:00Z');
  const stamp=ms=>new Date(ms).toISOString();
  const execution={status:'active',restUntil:stamp(start+60000),events:[]};
  assert.equal(restCountdownProgress(execution,start+30000),null);
  execution.events=[{type:'REST_STARTED',at:stamp(start),payload:{seconds:30}}];
  assert.equal(restCountdownProgress(execution,start+10000),null);
  execution.events[0].payload.seconds=60;
  assert.equal(restCountdownProgress(execution,start-1000),null);
  execution.status='paused';
  assert.equal(restCountdownProgress(execution,start+10000),null);
  execution.status='active';
  execution.events.push({type:'REST_ADJUSTED',at:stamp(start+5000),payload:{deltaSeconds:NaN}});
  assert.equal(restCountdownProgress(execution,start+10000),null);
});


test('SIGNATURE hides only the decorative rest ring when evidence is unavailable, never session controls',()=>{
  const css=readFileSync(new URL('../src/m26/design/premium-ux.css',import.meta.url),'utf8');
  const block=css.split('/* SIGNATURE_INTERACTIVE_REST_RING_BEGIN */')[1]?.split('/* SIGNATURE_INTERACTIVE_REST_RING_END */')[0]||'';
  assert.ok(block);
  const hidden=[...block.matchAll(/([^{}]+)\{[^{}]*display\s*:\s*none[^{}]*\}/gu)].map(m=>m[1].trim());
  assert.deepEqual(hidden,['.m26-session-rest-ring[hidden]']);
  assert.doesNotMatch(block,/visibility\s*:\s*hidden|pointer-events\s*:\s*none/u);
  const renderer=readFileSync(new URL('../src/m26/workflows/session-ui.js',import.meta.url),'utf8');
  assert.match(renderer,/<svg class="m26-session-rest-ring"[^>]*aria-hidden="true" focusable="false"/u);
  assert.match(renderer,/<strong role="timer" aria-live="off"/u);
});
