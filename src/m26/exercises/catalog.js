import {localiseExerciseForDisplay} from './castellano.js';
import {exerciseSearchNames} from './names.js';
import {publicResourceCacheStores} from '../app/public-resource-cache-storage.js';
const CATALOG_FETCH_TIMEOUT_MS=5_000;
const TRUSTED_EXERCISE_MEDIA_ORIGINS=new Set(['https://pjhmrhejsoofmouedavw.supabase.co','https://gjztkdwfmunnzhtvxrsu.supabase.co']);
const DYNAMIC_PUBLIC_CATALOG_RPC='iberfit_exercise_catalog_public_v1';
const MEASUREMENT_PROFILE_RPC='iberfit_exercise_measurement_profiles_public_v1';
const VALID_EXERCISE_PROFILES=new Set(['strength','isometric','endurance','intervals','carry','mobility','power']);
const DYNAMIC_PAGE_SIZE=200;
const DYNAMIC_MAX_ROWS=5_000;
const PUBLIC_CATALOG_CACHE_SCHEMA='iberfit.public-catalog.v1';
const PUBLIC_CATALOG_CACHE_TTL_MS=120_000;
const PUBLIC_CATALOG_CACHE_MAX_CHARS=1_800_000;
// Only anonymous/public catalog responses are in flight. Never store auth tokens.
const publicCatalogInFlight=new Map();
// Public RPC responses only: localStorage shares one 120-second copy between
// the user's tabs and browser restarts. Login, roles, JWTs, workouts and other
// private responses MUST NOT use this cache. Storage can be denied or full.
function catalogCacheKey(runtime){
  // One bounded slot per public Supabase origin. Runtime version is checked
  // inside the payload, so new releases replace old bytes instead of filling
  // persistent localStorage with an unbounded key per SHA.
  return 'iberfit-public-catalog-v1:'+runtime.origin;
}
function getCachedPublicCatalog(runtime){
  const key=catalogCacheKey(runtime);
  for(const store of publicResourceCacheStores()){
    try{
      const raw=store.getItem(key);
      if(!raw||raw.length>PUBLIC_CATALOG_CACHE_MAX_CHARS)continue;
      const v=JSON.parse(raw),age=Date.now()-v?.createdAt;
      if(v?.schema!==PUBLIC_CATALOG_CACHE_SCHEMA||v?.origin!==runtime.origin
        ||v?.version!==runtime.version||!Number.isSafeInteger(v?.createdAt)
        ||age<0||age>PUBLIC_CATALOG_CACHE_TTL_MS
        ||!Array.isArray(v?.remoteRows)||v.remoteRows.length>DYNAMIC_MAX_ROWS
        ||!Array.isArray(v?.measurementProfiles)||v.measurementProfiles.length>DYNAMIC_MAX_ROWS
        ||v.remoteRows.some(x=>!x||typeof x!=='object'||Array.isArray(x))
        ||v.measurementProfiles.some(x=>!x||typeof x!=='object'||Array.isArray(x)))continue;
      return {remoteRows:v.remoteRows,measurementProfiles:v.measurementProfiles};
    }catch{} // Corrupt/blocked storage must never prevent a live public read.
  }
  return null;
}
function cachePublicCatalog(runtime,{remoteRows,measurementProfiles}){
  try{
    const raw=JSON.stringify({schema:PUBLIC_CATALOG_CACHE_SCHEMA,
      origin:runtime.origin,version:runtime.version,createdAt:Date.now(),
      remoteRows,measurementProfiles});
    if(raw.length>PUBLIC_CATALOG_CACHE_MAX_CHARS)return;
    // Persist once where possible; fall back to tab-only storage if the
    // browser denies cross-tab storage. No duplicated private data or RPC.
    for(const store of publicResourceCacheStores()){
      try{store.setItem(catalogCacheKey(runtime),raw);return;}
      catch{} // Quota/private mode: continue to next store or live fetch.
    }
  }catch{} // No cache write may block the application.
}
function clearCachedPublicCatalog(runtime){
  for(const store of publicResourceCacheStores()){
    try{store.removeItem(catalogCacheKey(runtime));}catch{}
  }
}
// Coalesce identical public RPC reads before sessionStorage is populated.
// Explicit editor refresh supersedes the old flight: an older response must
// not overwrite the newly revalidated catalog.
async function loadPublicCatalogRemote(runtime,{forceRemoteRefresh=false}={}){
  const key=catalogCacheKey(runtime);
  const existing=forceRemoteRefresh?null:publicCatalogInFlight.get(key);
  if(existing)return existing;
  const pending=Promise.all([
    fetchDynamicCatalogRows(globalThis.fetch,globalThis.__IBERFIT_M26_RUNTIME__||{}),
    fetchDynamicMeasurementProfiles(globalThis.fetch,globalThis.__IBERFIT_M26_RUNTIME__||{}),
  ]).then(([remoteRows,measurementProfiles])=>({remoteRows,measurementProfiles}));
  publicCatalogInFlight.set(key,pending);
  try{
    const value=await pending;
    if(publicCatalogInFlight.get(key)===pending)cachePublicCatalog(runtime,value);
    return value;
  }finally{
    if(publicCatalogInFlight.get(key)===pending)publicCatalogInFlight.delete(key);
  }
}

