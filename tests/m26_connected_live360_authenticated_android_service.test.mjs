import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
const root='native/android-host/phone-app/src/';
const dir=root+'debug/java/cl/iberfit/m26/phone/';
const read=n=>readFileSync(dir+n+'.kt','utf8');
const source=read('Connected360AuthenticatedAthleticService');
test('authenticated Android service is internal, DEBUG only and has exactly one guarded QA caller',()=>{
 const manifest=readFileSync(root+'debug/AndroidManifest.xml','utf8');
 assert.match(manifest,/android:name="\.Connected360AuthenticatedAthleticService" android:exported="false"\s+android:foregroundServiceType="location\|connectedDevice" android:stopWithTask="true"/);
 const callers=readdirSync(dir).filter(f=>f.endsWith('.kt')&&f!=='Connected360AuthenticatedAthleticService.kt'&&/Connected360AuthenticatedAthleticService\.launch\(/.test(readFileSync(dir+f,'utf8')));
 assert.deepEqual(callers,['Connected360NativeBindingQaChannel.kt']);
 const ingress=read('Connected360NativeBindingQaChannel');assert.match(ingress,/captureOnly && captureArm == null/);assert.match(ingress,/acceptForService[\s\S]*?Connected360AuthenticatedAthleticService\.launch/);assert.match(ingress,/fun armCapture\(activity: Activity\)/);
 assert.doesNotMatch(source,/WebView|addJavascriptInterface|getStringExtra\("(?:grant|signature|ownerId|clientId)"\)/);
 assert.match(source,/activity\.hasWindowFocus\(\)/);assert.match(source,/a\.ticket != ticket/);assert.match(source,/START_NOT_STICKY/);
});
test('Android worker connects encrypted controller, real GPS and bounded scheduler',()=>{
 assert.match(source,/HandlerThread\("iberfit-athletic-qa"\)/);
 assert.match(source,/Connected360AccountAthleticStore\.offlineSpool\(this,a\.grant\)/);
 assert.match(source,/Connected360OfflineServiceOrchestrator\(controller/);
 assert.match(source,/requestLocationUpdates\(LocationManager\.GPS_PROVIDER,1000L,0f,l,requireNotNull\(worker\)\.looper\)/);
 assert.match(source,/coordinator\?\.fix\(epoch/);assert.match(source,/c\.tick\(\)/);assert.match(source,/postDelayed\(this,1000L\)/);assert.match(source,/c\.gap\(epoch\)/);
 assert.ok(source.indexOf('startForeground(NOTIFICATION')<source.indexOf('startWorker(a)'));
});
test('GPS removal and shutdown are fail-closed and mutually exclusive with legacy GPS',()=>{
 for(const name of ['Connected360AthleticQaService','Connected360GpsQaService','Connected360FreeGpsQaChannel']) assert.match(read(name),/Connected360AuthenticatedAthleticService\.busy/);
 assert.match(source,/Connected360GpsQaService\.bridgeLease\.busy/);assert.match(source,/Connected360AthleticQaService\.shutdownUncertain/);
 assert.match(source,/listener !== this/);assert.match(source,/removeUpdates\(l\)/);assert.match(source,/if \(!confirmed\) poisoned = true/);
 assert.match(source,/owner\?\.grant\?\.retire\(\)/);assert.match(source,/admission\?\.grant\?\.retire\(\)/);
 assert.match(source,/!permitted\(\)/);assert.doesNotMatch(source,/ACCESS_BACKGROUND_LOCATION|START_STICKY\b/);
});
test('Wear source is explicitly selected, pinned to the existing peer gate and never inferred from an Intent',()=>{
 const port=read('Connected360AuthenticatedWearPort');
 assert.match(source,/wearPeer: String\? = null/);assert.match(source,/Connected360WearQaPreference\(activity\)\.load\(\) != wearPeer/);
 assert.doesNotMatch(source,/getStringExtra\("(?:wearPeer|expectedWear)"\)/);
 assert.match(port,/Connected360AthleticQaWearSession\(Connected360WearQaCapture\.gate/);
 assert.match(port,/requiredPeer = \{ preference\.load\(\)\?\.takeIf \{ it == peer \}/);
 assert.match(port,/session\?\.permits\(execution\) == true/);assert.match(port,/Connected360AthleticQaWearSample\.bpm/);
 assert.match(source,/coordinator\?\.pulse\(epoch,bpm,recorded,receipt,Connected360AthleticQaPulse\.Source\.WEAR_OS\)/);
});
test('Wear shutdown fences queued samples, waits only on worker, and treats timeout as uncertainty',()=>{
 const port=read('Connected360AuthenticatedWearPort');const fence=read('Connected360AuthenticatedPulseFence');
 assert.match(port,/worker\.looper != main\.looper/);assert.ok(port.indexOf('fence.retire()')<port.indexOf('return fence.awaitStop(12_000L)'));
 assert.match(port,/worker\.post \{ if \(fence\.accepts\(\)\) sample/);
 assert.match(fence,/!done\.await\(timeoutMs, TimeUnit\.MILLISECONDS\).*complete\(false\)/);
 assert.match(source,/!runCatching \{ port\.stop\(\) \}\.getOrDefault\(false\)\) wearUncertain = true/);
 assert.match(source,/gpsStopped && !wearUncertain/);assert.match(source,/wear\?\.healthy\(\) == false/);
});

test('BLE is explicitly pinned, exclusive with Wear, and checks local GATT release',()=>{
 const port=read('Connected360AuthenticatedBlePort'); const gate=readFileSync('native/android/ble/IBERFITBleQaCaptureGate.kt','utf8');
 assert.match(source,/bleDevice != null && \(wearPeer != null/);assert.match(source,/IBERFITBlePreferredDeviceStore\(activity\)\.load\(\) != bleDevice/);
 assert.match(source,/FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE/);assert.match(source,/ble\?\.healthy\(\) == false/);
 assert.match(port,/store\.load\(\) == selected/);assert.match(port,/adapter\.getRemoteDevice\(selected\.address\)/);
 assert.doesNotMatch(port,/startScan|scanFor|WebView/);assert.match(port,/IBERFITBleHeartRateParser\.parse/);
 assert.ok(port.indexOf('segment.retire()')<port.indexOf('t.disconnect()'));assert.match(port,/t\.qaLocallyReleased\(\)/);
 assert.match(gate,/!uncertain && owner !== candidate/);assert.match(source,/gpsStopped && !wearUncertain && !bleUncertain/);
 assert.match(source,/coordinator\?\.pulse\(epoch,bpm,recorded,receipt,Connected360AthleticQaPulse.Source.BLE_DIRECT\)/);
});

test('service accepts a single-use authority handoff and releases only after confirmed shutdown',()=>{
 const authority=read('Connected360NativeCaptureAuthority');
 assert.match(source,/handoff: Connected360NativeCaptureAuthority\.ServiceAdmission/);
 assert.match(source,/val grant = handoff\.claim\(\) \?: return false/);
 assert.match(source,/if \(pending === a\) \{ pending = null; a\.stopped\(true\) \}/);
 assert.match(source,/pending\?\.stopped\(true\); pending = null/);
 assert.match(source,/if \(!confirmed\) poisoned = true\s+a\?\.stopped\(confirmed\)/);
 assert.match(authority,/claimed\.compareAndSet\(false, true\)/);
 assert.match(authority,/!confirmed \|\| !completed\.compareAndSet\(false, true\)/);
 assert.match(authority,/return ServiceAdmission\(grant\) \{ confirmStopped\(attempt\) \}/);
});
