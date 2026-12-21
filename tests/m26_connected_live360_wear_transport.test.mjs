import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const runtime=read('native/android/runtime/IBERFITWearDataLayerRuntime.kt');
const phone=read('native/android/runtime/IBERFITAndroidNativeTelemetryRuntime.kt');
const watch=read('native/android-host/wear-app/src/main/java/cl/iberfit/m26/wear/IBERFITWearWorkoutService.kt');
const listener=read('native/android-host/wear-app/src/main/java/cl/iberfit/m26/wear/IBERFITWearCommandListenerService.kt');
test('Wear transport selects one node and never fans out',()=>{
 assert.match(runtime,/route\.bind\(pending, nodes\.map \{ it\.id \}\)/);
 assert.match(runtime,/messageClient\.sendMessage\(peer, path,/);
 assert.doesNotMatch(runtime,/targets\.forEach|nodes\.forEach|\.isNearby/);
 assert.match(runtime,/route\.accepts\(source, executionId\)/);
});
test('queued send has explicit failure and bounded completion',()=>{
 assert.match(runtime,/compareAndSet\(false, true\)/);
 assert.match(runtime,/handler\.postDelayed\(timeout, TIMEOUT_MS\)/);
 assert.match(runtime,/addOnFailureListener \{ finish\(false\) \}/);
});
test('watch fences commands and sends samples only to originating peer',()=>{
 assert.match(listener,/sourceNodeId = messageEvent\.sourceNodeId/);
 assert.match(watch,/if \(!order\.admit\(sourceNodeId, command\)\)/);
 assert.match(watch,/incoming\.peerFor\(execution\) \?: return/);
 assert.match(watch,/sample\.toDataLayerJson\(\)\.put\("commandSequence", order\.sequenceFor\(peer, execution\) \?: return\), peer/);
 assert.match(watch,/incoming\.setPaused\(sourceNodeId, executionId, true\)/);
});
test('phone stop and destruction retire even a pending start',()=>{
 assert.match(phone,/dataLayer\.sendCommand\("stop", currentExecutionId\)/);
 assert.match(phone,/executionId\?\.let \{ dataLayer\.sendCommand\("stop", it\) \}/);
 assert.match(runtime,/if \(action == "stop"\) \{ route\.clear\(bound\)/);
});
test('private internal broadcast on older Wear versions uses signature permission',()=>{
 const manifest=read('native/android-host/wear-app/src/main/AndroidManifest.xml');
 assert.match(manifest,/permission\.WORKOUT_INTERNAL" android:protectionLevel="signature"/);
 assert.match(watch,/ContextCompat\.registerReceiver\(\s*this,\s*commandReceiver,\s*IntentFilter\(INTERNAL_COMMAND_BROADCAST\),\s*"\$packageName\.permission\.WORKOUT_INTERNAL",\s*null,\s*(?:androidx\.core\.content\.)?ContextCompat\.RECEIVER_NOT_EXPORTED\s*\)/);
 assert.match(watch,/"\$packageName\.permission\.WORKOUT_INTERNAL"/);
 assert.match(watch,/"\$\{context\.packageName\}\.permission\.WORKOUT_INTERNAL"/);
});
test('QA builds share exact debug application identity while release base stays unchanged',()=>{
 for(const module of ['phone-app','wear-app']){
  const gradle=read('native/android-host/'+module+'/build.gradle.kts');
  assert.match(gradle,/applicationId = "cl\.iberfit\.m26"/);
  assert.match(gradle,/getByName\("debug"\)\s*\{[\s\S]*?applicationIdSuffix = "\.qa"/);
 }
});

test('versioned commands cannot be sent to old receiver or accepted as delivery success',()=>{
 assert.match(runtime,/COMMAND_PATH = "\/iberfit\/live-command\/v2"/);
 assert.match(runtime,/RECEIPT_PATH = "\/iberfit\/live-receipt\/v2"/);
 assert.match(runtime,/registered\.addOnSuccessListener \{ discover\(\) \}/);
 assert.match(runtime,/if \(!delivered\) finishReceipt\(request, false\)/);
 assert.match(runtime,/pending\.receipt\.receive\(source, executionId, request,/);
 assert.match(runtime,/SystemClock\.elapsedRealtime\(\)/);
 assert.match(listener,/payload\.opt\("version"\) != 2/);
 assert.match(read('native/android-host/wear-app/src/main/AndroidManifest.xml'),/android:path="\/iberfit\/live-command\/v2"/);
});
test('pulse requires confirmed execution and command segment, not the send result',()=>{
 assert.match(runtime,/confirmedSequence = null/);
 assert.match(runtime,/confirmedExecution == executionId &&\s*confirmedSequence != null && payload\.optLong\("commandSequence", -1L\) == confirmedSequence/);
 assert.match(watch,/order\.sequenceFor\(peer, execution\)/);
 assert.match(watch,/dataLayer\.sendReceipt\(sourceNodeId, command, accepted\)/);
 assert.match(phone,/WEAR_START_ACCEPTED/);
 assert.match(phone,/WEAR_SAMPLE_RECEIVED/);
 assert.match(phone,/WEAR_RESUME_NOT_ACCEPTED/);
});
test('ordered commands are fenced across service recreation within process',()=>{
 assert.match(watch,/private val order = IBERFITWearCommandOrder\(\)/);
 assert.match(watch,/order\.retireActive\(\)/);
 assert.match(watch,/if \(command\.action == ACTION_STOP\) order\.admit\(sourceNodeId, command\)/);
 assert.match(watch,/if \(closing\)/);
});
test('late resume and stop receipts cannot alter a newer local command or session',()=>{
 assert.match(phone,/wearControlRevision != resumeRevision/);
 assert.match(phone,/generation == stopGeneration && !active/);
 assert.match(phone,/WEAR_STOP_UNCONFIRMED/);
 assert.match(runtime,/if \(registration == null\) runCatching \{ messageClient\.removeListener\(this\) \}/);
});

test('Wear debug and release prohibit cleartext and backups explicitly',()=>{
 for(const variant of ['main','debug']){
  const manifest=read('native/android-host/wear-app/src/'+variant+'/AndroidManifest.xml');
  const app=manifest.match(/<application\b[^>]*>/u)?.[0];
  assert.ok(app);assert.match(app,/android:allowBackup="false"/u);assert.match(app,/android:usesCleartextTraffic="false"/u);
 }
});
