import { createBrowserKeyValueStore,createMemoryKeyValueStore } from '../platform/key-value-store.js';
const SAFE_ID_PATTERN=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
const SAFE_SCOPE_PATTERN=/^[a-z0-9][a-z0-9._-]{0,79}$/i;
function clone(value){return value==null?value:structuredClone(value);}
function number(value){const n=Number(value);return Number.isFinite(n)?n:null;}
function score(value){
  // A blank form control is missing information, not a true score of zero.
  // Also reject boolean/array/object coercion before parsing restored drafts.
  if(value==null||typeof value==='boolean'||typeof value==='object')return null;
  if(typeof value==='string'&&!value.trim())return null;
  const n=number(value);
  return n!==null&&n>=0&&n<=10?n:null;
}
function provided(value){return value!==undefined&&value!==null&&String(value).trim()!=='';}
function bool(value){return value===true||value==='true'||value==='1'||value==='on'||value===1;}
function iso(value){const ms=new Date(value||new Date()).getTime();return Number.isFinite(ms)?new Date(ms).toISOString():null;}
function safeId(value,code){const id=String(value||'').trim();if(!SAFE_ID_PATTERN.test(id))throw new Error(code);return id;}
function safeScope(value){const scope=String(value||'').trim();const legacyReport=/^report-approval:[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(scope);if(!SAFE_SCOPE_PATTERN.test(scope)&&!legacyReport)throw new Error('M26_ENGAGEMENT_DRAFT_SCOPE_REQUIRED');return scope;}
export function normalizeCheckinDraft(input={}){const value={energy:score(input.energy),sleep:score(input.sleep),stress:score(input.stress),pain:score(input.pain),notes:String(input.notes||'').trim().slice(0,1000),recordedAt:iso(input.recordedAt)};if(provided(input.fatigue))value.fatigue=score(input.fatigue);if(provided(input.motivation))value.motivation=score(input.motivation);return Object.freeze(value);}
export function validateCheckinDraft(input={}){const value=normalizeCheckinDraft(input);const errors=[];for(const key of ['energy','sleep','stress','pain'])if(value[key]===null)errors.push(`${key.toUpperCase()}_REQUIRED`);if(provided(input.fatigue)&&value.fatigue===null)errors.push('FATIGUE_INVALID');if(provided(input.motivation)&&value.motivation===null)errors.push('MOTIVATION_INVALID');if(!value.recordedAt)errors.push('RECORDED_AT_INVALID');return Object.freeze({ok:errors.length===0,errors:Object.freeze(errors),value});}
export function normalizeHabitDefinitionDraft(input={}){return Object.freeze({title:String(input.title||'').trim().slice(0,120),description:String(input.description||'').trim().slice(0,500),target:number(input.target),unit:String(input.unit||'veces').trim().slice(0,40),frequency:String(input.frequency||'diario').trim().slice(0,40)});}
export function validateHabitDefinitionDraft(input={}){const value=normalizeHabitDefinitionDraft(input);const errors=[];if(value.title.length<2)errors.push('TITLE_REQUIRED');if(value.target===null||value.target<=0||value.target>1_000_000)errors.push('TARGET_INVALID');return Object.freeze({ok:errors.length===0,errors:Object.freeze(errors),value});}
export function normalizeHabitLogDraft(input={}){return Object.freeze({habitId:String(input.habitId||'').trim(),completed:bool(input.completed),value:input.value===''||input.value===undefined?null:clone(input.value),notes:String(input.notes||'').trim().slice(0,500),recordedAt:iso(input.recordedAt)});}
export function validateHabitLogDraft(input={}){const value=normalizeHabitLogDraft(input);const errors=[];if(!SAFE_ID_PATTERN.test(value.habitId))errors.push('HABIT_ID_REQUIRED');if(!value.recordedAt)errors.push('RECORDED_AT_INVALID');return Object.freeze({ok:errors.length===0,errors:Object.freeze(errors),value});}
export function validatePrivateNoteDraft(input={}){const value=String(input.body||input||'').trim().slice(0,4000);return Object.freeze({ok:value.length>=3,errors:Object.freeze(value.length>=3?[]:['BODY_REQUIRED']),value});}
export function createEngagementDraftRepository({ownerId,storage=createBrowserKeyValueStore(),prefix='m26:engagement-draft:'}={}){
  const owner=safeId(ownerId,'M26_ENGAGEMENT_OWNER_REQUIRED');const base=`${prefix}${owner}:`;const key=(clientId,scope)=>`${base}${safeId(clientId,'M26_ENGAGEMENT_DRAFT_SCOPE_REQUIRED')}:${safeScope(scope)}`;
  // Explicit device erasure retires this repository instance. Drain every
  // accepted mutation before clearing so a late editor cannot recreate it.
  let retired=false;
  const pending=new Set();
  function mutate(operation){
    if(retired)return Promise.reject(new Error('M26_DRAFT_REPOSITORY_RETIRED'));
    const write=Promise.resolve().then(operation);
    pending.add(write);
    const settled=()=>pending.delete(write);
    write.then(settled,settled);
    return write;
  }
  return Object.freeze({
    async save(clientId,scope,value){const client=safeId(clientId,'M26_ENGAGEMENT_DRAFT_SCOPE_REQUIRED'),safe=safeScope(scope);const record={ownerId:owner,clientId:client,scope:safe,value:clone(value),updatedAt:new Date().toISOString(),confirmed:false};await mutate(()=>storage.set(key(client,safe),record));return clone(record);},
    async load(clientId,scope){const client=safeId(clientId,'M26_ENGAGEMENT_DRAFT_SCOPE_REQUIRED'),safe=safeScope(scope),storageKey=key(client,safe);const record=clone(await storage.get(storageKey));if(!record)return undefined;// Reject foreign or malformed identities without a destructive read. A
      // replacement may have been committed since get() returned its snapshot.
      if(record.ownerId!==owner||record.clientId!==client||record.scope!==safe)return undefined;return record;},
    // Exact-record CAS for independent proposal drafts; never fall back to a blind write.
    async saveIfEqual(clientId,scope,expected,value){const client=safeId(clientId,'M26_ENGAGEMENT_DRAFT_SCOPE_REQUIRED'),safe=safeScope(scope);if(expected&&(expected.ownerId!==owner||expected.clientId!==client||expected.scope!==safe))throw new Error('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED');const record={ownerId:owner,clientId:client,scope:safe,value:clone(value),updatedAt:new Date().toISOString(),confirmed:false};if(!await mutate(()=>storage.setIfEqual(key(client,safe),expected,record)))throw new Error('M26_PROPOSAL_DRAFT_CONFLICT');return clone(record);},
    // Editor autoguardado: compare the snapshot actually restored by the
    // editor, not a newly fetched record that the coach has never reviewed.
    // Same-tab emergency persistence is allowed only from that exact baseline.
    async saveObserved(clientId,scope,expected,value){
      const client=safeId(clientId,'M26_ENGAGEMENT_DRAFT_SCOPE_REQUIRED'),safe=safeScope(scope);
      if(expected!==undefined&&(!expected||expected.ownerId!==owner||expected.clientId!==client||expected.scope!==safe))throw new Error('M26_DRAFT_LOCAL_CONFLICT');
      const record={ownerId:owner,clientId:client,scope:safe,value:clone(value),updatedAt:new Date().toISOString(),confirmed:false};
      if(typeof storage.setIfEqual!=='function')throw new Error('M26_STORAGE_PERSISTENCE_FAILED');
      if(!await mutate(()=>storage.setIfEqual(key(client,safe),expected,record,{allowIndependentFallback:true,throwOnUnavailable:true})))throw new Error('M26_DRAFT_LOCAL_CONFLICT');
      return clone(record);
    },
    async removeIfEqual(clientId,scope,expected){const client=safeId(clientId,'M26_ENGAGEMENT_DRAFT_SCOPE_REQUIRED'),safe=safeScope(scope);if(!expected||expected.ownerId!==owner||expected.clientId!==client||expected.scope!==safe)throw new Error('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED');if(!await mutate(()=>storage.removeIfEqual(key(client,safe),expected)))throw new Error('M26_PROPOSAL_DRAFT_CONFLICT');return true;},
    async remove(clientId,scope){await mutate(()=>storage.remove(key(clientId,scope)));},
    async list(clientId=''){const prefixKey=clientId?`${base}${safeId(clientId,'M26_ENGAGEMENT_DRAFT_SCOPE_REQUIRED')}:`:base;return (await storage.entries(prefixKey)).map(([,value])=>clone(value)).filter((value)=>value?.ownerId===owner&&(!clientId||value.clientId===String(clientId))&&SAFE_ID_PATTERN.test(String(value.clientId||''))&&(SAFE_SCOPE_PATTERN.test(String(value.scope||''))||/^report-approval:[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/.test(String(value.scope||''))));},
    async clearOwner(){retired=true;await Promise.allSettled([...pending]);await storage.clear(base);},
  });
}
export function createMemoryEngagementDraftRepository(options={}){return createEngagementDraftRepository({...options,storage:createMemoryKeyValueStore()});}

// Baselines are scoped to the form instance AND the entity. Only an explicit
// restore, a successful own write or exact conditional cleanup can advance one.
// Callers serialize writes with their existing per-workflow chains.
export function createObservedDraftEditor(repository){
  const forms=new WeakMap();
  const slot=(clientId,scope)=>JSON.stringify([clientId,scope]);
  function observe(form,clientId,scope,record){
    let snapshots=forms.get(form);if(!snapshots){snapshots=new Map();forms.set(form,snapshots);}
    // A legacy draft has a different key. Its canonical successor may only
    // be created if absent; never use the legacy value as a canonical receipt.
    snapshots.set(slot(clientId,scope),record?.scope===scope?clone(record):undefined);
  }
  return Object.freeze({observe,async save(form,clientId,scope,value){
    if(typeof repository?.saveObserved!=='function')throw new Error('M26_STORAGE_PERSISTENCE_FAILED');
    const expected=forms.get(form)?.get(slot(clientId,scope));
    const record=await repository.saveObserved(clientId,scope,expected,value);
    observe(form,clientId,scope,record);
    return record;
  }});
}
