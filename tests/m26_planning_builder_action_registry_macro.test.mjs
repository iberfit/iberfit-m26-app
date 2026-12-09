import test from 'node:test';
import assert from 'node:assert/strict';
import {M26_ACTION_REGISTRY,assertActionAllowed} from '../src/m26/ui/interactive-audit.js';

test('acciones nuevas del builder están registradas y restringidas a Admin/Coach',()=>{
  for(const action of ['restore-block','clear-library-filters','append-template-blocks']){
    assert.deepEqual(M26_ACTION_REGISTRY[action],{roles:['admin','coach'],domain:'session'});
    assert.equal(assertActionAllowed(action,'admin'),true);
    assert.equal(assertActionAllowed(action,'coach'),true);
    assert.equal(assertActionAllowed(action,'client'),false);
  }
});

test('la descarga de prescripciones publicadas es una acción profesional de workflow',()=>{
  const action='download-session-pdf';
  assert.deepEqual(M26_ACTION_REGISTRY[action],{roles:['admin','coach'],domain:'workflow'});
  assert.equal(assertActionAllowed(action,'admin'),true);
  assert.equal(assertActionAllowed(action,'coach'),true);
  assert.equal(assertActionAllowed(action,'client'),false);
});
