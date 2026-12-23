import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash,createPublicKey} from 'node:crypto';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('hosted QA signer pins are independent P-256 public SPKIs with exact fingerprints',()=>{
 const e=JSON.parse(read('qa/ultimate-wear/capture-qa-public-pins.json'));
 assert.equal(e.projectRef,'gjztkdwfmunnzhtvxrsu');assert.equal(e.activated,false);assert.equal(e.loginScoped,true);assert.equal(e.evidence.activationPerformed,false);
 assert.notEqual(e.grant.sha256,e.receipt.sha256);
 const xml=read('native/android-host/shared-debug/res/values/capture_qa_pins.xml');
 for(const [name,key] of [['grant',e.grant],['receipt',e.receipt]]){
  const b=Buffer.from(key.spki,'base64');
  assert.equal(b.toString('base64'),key.spki);
  assert.equal(createHash('sha256').update(b).digest('hex'),key.sha256);
  const pub=createPublicKey({key:b,type:'spki',format:'der'});
  assert.equal(pub.asymmetricKeyType,'ec');assert.equal(pub.asymmetricKeyDetails.namedCurve,'prime256v1');
  assert.ok(xml.includes('name="cl360_capture_'+name+'_spki" translatable="false">'+key.spki+'</string>'));
  assert.ok(xml.includes('name="cl360_capture_'+name+'_pin_sha256" translatable="false">'+key.sha256+'</string>'));
 }
 assert.doesNotMatch(xml,/PRIVATE|PKCS8|postgresql:/i);
});
test('shared public pins are debug-only, and enrollment uses the compiled independent verifiers',()=>{
 for(const name of ['phone-app','wear-app']){
  const gradle=read('native/android-host/'+name+'/build.gradle.kts');
  assert.match(gradle,/getByName\("debug"\)\s*\{\s*kotlin\.directories\.addAll\(listOf\("\.\.\/shared-debug\/java"\)\)\s*res\.srcDir\("\.\.\/shared-debug\/res"\)/);
  assert.equal(gradle.match(/shared-debug\/res/g).length,1);
  assert.match(gradle,/getByName\("release"\)[\s\S]*?kotlin\.directories\.addAll\(listOf\("src\/debug\/java", "\.\.\/shared-debug\/java"\)\)/);
  assert.match(gradle,/PRODUCTION_CAPTURE_PUBLIC_PINS_NOT_INDEPENDENT/);
 }
 const watch=read('native/android-host/wear-app/src/debug/java/cl/iberfit/m26/wear/WearCaptureEnrollmentMount.kt');
 assert.match(watch,/class WearCaptureEnrollmentMount private constructor/);
 assert.match(watch,/fromCompiledPins/);assert.match(watch,/WearCaptureSignerPins\.load/);
 assert.match(watch,/pins\.issuer,pins\.receipt/);
 const shared=read('native/android-host/shared-debug/java/cl/iberfit/m26/wear/experience/WearCaptureSignerPins.kt');
 assert.match(shared,/grantPin!=receiptPin/);assert.match(shared,/WearExclusiveCapture\.Verifier\.pinned/);assert.match(shared,/WearAutonomousTransfer\.Verifier\.pinned/);
});
