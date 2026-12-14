// AE360: non-destructive local recovery for edits that cannot be autosaved
// because the canonical draft changed elsewhere. Recovery records are isolated
// from ordinary draft pickers and never publish, merge or overwrite content.
const SAFE_ID=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/;
const SAFE_KIND=new Set(['planning','report']);
const PREFIX='draft-recovery-';
export const DRAFT_CONFLICT_RECOVERY_TTL_MS=7*24*60*60*1000;
export const DRAFT_CONFLICT_RECOVERY_MAX_PER_KIND=3;

function clone(value){return value==null?value:structuredClone(value);}
function safeClient(value){const id=String(value||'').trim();if(!SAFE_ID.test(id))throw new Error('M26_DRAFT_RECOVERY_CLIENT_INVALID');return id;}
function safeKind(value){const kind=String(value||'').trim();if(!SAFE_KIND.has(kind))throw new Error('M26_DRAFT_RECOVERY_KIND_INVALID');return kind;}
function safeRecoveryId(value){const id=String(value||'').trim();if(!SAFE_ID.test(id)||id.length>60)throw new Error('M26_DRAFT_RECOVERY_ID_INVALID');return id;}
function iso(ms){const n=Number(ms);if(!Number.isFinite(n))throw new Error('M26_DRAFT_RECOVERY_TIME_INVALID');return new Date(n).toISOString();}

export function conflictRecoveryScope(recoveryId){
  const id=safeRecoveryId(recoveryId).replace(/_/g,'_5f').replace(/:/g,'_3a');
  const scope=PREFIX+id;
  if(scope.length>80)throw new Error('M26_DRAFT_RECOVERY_SCOPE_TOO_LONG');
  return scope;
}

export function createConflictRecoveryValue({kind,sourceScope,clientId,draft,recoveryId,now=Date.now(),createdAt=null}={}){
  const resolvedKind=safeKind(kind),owner=safeClient(clientId),id=safeRecoveryId(recoveryId);
  const source=String(sourceScope||'').trim();
  if(!source||source.length>80||source.startsWith(PREFIX))throw new Error('M26_DRAFT_RECOVERY_SOURCE_INVALID');
  if(!draft||typeof draft!=='object'||Array.isArray(draft))throw new Error('M26_DRAFT_RECOVERY_VALUE_INVALID');
  const current=Number(now);if(!Number.isFinite(current))throw new Error('M26_DRAFT_RECOVERY_TIME_INVALID');
  const origin=createdAt?new Date(createdAt).getTime():current;
  if(!Number.isFinite(origin))throw new Error('M26_DRAFT_RECOVERY_TIME_INVALID');
  return Object.freeze({
    recoveryVersion:1,recoveryId:id,recoveryKind:resolvedKind,clientId:owner,sourceScope:source,
    sourceEntityId:String(draft.id??draft.entityId??'').trim(),createdAt:iso(origin),protectedAt:iso(current),
    expiresAt:iso(current+DRAFT_CONFLICT_RECOVERY_TTL_MS),draft:clone(draft),
  });
}

function validRecovery(record,clientId,kind){
  const value=record?.value;
  if(!value||typeof value!=='object'||Array.isArray(value)||value.recoveryVersion!==1)return false;
  if(String(record.clientId||'')!==clientId||String(value.clientId||'')!==clientId||value.recoveryKind!==kind)return false;
  try{return record.scope===conflictRecoveryScope(value.recoveryId)&&String(value.sourceScope||'')&&!String(value.sourceScope).startsWith(PREFIX);}
  catch{return false;}
}

export async function removeConflictRecovery(repository,clientId,record){
  const owner=safeClient(clientId);
  if(!validRecovery(record,owner,String(record?.value?.recoveryKind||'')))throw new Error('M26_DRAFT_RECOVERY_RECORD_INVALID');
  if(typeof repository?.removeIfEqual!=='function')throw new Error('M26_DRAFT_RECOVERY_STORAGE_UNAVAILABLE');
  await repository.removeIfEqual(owner,record.scope,record);
  return true;
}

export async function listConflictRecoveries(repository,clientId,kind,{now=Date.now(),max=DRAFT_CONFLICT_RECOVERY_MAX_PER_KIND,prune=true}={}){
  const owner=safeClient(clientId),resolvedKind=safeKind(kind),current=Number(now),limit=Math.max(1,Math.min(10,Math.trunc(Number(max)||DRAFT_CONFLICT_RECOVERY_MAX_PER_KIND)));
  if(!Number.isFinite(current))throw new Error('M26_DRAFT_RECOVERY_TIME_INVALID');
  if(typeof repository?.list!=='function')return [];
  const records=(await repository.list(owner)).filter(record=>validRecovery(record,owner,resolvedKind));
  records.sort((a,b)=>String(b.value?.protectedAt||b.updatedAt||b.value?.createdAt||'').localeCompare(String(a.value?.protectedAt||a.updatedAt||a.value?.createdAt||'')));
  const active=[],retire=[];
  for(const record of records){
    const expires=new Date(record.value?.expiresAt||0).getTime();
    if(!Number.isFinite(expires)||expires<=current){retire.push(record);continue;}
    if(active.length<limit)active.push(record);else retire.push(record);
  }
  if(prune&&retire.length&&typeof repository?.removeIfEqual==='function'){
    await Promise.allSettled(retire.map(record=>repository.removeIfEqual(owner,record.scope,record)));
  }
  return active.map(clone);
}
