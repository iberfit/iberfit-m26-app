import {createM26Id} from '../platform/id.js';
import {createSessionDraft,validateSessionDraft} from '../workflows/session-builder.js';
import {EXERCISE_METRIC_KEYS,exerciseMeasurementProfile} from '../exercises/measurement-profiles.js';
import {sessionDeliveryModality} from '../rc39/session-policy.js';

export const SESSION_TEMPLATE_SCHEMA_VERSION='iberfit.session-template.v1';
export const SESSION_TEMPLATE_MAX_ITEMS=20;
export const SESSION_TEMPLATE_MAX_VERSIONS=5;

const GROUP_TYPES=new Set(['biserie','triserie','circuito','amrap','tabata']);

function text(value,max=160){return String(value??'').trim().slice(0,max);}
function numeric(value){if(typeof value!=='number'&&typeof value!=='string')return null;if(typeof value==='string'&&!value.trim())return null;const n=Number(value);return Number.isFinite(n)?n:null;}
function positiveInt(value,fallback,{min=1,max=1000}={}){const n=numeric(value);return Number.isInteger(n)&&n>=min&&n<=max?n:fallback;}
function number(value,fallback,{min=0,max=10}={}){const n=numeric(value);return Number.isFinite(n)&&n>=min&&n<=max?n:fallback;}
function recordBody(record={}){return record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)?record.body:record;}
function normalizeName(value){return text(value,60).normalize('NFD').replace(/[\u0300-\u036f]/gu,'').toLowerCase().replace(/\s+/gu,' ');}

function safePrescription(input={},exercise={}){
  const profile=exerciseMeasurementProfile({...exercise,measurementProfile:input.measurementProfile});
  const duration=numeric(typeof input.plannedDurationMinutes==='string'?input.plannedDurationMinutes.replace(',','.'):input.plannedDurationMinutes);
  const timedGoal=['isometric','mobility'].includes(profile.kind)&&duration!==null&&duration>0&&duration<=1440;
  const supportsNonRepWork=['endurance','intervals','carry'].includes(profile.kind)||timedGoal;
  // Preserve duration-only prescriptions rather than inventing repetitions.
  const reps=String(input.reps??'').trim()===''&&supportsNonRepWork
    ?'':text(input.reps||'8–12',40)||'8–12';
  return {
    measurementProfile:profile.kind,
    ...Object.fromEntries(EXERCISE_METRIC_KEYS.map((key)=>[
      key,text(input[key],24),
    ])),
    reps,
    plannedLoad:text(input.plannedLoad,80),
    restSeconds:input.restSeconds==null||input.restSeconds===''?60:positiveInt(input.restSeconds,60,{min:0,max:3600}),
    tempo:text(input.tempo||'controlado',40)||'controlado',
    targetRpe:number(input.targetRpe,7,{min:1,max:10}),
    targetRir:number(input.targetRir,3,{min:0,max:10}),
    prescriptionNotes:text(input.prescriptionNotes,1000),
    progression:text(input.progression,500),
    alternativeId:text(input.alternativeId,160)||null,
  };
}

function safeTemplateBlock(block={}){
  if(block.type==='exercise'){
    return {
      type:'exercise',
      exerciseId:text(block.exerciseId,160),
      name:text(block.name,160),
      sets:positiveInt(block.sets,3,{min:1,max:100}),
      ...safePrescription(block,{id:block.exerciseId,name_es:block.name}),
    };
  }
  if(!GROUP_TYPES.has(block.type))throw new Error('M26_SESSION_REUSE_BLOCK_TYPE_UNSUPPORTED');
  const exerciseIds=[...new Set((Array.isArray(block.exerciseIds)?block.exerciseIds:[]).map((id)=>text(id,160)).filter(Boolean))];
  return {
    type:block.type,
    exerciseIds,
    rounds:positiveInt(block.rounds,3,{min:1,max:100}),
    prescriptions:Object.fromEntries(exerciseIds.map((exerciseId)=>[
      exerciseId,
      safePrescription(block.prescriptions?.[exerciseId]||{},{id:exerciseId}),
    ])),
  };
}

