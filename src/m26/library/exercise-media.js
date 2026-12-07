export const IBERFIT_MEDIA_MAP_URL='/public/iberfit/exercises/iberfit-exercise-media-v1.json';
export const IBERFIT_RICH_MEDIA_MAP_URL='/public/iberfit/exercises/iberfit-exercise-media-v2.json';
export const REPDB_MEDIA_MAP_URL='/public/vendor/repdb/iberfit-canonical-media-map-v1.json';
export const EXERCISE_MEDIA_BUNDLE_KIND='IBERFIT_EXERCISE_MEDIA_BUNDLE';

export const REPDB_MEDIA_ATTRIBUTION=Object.freeze({
  text:'Exercise data by RepDB (repdb.co)',
  url:'https://repdb.co/free-exercise-dataset',
  label:'RepDB (repdb.co)',
});

const SAFE_REPDB_MEDIA_PATH=/^\/(?:public\/)?vendor\/repdb\/images\/flat\/[a-z0-9-]+-(?:main|start|peak)\.webp$/;
const SAFE_IBERFIT_MEDIA_PATH=/^\/public\/iberfit\/exercises\/images\/[A-Za-z0-9][A-Za-z0-9._:-]{0,199}\/(?:main|start|peak)\.webp$/;
const SAFE_IBERFIT_VIDEO_PATH=/^\/public\/iberfit\/exercises\/video\/[A-Za-z0-9][A-Za-z0-9._:-]{0,199}\/[A-Za-z0-9][A-Za-z0-9._-]{0,159}\.(?:mp4|webm)$/;
const SAFE_IBERFIT_CAPTION_PATH=/^\/public\/iberfit\/exercises\/captions\/[A-Za-z0-9][A-Za-z0-9._:-]{0,199}\/[a-z]{2}(?:-[A-Z]{2})?\.vtt$/;
const ALLOWED_ASSET_RIGHTS_BASIS=new Set(['iberfit_owned','commissioned','licensed','public_domain']);
const SAFE_ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
const MEDIA_FETCH_TIMEOUT_MS=3_000;
const DYNAMIC_MEDIA_RPC='iberfit_exercise_media_manifest_v1';
const TRUSTED_MEDIA_ORIGINS=new Set(['https://pjhmrhejsoofmouedavw.supabase.co','https://gjztkdwfmunnzhtvxrsu.supabase.co']);
const manifestIndexes=new WeakMap();
// This cache contains public, approved metadata only; never JWTs, clients or
// private Health/IRI responses. A new deployed version/endpoint/key invalidates
// the cache; an explicit publication refresh always revalidates.
const PUBLIC_MEDIA_MAP_TTL_MS=60_000;
let publicMediaMapCache=null;
let publicMediaMapInFlight=null;
// Public, version-scoped exercise metadata only. The 60s window is identical
// to the existing memory TTL; a page reload must not repeat the same public
// Supabase RPC and three static requests when their manifest is still fresh.
// Never put an auth token, Client/Coach data or the publishable key into storage.
const PUBLIC_MEDIA_SESSION_SCHEMA='iberfit.public-media-session.v1';
const PUBLIC_MEDIA_SESSION_MAX_CHARS=2_000_000;
const PUBLIC_MEDIA_SESSION_PREFIX='iberfit-public-media-session-v1:';
function publicMediaSessionKey(raw,urls){
  const runtime=dynamicRuntime(raw);
  return runtime?PUBLIC_MEDIA_SESSION_PREFIX+runtime.origin+':'+runtime.version+':'+JSON.stringify(urls):null;
}
function mediaSessionStorage(){
  try{return globalThis.sessionStorage||null;}catch{return null;}
}
function clearPublicMediaSession(raw,urls){
  const key=publicMediaSessionKey(raw,urls);
  if(!key)return;
  try{mediaSessionStorage()?.removeItem(key);}catch{}
}
function readPublicMediaSession(raw,urls){
  const key=publicMediaSessionKey(raw,urls);
  if(!key)return null;
  try{
    const rawValue=mediaSessionStorage()?.getItem(key);
    if(!rawValue||rawValue.length>PUBLIC_MEDIA_SESSION_MAX_CHARS)return null;
    const entry=JSON.parse(rawValue),age=Date.now()-entry?.createdAt;
    if(entry?.schema!==PUBLIC_MEDIA_SESSION_SCHEMA||entry?.scope!==key
      ||!Number.isSafeInteger(entry?.createdAt)
      ||age<0||age>=PUBLIC_MEDIA_MAP_TTL_MS
      ||!entry?.bundle||entry.bundle.kind!==EXERCISE_MEDIA_BUNDLE_KIND)return null;
    // Validate the public manifest afresh after deserializing untrusted
    // sessionStorage. A malformed/partial cache falls back to network.
    return createExerciseMediaBundle({
      iberfit:entry.bundle.iberfit,
      iberfitRich:entry.bundle.iberfitRich,
      repdb:entry.bundle.repdb,
    });
  }catch{return null;}
}
function writePublicMediaSession(raw,urls,bundle,createdAt){
  const key=publicMediaSessionKey(raw,urls);
  if(!key)return;
  try{
    const serialized=JSON.stringify({
      schema:PUBLIC_MEDIA_SESSION_SCHEMA,scope:key,createdAt,bundle,
    });
    if(serialized.length<=PUBLIC_MEDIA_SESSION_MAX_CHARS)
      mediaSessionStorage()?.setItem(key,serialized);
  }catch{} // Storage quota/private mode must never block exercise media.
}


