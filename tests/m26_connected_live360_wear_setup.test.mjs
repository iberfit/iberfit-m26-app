import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const phone='native/android-host/phone-app/src/main/';
const wear='native/android-host/wear-app/src/main/';
test('Wear setup uses exact-origin private native UI, only available to current Client in supported host',()=>{
 const bridge=read(phone+'java/cl/iberfit/m26/phone/Connected360SecureWebViewActivity.kt');
 const ui=read('src/m26/wearables/controller.js');
 const setup=bridge.slice(bridge.indexOf('// Independent, non-health setup capability'),bridge.indexOf('// Isolated debug pilot: production never exposes this channel.'));
 assert.match(setup,/setOf\(Connected360OriginGate\.origin\(production\)\)/u);
 assert.match(setup,/trustedTopPage\(view\)/u);
 assert.match(setup,/sourceOrigin\.userInfo, isMainFrame, production/u);
 assert.match(setup,/wearSetupOpening \|\| message\.data != "iberfit\.wear\.setup\.open\.v1"/u);
 assert.doesNotMatch(setup,/requestPermissions\(|sendMessage\(|getToken\(|addJavascriptInterface/u);
 assert.match(read(phone+'AndroidManifest.xml'),/android:name="\.Connected360WearSetupActivity" android:exported="false"/u);
 assert.match(ui,/globalThis\.IBERFIT_WEAR_SETUP\.postMessage\('iberfit\.wear\.setup\.open\.v1'\)/u);
 assert.match(ui,/action==='prod-connected360-wear-setup'[\s\S]{0,300}qaClientIdentity\(\)\.role!=='client'/u);
});
test('Wear discovery distinguishes capability presence from consent and never launches an unselected store',()=>{
 const setup=read(phone+'java/cl/iberfit/m26/phone/Connected360WearSetupActivity.kt');
 assert.match(setup,/getCapability\("iberfit_wear_setup_v1", CapabilityClient\.FILTER_REACHABLE\)/u);
 assert.match(read(wear+'res/values/wear.xml'),/<item>iberfit_wear_setup_v1<\/item>/u);
 assert.match(setup,/setOnClickListener \{ openStore\(node\.id, revision\) \}/u);
 assert.match(setup,/storeAllowed\(production, nodeId, nodes\.result\.map \{ it\.id \}\)/u);
 assert.match(setup,/startRemoteActivity\(intent, nodeId\)/u);
 assert.match(setup,/market:\/\/details\?id=cl\.iberfit\.m26/u);
 assert.match(setup,/handler\.postDelayed\(timeout, 8000\)/u);
 assert.match(setup,/handler\.postDelayed\(timeout, 12000\)/u);
 assert.match(setup,/generation\+\+[\s\S]{0,130}pendingInstall\?\.cancel/u);
 assert.doesNotMatch(setup,/requestPermissions\(|sendMessage\(|getToken\(|SharedPreferences|Log\./u);
});
test('Production watch requests permissions only from deliberate review; QA remains isolated',()=>{
 const main=read(wear+'java/cl/iberfit/m26/wear/WearMainActivity.kt');
 assert.match(main,/text = "Revisar permisos"\s*setOnClickListener \{ ensureHealthPermissions\(\) \}/u);
 assert.match(main,/if \(consent\.enabled\(\)\) ensureHealthPermissions\(\) else updatePermissionStatus\(\)/u);
 assert.match(read(wear+'AndroidManifest.xml'),/com\.google\.android\.wearable\.standalone" android:value="false"/u);
 assert.match(read('.github/workflows/connected360-android-native-qa.yml'),/:wear-app:assembleDebug :wear-app:assembleRelease/u);
});