function instantiateBlocks(blocks=[]){
  return (Array.isArray(blocks)?blocks:[]).map((block)=>({
    id:createM26Id(),
    // safeTemplateBlock creates independent arrays and scalar-only prescriptions.
    ...safeTemplateBlock(block),
  }));
}

function assertReusableDraft(draft,catalog){
  if(!catalog?.has)return draft;
  const check=validateSessionDraft(draft,catalog);
  if(!check.ok)throw new Error(`M26_SESSION_REUSE_INVALID:${check.errors.join(',')}`);
  return draft;
}

export function createReusableSessionDraft(record,{clientId,catalog,titleSuffix='copia'}={}){
  if(!clientId)throw new Error('M26_SESSION_REUSE_CLIENT_REQUIRED');
  const source=recordBody(record);
  const titleBase=text(source.title||source.name||'Sesión IBERFIT',120)||'Sesión IBERFIT';
  const suffix=text(titleSuffix,24);
  const title=suffix?`${titleBase.slice(0,117-suffix.length).replace(/[\uD800-\uDBFF]$/u,'').trimEnd()} · ${suffix}`:titleBase;
  const draft=createSessionDraft({
    clientId,
    title,
    durationMinutes:positiveInt(source.durationMinutes||source.duration_minutes,50,{min:10,max:240}),
    deliveryModality:sessionDeliveryModality(source)==='presencial'?'presencial':'guiada_en_app',
  });
  draft.blocks=instantiateBlocks(source.blocks||[]);
  draft.previewAccepted=false;
  draft.revision=0;
  draft.status='draft';
  return assertReusableDraft(draft,catalog);
}

export function sessionTemplateStorageKey(ownerId){
  const owner=text(ownerId,180).replace(/[^a-zA-Z0-9._-]/gu,'_');
  if(!owner)throw new Error('M26_SESSION_TEMPLATE_OWNER_REQUIRED');
  return `iberfit-m26:session-templates:${owner}`;
}

export function sessionTemplateSnapshot(draft={}){
  return Object.freeze({
    title:text(draft.title||'Sesión IBERFIT',120)||'Sesión IBERFIT',
    durationMinutes:positiveInt(draft.durationMinutes,50,{min:10,max:240}),
    deliveryModality:draft.deliveryModality==='presencial'?'presencial':'guiada_en_app',
    blocks:Object.freeze((draft.blocks||[]).map((block)=>Object.freeze(safeTemplateBlock(block)))),
  });
}

