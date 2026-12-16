import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const phone='native/android-host/phone-app/src/';
const debug=phone+'debug/java/cl/iberfit/m26/phone/';
const main=phone+'main/java/cl/iberfit/m26/phone/';
const watch='native/android-host/wear-app/src/main/java/cl/iberfit/m26/wear/';
const read=(p)=>fs.readFileSync(p,'utf8');
const service=read(debug+'Connected360AthleticQaService.kt'),ui=read(debug+'Connected360AthleticQaActivity.kt'),controller=read(debug+'Connected360AthleticQaWearSession.kt'),diagnostic=read(main+'PhoneMainActivity.kt'),prefs=read(main+'Connected360WearQaPreference.kt'),watchService=read(watch+'IBERFITWearWorkoutService.kt');
test('remembered exact QA watch is automatically reused; opt out never substitutes another watch',()=>{
 assert.match(ui,/expectedWear=Connected360WearQaPreference\(this\).load\(\)\?\.takeUnless\{withoutWear.isChecked\}/);
 assert.match(service,/wearPeer=if\(wearSelected\)Connected360WearQaPreference\(this\).load\(\)\?\.takeIf\{it==expectedWear\}/);
 assert.match(service,/pulseEnabled=!wearSelected&&intent.getBooleanExtra/);
 assert.match(service,/requiredPeer=\{ preference.load\(\)\?\.takeIf\{it==peer\} \}/);
});
test('Wear samples are gated by exact execution, quality, source and original time',()=>{
 assert.match(service,/wearSession\?\.permits\(execution\)==true&&bpm!=null&&epoch!=null/);
 assert.match(service,/core\?\.acceptPulse\(bpm,epoch,System.currentTimeMillis\(\),n,n,Connected360AthleticQaPulse\.Source\.WEAR_OS\)/);
 assert.match(controller,/phase == "active" && execution == id && peerStillAllowed\(\)/);
 assert.match(controller,/provider != "wear_os_health_services"/);
 assert.match(service,/recordedAtEpochMs/);
 assert.match(service,/receipt,n,Connected360AthleticQaPulse\.Source\.BLE_DIRECT\)/);
});
test('diagnostic and native watch capture share an exclusive QA gate; close waits for receipt',()=>{
 assert.match(diagnostic,/gate.claim\(wearCaptureToken\)/);
 assert.match(service,/Connected360AthleticQaWearSession\(Connected360WearQaCapture.gate/);
 assert.match(diagnostic,/dataLayer.sendCommand\("stop", id\) \{ confirmed ->\s*Connected360WearQaCapture.gate.release\(wearCaptureToken, confirmed\)\s*dataLayer.stopListening\(\)/);
 assert.match(prefs,/gate.available\(\) && selection.save\(node\)/);
 assert.match(controller,/!ok && stopAttempt < 2/);
 assert.match(controller,/release\(false\); state\("stop-unconfirmed"\)/);
});
test('native capture follows pause and finish; local watch has emergency stop and QA-only watchdog',()=>{
 assert.match(service,/if\(closing\)wearSession\?\.close\(\) else wearSession\?\.pause\(\)/);
 assert.match(service,/wearSession\?\.revoke\(\)/);
 assert.match(watchService,/Connected360WearQaPhoneConsent\(this@IBERFITWearWorkoutService\).enabled\(\)/);
 assert.match(watchService,/SystemClock.elapsedRealtime\(\) - qaStartedAt >= 6 \* 60 \* 60 \* 1000L/);
 assert.match(watchService,/if \(!Connected360WearQaPhoneConsent\(this@IBERFITWearWorkoutService\).permits\(peer\)\) return/);
 assert.match(read(watch+'WearMainActivity.kt'),/if \(consent.enabled\(\)\) \{[\s\S]*?Detener captura del reloj[\s\S]*?stopService/);
});

test('periodic revocation check uses the enclosing Android Service context, not the Runnable',()=>{
 const tick=service.slice(service.indexOf('private val tick=object:Runnable'),service.indexOf('override fun onLocationChanged'));
 assert.match(tick,/wearPeer!=Connected360WearQaPreference\(this@Connected360AthleticQaService\)\.load\(\)/);
 assert.doesNotMatch(tick,/Connected360WearQaPreference\(this\)/);
 assert.match(tick,/wearSession\?\.revoke\(\);core\?\.invalidatePulse\(\)/);
 assert.match(tick,/handler.postDelayed\(this,1000\)/);
});
