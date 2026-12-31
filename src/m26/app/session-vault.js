const KEY='iberfit:m26:session:v1';
// Non-secret one-way migration fence: once this origin has used the shared
// vault, a legacy record in another tab must never repopulate it after logout.
const SHARED_FENCE_KEY='iberfit:m26:session-shared:v1';
function migrationAllowed(storage){
  try{return storage?.getItem(SHARED_FENCE_KEY)===null;}catch{return false;}
}
function fenceSharedVault(storage){
  try{if(storage.getItem(SHARED_FENCE_KEY)==='1')return true;
    storage.setItem(SHARED_FENCE_KEY,'1');return storage.getItem(SHARED_FENCE_KEY)==='1';
  }catch{return false;}
}
const SAFE_ID_PATTERN=/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
const MAX_TOKEN_CHARS=16_384;
const MAX_EMAIL_CHARS=254;
function storageHandle(storage){
  try{
    if(typeof storage?.getItem!=='function'||typeof storage?.setItem!=='function'||typeof storage?.removeItem!=='function')return null;
    return storage;
  }catch{return null;}
}
function safeStorage(storage){
  const candidate=storageHandle(storage);
  if(!candidate)return null;
  try{const test='__m26_test__';candidate.setItem(test,'1');candidate.removeItem(test);return candidate;}
  catch{
    // A failed write probe (e.g. quota) does not prove the existing credentials
    // are absent. Keep that readable vault visible for migration or clearing.
    try{return candidate.getItem(KEY)!==null||candidate.getItem(SHARED_FENCE_KEY)!==null?candidate:null;}catch{return null;}
  }
}
function globalStorage(name){try{return storageHandle(globalThis[name]);}catch{return null;}}
function sanitize(session){
  const token=String(session?.token||''),refreshToken=session?.refreshToken==null?'':String(session.refreshToken),userId=String(session?.user?.id||''),email=String(session?.user?.email||''),expiresAt=session?.expiresAt==null?null:Number(session.expiresAt);
  if(!token||token.length>MAX_TOKEN_CHARS||/[\u0000-\u001f\u007f]/.test(token)||refreshToken.length>MAX_TOKEN_CHARS||/[\u0000-\u001f\u007f]/.test(refreshToken)||!SAFE_ID_PATTERN.test(userId)||email.length<3||email.length>MAX_EMAIL_CHARS||!email.includes('@')||/[\u0000-\u001f\u007f]/.test(email))return null;
  if(expiresAt!==null&&(!Number.isInteger(expiresAt)||expiresAt<0))return null;
  return {token,refreshToken:refreshToken||null,expiresAt,user:{id:userId,email}};
}
// JWT claims here ONLY correlate rotations already present in this origin.
// They are not authorization or proof of signature; only transport verifies.
function sessionCorrelation(value){
 try{
  const pieces=value.token.split('.');
  if(pieces.length!==3||pieces[1].length>8192)return null;
  const claims=JSON.parse(globalThis.atob(pieces[1].replace(/-/g,'+').replace(/_/g,'/')));
  return claims.sub===value.user.id&&typeof claims.session_id==='string'&&SAFE_ID_PATTERN.test(claims.session_id)
    ?claims.session_id:null;
 }catch{return null;}
}
function sameCredentials(a,b){return a?.user?.id===b?.user?.id&&a?.token===b?.token&&(a?.refreshToken||null)===(b?.refreshToken||null);}
function sameServerSession(a,b){
 if(a?.user?.id!==b?.user?.id)return false;
 const left=sessionCorrelation(a),right=sessionCorrelation(b);
 return Boolean(left&&right&&left===right);
}
function readStored(storage){
  if(!storage)return null;
  let raw;
  // A temporary read error is not evidence that a valid credential became
  // corrupt. Never erase a record merely because getItem threw.
  try{raw=storage.getItem(KEY);}catch{return null;}
  if(raw===null)return null;
  let value=null;
  try{value=sanitize(JSON.parse(raw));}catch{}
  if(!value){try{if(storage.getItem(KEY)===raw)storage.removeItem(KEY);}catch{}}
  return value;
}
function writeStored(storage,value){
  if(!storage)return false;
  try{const serialized=JSON.stringify(value);storage.setItem(KEY,serialized);return storage.getItem(KEY)===serialized;}catch{return false;}
}
const suppressedStorage=new WeakSet();
function clearStored(storage){
  if(!storage)return true;
  try{storage.removeItem(KEY);if(storage.getItem(KEY)!==null)throw new Error('M26_SESSION_CLEAR_UNVERIFIED');suppressedStorage.delete(storage);return true;}
  catch{suppressedStorage.add(storage);return false;}
}
export function createSessionVault(options={}){
  const hasExplicitStorage=Object.prototype.hasOwnProperty.call(options,'storage');
  const localHandle=hasExplicitStorage?storageHandle(options.storage):globalStorage('localStorage');
  const sessionHandle=hasExplicitStorage?null:globalStorage('sessionStorage');
  const local=safeStorage(localHandle),session=safeStorage(sessionHandle);
  const storage=local||session;
  const legacyStorage=local&&session&&local!==session?session:null;
  const sharedStorage=!hasExplicitStorage&&storage&&storage===localHandle?storage:null;
  // Even a store that failed the probe may contain older credentials.
  const alternateStores=[...new Set([localHandle,sessionHandle].filter(candidate=>candidate&&candidate!==storage))];
  const diagnostic=typeof options.onPersistenceFailure==='function'?options.onPersistenceFailure:()=>{};
  function report(code){try{diagnostic(code);}catch{}}
  let memory=null,sharedPersisted=false;
  return Object.freeze({
    load(){
      if(!storage)return memory?structuredClone(memory):null;
      if(suppressedStorage.has(storage))return null;
      // Persisted identity is authoritative across vault instances.
      let current=readStored(storage);
      if(current&&sharedStorage)sharedPersisted=true;
      if(current&&sharedStorage&&!fenceSharedVault(sharedStorage))report('M26_SESSION_PERSISTENCE_UNAVAILABLE');
      if(!current&&legacyStorage&&!suppressedStorage.has(legacyStorage)&&migrationAllowed(sharedStorage)){
        const legacy=readStored(legacyStorage);
        if(legacy){
          current=legacy;
          if(writeStored(storage,legacy)){
            if(sharedStorage)sharedPersisted=true;
            if(!fenceSharedVault(sharedStorage))report('M26_SESSION_PERSISTENCE_UNAVAILABLE');
            if(!clearStored(legacyStorage))report('M26_SESSION_CLEAR_UNVERIFIED');
          }
        }
      }
      // Clear any retired legacy record even when it belonged to a prior
      // account. Do not revive it if the shared identity was explicitly removed.
      if(legacyStorage&&!migrationAllowed(sharedStorage)&&!clearStored(legacyStorage))
        report('M26_SESSION_CLEAR_UNVERIFIED');
      return current?structuredClone(current):null;
    },
    save(sessionValue){
      const next=sanitize(sessionValue);
      if(!next)throw new Error('M26_SESSION_INVALID');
      memory=null;
      if(!storage){
        memory=next;
        report('M26_SESSION_PERSISTENCE_UNAVAILABLE');
      }else if(writeStored(storage,next)){
        if(sharedStorage)sharedPersisted=true;
        suppressedStorage.delete(storage);
      }else{
        const cleared=clearStored(storage);
        if(sharedStorage&&cleared)sharedPersisted=false;
        report(cleared?'M26_SESSION_PERSISTENCE_UNAVAILABLE':'M26_SESSION_CLEAR_UNVERIFIED');
      }
      if(sharedStorage&&!fenceSharedVault(sharedStorage))report('M26_SESSION_PERSISTENCE_UNAVAILABLE');
      for(const alternate of alternateStores)if(!clearStored(alternate))report('M26_SESSION_CLEAR_UNVERIFIED');
      return structuredClone(next);
    },
    sharedSessionState(expected){
      if(!sharedStorage||!expected?.token)return {kind:'untracked'};
      let raw;
      try{raw=sharedStorage.getItem(KEY);}catch{return {kind:'unavailable'};}
      let current=null;
      try{current=raw===null?null:sanitize(JSON.parse(raw));}catch{}
      if(!current)return {kind:sharedPersisted?'retired':'untracked'};
      if(sameCredentials(current,expected))return {kind:'current'};
      if(sameServerSession(current,expected))return {kind:'rotated',session:current};
      return {kind:'replaced'};
    },
    verifiesRefreshLineage(expected,next){
      // A response from the authenticated transport must retain the known
      // server session ID; never let an unverified stored claim confer access.
      const id=sessionCorrelation(expected);
      return !id||sameServerSession(expected,next);
    },
    watchSharedSession(scope,callback){
      if(!sharedStorage||typeof scope?.addEventListener!=='function'||typeof callback!=='function')return ()=>{};
      // Never consume event.newValue: delayed events are not current authority.
      const listener=event=>{
        if(event?.storageArea===sharedStorage&&(event.key===KEY||event.key===null))callback();
      };
      scope.addEventListener('storage',listener);
      return ()=>scope.removeEventListener?.('storage',listener);
    },
    clear(){
      memory=null;
      // Establish the fence before deleting the shared record when possible.
      // Retry after deletion in case storage quota was the first failure.
      const fenceBefore=!sharedStorage||fenceSharedVault(sharedStorage);
      const primaryCleared=clearStored(storage);
      if(primaryCleared)sharedPersisted=false;
      const alternateCleared=alternateStores.map(clearStored).every(Boolean);
      const fenced=fenceBefore||fenceSharedVault(sharedStorage);
      if(!primaryCleared||!alternateCleared||!fenced)report('M26_SESSION_CLEAR_UNVERIFIED');
      return primaryCleared&&alternateCleared&&fenced;
    },
  });
}
export function sessionExpiresSoon(session,{nowSeconds=Math.floor(Date.now()/1000),marginSeconds=90}={}){const expires=Number(session?.expiresAt||0),margin=Math.max(0,Math.min(Number(marginSeconds)||0,3600));return Boolean(expires&&expires<=Number(nowSeconds)+margin);}