function safeIso(value){
  const time=Date.parse(String(value||''));
  return Number.isFinite(time)?new Date(time).toISOString():null;
}
function safeWorkspaceVersion(version,index=0){
  if(!version||typeof version!=='object'||Array.isArray(version))return null;
  try{
    return {
      version:positiveInt(version.version,index+1,{min:1,max:1_000_000}),
      createdAt:safeIso(version.createdAt)||new Date(0).toISOString(),
      snapshot:sessionTemplateSnapshot(version.snapshot||{}),
    };
  }catch{return null;}
}
// Keep version identities within the existing integer selection contract.
function boundedVersionTip(value){
  const n=numeric(value);
  return Number.isSafeInteger(n)&&n>0?Math.min(n,1_000_000):0;
}
function mergeWorkspaceTemplateRecords(left,right){
  const leftUpdated=safeIso(left?.updatedAt)||new Date(0).toISOString();
  const rightUpdated=safeIso(right?.updatedAt)||new Date(0).toISOString();
  const preferred=rightUpdated>=leftUpdated?right:left;
  const versions=[...(left?.versions||[]),...(right?.versions||[])]
    .map((item,index)=>safeWorkspaceVersion(item,index))
    .filter(Boolean)
    .sort((a,b)=>String(a.createdAt).localeCompare(String(b.createdAt)));
  const deduped=[];
  const seen=new Set();
  for(const version of versions){
    const key=`${version.createdAt}|${JSON.stringify(version.snapshot)}`;
    if(seen.has(key))continue;
    seen.add(key);
    deduped.push(version);
  }
  const retained=deduped.slice(-SESSION_TEMPLATE_MAX_VERSIONS);
  const versionTip=Math.min(1_000_000,Math.max(
    retained.length,
    boundedVersionTip(left?.latestVersion),
    boundedVersionTip(right?.latestVersion),
    retained.length ? Math.min(...retained.map((entry)=>entry.version))+retained.length-1 : 0,
  ));
  const kept=retained.map((version,index)=>({
    ...version,
    version:versionTip-retained.length+index+1,
  }));
  if(!kept.length)return null;
  return {
    id:text(preferred?.id||left?.id||right?.id,160)||createM26Id(),
    name:text(preferred?.name||left?.name||right?.name,60),
    latestVersion:versionTip,
    updatedAt:[leftUpdated,rightUpdated,kept.at(-1)?.createdAt||''].sort().at(-1),
    versions:kept,
  };
}
function safeWorkspaceTemplate(template){
  if(!template||typeof template!=='object'||Array.isArray(template))return null;
  const id=text(template.id,160);
  const name=text(template.name,60);
  if(!id||!name)return null;
  const versions=(Array.isArray(template.versions)?template.versions:[])
    .map((item,index)=>safeWorkspaceVersion(item,index))
    .filter(Boolean)
    .slice(-SESSION_TEMPLATE_MAX_VERSIONS);
  if(!versions.length)return null;
  const versionTip=Math.max(
    versions.length,
    boundedVersionTip(template.latestVersion),
    ...versions.map((entry)=>entry.version),
  );
  const renumbered=versions.map((version,index)=>({...version,version:versionTip-versions.length+index+1}));
  return {
    id,
    name,
    latestVersion:versionTip,
    updatedAt:safeIso(template.updatedAt)||renumbered.at(-1).createdAt,
    versions:renumbered,
  };
}
export function normalizeSessionTemplateWorkspace(input={}){
  const remoteRevision=Math.max(0,Number(input?.remoteRevision)||0);
  const byName=new Map();
  for(const raw of Array.isArray(input?.templates)?input.templates:[]){
    const template=safeWorkspaceTemplate(raw);
    if(!template)continue;
    const key=normalizeName(template.name);
    const current=byName.get(key);
    byName.set(key,current?mergeWorkspaceTemplateRecords(current,template):template);
  }
  const templates=[...byName.values()]
    .filter(Boolean)
    .sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||'')))
    .slice(0,SESSION_TEMPLATE_MAX_ITEMS);
  return {
    schemaVersion:SESSION_TEMPLATE_SCHEMA_VERSION,
    remoteRevision,
    templates,
  };
}
export function mergeSessionTemplateWorkspaces(localWorkspace={},remoteWorkspace={}){
  return normalizeSessionTemplateWorkspace({
    remoteRevision:Math.max(
      Number(localWorkspace?.remoteRevision)||0,
      Number(remoteWorkspace?.remoteRevision)||0,
    ),
    templates:[
      ...(Array.isArray(localWorkspace?.templates)?localWorkspace.templates:[]),
      ...(Array.isArray(remoteWorkspace?.templates)?remoteWorkspace.templates:[]),
    ],
  });
}
function emptyWorkspace(){return {schemaVersion:SESSION_TEMPLATE_SCHEMA_VERSION,remoteRevision:0,templates:[]};}
function readWorkspace(storage,key){
  if(!storage?.getItem)return emptyWorkspace();
  try{
    const parsed=JSON.parse(storage.getItem(key)||'null');
    if(!parsed||typeof parsed!=='object'||!Array.isArray(parsed.templates))return emptyWorkspace();
    return normalizeSessionTemplateWorkspace(parsed);
  }catch{return emptyWorkspace();}
}
function writeWorkspace(storage,key,workspace){
  if(!storage?.setItem)throw new Error('M26_SESSION_TEMPLATE_STORAGE_UNAVAILABLE');
  const normalized=normalizeSessionTemplateWorkspace(workspace);
  storage.setItem(key,JSON.stringify(normalized));
  return normalized;
}

