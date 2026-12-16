import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const base='native/android-host/phone-app/src/';
const d=base+'debug/java/cl/iberfit/m26/phone/';
const read=name=>fs.readFileSync(d+'Connected360'+name+'.kt','utf8');
const service=read('AthleticQaService'),ui=read('AthleticQaActivity'),store=read('AthleticQaStore'),core=read('AthleticQaCore'),repo=read('AthleticQaRepository');
test('independent native exercise is debug-only and requires explicit visible start',()=>{
 const debug=fs.readFileSync(base+'debug/AndroidManifest.xml','utf8'),main=fs.readFileSync(base+'main/AndroidManifest.xml','utf8');
 assert.match(debug,/android:name="\.Connected360AthleticQaService" android:exported="false"\s+android:foregroundServiceType="location\|connectedDevice" android:stopWithTask="true"/);
 assert.match(debug,/android:name="\.Connected360AthleticQaActivity"/);
 assert.doesNotMatch(main,/Connected360AthleticQa|FOREGROUND_SERVICE_LOCATION/);
 assert.doesNotMatch(debug,/ACCESS_BACKGROUND_LOCATION/);
 assert.match(ui,/button\("Comenzar entrenamiento"\)\{requestStart\(false\)\}/);
 assert.match(ui,/requestPermissions\(permissions.toTypedArray\(\),3626\);return/);
 assert.match(service,/return START_NOT_STICKY/);
 assert.doesNotMatch(service,/return START_STICKY|WebView|WebMessageListener|startForegroundService\(/);
});
test('native sensor ownership excludes diagnostic and WebView lease',()=>{
 assert.match(service,/Connected360GpsQaService.active\|\|Connected360GpsQaService.bridgeLease.busy/);
 assert.match(read('GpsQaService'),/Connected360AthleticQaService.busy \|\| Connected360AthleticQaService.shutdownUncertain/);
 assert.match(read('FreeGpsQaChannel'),/Connected360AthleticQaService.busy \|\| Connected360AthleticQaService.shutdownUncertain/);
 assert.match(service,/registered=true[\s\S]*lm.requestLocationUpdates/);
 assert.match(service,/if\(registered\)manager\?\.removeUpdates\(this\)/);
 assert.match(service,/if\(!ok\)shutdownUncertain=true/);
});
test('native capture survives activity visibility, stops on explicit exact ticket or revoked permission',()=>{
 assert.match(service,/ticket==id && !closing/);
 assert.match(service,/PendingIntent.FLAG_IMMUTABLE/);
 assert.match(service,/FOREGROUND_SERVICE_TYPE_LOCATION/);
 assert.match(service,/if\(!allowed\(\)\)\{finish\(true\);return\}/);
 assert.match(service,/location.elapsedRealtimeNanos\/1_000_000/);
 assert.match(service,/PowerManager::class.java\)\?\.isInteractive/);
 assert.match(ui,/override fun onPause\(\)\{handler.removeCallbacks\(tick\);super.onPause\(\)\}/);
 assert.doesNotMatch(ui,/override fun onPause[^\n]*stopService/);
 assert.match(service,/12\*60\*60\*1000L/);
});
test('write lane, recovery and history do not silently overwrite records',()=>{
 assert.match(store,/newSingleThreadExecutor/);assert.match(store,/context.noBackupFilesDir/);
 assert.match(store,/AtomicFile\(base\)/);assert.match(store,/atomic.failWrite\(out\)/);
 assert.match(store,/Connected360FreeActivityAndroidKeys/);
 assert.match(repo,/storage.read\(\)\?\.contentEquals\(envelope\)==true/);
 assert.match(service,/n-lastSaved>=15_000/);
 assert.match(service,/releaseReservation\(\); super.onDestroy\(\)/);
 assert.match(service,/if\(destroyed\) releaseReservation\(\) else/);
 assert.match(core,/state=State.INTERRUPTED,partial=true/);
 assert.match(core,/MAX_HISTORY=32/);
 assert.match(ui,/No se eliminarán registros automáticamente/);
 assert.doesNotMatch(store.replace(/\/\*[^]*?\*\//g,''),/SharedPreferences|HttpURLConnection|WebView|https:\/\//);
});
test('device-local QA does not represent an authenticated native account or share biometric samples',()=>{
 assert.match(ui,/no vincula tu cuenta y no envía datos/);
 assert.match(ui,/pulsómetro Bluetooth preferido es opcional/);
 assert.doesNotMatch(service,/HttpURLConnection|https:\/\//);
 assert.doesNotMatch(repo,/latitude|longitude|ownerId|clientId/);
 assert.match(ui,/WindowInsets.Type.systemBars\(\)/);
});

test('optional native pulse has segment binding and permission-aware foreground type',()=>{
 assert.match(service,/pulseExecution==execution&&sample.executionId==execution&&pulsePermission/);
 assert.match(service,/IBERFITHeartRateQuality.VALID/);assert.match(service,/FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE/);
 assert.match(service,/stopPulse\(\); c.pause/);assert.match(service,/stopGps\(\); stopPulse\(\); val c/);
 assert.match(ui,/FC media por muestras/);assert.match(core,/LEGACY_MAGIC/);assert.match(core,/next.pulse.extends\(old.pulse\)/);
});
test('debug transport guard blocks competing HRS transports',()=>{
 const t=fs.readFileSync('native/android/ble/IBERFITAndroidBleHeartRateTransport.kt','utf8');
 assert.match(t,/FLAG_DEBUGGABLE/);assert.match(t,/qa && !qaCapture.claim\(this\)/);
 assert.match(t,/qaCapture.release\(this, closed\)/);assert.match(t,/qaCapture.fence\(this\)/);
});