function publicMediaMapKey(runtimeConfig,urls){
  const runtime=dynamicRuntime(runtimeConfig)||{origin:'static-only',version:String(runtimeConfig?.version||''),key:''};
  return JSON.stringify([runtime.origin,runtime.version,runtime.key,...urls]);
}


function normalizedRole(value){
  const role=String(value||'').trim().toLowerCase();
  if(['coach','entrenador','admin','administrador'].includes(role))return 'coach';
  if(['client','cliente'].includes(role))return 'client';
  return null;
}

function publicRepdbPath(path){
  return path.startsWith('/public/')?path:`/public${path}`;
}

function safeRepdbPaths(value){
  if(!Array.isArray(value))return [];
  return value
    .filter((path)=>typeof path==='string'&&SAFE_REPDB_MEDIA_PATH.test(path))
    .map(publicRepdbPath)
    .slice(0,2);
}

function safeRemoteIberfitPath(path,exerciseId){
  if(typeof path!=='string'||!path)return null;
  let url;
  try{url=new URL(path);}catch{return null;}
  if(!TRUSTED_MEDIA_ORIGINS.has(url.origin)||url.username||url.password||url.search||url.hash)return null;
  const prefix=`/storage/v1/object/public/iberfit-exercise-media/${encodeURIComponent(exerciseId)}/`;
  if(!url.pathname.startsWith(prefix))return null;
  const suffix=url.pathname.slice(prefix.length);
  if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,159}\.(?:webp|png|jpe?g)$/iu.test(suffix)||suffix.includes('..'))return null;
  return url.href;
}

function safeIberfitPaths(value,exerciseId){
  if(!Array.isArray(value))return [];
  const prefix=`/public/iberfit/exercises/images/${exerciseId}/`;
  return value
    .map((path)=>{
      if(typeof path!=='string')return null;
      if(SAFE_IBERFIT_MEDIA_PATH.test(path)&&path.startsWith(prefix))return path;
      return safeRemoteIberfitPath(path,exerciseId);
    })
    .filter(Boolean)
    .slice(0,2);
}

function itemId(item,provider){
  const value=provider==='IBERFIT'
    ?item?.exercise_id??item?.exerciseId??item?.iberfit_id
    :item?.iberfit_id;
  return String(value||'').trim();
}

function indexFor(manifest,provider){
  let providerIndexes=manifestIndexes.get(manifest);
  if(!providerIndexes){
    providerIndexes=new Map();
    manifestIndexes.set(manifest,providerIndexes);
  }
  if(providerIndexes.has(provider))return providerIndexes.get(provider);
  const index=new Map(),ambiguous=new Set();
  for(const item of manifest.items){
    const id=itemId(item,provider);
    if(!SAFE_ID.test(id)||ambiguous.has(id))continue;
    // A duplicate mapping is ambiguous, never a first-row-wins decision.
    if(index.has(id)){index.delete(id);ambiguous.add(id);continue;}
    index.set(id,item);
  }
  providerIndexes.set(provider,index);
  return index;
}

