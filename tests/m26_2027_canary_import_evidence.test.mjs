import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildCanaryImportFailureEvidence} from '../scripts/prelaunch/canary-import-evidence.mjs';
const origin='https://m26-canary.iberfit.cl';
test('module import failure reports only allowlisted categories and static asset metadata',()=>{
  const evidence=buildCanaryImportFailureEvidence({name:'desktop',outcome:'type_error',badResponses:[{origin,path:'/src/m26/app/application.js',status:520},{origin,path:'/src/m26/app.js?secret=PRIVATE',status:404},{origin:'https://app.iberfit.cl',path:'/src/x.js',status:403},{origin,path:'/rest/v1/private',status:400}],requestFailures:[{origin,path:'/src/m26/test.mjs',error:'PRIVATE'}],bootstrapWarningCodes:['PRIVATE'],consoleErrors:[{text:'PRIVATE'}],pageErrors:[{message:'PRIVATE'}]});
  assert.deepEqual(evidence.staticHttpFailures,[{path:'/src/m26/app/application.js',status:520}]);
  assert.deepEqual(evidence.staticRequestFailures,[{path:'/src/m26/test.mjs'}]);
  assert.equal(evidence.bootstrapWarningCount,1);assert.equal(evidence.counts.pageErrors,1);
  assert.equal(evidence.outcome,'type_error');assert.equal(evidence.viewport,'desktop');
  assert.ok(!JSON.stringify(evidence).includes('PRIVATE'));
});
test('unknown categories and unbounded paths never appear in failure evidence',()=>{
  const item={origin,path:'/src/x.js',status:503};
  const evidence=buildCanaryImportFailureEvidence({name:'PRIVATE',outcome:'PRIVATE',badResponses:Array(50).fill(item)});
  assert.equal(evidence.outcome,'other_error');assert.equal(evidence.viewport,'unknown');assert.equal(evidence.staticHttpFailures.length,40);assert.equal(evidence.counts.badResponses,50);
});
test('real gate writes import failure diagnostics before original blocking invariant',async()=>{
  const gate=await readFile(new URL('../scripts/prelaunch/check_live_canary_gate.mjs',import.meta.url),'utf8');
  assert.ok(gate.indexOf('await writeFile(evidencePath,')>gate.indexOf('if(!moduleReady)'));
  assert.ok(gate.indexOf("invariant(moduleReady===true,'PRELAUNCH_LIVE_AUTH_MODULE_IMPORT_FAILED')")>gate.indexOf('PRELAUNCH_LIVE_AUTH_IMPORT_DIAGNOSTICS='));
  assert.match(gate,/import\('\/src\/m26\/app\/application\.js'\)/u);
  assert.match(gate,/moduleOutcome==='ready'/u);
  assert.match(gate,/catch\{\/\* Playwright probe failure is also fail-closed/u);
});
