import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildCanaryImportFailureEvidence,classifyCanaryImportMessage,classifyCanaryModuleMime} from '../scripts/prelaunch/canary-import-evidence.mjs';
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

test('successful HTTP serving HTML instead of a module is distinguishable without leaking raw content',()=>{
  assert.equal(classifyCanaryModuleMime('text/html; charset=utf-8'),'html');
  assert.equal(classifyCanaryModuleMime('application/javascript; charset=utf-8'),null);
  assert.equal(classifyCanaryModuleMime('text/javascript'),null);
  assert.equal(classifyCanaryModuleMime(''),'missing');
  assert.equal(classifyCanaryModuleMime('application/PRIVATE'),'other');
  assert.equal(classifyCanaryImportMessage('Failed to resolve module specifier PRIVATE'),'module_specifier');
  assert.equal(classifyCanaryImportMessage('Refused to load script because it violates Content Security Policy PRIVATE'),'module_csp');
  const evidence=buildCanaryImportFailureEvidence({name:'desktop',outcome:'type_error',importMessageCode:'module_fetch',consoleErrors:[{text:'Expected a JavaScript module but MIME type was text/html PRIVATE'}],moduleMimeFailures:[
    {origin,path:'/src/m26/app/application.js',status:200,mime:'html'},
    {origin,path:'/src/m26/app.js?secret=PRIVATE',status:200,mime:'html'},
    {origin:'https://app.iberfit.cl',path:'/src/m26/app.js',status:200,mime:'html'},
    {origin,path:'/src/m26/app.js',status:200,mime:'PRIVATE'}
  ]});
  assert.deepEqual(evidence.staticModuleMimeFailures,[{path:'/src/m26/app/application.js',status:200,mime:'html'}]);
  assert.deepEqual(evidence.consoleMessageCodes,['module_mime']);
  assert.equal(evidence.importMessageCode,'module_fetch');
  assert.ok(!JSON.stringify(evidence).includes('PRIVATE'));
});
test('unknown diagnostic values and overlong evidence remain bounded',()=>{
  const item={origin,path:'/src/m26/app.js',status:200,mime:'html'};
  const evidence=buildCanaryImportFailureEvidence({importMessageCode:'PRIVATE',moduleMimeFailures:Array(50).fill(item),consoleErrors:[{text:'PRIVATE'}]});
  assert.equal(evidence.importMessageCode,'unclassified');
  assert.equal(evidence.staticModuleMimeFailures.length,40);
  assert.deepEqual(evidence.consoleMessageCodes,['unclassified']);
  assert.ok(!JSON.stringify(evidence).includes('PRIVATE'));
});