export function validateExerciseMediaMap(manifest){
  if(!manifest||typeof manifest!=='object'||Array.isArray(manifest))throw new Error('M26_MEDIA_MAP_REQUIRED');
  if(![2,3].includes(manifest.schemaVersion))throw new Error('M26_MEDIA_MAP_VERSION_UNSUPPORTED');
  if(!Array.isArray(manifest.items))throw new Error('M26_MEDIA_MAP_ITEMS_REQUIRED');
  if(manifest?.source?.provider!=='RepDB')throw new Error('M26_MEDIA_SOURCE_INVALID');
  if(manifest?.source?.attributionText!==REPDB_MEDIA_ATTRIBUTION.text)throw new Error('M26_MEDIA_ATTRIBUTION_INVALID');
  if(manifest?.source?.attributionUrl!==REPDB_MEDIA_ATTRIBUTION.url)throw new Error('M26_MEDIA_ATTRIBUTION_URL_INVALID');
  return manifest;
}

export function validateIberfitExerciseMediaMap(manifest){
  if(!manifest||typeof manifest!=='object'||Array.isArray(manifest))throw new Error('M26_IBERFIT_MEDIA_MAP_REQUIRED');
  if(manifest.schemaVersion!==1)throw new Error('M26_IBERFIT_MEDIA_MAP_VERSION_UNSUPPORTED');
  if(!Array.isArray(manifest.items))throw new Error('M26_IBERFIT_MEDIA_MAP_ITEMS_REQUIRED');
  if(manifest?.source?.provider!=='IBERFIT')throw new Error('M26_IBERFIT_MEDIA_SOURCE_INVALID');
  const ids=new Set();
  for(const item of manifest.items){
    const id=itemId(item,'IBERFIT');
    if(!SAFE_ID.test(id))throw new Error('M26_IBERFIT_MEDIA_ID_INVALID');
    if(ids.has(id))throw new Error(`M26_IBERFIT_MEDIA_ID_DUPLICATE:${id}`);
    ids.add(id);
  }
  return manifest;
}

export function validateExerciseAssetProvenance(value){
  if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('M26_IBERFIT_ASSET_PROVENANCE_INVALID');
  const rightsBasis=String(value.rights_basis??value.rightsBasis??'').trim().toLowerCase();
  const sourceRef=String(value.source_ref??value.sourceRef??'').replace(/\s+/gu,' ').trim().slice(0,240);
  const licenseLabel=String(value.license_label??value.licenseLabel??'').replace(/\s+/gu,' ').trim().slice(0,160);
  const reviewedAtRaw=String(value.reviewed_at??value.reviewedAt??'').trim();
  const reviewedAtDate=reviewedAtRaw?new Date(reviewedAtRaw):null;
  const reviewedAt=reviewedAtDate&&!Number.isNaN(reviewedAtDate.getTime())?reviewedAtDate.toISOString():null;
  if(!ALLOWED_ASSET_RIGHTS_BASIS.has(rightsBasis)||!sourceRef||!licenseLabel||!reviewedAt){
    throw new Error('M26_IBERFIT_ASSET_PROVENANCE_INVALID');
  }
  return Object.freeze({rightsBasis,sourceRef,licenseLabel,reviewedAt});
}
export function validateIberfitExerciseRichMediaMap(manifest){
  if(!manifest||typeof manifest!=='object'||Array.isArray(manifest))throw new Error('M26_IBERFIT_RICH_MEDIA_MAP_REQUIRED');
  if(manifest.schemaVersion!==2)throw new Error('M26_IBERFIT_RICH_MEDIA_MAP_VERSION_UNSUPPORTED');
  if(!Array.isArray(manifest.items))throw new Error('M26_IBERFIT_RICH_MEDIA_MAP_ITEMS_REQUIRED');
  if(manifest?.source?.provider!=='IBERFIT')throw new Error('M26_IBERFIT_RICH_MEDIA_SOURCE_INVALID');
  const ids=new Set();
  for(const item of manifest.items){
    const id=itemId(item,'IBERFIT');
    if(!SAFE_ID.test(id))throw new Error('M26_IBERFIT_RICH_MEDIA_ID_INVALID');
    if(ids.has(id))throw new Error(`M26_IBERFIT_RICH_MEDIA_ID_DUPLICATE:${id}`);
    validateExerciseAssetProvenance(item.asset_provenance??item.assetProvenance);
    ids.add(id);
  }
  return manifest;
}

