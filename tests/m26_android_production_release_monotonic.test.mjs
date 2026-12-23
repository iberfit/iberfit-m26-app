import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseAndroidReleaseVersion,assertAndroidReleaseUpgrade,shouldSignAndroidRelease,readAndroidNativeIdentity}
  from '../scripts/ci/android_release_version_guard.mjs';

// Production workflow #49424086462 reused signed release #49411194005.
const prior={code:265908,name:'26.59.8-phone'};
test('Android production version must increase over the previous signed release',()=>{
  const current=parseAndroidReleaseVersion(readFileSync(
    new URL('../native/android-host/phone-app/build.gradle.kts',import.meta.url),'utf8'));
  assert.deepEqual(current,{code:265910,name:'26.59.10-phone'});
  assertAndroidReleaseUpgrade(current,prior,false);
  assert.throws(()=>assertAndroidReleaseUpgrade(prior,prior,false),
    /IBERFIT_ANDROID_VERSION_CODE_NOT_MONOTONIC/u);
  assert.throws(()=>assertAndroidReleaseUpgrade({code:265901,name:'26.59.0-phone'},prior,false),
    /IBERFIT_ANDROID_VERSION_CODE_NOT_MONOTONIC/u);
  assert.throws(()=>assertAndroidReleaseUpgrade({code:265909,name:'26.59.8-phone'},prior,false),
    /IBERFIT_ANDROID_VERSION_CODE_NOT_MONOTONIC/u);
});
test('repeat build of exact same immutable source remains reproducible',()=>{
  assert.doesNotThrow(()=>assertAndroidReleaseUpgrade(prior,prior,true));
  assert.throws(()=>assertAndroidReleaseUpgrade(
    {code:265909,name:'26.59.9-phone'},prior,true),
    /IBERFIT_ANDROID_SAME_SOURCE_VERSION_DRIFT/u);
});
test('parser fails closed on missing ambiguous or malformed Android version fields',()=>{
  for(const source of ['','versionCode = -1','versionCode = 0',
    'versionCode = 265903\nversionName = "bad"','versionName = "26.59.3-phone"',
    'versionCode = 2100000001\nversionName = "26.59.3-phone"']){
    assert.throws(()=>parseAndroidReleaseVersion(source),
      /IBERFIT_ANDROID_RELEASE_VERSION_INVALID/u);
  }
});
test('official Android signing workflow gates releases on GitHub successful history',()=>{
  const yaml=readFileSync(new URL('../.github/workflows/connected360-android-production-release.yml',import.meta.url),'utf8');
  assert.match(yaml,/actions: read/u);
  assert.match(yaml,/node scripts\/ci\/android_release_version_guard\.mjs/u);
  assert.match(yaml,/GITHUB_TOKEN/u);
  const guard=readFileSync(new URL('../scripts/ci/android_release_version_guard.mjs',import.meta.url),'utf8');
  assert.match(guard,/actions\/workflows\/connected360-android-production-release\.yml\/runs\?status=success/u);
  assert.match(guard,/assertAndroidReleaseUpgrade\(current,previousVersion/u);
  assert.match(guard,/IBERFIT_ANDROID_VERSION_HISTORY_UNAVAILABLE_/u);
});

test('exact Android trees permit web-only reuse and require signing for any native input change',()=>{
  const previousNative={'android-host':'a'.repeat(40),android:'b'.repeat(40),'android-health-connect':'c'.repeat(40)};
  assert.equal(shouldSignAndroidRelease({previousNative,currentNative:{...previousNative}}),false);
  assert.equal(shouldSignAndroidRelease({sameSource:true}),true);
  for(const path of Object.keys(previousNative)){
    assert.equal(shouldSignAndroidRelease({previousNative,currentNative:{...previousNative,[path]:'d'.repeat(40)}}),true);
    assert.throws(()=>shouldSignAndroidRelease({previousNative,currentNative:{...previousNative,[path]:null}}),
      /IBERFIT_ANDROID_NATIVE_COMPARISON_INCOMPLETE/u);
  }
  assert.throws(()=>shouldSignAndroidRelease({previousNative}),/IBERFIT_ANDROID_NATIVE_COMPARISON_INCOMPLETE/u);
});
test('immutable tree lookup fails closed on missing, truncated, ambiguous or non-tree evidence',async()=>{
  const source='1'.repeat(40),root='2'.repeat(40),native='3'.repeat(40);
  const entry=(path,sha)=>({path,sha,type:'tree',mode:'040000'});
  const host=entry('android-host','4'.repeat(40)),shared=entry('android','5'.repeat(40));
  const health=entry('android-health-connect','6'.repeat(40));
  const response={sha:native,truncated:false,tree:[host,shared,health]};
  const docs={
    ['git/commits/'+source]:{sha:source,tree:{sha:root}},
    ['git/trees/'+root]:{sha:root,truncated:false,tree:[entry('native',native)]},
    ['git/trees/'+native]:response,
  };
  const get=async path=>docs[path];
  assert.deepEqual(await readAndroidNativeIdentity(get,source),{
    'android-host':host.sha,android:shared.sha,'android-health-connect':health.sha,
  });
  for(const invalid of [
    {...response,truncated:true},{...response,sha:root},
    {...response,tree:[host,shared]},{...response,tree:[host,shared,health,health]},
    {...response,tree:[host,shared,{...health,type:'blob'}]},
    {...response,tree:[host,shared,{...health,mode:'100644'}]},
    {...response,tree:[host,shared,{...health,sha:'invalid'}]},
  ]){
    docs['git/trees/'+native]=invalid;
    await assert.rejects(readAndroidNativeIdentity(get,source),/IBERFIT_ANDROID_NATIVE_COMPARISON_INCOMPLETE/u);
  }
  docs['git/commits/'+source]={sha:root,tree:{sha:root}};
  await assert.rejects(readAndroidNativeIdentity(get,source),/IBERFIT_ANDROID_NATIVE_COMPARISON_INCOMPLETE/u);
});
test('signed artifact is skipped only on certified web-only deployments; signing gates are unchanged',()=>{
  const yaml=readFileSync(new URL('../.github/workflows/connected360-android-production-release.yml',import.meta.url),'utf8');
  assert.match(yaml,/id: android_release_gate/u);
  assert.match(yaml,/outputs.sign_required == 'false'/u);
  assert.match(yaml,/outputs.sign_required == 'true'/u);
  for(const step of ['actions/setup-java@v4','gradle/actions/setup-gradle@v4',
    'Prepare Android SDK 36','Require stable production signing credentials',
    'Test release and build signed production APK / bundle',
    'Verify signed identity, certificate and no QA package','Upload signed artifacts']){
    const start=yaml.indexOf(step);
    assert.ok(start>0,step);
    assert.match(yaml.slice(start,start+230),/outputs.sign_required == 'true'/u,step);
  }
  const source=readFileSync(new URL('../scripts/ci/android_release_version_guard.mjs',import.meta.url),'utf8');
  assert.match(source,/previousManifest.sourceSha===manifest.sourceSha/u);
  assert.match(source,/shouldSignAndroidRelease\(\{sameSource,previousNative,currentNative\}\)/u);
  assert.match(source,/assertAndroidReleaseUpgrade\(current,previousVersion,sameSource\|\|!signRequired\)/u);
  assert.doesNotMatch(source,/'compare\/'/u);
  assert.match(source,/IBERFIT_ANDROID_REUSE_SIGNED_APK/u);
  assert.match(source,/appendFileSync\(process.env.GITHUB_OUTPUT,'sign_required=false\\n'\)/u);
});

test('Android passkeys use official app-scoped WebAuthn and only the signed PROD association',()=>{
 const kt=readFileSync(new URL('../native/android-host/phone-app/src/main/java/cl/iberfit/m26/phone/Connected360SecureWebViewActivity.kt',import.meta.url),'utf8');
 assert.match(kt,/if \(production && WebViewFeature\.isFeatureSupported\(WebViewFeature\.WEB_AUTHENTICATION\)\)/u);
 assert.match(kt,/WebSettingsCompat\.setWebAuthenticationSupport\([\s\S]*?WEB_AUTHENTICATION_SUPPORT_FOR_APP/u);
 assert.doesNotMatch(kt,/WEB_AUTHENTICATION_SUPPORT_FOR_BROWSER/u);
 const asset=JSON.parse(readFileSync(new URL('../public/.well-known/assetlinks.json',import.meta.url),'utf8'));
 assert.deepEqual(asset,[{relation:['delegate_permission/common.get_login_creds'],target:{namespace:'android_app',package_name:'cl.iberfit.m26',sha256_cert_fingerprints:['41:ED:D4:61:6B:A9:A7:AE:E5:C4:6B:77:47:CC:32:4A:FC:0D:2C:9D:64:40:B3:6A:3E:E4:53:40:79:54:A1:E4']}}]);
 const gradle=readFileSync(new URL('../native/android-host/phone-app/build.gradle.kts',import.meta.url),'utf8');
 assert.match(gradle,/androidx\.credentials:credentials:1\.6\.0/u);
 assert.match(gradle,/androidx\.credentials:credentials-play-services-auth:1\.6\.0/u);
 const prod=readFileSync(new URL('../.github/workflows/production-promote.yml',import.meta.url),'utf8');
 assert.match(prod,/Install exact production Android credential association/u);
 assert.match(prod,/Verify live Android credential association/u);
});

test('Wear OS release versions and both signed artifact identities are verified',()=>{
 const wear=parseAndroidReleaseVersion(readFileSync(new URL('../native/android-host/wear-app/build.gradle.kts',import.meta.url),'utf8'),'wear');
 assert.deepEqual(wear,{code:265704,name:'26.57.4-wear'});
 assertAndroidReleaseUpgrade(wear,{code:265703,name:'26.57.2-wear'},false);
 assert.throws(()=>parseAndroidReleaseVersion('versionCode = 1\nversionName = "1.0.0-phone"','wear'));
 const yaml=readFileSync(new URL('../.github/workflows/connected360-android-production-release.yml',import.meta.url),'utf8');
 assert.match(yaml,/:wear-app:assembleRelease :wear-app:bundleRelease/);
 assert.match(yaml,/apksigner.*verify.*"\$WATCH_APK"/);
 assert.match(yaml,/CONNECTED360_ANDROID_PRODUCTION_PAIR.json/);
 assert.match(yaml,/sha256sum "\$APK" "\$AAB" "\$WATCH_APK" "\$WATCH_AAB"/);
});
