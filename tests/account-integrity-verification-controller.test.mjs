import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createVerificationController
} from '../src/m26/engagement/conflict-center.js';

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fixture() {
  const pending = deferred();
  const projections = [];
  const events = [];
  let listener;

  const root = {
    addEventListener(type, fn) {
      listener = fn;
    },
    removeEventListener(type, fn) {
      if (listener === fn) listener = undefined;
    },
    dispatchEvent(event) {
      events.push(event);
    }
  };

  const repository = {
    list: () => pending.promise,
    remove: async () => {}
  };

  const store = {
    projectOperations(records) {
      projections.push(records);
    },
    getState() {
      return {
        pendingOperations: [],
        conflicts: [],
        rejectedOperations: []
      };
    }
  };

  const commandBus = {
    retry: async () => {}
  };

  const controller = createVerificationController({
    root, repository, store, commandBus
  });

  function click(action) {
    const button = {
      disabled: false,
      setAttribute() {},
      removeAttribute() {},
      getAttribute(name) {
        return name === 'data-verification-action'
          ? action
          : 'synthetic-operation';
      }
    };

    return listener({
      target: { closest: () => button }
    });
  }

  controller.mount();

  return {
    pending, projections, events,
    controller, click
  };
}

test('P0: mounted controller projects valid refresh', async () => {
  const f = fixture();
  const task = f.click('refresh');
  f.pending.resolve([]);
  await task;
  assert.equal(f.projections.length, 1);
});

test('P0: destroyed controller cannot project late refresh', async () => {
  const f = fixture();
  const task = f.click('refresh');
  f.controller.destroy();
  f.pending.resolve([]);
  await task;
  assert.equal(f.projections.length, 0);
});

test('P0: remount cannot revive previous generation', async () => {
  const f = fixture();
  const task = f.click('refresh');
  f.controller.destroy();
  f.controller.mount();
  f.pending.resolve([]);
  await task;
  assert.equal(f.projections.length, 0);
});

test('P0: stale inspection cannot emit operation data', async () => {
  const f = fixture();
  const task = f.click('inspect');
  f.controller.destroy();
  f.pending.resolve([
    { operationId: 'synthetic-operation' }
  ]);
  await task;
  assert.equal(f.events.length, 0);
});

test('P0: stale error cannot notify new workspace', async () => {
  const f = fixture();
  const task = f.click('refresh');
  f.controller.destroy();
  f.controller.mount();
  f.pending.reject(new Error('SYNTHETIC_ERROR'));
  await task;
  assert.equal(f.events.length, 0);
});

test('P0: active controller still reports valid errors', async () => {
  const f = fixture();
  const task = f.click('refresh');
  f.pending.reject(new Error('SYNTHETIC_ERROR'));
  await task;
  assert.equal(f.events.length, 1);
  assert.equal(f.events[0].type, 'm26:verification-error');
});