export function createExerciseMediaBundle({iberfit=null,iberfitRich=null,repdb=null}={}){
  const owned=iberfit?validateIberfitExerciseMediaMap(iberfit):null;
  const rich=iberfitRich?validateIberfitExerciseRichMediaMap(iberfitRich):null;
  const fallback=repdb?validateExerciseMediaMap(repdb):null;
  if(!owned&&!rich&&!fallback)throw new Error('M26_MEDIA_BUNDLE_EMPTY');
  return Object.freeze({
    schemaVersion:2,
    kind:EXERCISE_MEDIA_BUNDLE_KIND,
    iberfit:owned,
    iberfitRich:rich,
    repdb:fallback,
  });
}

function mapsFor(value){
  if(!value)return {iberfit:null,iberfitRich:null,repdb:null};
  if(value.kind===EXERCISE_MEDIA_BUNDLE_KIND){
    return {
      iberfit:value.iberfit?validateIberfitExerciseMediaMap(value.iberfit):null,
      iberfitRich:value.iberfitRich?validateIberfitExerciseRichMediaMap(value.iberfitRich):null,
      repdb:value.repdb?validateExerciseMediaMap(value.repdb):null,
    };
  }
  if(value?.source?.provider==='IBERFIT'){
    return value.schemaVersion===2
      ?{iberfit:null,iberfitRich:validateIberfitExerciseRichMediaMap(value),repdb:null}
      :{iberfit:validateIberfitExerciseMediaMap(value),iberfitRich:null,repdb:null};
  }
  return {iberfit:null,iberfitRich:null,repdb:validateExerciseMediaMap(value)};
}

function resolveIberfitMedia(manifest,exerciseId,role){
  if(!manifest)return null;
  const source=indexFor(manifest,'IBERFIT').get(exerciseId);
  if(!source)return null;
  if(String(source.review_status||source.reviewStatus||'').trim().toLowerCase()!=='approved')return null;
  if(source.published!==true)return null;
  const visible=role==='coach'?source.coach_visible===true:source.client_visible===true;
  if(!visible)return null;
  const images=safeIberfitPaths(source.image_paths??source.imagePaths,exerciseId);
  if(!images.length)return null;
  const mode=(source.image_mode??source.imageMode)==='start_peak'&&images.length>1?'start_peak':'main';
  return Object.freeze({
    exerciseId,
    provider:'IBERFIT',
    owned:true,
    sourceId:exerciseId,
    sourceName:String(source.name_es||source.name||''),
    quality:'IBERFIT · Aprobada',
    mode,
    images:Object.freeze(images),
    attribution:null,
    brandOverlay:Object.freeze({
      asset:'/public/isotipo-iberfit.png',
      position:'bottom-right',
      destructive:false,
    }),
  });
}

function resolveRepdbMedia(manifest,exerciseId,role){
  if(!manifest)return null;
  const source=indexFor(manifest,'RepDB').get(exerciseId);
  if(!source)return null;
  const visible=role==='coach'?source.coach_visible===true:source.client_visible===true;
  if(!visible)return null;
  const sourceId=String(source.repdb_id||'').trim();
  if(!/^[a-z0-9-]+$/u.test(sourceId))return null;
  const images=safeRepdbPaths(source.image_paths);
  // The approved mapping must reference the same RepDB asset identity.
  // Never substitute a near match or partially display a conflicting pair.
  const names=new Set(['main','start','peak'].map(kind=>sourceId+'-'+kind+'.webp'));
  if(!images.length||images.some(path=>!names.has(path.split('/').at(-1))))return null;
  return Object.freeze({
    exerciseId,
    provider:'RepDB',
    owned:false,
    sourceId:String(source.repdb_id||''),
    sourceName:String(source.repdb_name_es||''),
    quality:String(source.quality||''),
    mode:source.image_mode==='start_peak'?'start_peak':'main',
    images:Object.freeze(images),
    attribution:REPDB_MEDIA_ATTRIBUTION,
    brandOverlay:Object.freeze({
      asset:'/public/isotipo-iberfit.png',
      position:'bottom-right',
      destructive:false,
    }),
  });
}

function safeText(value,max=280){
  return String(value??'').replace(/\s+/gu,' ').trim().slice(0,max);
}

