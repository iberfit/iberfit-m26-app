import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const runtime=read('native/android/runtime/IBERFITWearDataLayerRuntime.kt');
const phone=read('native/android-host/phone-app/src/main/java/cl/iberfit/m26/phone/PhoneMainActivity.kt');
const store=read('native/android-host/phone-app/src/main/java/cl/iberfit/m26/phone/Connected360WearQaPreference.kt');
const durable=read('native/android/runtime/IBERFITWearQaDurableSelection.kt');
const app=read('native/android-host/phone-app/src/main/AndroidManifest.xml');
test('persistent selection is private, explicit and isolated to debug or the compiled production gate',()=>{
 assert.match(phone,/FLAG_DEBUGGABLE\) == 0[\s\S]*?finish\(\)\s*return[\s\S]*?wearPreference = Connected360WearQaPreference\(this\)/);
 assert.match(phone,/requiredPeer = \{ wearPreference\.load\(\) \}/);
 assert.match(durable,/Context\.MODE_PRIVATE/);
 assert.match(app,/android:allowBackup="false"/);
 assert.match(store,/IBERFITLegacySportAdmission\.productionEnabled\(app\)/);assert.match(store,/IBERFITWearQaDurableSelection\(app, "iberfit_wear_qa_selection_v2"\)/);
 assert.match(store,/enabled\(\) && \(Connected360WearQaCapture.gate.available\(\) \|\| Connected360WearQaCapture.gate.isUncertain\(\)\) && selection.clear\(\)/);
 assert.match(durable,/editor.commit\(\)/);
 assert.doesNotMatch(store,/heartRate|executionId|token|userId/);
});
test('a user-selected node must still be present when stored',()=>{
 assert.match(phone,/\.setItems\(labels\)/);
 assert.match(phone,/IBERFITWearPreferredPeer\.confirm\(selected, offered, fresh\.map \{ it\.id \}\)/);
 assert.match(phone,/valid != null && wearPreference\.save\(valid\)/);
 assert.match(phone,/revision == wearSelectionRevision && executionId == null && !wearStopPending/);
});
test('pinned discovery never silently adopts another node and retries only before send',()=>{
 assert.match(runtime,/requiredPeer != null && \(preferred == null/);
 assert.match(runtime,/IBERFITWearPreferredPeer\.resolve\(preferred, candidates\) == null/);
 assert.match(runtime,/handler\.postDelayed\(\{ discover\(\) \}, 500L\)/);
 assert.match(runtime,/done\.get\(\) \|\| !route\.isCurrent\(pending\)/);
 assert.match(runtime,/else route\.bind\(pending, listOf\(preferred\)\)/);
 assert.match(runtime,/requiredPeer\.invoke\(\) != source/);
});
test('uncertain stop freezes the pinned route until a valid receipt',()=>{
 assert.match(runtime,/stoppingExecution == executionId \|\| requiredPeer\.invoke\(\) != peer/);
 assert.match(runtime,/stoppingExecution = executionId; confirmedExecution = null/);
 assert.match(runtime,/if \(accepted && current && action == "stop" && requiredPeer != null\) \{\s*route\.clear\(bound\); stoppingExecution = null/);
 assert.match(phone,/if \(action == "stop"\) \{ if \(accepted\) executionId = null; wearStopPending = false \}/);
 assert.match(phone,/if \(executionId != null \|\| wearStopPending/);
});
test('pending local discovery can be cancelled without claiming a remote receipt',()=>{
 assert.match(runtime,/unsentExecution = if \(requiredPeer != null\) executionId else null/);
 assert.match(runtime,/unsentExecution = null\s*sendForReceipt/);
 assert.match(runtime,/action == "stop" && unsentExecution == executionId/);
 assert.match(phone,/accepted && action == "stop" -> "Prueba finalizada\."/);
});
test('watch repeats a prior accepted stop receipt without executing a new command',()=>{
 const watch=read('native/android-host/wear-app/src/main/java/cl/iberfit/m26/wear/IBERFITWearWorkoutService.kt');
 assert.match(watch,/if \(accepted && command\.action == ACTION_STOP\) acceptedStops\.record\(sourceNodeId, command\)/);
 assert.match(watch,/if \(acceptedStops\.confirms\(sourceNodeId, command\)\) \{\s*IBERFITWearDataLayerRuntime\(context\)\.sendReceipt\(sourceNodeId, command, true\)\s*return true/);
});