function norm(value=''){return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/gu,' ' ).trim();}
function stringList(value){return Object.freeze((Array.isArray(value)?value:[]).map((item)=>String(item||'').trim()).filter(Boolean));}
function mergeAliasLists(baseAliases=[],remoteAliases=[]){
 const aliases=[],seen=new Set();
 for(const raw of [...(Array.isArray(baseAliases)?baseAliases:[]),...(Array.isArray(remoteAliases)?remoteAliases:[])]){
  const value=String(raw||'').trim(),key=norm(value);if(!value||!key||seen.has(key))continue;seen.add(key);aliases.push(value);
 }
 return aliases;
}
function nameTranslations(value){
  const source=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
  const output={};
  for(const language of ['en','fr','pt']){
    const name=String(source?.[language]||'')
      .replace(/[\u0000-\u001f\u007f]/gu,' ')
      .replace(/\s+/gu,' ')
      .trim()
      .slice(0,160);
    if(name)output[language]=name;
  }
  return Object.freeze(output);
}
function freezeExercise(raw){raw=localiseExerciseForDisplay(raw);const id=String(raw?.id||'').trim(),name=String(raw?.name_es||'').trim();if(!id||!name)return null;return Object.freeze({...raw,id,name_es:name,measurement_profile:VALID_EXERCISE_PROFILES.has(raw?.measurement_profile)?raw.measurement_profile:null,measurementProfileRevision:Number.isSafeInteger(Number(raw?.measurementProfileRevision))&&Number(raw.measurementProfileRevision)>=0?Number(raw.measurementProfileRevision):0,name_translations:nameTranslations(raw?.name_translations),pattern:String(raw.pattern||'').trim(),equipment:String(raw.equipment||'').trim(),difficulty:String(raw.difficulty||'').trim(),intent:String(raw.intent||'').trim(),primary_muscles:stringList(raw.primary_muscles),secondary_muscles:stringList(raw.secondary_muscles),cues:stringList(raw.cues),instructions_es:stringList(raw.instructions_es),precautions:stringList(raw.precautions),tags:stringList(raw.tags),aliases:stringList(raw.aliases)});}
export function createExerciseCatalog(records=[]){
 if(!Array.isArray(records))throw new Error('M26_EXERCISE_CATALOG_INVALID');const map=new Map();
 for(const raw of records){const ex=freezeExercise(raw);if(!ex)continue;if(map.has(ex.id))throw new Error(`M26_EXERCISE_DUPLICATE:${ex.id}`);map.set(ex.id,ex);}
 const list=Object.freeze([...map.values()]);
 const facets=Object.freeze({patterns:Object.freeze([...new Set(list.map(x=>x.pattern).filter(Boolean))].sort()),equipment:Object.freeze([...new Set(list.map(x=>x.equipment).filter(Boolean))].sort()),difficulty:Object.freeze([...new Set(list.map(x=>x.difficulty).filter(Boolean))].sort()),intent:Object.freeze([...new Set(list.map(x=>x.intent).filter(Boolean))].sort())});
 // The catalog is immutable. Compute normalized public search text only once
 // per record, on first nonempty search, not during login or empty browsing.
 const searchCache=new WeakMap();
 function searchParts(ex){
  let parts=searchCache.get(ex);
  if(parts)return parts;
  const names=exerciseSearchNames(ex);
  parts={names:names.map(norm),hay:norm([...names,ex.pattern,ex.intent,ex.equipment,ex.difficulty,...ex.primary_muscles,...ex.secondary_muscles,...ex.tags,...ex.aliases].join(' '))};
  searchCache.set(ex,parts);return parts;
 }
 function search(query='',filters={},options={}){
  const q=norm(query);
  const tokens=q.split(/\s+/u).filter(Boolean);
  const active=Object.entries(filters||{}).filter(([,value])=>value!=null&&value!==''&&!(Array.isArray(value)&&!value.length))
   .map(([key,value])=>[key,(Array.isArray(value)?value:[value]).filter(v=>v!=null).map(norm).filter(Boolean)])
   .filter(([,values])=>values.length);
  if(!q&&!active.length)return [...list];
  const prioritize=q&&options?.prioritizeNames===true;
  const exact=[],prefix=[],phrase=[],other=[];
  for(const ex of list){
   if(active.some(([key,expected])=>{
    const actual=norm(Array.isArray(ex[key])?ex[key].join(' '):ex[key]);
    return !expected.some(value=>actual.includes(value));
   }))continue;
   const parts=q?searchParts(ex):null;
   if(q&&!tokens.every(token=>parts.hay.includes(token)))continue;
   if(prioritize&&parts.names.includes(q))exact.push(ex);
   else if(prioritize&&parts.names.some(name=>name.startsWith(q)))prefix.push(ex);
   else if(prioritize&&parts.hay.includes(q))phrase.push(ex);
   else other.push(ex);
  }
  return exact.concat(prefix,phrase,other);
 }
 return Object.freeze({count:list.length,list:()=>list,get:id=>map.get(String(id))||null,has:id=>map.has(String(id)),search,facets});
}
export function mergeExerciseCatalogRecords(baseCatalog,remoteRows=[],{mediaOrigin='',measurementProfiles=[]}={}){
 const base=Array.isArray(baseCatalog)?baseCatalog:typeof baseCatalog?.list==='function'?baseCatalog.list():[];
 if(!Array.isArray(remoteRows))throw new Error('M26_EXERCISE_REMOTE_CATALOG_INVALID');
 if(!Array.isArray(measurementProfiles)||measurementProfiles.length>5000)throw new Error('M26_EXERCISE_PROFILES_INVALID');
 const origin=String(mediaOrigin||'').replace(/\/$/u,'');
 if(origin&&!TRUSTED_EXERCISE_MEDIA_ORIGINS.has(origin))throw new Error('M26_EXERCISE_MEDIA_ORIGIN_INVALID');
 const merged=new Map();
 for(const item of base){const id=String(item?.id||'').trim();if(id)merged.set(id,item);}
 for(const item of remoteRows){
  const id=String(item?.id||'').trim();if(!id)continue;
  const previous=merged.get(id);
  const aliases=mergeAliasLists(previous?.aliases,item?.aliases);
  const media=item?.media&&typeof item.media==='object'&&!Array.isArray(item.media)
    ?Object.freeze({...item.media,...(origin?{deliveryOrigin:origin}:{})})
    :{};
  merged.set(id,{...item,aliases,media});
 }
 for(const row of measurementProfiles){
  const id=String(row?.exercise_id||'').trim(),previous=merged.get(id);
  if(!previous)continue;
  const profile=row?.profile;
  const rev=Number(row?.revision);
  if((profile!==null&&!VALID_EXERCISE_PROFILES.has(profile))||!Number.isSafeInteger(rev)||rev<1)continue;
  merged.set(id,{...previous,measurement_profile:profile,measurementProfileRevision:rev});
 }
 return createExerciseCatalog([...merged.values()]);
}
export function resolveBrowserCatalogUrl(source,locationLike=globalThis.location){
 const fallback='http://localhost/';let base=fallback;
 try{const candidate=new URL(String(locationLike?.href||fallback));if(candidate.protocol==='http:'||candidate.protocol==='https:')base=candidate.href;}catch{}
 const resolved=new URL(String(source||''),base);if(resolved.protocol!=='http:'&&resolved.protocol!=='https:')throw new Error('M26_EXERCISE_CATALOG_URL_INVALID');
 let expectedOrigin=new URL(base).origin;const locationOrigin=String(locationLike?.origin||'').trim();if(locationOrigin&&locationOrigin!=='null'){try{const parsedOrigin=new URL(locationOrigin);if(parsedOrigin.protocol==='http:'||parsedOrigin.protocol==='https:')expectedOrigin=parsedOrigin.origin;}catch{}}
 if(resolved.origin!==expectedOrigin)throw new Error('M26_EXERCISE_CATALOG_CROSS_ORIGIN_FORBIDDEN');return resolved.href;
}
async function fetchCatalogJson(target){
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),CATALOG_FETCH_TIMEOUT_MS);
 try{
  const response=await fetch(target,{credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal});
  if(!response.ok)throw new Error('M26_EXERCISE_CATALOG_FETCH_FAILED');
  return await response.json();
 }catch(error){
  if(error?.name==='AbortError')throw new Error('M26_EXERCISE_CATALOG_TIMEOUT');
  throw error;
 }finally{clearTimeout(timer);}
}
function dynamicCatalogRuntime(raw=globalThis.__IBERFIT_M26_RUNTIME__||{}){
 if(raw?.enabled!==true)return null;const origin=String(raw?.url||'').replace(/\/$/u,'');const key=String(raw?.publishableKey||raw?.anonKey||'');
 if(!TRUSTED_EXERCISE_MEDIA_ORIGINS.has(origin)||key.length<2||key.length>16_384)return null;
 return {origin,key,version:String(raw?.version||'26.0.0').slice(0,80),timeoutMs:Math.max(1_000,Math.min(Number(raw?.timeoutMs||CATALOG_FETCH_TIMEOUT_MS),15_000))};
}
async function fetchDynamicCatalogRows(fetchImpl=globalThis.fetch,runtimeConfig=globalThis.__IBERFIT_M26_RUNTIME__||{}){
 const runtime=dynamicCatalogRuntime(runtimeConfig);if(!runtime||typeof fetchImpl!=='function')return [];
 const rows=[];
 for(let offset=0;offset<DYNAMIC_MAX_ROWS;offset+=DYNAMIC_PAGE_SIZE){
  const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),runtime.timeoutMs);
  try{
   const response=await fetchImpl(`${runtime.origin}/rest/v1/rpc/${DYNAMIC_PUBLIC_CATALOG_RPC}`,{method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal,headers:{apikey:runtime.key,authorization:`Bearer ${runtime.key}`,'content-type':'application/json','x-client-info':`iberfit-m26-web/${runtime.version}`},body:JSON.stringify({p_limit:DYNAMIC_PAGE_SIZE,p_offset:offset})});
   if(response.status===404)return [];
   if(!response.ok)throw new Error(`M26_EXERCISE_DYNAMIC_HTTP_${response.status}`);
   const page=await response.json();if(!Array.isArray(page)||page.length>DYNAMIC_PAGE_SIZE)throw new Error('M26_EXERCISE_DYNAMIC_RESPONSE_INVALID');
   rows.push(...page);if(page.length<DYNAMIC_PAGE_SIZE)break;const total=Number(page[0]?.total_count);if(Number.isFinite(total)&&rows.length>=total)break;
  }catch(error){if(error?.name==='AbortError')throw new Error('M26_EXERCISE_DYNAMIC_TIMEOUT');throw error;}finally{clearTimeout(timer);}
 }
 return rows;
}
async function fetchDynamicMeasurementProfiles(fetchImpl=globalThis.fetch,runtimeConfig=globalThis.__IBERFIT_M26_RUNTIME__||{}){
 const runtime=dynamicCatalogRuntime(runtimeConfig);
 if(!runtime||typeof fetchImpl!=='function')return [];
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),runtime.timeoutMs);
 try{
  const response=await fetchImpl(runtime.origin+'/rest/v1/rpc/'+MEASUREMENT_PROFILE_RPC,{
   method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
   signal:controller.signal,headers:{apikey:runtime.key,authorization:'Bearer '+runtime.key,'content-type':'application/json'},
   body:'{}',
  });
  // Old deployments may lack this additive RPC. Missing metadata must never block login.
  if(!response.ok)return [];
  const rows=await response.json();
  if(!Array.isArray(rows)||rows.length>5000)return [];
  return rows;
 }catch{return [];}finally{clearTimeout(timer);}
}
export async function loadExerciseCatalog(source,{forceRemoteRefresh=false}={}){
 let records;const browser=typeof window!=='undefined'&&typeof fetch==='function';
 if(Array.isArray(source))records=source;
 else if(source instanceof URL&&source.protocol==='file:'){
  const {readFile}=await import('node:fs/promises');records=JSON.parse(await readFile(source,'utf8'));
 }else if(source instanceof URL||typeof source==='string'){
  let target=source instanceof URL?source.href:source;const remote=/^https?:\/\//i.test(target);
  if(browser||remote){if(browser)target=resolveBrowserCatalogUrl(target,globalThis.location);records=await fetchCatalogJson(target);}
  else{const {readFile}=await import('node:fs/promises');records=JSON.parse(await readFile(target,'utf8'));}
 }else throw new Error('M26_EXERCISE_CATALOG_SOURCE_REQUIRED');
 const catalog=createExerciseCatalog(records);if(catalog.count<367)throw new Error(`M26_EXERCISE_CATALOG_INCOMPLETE:${catalog.count}`);
 if(!browser)return catalog;
 try{
  const runtime=dynamicCatalogRuntime();if(!runtime)return catalog;if(forceRemoteRefresh)clearCachedPublicCatalog(runtime);
  let cached=forceRemoteRefresh?null:getCachedPublicCatalog(runtime);
  if(!cached){
    cached=await loadPublicCatalogRemote(runtime,{forceRemoteRefresh});
  }
  const {remoteRows,measurementProfiles}=cached;if(!remoteRows.length&&!measurementProfiles.length)return catalog;
  const merged=mergeExerciseCatalogRecords(catalog,remoteRows,{mediaOrigin:runtime.origin,measurementProfiles});return merged.count>=catalog.count?merged:catalog;
 }catch{return catalog;}
}