function safeTextList(value,maxItems=6){
  return Object.freeze(
    (Array.isArray(value)?value:[])
      .map((item)=>safeText(item,280))
      .filter(Boolean)
      .slice(0,maxItems)
  );
}

function safeTechnicalVideo(value,exerciseId){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const src=String(value.src||'').trim();
  const expectedPrefix=`/public/iberfit/exercises/video/${exerciseId}/`;
  if(!SAFE_IBERFIT_VIDEO_PATH.test(src)||!src.startsWith(expectedPrefix))return null;
  const type=src.endsWith('.webm')?'video/webm':'video/mp4';

  const poster=String(value.poster||'').trim();
  const safePoster=poster&&SAFE_IBERFIT_MEDIA_PATH.test(poster)&&poster.startsWith(`/public/iberfit/exercises/images/${exerciseId}/`)
    ?poster
    :'';

  const captions=Object.freeze(
    (Array.isArray(value.captions)?value.captions:[])
      .map((track)=>{
        const trackSrc=String(track?.src||'').trim();
        if(!SAFE_IBERFIT_CAPTION_PATH.test(trackSrc)||!trackSrc.startsWith(`/public/iberfit/exercises/captions/${exerciseId}/`))return null;
        const srclang=safeText(track?.srclang,12);
        const label=safeText(track?.label,80);
        if(!/^[a-z]{2}(?:-[A-Z]{2})?$/.test(srclang)||!label)return null;
        return Object.freeze({src:trackSrc,srclang,label,default:track?.default===true});
      })
      .filter(Boolean)
      .slice(0,4)
  );

  return Object.freeze({src,type,poster:safePoster,captions});
}

export function resolveExerciseMediaExperience(manifest,exerciseId,{role='client'}={}){
  const id=String(exerciseId||'').trim();
  if(!SAFE_ID.test(id))return null;
  const normalized=normalizedRole(role);
  if(!normalized)return null;
  const maps=mapsFor(manifest);
  if(!maps.iberfitRich)return null;
  const source=indexFor(maps.iberfitRich,'IBERFIT').get(id);
  if(!source)return null;
  if(String(source.review_status||source.reviewStatus||'').trim().toLowerCase()!=='approved')return null;
  if(source.published!==true)return null;
  const visible=normalized==='coach'?source.coach_visible===true:source.client_visible===true;
  if(!visible)return null;
  const assetProvenance=validateExerciseAssetProvenance(source.asset_provenance??source.assetProvenance);
  const video=safeTechnicalVideo(source.technical_video??source.technicalVideo,id);
  if((source.technical_video??source.technicalVideo)&&!video)return null;
  const cues=safeTextList(source.cues,8);
  const commonErrors=safeTextList(source.common_errors??source.commonErrors,8);
  const regressions=safeTextList(source.regressions,8);
  if(!video&&!cues.length&&!commonErrors.length&&!regressions.length)return null;
  return Object.freeze({
    exerciseId:id,
    provider:'IBERFIT',
    owned:true,
    title:safeText(source.title||source.name_es||source.name||'Video técnico',120),
    alt:safeText(source.alt||`Demostración técnica de ${source.name_es||source.name||'ejercicio'}`,180),
    video,
    cues,
    commonErrors,
    regressions,
    provenance:Object.freeze({
      provider:'IBERFIT',
      reviewStatus:'approved',
      published:true,
      rightsBasis:assetProvenance.rightsBasis,
      licenseLabel:assetProvenance.licenseLabel,
      sourceRef:assetProvenance.sourceRef,
      reviewedAt:assetProvenance.reviewedAt,
    }),
  });
}
export function resolveExerciseMediaMetadata(manifest,exerciseId){
  const id=String(exerciseId||'').trim();
  if(!SAFE_ID.test(id))return null;
  const maps=mapsFor(manifest);
  const fallback=maps.repdb?indexFor(maps.repdb,'RepDB').get(id)||null:null;
  const owned=maps.iberfit?indexFor(maps.iberfit,'IBERFIT').get(id)||null:null;
  if(!owned)return fallback;
  return Object.freeze({...fallback,...owned,provider:'IBERFIT'});
}

