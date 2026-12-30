import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source=fs.readFileSync(
  new URL('../src/m26/app/application.js',import.meta.url),
  'utf8'
);

const start=source.indexOf('  let operationInspectionDialog=null;');
const end=source.indexOf('close.focus();\n    }\n  }',start);

test('Inspector source boundaries are valid',()=>{
  assert.ok(start>=0 && end>start);
});

const inspector=source.slice(start,end+40);

test('Inspector creates a real accessible dialog',()=>{
  assert.match(inspector,/createElement\('dialog'\)/);
  assert.match(inspector,/aria-label/);
  assert.match(inspector,/dialog\.showModal\(\)/);
});

test('Inspector uses text rendering, never raw HTML',()=>{
  assert.match(inspector,/content\.textContent/);
  assert.doesNotMatch(inspector,/innerHTML|outerHTML|insertAdjacentHTML/);
});

test('Inspector never renders raw operation payloads',()=>{
  assert.doesNotMatch(inspector,/operation\.(payload|token|authorization|ownerId|clientId|entityId|operationId)/);
  assert.doesNotMatch(inspector,/JSON\.stringify\(operation/);
});

test('Inspector validates diagnostic codes',()=>{
  assert.match(inspector,/safeCode/);
  assert.match(inspector,/\{1,100\}/);
});

test('Inspector handles unavailable operations',()=>{
  assert.match(inspector,/if\(operation\)/);
  assert.match(inspector,/ya no está disponible/);
});

test('Inspector exposes useful synchronization metadata',()=>{
  for(const field of [
    'createdAt','updatedAt','attempts',
    'errorCode','status','retryable'
  ]){
    assert.ok(inspector.includes(`operation.${field}`),field);
  }
});

test('Inspector removes its previous dialog',()=>{
  assert.match(inspector,/operationInspectionDialog=null/);
  assert.match(inspector,/dialog\.remove\(\)/);
  assert.match(inspector,/if\(dialog\.open\)dialog\.close\(\)/);
});

test('Inspector preserves native PDF invalidation priority',()=>{
  assert.match(source,
    /roleSwitchGeneration\+\+;roleSwitchBusy=false;invalidateSessionPdfExport\(\);closeOperationInspection\(\);/
  );
});

test('Inspector listener is removed on controller destruction',()=>{
  assert.match(source,
    /removeEventListener\('m26:inspect-operation',onInspectOperation\)/
  );
});

test('Inspector never mutates operation storage',()=>{
  assert.doesNotMatch(inspector,
    /repository\.(remove|save|clear)|removeIfEqual|localStorage|indexedDB/
  );
});