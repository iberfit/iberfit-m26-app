import { createBrowserKeyValueStore,createMemoryKeyValueStore } from './key-value-store.js';
const SAFE_ID_PATTERN=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
const SCHEMA_VERSION=2;
function clone(value){return value==null?value:structuredClone(value);}
function qaStage(stage){
  try{
    const hook=globalThis.__IBERFIT_M26_QA_STAGE__;
    if(typeof hook==='function')void hook(stage);
  }catch{}
}
function safeId(value,code){const id=String(value||'').trim();if(!SAFE_ID_PATTERN.test(id))throw new Error(code);return id;}
export function createKeyValueOperationRepository({storage=createBrowserKeyValueStore(),ownerId,prefix='m26:operation:'}={}){
  const owner=safeId(ownerId,'M26_OPERATION_OWNER_REQUIRED');
  const ownerPrefix=`${prefix}${owner}:`;const key=(operationId)=>`${ownerPrefix}${safeId(operationId,'M26_OPERATION_ID_REQUIRED')}`;
  function normalize(value){if(!value||typeof value!=='object'||Array.isArray(value))return null;let operationId;try{operationId=safeId(value.operationId,'M26_OPERATION_ID_REQUIRED');}catch{return null;}if(value.ownerId&&String(value.ownerId)!==owner)return null;return {...clone(value),operationId,ownerId:owner,schemaVersion:SCHEMA_VERSION};}
  function matchingRecord(storageKey,raw){const value=normalize(raw);return value&&storageKey===key(value.operationId)?value:null;}
  // A list/get snapshot may be stale by the time housekeeping runs. Never
  // overwrite or delete a replacement with an unconditional storage mutation.
  async function cleanSnapshot(storageKey,raw,{migrate=false}={}){
    const value=matchingRecord(storageKey,raw);
    if(value&&(!migrate||(value.schemaVersion===raw.schemaVersion&&value.ownerId===raw.ownerId)))return value;
    const compare=value?storage.setIfEqual:storage.removeIfEqual;
    if(typeof compare!=='function')return value; // read-only legacy compatibility
    try{
      const changed=value?await storage.setIfEqual(storageKey,raw,value):await storage.removeIfEqual(storageKey,raw);
      if(typeof changed!=='boolean')throw new Error('M26_OPERATION_CAS_RESULT_INVALID');
      if(changed)return value;
    }catch{} // a failed mirror/quota write is not proof of absence
    // A competing writer may have replaced the snapshot, or the storage may
    // have failed. Re-read once; do not retry housekeeping against a new value.
    const latest=await storage.get(storageKey);
    // A fallback adapter can report undefined on a primary read failure. A
    // vanished snapshot is therefore ambiguous; force a fresh scan before a
    // caller may conclude that there are no pending operations.
    if(latest==null)throw new Error('M26_OPERATION_SNAPSHOT_CHANGED');
    return matchingRecord(storageKey,latest);
  }
  return Object.freeze({
    ownerId:owner,
    schemaVersion:SCHEMA_VERSION,
    async put(record){const normalized=normalize(record);if(!normalized)throw new Error('M26_OPERATION_RECORD_INVALID');await storage.set(key(normalized.operationId),normalized);},
    async get(operationId){
      const expected=key(operationId),raw=await storage.get(expected);
      if(raw===undefined||raw===null)return null;
      return cleanSnapshot(expected,raw);
    },
    async remove(operationId){await storage.remove(key(operationId));},
    // Do not delete a receipt replaced by another tab between read and removal.
    async removeIfEqual(record){
      const expected=normalize(record);
      if(!expected||typeof storage.removeIfEqual!=='function')return false;
      return storage.removeIfEqual(key(expected.operationId),expected);
    },
    async list(){
      qaStage('rc64-operation-repository-list-start');
      qaStage('rc64-operation-storage-entries-start');
      const storedEntries=await storage.entries(ownerPrefix);
      qaStage('rc64-operation-storage-entries-ready');
      const out=[];
      for(const [storageKey,raw] of storedEntries){
        const value=await cleanSnapshot(storageKey,raw,{migrate:true});
        if(value)out.push(clone(value));
      }
      qaStage('rc64-operation-repository-normalize-ready');
      return out.sort((a,b)=>String(a.createdAt||'').localeCompare(String(b.createdAt||'')));
    },
    async clearOwner(){await storage.clear(ownerPrefix);},
  });
}
export function createMemoryPersistentOperationRepository(options={}){return createKeyValueOperationRepository({...options,storage:createMemoryKeyValueStore()});}