export function resolveExerciseMedia(manifest,exerciseId,{role='client'}={}){
  const id=String(exerciseId||'').trim();
  if(!SAFE_ID.test(id))return null;
  const normalized=normalizedRole(role);
  if(!normalized)return null;
  const maps=mapsFor(manifest);
  return resolveIberfitMedia(maps.iberfit,id,normalized)
    ||resolveRepdbMedia(maps.repdb,id,normalized)
    ||null;
}

async function fetchMap(fetchImpl,url,validator,timeoutMs){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
    const response=await fetchImpl(url,{
      credentials:'same-origin',
      cache:'no-store',
      redirect:'error',
      signal:controller.signal,
      headers:{accept:'application/json'},
    });
    if(!response?.ok)throw new Error(`M26_MEDIA_MAP_FETCH_FAILED:${response?.status||0}:${url}`);
    return validator(await response.json());
  }catch(error){
    if(error?.name==='AbortError')throw new Error(`M26_MEDIA_MAP_TIMEOUT:${url}`);
    throw error;
  }finally{
    clearTimeout(timer);
  }
}

function dynamicRuntime(raw={}){
  if(raw?.enabled!==true)return null;
  const origin=String(raw?.url||'').replace(/\/$/u,'');
  const key=String(raw?.publishableKey||raw?.anonKey||'');
  if(!TRUSTED_MEDIA_ORIGINS.has(origin)||key.length<2||key.length>16_384)return null;
  return {origin,key,version:String(raw?.version||'26.0.0').slice(0,80)};
}
function storagePublicUrl(origin,exerciseId,path){
  const value=String(path||'').trim();
  if(!value.startsWith(`${exerciseId}/`)||value.includes('..')||value.length>260)return null;
  const parts=value.split('/');
  if(parts.length!==2||parts.some((part)=>!part))return null;
  const suffix=parts[1];
  if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,159}\.(?:webp|png|jpe?g)$/iu.test(suffix))return null;
  return `${origin}/storage/v1/object/public/iberfit-exercise-media/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts[1])}`;
}
export function materializeDynamicIberfitMediaMap(manifest,runtimeConfig={}){
  const runtime=dynamicRuntime(runtimeConfig);if(!runtime)return null;
  const validated=validateIberfitExerciseMediaMap(manifest);
  const items=[];
  for(const item of validated.items){
    const id=itemId(item,'IBERFIT');const url=storagePublicUrl(runtime.origin,id,item.storage_path??item.storagePath);
    if(!url)continue;
    items.push(Object.freeze({...item,image_mode:'main',image_paths:Object.freeze([url])}));
  }
  return validateIberfitExerciseMediaMap({...validated,items:Object.freeze(items),source:Object.freeze({...validated.source,deliveryOrigin:runtime.origin})});
}
function mergeIberfitMediaMaps(base,dynamic){
  if(!dynamic)return base;
  if(!base)return dynamic;
  const merged=new Map();for(const item of base.items)merged.set(itemId(item,'IBERFIT'),item);for(const item of dynamic.items)merged.set(itemId(item,'IBERFIT'),item);
  return validateIberfitExerciseMediaMap({...base,release:'IBERFIT_EXERCISE_MEDIA_RUNTIME_V1',generatedAt:new Date().toISOString(),source:{...base.source,dynamic:true,deliveryOrigin:dynamic.source?.deliveryOrigin||null},items:[...merged.values()]});
}
async function fetchDynamicIberfitMap(fetchImpl,runtimeConfig,timeoutMs){
  const runtime=dynamicRuntime(runtimeConfig);if(!runtime)return null;
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
    const response=await fetchImpl(`${runtime.origin}/rest/v1/rpc/${DYNAMIC_MEDIA_RPC}`,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal,headers:{accept:'application/json',apikey:runtime.key,authorization:`Bearer ${runtime.key}`,'content-type':'application/json','x-client-info':`iberfit-m26-web/${runtime.version}`},body:'{}'});
    if(response.status===404)return null;
    if(!response.ok)throw new Error(`M26_DYNAMIC_MEDIA_FETCH_FAILED:${response.status}`);
    return materializeDynamicIberfitMediaMap(await response.json(),runtimeConfig);
  }catch(error){if(error?.name==='AbortError')throw new Error('M26_DYNAMIC_MEDIA_TIMEOUT');throw error;}finally{clearTimeout(timer);}
}