// Compare retained normalized snapshots, not generated draft IDs. Positions
// are intentionally not treated as stable block identities after reordering.
export function compareSessionTemplateSnapshots(previous,current){
  if(!Array.isArray(previous?.blocks)||!Array.isArray(current?.blocks))return null;
  const before=previous.blocks,after=current.blocks;
  const shape=block=>block.type==='exercise'?[block.type,block.exerciseId]:[block.type,...block.exerciseIds];
  const structureChanged=before.length!==after.length||before.some((block,i)=>
    JSON.stringify(shape(block))!==JSON.stringify(shape(after[i])));
  // When positions are not comparable, do not infer additions, removals,
  // or prescription changes from a potentially different exercise.
  const changedPositions=structureChanged?null:Object.freeze(before.flatMap((block,i)=>
    JSON.stringify(block)!==JSON.stringify(after[i])?[i+1]:[]));
  return Object.freeze({
    previousDuration:previous.durationMinutes,currentDuration:current.durationMinutes,
    previousBlockCount:before.length,currentBlockCount:after.length,
    titleChanged:previous.title!==current.title,
    modalityChanged:previous.deliveryModality!==current.deliveryModality,
    structureChanged,changedPositions,
  });
}

// Projection for the chooser only. No prescription notes, loads, execution data
// or client identity leave the owner-scoped version snapshot here.
export function sessionTemplateVersionOverview(snapshot){
  const blocks=Array.isArray(snapshot?.blocks)?snapshot.blocks:[];
  const exerciseIds=[],alternatives=[];
  let groups=0;
  for(const block of blocks){
    if(block.type==='exercise'){
      if(block.exerciseId)exerciseIds.push(block.exerciseId);
      if(block.alternativeId)alternatives.push(block.alternativeId);
    }else if(GROUP_TYPES.has(block.type)){
      groups++;
      for(const id of block.exerciseIds||[]){
        exerciseIds.push(id);
        if(block.prescriptions?.[id]?.alternativeId)alternatives.push(block.prescriptions[id].alternativeId);
      }
    }
  }
  return Object.freeze({durationMinutes:snapshot.durationMinutes,deliveryModality:snapshot.deliveryModality,
    exerciseCount:exerciseIds.length,groupCount:groups,
    exercisePreviewIds:Object.freeze(exerciseIds.slice(0,8)),
    referencedExerciseIds:Object.freeze([...new Set([...exerciseIds,...alternatives])])});
}

// Keep groups indivisible and expose only catalog references in the chooser.
export function sessionTemplateBlockChoices(snapshot){
  return Object.freeze((snapshot?.blocks||[]).map((block,index)=>Object.freeze({
    index,type:block.type,exerciseIds:Object.freeze(block.type==='exercise'?[block.exerciseId]:[...block.exerciseIds]),
    referencedExerciseIds:sessionTemplateVersionOverview({blocks:[block]}).referencedExerciseIds,
  })));
}

