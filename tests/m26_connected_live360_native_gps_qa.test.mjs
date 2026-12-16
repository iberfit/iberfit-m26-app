import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const base='native/android-host/phone-app/src/';
const debug=fs.readFileSync(base+'debug/AndroidManifest.xml','utf8');
const release=fs.readFileSync(base+'main/AndroidManifest.xml','utf8');
const read=name=>fs.readFileSync(base+'debug/java/cl/iberfit/m26/phone/Connected360GpsQa'+name+'.kt','utf8');
const svc=read('Service'), ui=read('Activity');
test('GPS proof is DEBUG-only with private foreground service and task stop',()=>{
  assert.match(debug,/<service android:name="\.Connected360GpsQaService" android:exported="false"\s+android:foregroundServiceType="location" android:stopWithTask="true"/);
  assert.match(debug,/android.permission.FOREGROUND_SERVICE_LOCATION/);
  assert.doesNotMatch(debug,/ACCESS_BACKGROUND_LOCATION/);
  assert.doesNotMatch(release,/Connected360GpsQa|FOREGROUND_SERVICE_LOCATION/);
  assert.match(debug,/ACCESS_FINE_LOCATION" tools:remove="android:maxSdkVersion"/);
});
test('start is explicit and foreground, no automatic service restart',()=>{
  assert.match(ui,/setOnClickListener \{ requestStart\(\) \}/);
  assert.match(ui,/requestPermissions\(needed.toTypedArray\(\), 360\); return/);
  assert.match(ui,/startForegroundService\(Intent\(this, Connected360GpsQaService::class.java\)/);
  assert.match(svc,/START_NOT_STICKY/); assert.doesNotMatch(svc,/return START_STICKY/);
  assert.match(svc,/FOREGROUND_SERVICE_TYPE_LOCATION/);
  assert.match(svc,/FLAG_IMMUTABLE/);
  assert.match(svc,/run == intent.getStringExtra\("run"\)/);
});
test('GPS observations use monotonic measurement time; callbacks removed on stop',()=>{
  assert.match(svc,/location.elapsedRealtimeNanos \/ 1_000_000/);
  assert.match(svc,/manager\?\.removeUpdates\(this\)/);
  assert.match(svc,/handler.removeCallbacksAndMessages\(null\)/);
  assert.match(svc,/onDestroy\(\).*release\("interrupted"\)/);
  assert.match(svc,/checkSelfPermission\(Manifest.permission.ACCESS_FINE_LOCATION\)/);
  assert.doesNotMatch(svc,/SharedPreferences|HttpURLConnection|https:\/\/|Log\./);
});

test('screen-off proof counts actual accepted callbacks without claiming continuous coverage',()=>{const core=read('Core');assert.match(svc,/PowerManager::class.java\)\?\.isInteractive/);assert.match(core,/if \(interactive == false\)/);assert.match(ui,/Recepciones válidas con pantalla no interactiva/);assert.match(ui,/Intervalo entre primera y última recepción no interactiva/);assert.doesNotMatch(ui,/captura continua certificada/i);});