export async function loadExerciseMediaMap({
  fetchImpl=globalThis.fetch,
  iberfitUrl=IBERFIT_MEDIA_MAP_URL,
  iberfitRichUrl=IBERFIT_RICH_MEDIA_MAP_URL,
  repdbUrl=REPDB_MEDIA_MAP_URL,
  runtimeConfig=globalThis.__IBERFIT_M26_RUNTIME__||{},
  timeoutMs=MEDIA_FETCH_TIMEOUT_MS,
  forceRefresh=false,
}={}){
  if(typeof fetchImpl!=='function')throw new Error('M26_MEDIA_FETCH_UNAVAILABLE');
  const boundedTimeout=Math.max(500,Math.min(Number(timeoutMs||MEDIA_FETCH_TIMEOUT_MS),10_000));
  // Do not cache injected/private custom transports. Only the canonical
  // public manifest URLs used by the real application are eligible.
  const allowed=fetchImpl===globalThis.fetch&&iberfitUrl===IBERFIT_MEDIA_MAP_URL
    &&iberfitRichUrl===IBERFIT_RICH_MEDIA_MAP_URL&&repdbUrl===REPDB_MEDIA_MAP_URL;
  const key=allowed?publicMediaMapKey(runtimeConfig,[iberfitUrl,iberfitRichUrl,repdbUrl]):null;
  const urls=[iberfitUrl,iberfitRichUrl,repdbUrl];
  if(allowed&&forceRefresh){
    if(publicMediaMapCache?.key===key)publicMediaMapCache=null;
    clearPublicMediaSession(runtimeConfig,urls);
  }
  if(allowed&&!forceRefresh&&publicMediaMapCache?.key===key
    &&publicMediaMapCache.fetchImpl===fetchImpl
    &&Date.now()-publicMediaMapCache.createdAt>=0
    &&Date.now()-publicMediaMapCache.createdAt<PUBLIC_MEDIA_MAP_TTL_MS)
    return publicMediaMapCache.bundle;
  if(allowed&&!forceRefresh){
    const sessionBundle=readPublicMediaSession(runtimeConfig,urls);
    if(sessionBundle){
      publicMediaMapCache={key,fetchImpl,bundle:sessionBundle,createdAt:Date.now()};
      return sessionBundle;
    }
  }
  if(allowed&&!forceRefresh&&publicMediaMapInFlight?.key===key
    &&publicMediaMapInFlight.fetchImpl===fetchImpl)
    return publicMediaMapInFlight.promise.then(({bundle})=>bundle);
  const pending=(async()=>{
    const settled=await Promise.allSettled([
      fetchMap(fetchImpl,iberfitUrl,validateIberfitExerciseMediaMap,boundedTimeout),
      fetchMap(fetchImpl,iberfitRichUrl,validateIberfitExerciseRichMediaMap,boundedTimeout),
      fetchMap(fetchImpl,repdbUrl,validateExerciseMediaMap,boundedTimeout),
      fetchDynamicIberfitMap(fetchImpl,runtimeConfig,boundedTimeout),
    ]);
    const [iberfitResult,iberfitRichResult,repdbResult,dynamicResult]=settled;
    const staticIberfit=iberfitResult.status==='fulfilled'?iberfitResult.value:null;
    const dynamicIberfit=dynamicResult.status==='fulfilled'?dynamicResult.value:null;
    const iberfit=mergeIberfitMediaMaps(staticIberfit,dynamicIberfit);
    const iberfitRich=iberfitRichResult.status==='fulfilled'?iberfitRichResult.value:null;
    const repdb=repdbResult.status==='fulfilled'?repdbResult.value:null;
    return {bundle:createExerciseMediaBundle({iberfit,iberfitRich,repdb}),
      complete:settled.every(result=>result.status==='fulfilled')};
  })();
  if(allowed)publicMediaMapInFlight={key,fetchImpl,promise:pending};
  try{
    const {bundle,complete}=await pending;
    if(allowed&&complete&&publicMediaMapInFlight?.promise===pending){
      const createdAt=Date.now();
      publicMediaMapCache={key,fetchImpl,bundle,createdAt};
      writePublicMediaSession(runtimeConfig,urls,bundle,createdAt);
    }
    // A partial fallback remains available but never masks new media for 60s.
    return bundle;
  }finally{
    if(publicMediaMapInFlight?.promise===pending)publicMediaMapInFlight=null;
  }
}
