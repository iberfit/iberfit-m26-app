import {readFileSync,appendFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export function parseAndroidReleaseVersion(source,device='phone'){
  if(!['phone','wear'].includes(device))throw new Error('IBERFIT_ANDROID_RELEASE_VERSION_INVALID');
  const code=source.match(/^\s*versionCode\s*=\s*(\d+)\s*$/mu);
  const name=source.match(/^\s*versionName\s*=\s*"([^"]+)"\s*$/mu);
  if(!code||!name||!Number.isSafeInteger(Number(code[1]))||
     Number(code[1])<1||Number(code[1])>2100000000||
     !((device==='phone'?/^\d+\.\d+\.\d+-phone$/u:/^\d+\.\d+\.\d+-wear$/u).test(name[1])))
    throw new Error('IBERFIT_ANDROID_RELEASE_VERSION_INVALID');
  return Object.freeze({code:Number(code[1]),name:name[1]});
}
// Gradle consumes all three native trees, including source sets outside android-host.
// Non-recursive Git trees are complete immutable snapshots, unlike compare.files.
const ANDROID_NATIVE_TREES=Object.freeze(['android-host','android','android-health-connect']);
const isSha=value=>typeof value==='string'&&/^[a-f0-9]{40}$/u.test(value);
const incomplete=()=>new Error('IBERFIT_ANDROID_NATIVE_COMPARISON_INCOMPLETE');
async function readTree(get,sha){
  if(!isSha(sha))throw incomplete();
  const tree=await get('git/trees/'+sha);
  if(tree?.sha!==sha||tree.truncated!==false||!Array.isArray(tree.tree))
    throw incomplete();
  return tree.tree;
}
function childTree(entries,path){
  const matches=entries.filter(entry=>entry?.path===path);
  if(matches.length!==1||matches[0].type!=='tree'||
    matches[0].mode!=='040000'||!isSha(matches[0].sha))
    throw incomplete();
  return matches[0].sha;
}
export async function readAndroidNativeIdentity(get,sourceSha){
  if(!isSha(sourceSha))throw incomplete();
  const commit=await get('git/commits/'+sourceSha);
  if(commit?.sha!==sourceSha||!isSha(commit.tree?.sha))throw incomplete();
  const root=await readTree(get,commit.tree.sha);
  const native=await readTree(get,childTree(root,'native'));
  return Object.freeze(Object.fromEntries(
    ANDROID_NATIVE_TREES.map(path=>[path,childTree(native,path)])));
}
// A changed or unverified Android tree must never reuse an older signed APK.
export function shouldSignAndroidRelease({sameSource=false,previousNative,currentNative}={}){
  if(sameSource)return true;
  if(!ANDROID_NATIVE_TREES.every(path=>isSha(previousNative?.[path])&&isSha(currentNative?.[path])))
    throw incomplete();
  return ANDROID_NATIVE_TREES.some(path=>previousNative[path]!==currentNative[path]);
}

export function assertAndroidReleaseUpgrade(current,previous,sameSource){
  if(!previous)return;
  if(sameSource){
    if(current.code!==previous.code||current.name!==previous.name)
      throw new Error('IBERFIT_ANDROID_SAME_SOURCE_VERSION_DRIFT');
  }else if(current.code<=previous.code||current.name===previous.name){
    throw new Error('IBERFIT_ANDROID_VERSION_CODE_NOT_MONOTONIC');
  }
}
async function main(){
  const manifest=JSON.parse(readFileSync('.iberfit/production-release.json','utf8'));
  const current=parseAndroidReleaseVersion(readFileSync(
    'native/android-host/phone-app/build.gradle.kts','utf8'));
  const currentWear=parseAndroidReleaseVersion(readFileSync('native/android-host/wear-app/build.gradle.kts','utf8'),'wear');
  const repository=process.env.GITHUB_REPOSITORY;
  const token=process.env.GITHUB_TOKEN;
  if(!/^[\w.-]+\/[\w.-]+$/u.test(repository||'')||!token||
    !/^[a-f0-9]{40}$/u.test(manifest.sourceSha||''))
    throw new Error('IBERFIT_ANDROID_VERSION_GUARD_AUTH_OR_SOURCE_MISSING');
  const headers={'Authorization':'Bearer '+token,
    'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'};
  async function get(endpoint){
    const url='https://api.github.com/repos/'+repository+'/'+endpoint;
    const response=await fetch(url,{headers,signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw new Error('IBERFIT_ANDROID_VERSION_HISTORY_UNAVAILABLE_'+response.status);
    return response.json();
  }
  const history=await get(
    'actions/workflows/connected360-android-production-release.yml/runs?status=success&per_page=100'
  );
  if(!Array.isArray(history.workflow_runs))
    throw new Error('IBERFIT_ANDROID_VERSION_HISTORY_INVALID');
  const prior=history.workflow_runs.find(run=>
    run.conclusion==='success'&&run.status==='completed'&&
    run.head_sha!==process.env.GITHUB_SHA&&
    /^release\/prod-/u.test(run.head_branch||'')&&
    /^[a-f0-9]{40}$/u.test(run.head_sha||'')
  );
  if(prior){
    async function content(path){
      const doc=await get('contents/'+path+'?ref='+prior.head_sha);
      if(doc.encoding!=='base64'||typeof doc.content!=='string')
        throw new Error('IBERFIT_ANDROID_RELEASE_HISTORY_CONTENT_INVALID');
      return Buffer.from(doc.content,'base64').toString('utf8');
    }
    const previousManifest=JSON.parse(await content('.iberfit/production-release.json'));
    const previousVersion=parseAndroidReleaseVersion(
      await content('native/android-host/phone-app/build.gradle.kts'));
    const previousWear=parseAndroidReleaseVersion(await content('native/android-host/wear-app/build.gradle.kts'),'wear');
    if(!/^[a-f0-9]{40}$/u.test(previousManifest.sourceSha||''))
      throw new Error('IBERFIT_ANDROID_PREVIOUS_SOURCE_INVALID');
    const sameSource=previousManifest.sourceSha===manifest.sourceSha;
    const [previousNative,currentNative]=sameSource?[null,null]:await Promise.all([
      readAndroidNativeIdentity(get,previousManifest.sourceSha),
      readAndroidNativeIdentity(get,manifest.sourceSha),
    ]);
    const signRequired=shouldSignAndroidRelease({sameSource,previousNative,currentNative});
    assertAndroidReleaseUpgrade(current,previousVersion,sameSource||!signRequired);
    assertAndroidReleaseUpgrade(currentWear,previousWear,sameSource||!signRequired);
    if(!signRequired){
      if(process.env.GITHUB_OUTPUT)
        appendFileSync(process.env.GITHUB_OUTPUT,'sign_required=false\n');
      console.log('IBERFIT_ANDROID_REUSE_SIGNED_APK',prior.id,
        previousVersion.code,previousVersion.name,
        'current_source',manifest.sourceSha);
      return;
    }
    console.log('IBERFIT_ANDROID_PREVIOUS_RELEASE',prior.id,
      previousVersion.code,previousVersion.name);
  }
  if(process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT,'sign_required=true\n');
  console.log('IBERFIT_ANDROID_VERSION_VERIFIED',current.code,current.name,
    'wear',currentWear.code,currentWear.name,'source',manifest.sourceSha);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  main().catch(e=>{console.error(e.message);process.exitCode=1;});
}