const VISUAL_SCHEMA='iberfit.exercise.visual.v1';
const VISUAL_STYLE='iberfit-premium-movement-pair-v1';
const MEDIA_KINDS=new Set(['movement','thumbnail','start','end','demo']);
const SAFE_VISUAL_ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/u;
function visualText(value=''){return String(value??'').trim();}
function visualList(value){return Object.freeze([...new Set((Array.isArray(value)?value:[]).map(visualText).filter(Boolean))]);}
function positiveInt(value){const n=Number(value);return Number.isInteger(n)&&n>0?n:null;}
function ensureVisualExerciseId(exercise){const id=visualText(exercise?.id);if(!SAFE_VISUAL_ID.test(id))throw new Error('IBERFIT_EXERCISE_VISUAL_ID_INVALID');return id;}
function ensureVisualPath(id,path){const value=visualText(path);if(!value||value.startsWith('/')||value.includes('..')||!value.startsWith(`${id}/`))throw new Error('IBERFIT_EXERCISE_VISUAL_PATH_INVALID');return value;}
function visualAsset(id,kind,raw={}){
 if(!MEDIA_KINDS.has(kind))throw new Error('IBERFIT_EXERCISE_VISUAL_KIND_INVALID');
 const path=ensureVisualPath(id,raw.path);const mime=visualText(raw.mime||raw.mime_type||'image/webp');
 if(!['image/webp','image/png','image/jpeg','video/webm'].includes(mime))throw new Error('IBERFIT_EXERCISE_VISUAL_MIME_INVALID');
 return Object.freeze({kind,path,mime,width:positiveInt(raw.width),height:positiveInt(raw.height),sha256:visualText(raw.sha256)||null});
}
export function buildExerciseVisualBrief(exercise={}){
 const id=ensureVisualExerciseId(exercise);const name=visualText(exercise.name_es||exercise.name)||id;
 return Object.freeze({schema:VISUAL_SCHEMA,style:VISUAL_STYLE,exerciseId:id,exerciseName:name,
  composition:Object.freeze({type:'movement_pair',showStartAndEndTogether:true,labelsOnImage:false,titleOnImage:false,watermark:false,anatomicalInset:true,anatomicalInsetPlacement:'discreet_corner',background:'same_dark_premium_iberfit_gym',camera:'full_body_three_quarter_side_instructional'}),
  athlete:Object.freeze({identity:'approved_iberfit_male_v1',continuityRequired:true,outfit:'fitted_black_training_kit',branding:'one_small_real_iberfit_isotype_left_chest_only',noWordmark:true,noInventedLogos:true}),
  palette:Object.freeze({environment:['charcoal','black'],accent:['iberfit_gold','subtle_approved_green'],lighting:'cinematic_instructional'}),
  biomechanics:Object.freeze({pattern:visualText(exercise.pattern),equipment:visualText(exercise.equipment),instructions:visualList(exercise.instructions_es),cues:visualList(exercise.cues),strict:true}),
  muscles:Object.freeze({primary:visualList(exercise.primary_muscles),secondary:visualList(exercise.secondary_muscles),highlightPrimary:true,highlightSecondary:'subtle'}),
  negative:Object.freeze(['no text labels','no position initial/final captions','no duplicated logos','no invented brand marks','no cropped hands or feet','no impossible joints','no misleading equipment path'])});
}
export function buildExerciseMediaManifest(exercise={},assets={},options={}){
 const id=ensureVisualExerciseId(exercise);if(!assets?.movement)throw new Error('IBERFIT_EXERCISE_VISUAL_MOVEMENT_REQUIRED');
 const movement=visualAsset(id,'movement',assets.movement);const optional={};for(const kind of ['thumbnail','start','end','demo'])if(assets[kind])optional[kind]=visualAsset(id,kind,assets[kind]);
 return Object.freeze({schema:VISUAL_SCHEMA,style:VISUAL_STYLE,revision:positiveInt(options.revision)||1,bucket:visualText(options.bucket)||'iberfit-exercise-media',movement,...optional,muscles:Object.freeze({primary:visualList(exercise.primary_muscles),secondary:visualList(exercise.secondary_muscles)}),generatedAt:visualText(options.generatedAt)||new Date().toISOString(),published:options.published===true,clientVisible:options.clientVisible===true,coachVisible:options.coachVisible!==false,qa:Object.freeze({biomechanics:visualText(options.biomechanicsStatus)||'pending',visual:visualText(options.visualStatus)||'pending'}),provenance:Object.freeze({rightsBasis:visualText(options.rightsBasis)||'iberfit_owned',sourceRef:visualText(options.sourceRef)||'IBERFIT_GENERATED',licenseLabel:visualText(options.licenseLabel)||'IBERFIT owned visual'})});
}
export function validateExerciseMediaManifest(exercise={},manifest={}){
 const id=ensureVisualExerciseId(exercise);const errors=[];if(manifest?.schema!==VISUAL_SCHEMA)errors.push('schema');if(manifest?.style!==VISUAL_STYLE)errors.push('style');if(visualText(manifest?.bucket)!=='iberfit-exercise-media')errors.push('bucket');
 try{visualAsset(id,'movement',manifest?.movement||{});}catch{errors.push('movement');}
 for(const kind of ['thumbnail','start','end','demo'])if(manifest?.[kind]){try{visualAsset(id,kind,manifest[kind]);}catch{errors.push(kind);}}
 if(manifest?.qa?.biomechanics!=='approved')errors.push('qa.biomechanics');if(manifest?.qa?.visual!=='approved')errors.push('qa.visual');if(manifest?.published!==true)errors.push('published');if(manifest?.clientVisible!==true&&manifest?.coachVisible!==true)errors.push('visibility');return Object.freeze({ok:errors.length===0,errors:Object.freeze([...new Set(errors)])});
}
export const IBERFIT_EXERCISE_VISUAL=Object.freeze({schema:VISUAL_SCHEMA,style:VISUAL_STYLE,bucket:'iberfit-exercise-media'});
