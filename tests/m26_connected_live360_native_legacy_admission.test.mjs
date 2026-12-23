import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const phone='native/android-host/phone-app/src/';
const wear='native/android-host/wear-app/src/';
const rt='native/android/runtime/';
const policy=read(rt+'IBERFITLegacySportAdmission.kt');
test('exclusive policy is immutable, exact QA package, missing resource fails closed; production requires the separate compiled flag',()=>{
 assert.match(policy,/private const val QA="cl.iberfit.m26.qa"/);
 assert.match(policy,/!debug\|\|applicationId!=QA\|\|exclusive==false/);assert.match(policy,/if\(!debug\|\|app.packageName!=QA\)return !productionEnabled\(app\)/);
 assert.match(policy,/action !in setOf\("start","resume"\)\|\|allows\(context\)/);
 for(const module of ['phone-app','wear-app']){
  const gradle=read('native/android-host/'+module+'/build.gradle.kts');
  assert.match(gradle,/getByName\("debug"\)[\s\S]*?IBERFIT_ULTIMATE_WEAR_EXCLUSIVE_QA/);
  assert.match(gradle,/getByName\("release"\) \{\s*resValue\("bool", "cl360_exclusive_capture_qa", "false"\)/);assert.match(gradle,/resValue\("bool", "cl360_exclusive_capture_production", exclusiveProduction.toString\(\)\)/);
 }
});
test('legacy phone admission and sensor entrypoints reject before acquisition',()=>{
 const entries=[
 [rt+'IBERFITWearDataLayerRuntime.kt','fun sendCommand','IBERFITLegacySportAdmission.allowsCommand','route.begin'],
 [rt+'IBERFITAndroidNativeTelemetryRuntime.kt','private fun handleRuntimeCommand','IBERFITLegacySportAdmission.allowsCommand','start('],
 [rt+'IBERFITBleHeartRateRuntime.kt','fun start()','IBERFITLegacySportAdmission.allows','scanner.startScan'],
 [rt+'IBERFITPreferredBleHeartRateRuntime.kt','fun start(','IBERFITLegacySportAdmission.allows','activeExecutionId == executionId'],
 [phone+'debug/java/cl/iberfit/m26/phone/Connected360AthleticQaService.kt','override fun onStartCommand','IBERFITLegacySportAdmission.allows','ticket=id'],
 [phone+'debug/java/cl/iberfit/m26/phone/Connected360AuthenticatedAthleticService.kt','override fun onStartCommand','IBERFITLegacySportAdmission.allows','pending = null; owner = a'],
 [phone+'debug/java/cl/iberfit/m26/phone/Connected360GpsQaService.kt','override fun onStartCommand','IBERFITLegacySportAdmission.allows','requestLocationUpdates'],
 [phone+'debug/java/cl/iberfit/m26/phone/Connected360NativeBindingQaChannel.kt','private fun armCaptureInternal','IBERFITLegacySportAdmission.allows','val binding'],
 [phone+'debug/java/cl/iberfit/m26/phone/Connected360FreeGpsQaChannel.kt','"start" ->','IBERFITLegacySportAdmission.allows','context.startForegroundService'],
 [phone+'main/java/cl/iberfit/m26/phone/Connected360FreeBleQaChannel.kt','"start" ->','!legacyAllowed()','sensor.start(segment)'],
 [phone+'main/java/cl/iberfit/m26/phone/IBERFITBluetoothHeartRateForegroundService.kt','private fun prepareSession','IBERFITLegacySportAdmission.allows','promoteForeground'],
 [phone+'main/java/cl/iberfit/m26/phone/PhoneMainActivity.kt','private fun sendCommand','IBERFITLegacySportAdmission.allowsCommand','gate.claim'],
 [phone+'main/java/cl/iberfit/m26/phone/PhoneMainActivity.kt','private fun testDevice','IBERFITLegacySportAdmission.allows','provider.start(']
 ];
 for(const [p,anchor,guard,acquire] of entries){const s=read(p);const i=s.indexOf(anchor);assert.ok(i>=0,p);const rest=s.slice(i);assert.ok(rest.indexOf(guard)>=0&&rest.indexOf(guard)<rest.indexOf(acquire),p);}
});
test('watch autonomous owner remains first, legacy starts fenced at all three entrances',()=>{
 const s=read(wear+'main/java/cl/iberfit/m26/wear/IBERFITWearWorkoutService.kt');
 for(const anchor of ['override fun onStartCommand','private fun handleCommand','internal fun dispatch']){
  const part=s.slice(s.indexOf(anchor));assert.match(part,/IBERFITLegacySportAdmission\.allowsCommand\(/);
 }
 assert.ok(s.indexOf('autonomousMount.handleStart')<s.indexOf('IBERFITLegacySportAdmission.allowsCommand'));
 assert.match(s,/acceptedStops\.confirms[\s\S]*?IBERFITLegacySportAdmission\.allowsCommand/);
});
test('exclusive WebView prevents legacy outdoor capture but preserves finish and manual activities',()=>{
 const native=read(phone+'main/java/cl/iberfit/m26/phone/Connected360SecureWebViewActivity.kt');
 const panel=read('src/m26/activities/free-activity-panel.js');
 assert.match(native,/setGeolocationEnabled\(false\)/);
 assert.match(native,/addDocumentStartJavaScript[\s\S]*?__IBERFIT_EXCLUSIVE_SPORT_QA__[\s\S]*?Connected360OriginGate.origin\(production\)/);
 assert.match(panel,/scope\.__IBERFIT_EXCLUSIVE_SPORT_QA__===true\|\|exclusiveSportMode===true\)\&\&GPS\.has/);
 assert.match(panel,/\['start','resume'\]\.includes\(action\)&&exclusiveSport\(\)/);
 assert.match(panel,/action==='finish'&&\['active','paused'\]/);
});