// Build a new draft atomically. The existing draft may be incomplete; validate
// the imported blocks separately and let the normal publication gate validate all.
export function appendSessionTemplateBlocks(draft,template,indices,catalog){
  if(draft?.status!=='draft'||!draft.id||!draft.clientId||!Array.isArray(draft.blocks)||!catalog?.has||draft.activeGroupId)
    throw new Error('M26_SESSION_TEMPLATE_APPEND_INVALID');
  const source=template?.snapshot?.blocks;
  if(!Array.isArray(source)||!Array.isArray(indices)||!indices.length||new Set(indices).size!==indices.length||
    indices.some(i=>!Number.isSafeInteger(i)||i<0||i>=source.length)||draft.blocks.length+indices.length>100)
    throw new Error('M26_SESSION_TEMPLATE_APPEND_INVALID');
  const selected=[...indices].sort((a,b)=>a-b).map(i=>safeTemplateBlock(source[i]));
  const existing=new Set(draft.blocks.map(block=>JSON.stringify(safeTemplateBlock(block))));
  // Refuse a repeated identical block across operations; the explicit duplicate
  // action in the builder is still available for intentional repetitions.
  if(selected.some(block=>existing.has(JSON.stringify(block))))throw new Error('M26_SESSION_TEMPLATE_APPEND_DUPLICATE');
  // Selected blocks are freshly normalized and independent of the source.
  const imported=selected.map(block=>({id:createM26Id(),...block}));
  try{assertReusableDraft({...draft,blocks:imported},catalog);}catch{throw new Error('M26_SESSION_TEMPLATE_APPEND_INVALID');}
  const next=structuredClone(draft);
  next.blocks.push(...imported);
  next.previewAccepted=false;
  if(new Set(next.blocks.map(b=>b.id)).size!==next.blocks.length)throw new Error('M26_SESSION_TEMPLATE_APPEND_INVALID');
  return next;
}

export function createSessionTemplateRepository({
  ownerId,
  storage=globalThis.localStorage,
  now=()=>new Date(),
  idFactory=createM26Id,
}={}){
  const key=sessionTemplateStorageKey(ownerId);
  function state(){return readWorkspace(storage,key);}
  function list(){
    return Object.freeze(state().templates.map((template)=>Object.freeze({
      id:template.id,
      name:template.name,
      version:Number(template.latestVersion||0),
      updatedAt:template.updatedAt||null,
      title:template.versions?.at?.(-1)?.snapshot?.title||'Sesión IBERFIT',
      blockCount:Number(template.versions?.at?.(-1)?.snapshot?.blocks?.length||0),
      versions:Object.freeze(template.versions.map(entry=>Object.freeze({
        version:entry.version,createdAt:entry.createdAt,
        blockCount:entry.snapshot.blocks.length,
        overview:sessionTemplateVersionOverview(entry.snapshot),
        blockChoices:sessionTemplateBlockChoices(entry.snapshot),
        comparisonToLatest:entry.version===template.latestVersion?null:compareSessionTemplateSnapshots(entry.snapshot,template.versions.at(-1).snapshot),
      })).reverse()),
    })).sort((a,b)=>String(b.updatedAt||'').localeCompare(String(a.updatedAt||''))));
  }
  function get(templateId,version=null){
    const template=state().templates.find((item)=>item.id===String(templateId||''));
    if(!template)return null;
    const target=version==null
      ?template.versions?.at?.(-1)
      :template.versions?.find((item)=>Number(item.version)===Number(version));
    if(!target)return null;
    return Object.freeze({
      id:template.id,
      name:template.name,
      version:Number(target.version||0),
      createdAt:target.createdAt||null,
      snapshot:structuredClone(target.snapshot),
    });
  }
  function save(name,draft){
    const safeName=text(name,60);
    if(!safeName)throw new Error('M26_SESSION_TEMPLATE_NAME_REQUIRED');
    const workspace=state();
    const normalized=normalizeName(safeName);
    const existing=workspace.templates.find((item)=>normalizeName(item.name)===normalized)||null;
    const observed=now();
    if(!(observed instanceof Date)&&typeof observed!=='number'&&typeof observed!=='string')
      throw new Error('M26_SESSION_TEMPLATE_CLOCK_INVALID');
    const instant=observed instanceof Date?observed:new Date(observed);
    if(!Number.isFinite(instant.getTime()))throw new Error('M26_SESSION_TEMPLATE_CLOCK_INVALID');
    const timestamp=instant.toISOString();
    const nextVersion=Number(existing?.latestVersion||0)+1;
    if(nextVersion>1_000_000)throw new Error('M26_SESSION_TEMPLATE_VERSION_LIMIT');
    const versionEntry={
      version:nextVersion,
      createdAt:timestamp,
      snapshot:sessionTemplateSnapshot(draft),
    };
    const template={
      id:existing?.id||idFactory(),
      name:safeName,
      latestVersion:nextVersion,
      updatedAt:timestamp,
      versions:[...(existing?.versions||[]),versionEntry].slice(-SESSION_TEMPLATE_MAX_VERSIONS),
    };
    const templates=[template,...workspace.templates.filter((item)=>item.id!==template.id)]
      .slice(0,SESSION_TEMPLATE_MAX_ITEMS);
    writeWorkspace(storage,key,{
      schemaVersion:SESSION_TEMPLATE_SCHEMA_VERSION,
      remoteRevision:workspace.remoteRevision,
      templates,
    });
    return Object.freeze({id:template.id,name:template.name,version:nextVersion,updatedAt:timestamp});
  }
  function workspace(){return structuredClone(state());}
  function replaceWorkspace(next,{remoteRevision=next?.remoteRevision}={}){
    const normalized=normalizeSessionTemplateWorkspace({
      ...next,
      remoteRevision:Math.max(0,Number(remoteRevision)||0),
    });
    writeWorkspace(storage,key,normalized);
    return structuredClone(normalized);
  }
  function mergeWorkspace(next,{remoteRevision=next?.remoteRevision}={}){
    const merged=mergeSessionTemplateWorkspaces(
      state(),
      normalizeSessionTemplateWorkspace({
        ...next,
        remoteRevision:Math.max(0,Number(remoteRevision)||0),
      }),
    );
    merged.remoteRevision=Math.max(0,Number(remoteRevision)||0);
    writeWorkspace(storage,key,merged);
    return structuredClone(merged);
  }
  function clearOwner(){try{storage?.removeItem?.(key);return true;}catch{return false;}}
  return Object.freeze({key,list,get,save,workspace,replaceWorkspace,mergeWorkspace,clearOwner});
}

