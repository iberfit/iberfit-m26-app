import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('Connected360 Android QA builds an exact merged Canary APK after sync and native transport changes',()=>{
  const yaml=readFileSync(new URL('../.github/workflows/connected360-android-native-qa.yml',import.meta.url),'utf8');
  const prStart=yaml.indexOf('  pull_request:');
  const pushStart=yaml.indexOf('  push:');
  const dispatchStart=yaml.indexOf('  workflow_dispatch:');
  assert.ok(prStart>=0 && pushStart>prStart && dispatchStart>pushStart);
  const pr=yaml.slice(prStart,pushStart);
  const push=yaml.slice(pushStart,dispatchStart);
  const sensitivePaths=[
    'src/m26/wearables/controller.js',
    'src/m26/wearables/foreground-sync.js',
    'src/m26/wearables/remote-sync.js',
    'src/m26/wearables/bridge-service.js',
    'src/m26/wearables/free-policy.js',
    'src/m26/wearables/native-transport.js',
    'src/m26/wearables/contracts.js',
    'src/m26/wearables/historical-acquisition.js',
    'tests/m26_connected360_foreground_autosync.test.mjs',
  ];
  for(const path of sensitivePaths){
    const line='- "'+path+'"';
    assert.ok(pr.includes(line),'PR Android QA missing '+path);
    assert.ok(push.includes(line),'Canary SHA APK rebuild missing '+path);
  }
  assert.ok(push.includes('branches: ["canary/rc74-4"]'),'Canary branch trigger missing');
  assert.ok(yaml.includes('cl.iberfit.m26.qa'),'QA package isolation missing');
  assert.match(yaml,/remoteHealthSync|releaseCandidate/u);
});

test('Phone and Wear QA pair builds together, preserves provenance and verifies identical APK signer',()=>{
  const yaml=readFileSync(new URL('../.github/workflows/connected360-android-native-qa.yml',import.meta.url),'utf8');
  const policy=readFileSync(new URL('../scripts/ci/canary_policy_gate.mjs',import.meta.url),'utf8');
  for(const path of ["native/android-host/wear-app/**","native/android/wear/**","native/android/ble/**","native/android/runtime/**","native/android/heart-rate/**"]){
    assert.equal(yaml.split('- "'+path+'"').length,3);
    assert.ok(policy.includes('"'+path+'"'));
  }
  assert.match(yaml,/:phone-app:assembleDebug[^\n]*:wear-app:assembleDebug/u);
  const verify=yaml.indexOf('Verify paired QA phone and Wear OS APK identity and signer');
  const upload=yaml.indexOf('Preserve short-lived Canary DEBUG APK for physical QA');
  assert.ok(verify>0&&upload>verify);
  const block=yaml.slice(verify,upload);
  assert.ok(block.includes('test "$(git rev-parse HEAD)" = "$GITHUB_SHA"'));
  assert.ok(block.includes('package: name=\'cl.iberfit.m26.qa\''));
  assert.ok(block.includes('"$SIGNER" verify --print-certs "$PHONE"'));
  assert.ok(block.includes('"$SIGNER" verify --print-certs "$WATCH"'));
  assert.ok(block.includes('test "$CERT" ='));
  assert.ok(block.includes('physicalCertified:false'));
  assert.ok(block.includes('releaseCandidate:false'));
  assert.ok(block.includes('remoteHealthSync:false'));
  assert.ok(yaml.slice(upload).includes('wear-app-debug.apk.sha256'));
  assert.ok(yaml.slice(upload).includes('CONNECTED360_QA_APK_PAIR.json'));
});
