import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,generateKeyPairSync} from 'node:crypto';
import {validateQaBindingPin} from '../native/android-host/phone-app/qa-binding-pin.mjs';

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

test('QA binding pin configuration is disabled by default and validates canonical P-256 public keys',()=>{
  const make=curve=>{const {publicKey}=generateKeyPairSync('ec',{namedCurve:curve});const der=publicKey.export({type:'spki',format:'der'});return {spki:der.toString('base64'),pin:createHash('sha256').update(der).digest('hex')};};
  const valid=make('prime256v1');
  assert.deepEqual(validateQaBindingPin(),{schema:'iberfit.connected360.qa-pin-config.v1',enabled:false,publicPinSha256:null});
  assert.equal(validateQaBindingPin({...valid,enabled:'false'}).enabled,false);
  assert.equal(validateQaBindingPin({...valid,enabled:'true'}).publicPinSha256,valid.pin);
  assert.throws(()=>validateQaBindingPin({...valid,enabled:'TRUE'}),/MODE_INVALID/);
  assert.throws(()=>validateQaBindingPin({enabled:'true'}),/CONFIG_INVALID/);
  assert.throws(()=>validateQaBindingPin({...valid,enabled:'true',pin:'0'.repeat(64)}),/DIGEST_MISMATCH/);
  assert.throws(()=>validateQaBindingPin({...make('secp384r1'),enabled:'true'}),/CURVE_OR_FORMAT_INVALID/);
  assert.throws(()=>validateQaBindingPin({...valid,enabled:'true',spki:valid.spki+'='}),/ENCODING_INVALID|CONFIG_INVALID/);
  const malformed=Buffer.from('not a public key');
  assert.throws(()=>validateQaBindingPin({enabled:'true',spki:malformed.toString('base64'),pin:createHash('sha256').update(malformed).digest('hex')}),/PUBLIC_KEY_INVALID/);
});
test('trusted Canary pin build is explicit, PR stays closed and evidence is not remote certification',()=>{
  const yaml=readFileSync(new URL('../.github/workflows/connected360-android-native-qa.yml',import.meta.url),'utf8');
  const gradle=readFileSync(new URL('../native/android-host/phone-app/build.gradle.kts',import.meta.url),'utf8');
  assert.ok(yaml.includes("github.event_name != 'pull_request' && github.ref == 'refs/heads/canary/rc74-4' && vars.IBERFIT_CL360_BINDING_PIN_ENABLED == 'true'"));
  assert.ok(yaml.includes('node native/android-host/phone-app/qa-binding-pin.mjs CONNECTED360_QA_PIN_CONFIG.json'));
  assert.ok(yaml.includes('unset IBERFIT_CL360_BINDING_SPKI IBERFIT_CL360_BINDING_PIN_SHA256'));
  assert.ok(yaml.includes('CONNECTED360_QA_PIN_CONFIG.json'));
  assert.ok(yaml.includes('remoteHealthSync:false'));
  const release=gradle.slice(gradle.indexOf('getByName("release")'));
  const releaseBuild=release.slice(0,release.indexOf('sourceSets'));
  assert.match(releaseBuild,/cl360_exclusive_capture_qa", "false"/);
  assert.match(releaseBuild,/productionPins\[index\]\.first/);
  assert.match(releaseBuild,/productionPins\[index\]\.second/);
  assert.doesNotMatch(releaseBuild,/System\.getenv\("IBERFIT_CL360_BINDING_(?:SPKI|PIN_SHA256)"\)/);
  assert.match(gradle,/if \(exclusiveProduction\) spki to pin else "disabled" to "disabled"/);
  assert.match(gradle,/productionPins\.none \{ it\.second in qaPins \}/);
  const REQUIRED_JAVA_IN_MAIN = {
    'phone-app': [
      'cl/iberfit/m26/phone/WearGuidedAuthority.java',
      'cl/iberfit/m26/phone/WearGuidedPhoneRouter.java',
      'cl/iberfit/m26/phone/WearPhoneRecoveryLedger.java',
      'cl/iberfit/m26/phone/WearPhoneReservationStore.java',
      'cl/iberfit/m26/wear/experience/WearCaptureRelayLane.java',
      'cl/iberfit/m26/wear/experience/WearGuidedEnvelope.java'
    ],
    'wear-app': [
      'cl/iberfit/m26/wear/WearCaptureMountGate.java',
      'cl/iberfit/m26/wear/experience/WearCaptureRelayLane.java',
      'cl/iberfit/m26/wear/experience/WearGuidedEnvelope.java',
      'cl/iberfit/m26/wear/experience/WearGuidedWatchLane.java',
      'cl/iberfit/m26/wear/experience/WearGuidedWatchLedger.java',
      'cl/iberfit/m26/wear/experience/WearNativeIdleEvidence.java',
      'cl/iberfit/m26/wear/experience/WearServiceEpoch.java'
    ]
  };
  for(const module of ['phone-app','wear-app']){
    const source=readFileSync(new URL('../native/android-host/'+module+'/build.gradle.kts',import.meta.url),'utf8');
    const releaseSources=source.slice(source.indexOf('sourceSets'));
    assert.doesNotMatch(releaseSources,/java\.srcDirs/);
    for(const rel of REQUIRED_JAVA_IN_MAIN[module]){
      let ok=false;
      try{readFileSync(new URL('../native/android-host/'+module+'/src/main/java/'+rel,import.meta.url));ok=true;}catch(e){}
      assert.ok(ok,'Production Java source missing from src/main/java: '+module+'/'+rel);
    }
  }
});
