import test from 'node:test';
import assert from 'node:assert/strict';
import {createLatestTaskCoordinator} from '../src/m26/platform/latest-task.js';

test('a task started synchronously by an abort listener wins over the outer begin',()=>{
  const coordinator=createLatestTaskCoordinator();
  const first=coordinator.begin();
  let newest;
  first.signal.addEventListener('abort',()=>{newest=coordinator.begin();},{once:true});
  const superseded=coordinator.begin();
  assert.equal(first.signal.aborted,true);
  assert.equal(superseded.signal.aborted,true);
  assert.equal(superseded.isCurrent(),false);
  assert.equal(coordinator.current(),newest);
  assert.equal(newest.isCurrent(),true);
  superseded.finish();
  assert.equal(coordinator.current(),newest);
});

test('synchronous cancellation during supersession is not undone',()=>{
  const coordinator=createLatestTaskCoordinator();
  const first=coordinator.begin();
  first.signal.addEventListener('abort',()=>{coordinator.cancel();},{once:true});
  const cancelled=coordinator.begin();
  assert.equal(cancelled.signal.aborted,true);
  assert.equal(cancelled.isCurrent(),false);
  assert.equal(coordinator.current(),null);
  assert.equal(coordinator.begin().isCurrent(),true);
});