// Resolve the selected version, not whatever happens to be latest after sync.
export function resolveSessionTemplateSelection(repository,{id,version=null,createdAt=null}={}){
  if(typeof id!=='string'||!id.trim())throw new Error('M26_SESSION_TEMPLATE_SELECTION_REQUIRED');
  if(version!=null&&(!Number.isSafeInteger(version)||version<1||version>1_000_000))
    throw new Error('M26_SESSION_TEMPLATE_SELECTION_STALE');
  const selected=repository?.get(id,version);
  if(!selected||version!=null&&(selected.version!==version||
    typeof createdAt!=='string'||selected.createdAt!==createdAt))
    throw new Error('M26_SESSION_TEMPLATE_SELECTION_STALE');
  return selected;
}
export function createDraftFromSessionTemplate(template,{clientId,catalog}={}){
  if(!template?.snapshot)throw new Error('M26_SESSION_TEMPLATE_NOT_FOUND');
  if(!clientId)throw new Error('M26_SESSION_TEMPLATE_CLIENT_REQUIRED');
  const snapshot=template.snapshot;
  const draft=createSessionDraft({
    clientId,
    title:text(snapshot.title||template.name||'Sesión IBERFIT',120),
    durationMinutes:positiveInt(snapshot.durationMinutes,50,{min:10,max:240}),
    deliveryModality:snapshot.deliveryModality==='presencial'?'presencial':'guiada_en_app',
  });
  draft.blocks=instantiateBlocks(snapshot.blocks||[]);
  draft.previewAccepted=false;
  draft.revision=0;
  draft.status='draft';
  return assertReusableDraft(draft,catalog);
}

export const __sessionReuseInternals=Object.freeze({
  safePrescription,
  safeTemplateBlock,
  instantiateBlocks,
  normalizeName,
  readWorkspace,
  safeWorkspaceTemplate,
  mergeWorkspaceTemplateRecords,
});