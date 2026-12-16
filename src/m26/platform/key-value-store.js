function clone(value){return value==null?value:structuredClone(value);}
// Recovery snapshots are JSON records. Refuse unsupported values instead of
// equating different records through lossy serialization.
function sameRecord(a,b,depth=0){
  if(Object.is(a,b))return true;
  if(depth>80||!a||!b||typeof a!=='object'||typeof b!=='object')return false;
  if(a instanceof Date||b instanceof Date)return a instanceof Date&&b instanceof Date&&a.getTime()===b.getTime();
  if(Array.isArray(a)!==Array.isArray(b)||Object.getPrototypeOf(a)!==Object.getPrototypeOf(b))return false;
  if(!Array.isArray(a)&&Object.getPrototypeOf(a)!==Object.prototype)return false;
  if(Array.isArray(a)&&a.length!==b.length)return false;
  const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&sameRecord(a[k],b[k],depth+1));
}
// Storage keys use deterministic UTF-16 code-unit ordering, not locale or numeric ordering.
function compareKeys(a,b){return a<b?-1:a>b?1:0;}
function qaStage(stage){
  try{
    const hook=globalThis.__IBERFIT_M26_QA_STAGE__;
    if(typeof hook==='function')void hook(stage);
  }catch{}
}

export function createMemoryKeyValueStore(initial={}){
  const records=new Map(Object.entries(initial).map(([key,value])=>[key,clone(value)]));
  return Object.freeze({
    async get(key){return clone(records.get(String(key)));},
    async set(key,value){records.set(String(key),clone(value));return clone(value);},
    async remove(key){records.delete(String(key));},
    async setIfEqual(key,expected,value){const logical=String(key);if(!sameRecord(records.get(logical),expected))return false;records.set(logical,clone(value));return true;},
    async removeIfEqual(key,expected){const logical=String(key);if(!records.has(logical)||!sameRecord(records.get(logical),expected))return false;records.delete(logical);return true;},
    async setIfEqualGuarded(key,expected,value,guardKey,guardExpected){const logical=String(key),guard=String(guardKey);if(logical===guard||!sameRecord(records.get(logical),expected)||!sameRecord(records.get(guard),guardExpected))return false;records.set(logical,clone(value));return true;},
    async moveIfEqual(from,to,expected){const source=String(from),target=String(to);if(source===target||!records.has(source)||records.has(target)||!sameRecord(records.get(source),expected))return false;records.set(target,clone(records.get(source)));records.delete(source);return true;},
    async keys(prefix=''){return [...records.keys()].filter((key)=>key.startsWith(String(prefix))).sort(compareKeys);},
    async entries(prefix=''){const keys=await this.keys(prefix);return keys.map((key)=>[key,clone(records.get(key))]);},
    async clear(prefix=''){for(const key of await this.keys(prefix))records.delete(key);},
  });
}


export function createWebStorageKeyValueStore({storage=globalThis.sessionStorage,prefix='iberfit:m26:kv:'}={}){
  if(!storage||typeof storage.getItem!=='function'||typeof storage.setItem!=='function'||typeof storage.removeItem!=='function'||typeof storage.key!=='function')throw new Error('M26_WEB_STORAGE_UNAVAILABLE');
  const namespace=String(prefix||'iberfit:m26:kv:');
  const fullKey=(key)=>`${namespace}${String(key)}`;
  function logicalKeys(filter=''){
    const wanted=String(filter);const out=[];
    for(let index=0;index<Number(storage.length||0);index++){
      const key=storage.key(index);if(typeof key!=='string'||!key.startsWith(namespace))continue;
      const logical=key.slice(namespace.length);if(logical.startsWith(wanted))out.push(logical);
    }
    return [...new Set(out)].sort(compareKeys);
  }
  return Object.freeze({
    async get(key){const logical=String(key),raw=storage.getItem(fullKey(logical));if(raw==null)return undefined;try{return clone(JSON.parse(raw));}catch{try{storage.removeItem(fullKey(logical));}catch{}return undefined;}},
    async set(key,value){const payload=JSON.stringify(clone(value));if(payload===undefined)throw new Error('M26_WEB_STORAGE_VALUE_INVALID');storage.setItem(fullKey(key),payload);return clone(value);},
    async remove(key){storage.removeItem(fullKey(key));},
    async setIfEqual(key,expected,value){
      const name=fullKey(key),raw=storage.getItem(name);let current;
      if(raw!==null){try{current=JSON.parse(raw);}catch{return false;}}
      if(!sameRecord(current,expected))return false;
      const payload=JSON.stringify(clone(value));if(payload===undefined)throw new Error('M26_WEB_STORAGE_VALUE_INVALID');
      storage.setItem(name,payload);return true;
    },
    async removeIfEqual(key,expected){
      const name=fullKey(key),raw=storage.getItem(name);if(raw==null)return false;
      let value;try{value=JSON.parse(raw);}catch{return false;}
      if(!sameRecord(value,expected))return false;
      storage.removeItem(name);return storage.getItem(name)===null;
    },
    async keys(prefixValue=''){return logicalKeys(prefixValue);},
    async entries(prefixValue=''){const out=[];for(const key of logicalKeys(prefixValue))out.push([key,await this.get(key)]);return out;},
    async clear(prefixValue=''){for(const key of logicalKeys(prefixValue))storage.removeItem(fullKey(key));},
  });
}

export const M26_BROWSER_INDEXED_DB_NAME='iberfit-m26';
export const M26_BROWSER_INDEXED_DB_SCHEMA_VERSION=3;
export const M26_BROWSER_INDEXED_DB_STORES=Object.freeze([
  'key_value',
  'wearable_sync_v44',
]);

const canonicalIndexedDbOpenRegistries=new WeakMap();

function canonicalIndexedDbRegistry(indexedDBImpl){
  if(
    (typeof indexedDBImpl!=='object'&&typeof indexedDBImpl!=='function')||
    indexedDBImpl===null
  ){
    return null;
  }
  let registry=canonicalIndexedDbOpenRegistries.get(indexedDBImpl);
  if(!registry){
    registry=new Map();
    canonicalIndexedDbOpenRegistries.set(indexedDBImpl,registry);
  }
  return registry;
}

function indexedDbVersion(dbName,version){
  if(Number.isInteger(version)&&version>=1)return version;
  return dbName===M26_BROWSER_INDEXED_DB_NAME
    ?M26_BROWSER_INDEXED_DB_SCHEMA_VERSION
    :1;
}

function indexedDbUpgradeStores(db,dbName,storeName){
  const required=dbName===M26_BROWSER_INDEXED_DB_NAME
    ?M26_BROWSER_INDEXED_DB_STORES
    :[storeName];
  for(const name of required){
    if(!db.objectStoreNames.contains(name))db.createObjectStore(name);
  }
}

function openCanonicalIndexedDb({indexedDBImpl,dbName,version}){
  const registry=canonicalIndexedDbRegistry(indexedDBImpl);
  if(!registry)return null;
  const registryKey=`${dbName}\u0000${version}`;
  const existing=registry.get(registryKey);
  if(existing)return existing;

  let opening;
  const clear=()=>{
    if(registry.get(registryKey)===opening)registry.delete(registryKey);
  };

  opening=new Promise((resolve,reject)=>{
    let abandoned=false;
    const request=indexedDBImpl.open(dbName,version);
    request.onupgradeneeded=()=>{
      indexedDbUpgradeStores(request.result,dbName,'key_value');
    };
    request.onsuccess=()=>{
      const db=request.result;
      if(abandoned){db.close();return;}
      db.onversionchange=()=>{
        clear();
        db.close();
      };
      try{
        if('onclose' in db){
          db.onclose=()=>clear();
        }
      }catch{}
      resolve(db);
    };
    request.onerror=()=>{
      clear();
      reject(request.error||new Error('M26_INDEXED_DB_OPEN_FAILED'));
    };
    request.onblocked=()=>{
      abandoned=true;
      clear();
      reject(new Error('M26_INDEXED_DB_BLOCKED'));
    };
  });

  registry.set(registryKey,opening);
  return opening;
}

export function createIndexedDbKeyValueStore({
  dbName=M26_BROWSER_INDEXED_DB_NAME,
  storeName='key_value',
  version=null,
  indexedDBImpl=globalThis.indexedDB,
}={}){
  if(!indexedDBImpl?.open)throw new Error('M26_INDEXED_DB_UNAVAILABLE');
  const resolvedVersion=indexedDbVersion(dbName,version);
  const useCanonicalSharedOpen=
    dbName===M26_BROWSER_INDEXED_DB_NAME&&
    resolvedVersion===M26_BROWSER_INDEXED_DB_SCHEMA_VERSION;
  let databasePromise;

  async function open(){
    let db;

    if(useCanonicalSharedOpen){
      const shared=openCanonicalIndexedDb({
        indexedDBImpl,
        dbName,
        version:resolvedVersion,
      });
      if(shared)db=await shared;
    }

    if(!db){
      if(!databasePromise){
        databasePromise=new Promise((resolve,reject)=>{
          let abandoned=false;
          const request=indexedDBImpl.open(dbName,resolvedVersion);
          request.onupgradeneeded=()=>{
            indexedDbUpgradeStores(request.result,dbName,storeName);
          };
          request.onsuccess=()=>{
            const opened=request.result;
            if(abandoned){opened.close();return;}
            opened.onversionchange=()=>{
              databasePromise=null;
              opened.close();
            };
            resolve(opened);
          };
          request.onerror=()=>{
            if(abandoned)return;
            databasePromise=null;
            reject(request.error||new Error('M26_INDEXED_DB_OPEN_FAILED'));
          };
          request.onblocked=()=>{
            if(abandoned)return;
            abandoned=true;
            databasePromise=null;
            reject(new Error('M26_INDEXED_DB_BLOCKED'));
          };
        });
      }
      db=await databasePromise;
    }

    if(!db.objectStoreNames.contains(storeName)){
      throw new Error('M26_INDEXED_DB_STORE_MISSING');
    }
    return db;
  }
  async function transaction(mode,operation,signal){
    const db=await open();
    if(signal?.aborted)throw new Error('M26_PRIMARY_STORAGE_TIMEOUT');
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(storeName,mode);const store=tx.objectStore(storeName);let result;
      const abort=()=>{try{tx.abort();}catch{}};
      const clean=()=>signal?.removeEventListener('abort',abort);
      const fail=error=>{clean();reject(error);};
      tx.onerror=()=>fail(tx.error||new Error('M26_INDEXED_DB_TRANSACTION_FAILED'));
      tx.onabort=()=>fail(tx.error||new Error('M26_INDEXED_DB_TRANSACTION_ABORTED'));
      tx.oncomplete=()=>{clean();resolve(result);};
      signal?.addEventListener('abort',abort,{once:true});
      try{result=operation(store,resolve,fail);}catch(error){abort();fail(error);}
    });
  }
  function assertReadLive(signal){if(signal?.aborted)throw new Error('M26_PRIMARY_STORAGE_TIMEOUT');}
  async function cancellableRead(tx,signal,operation){
    if(!signal)return operation();
    let rejectCancellation;
    const cancelled=new Promise((_,reject)=>{rejectCancellation=reject;});
    const abort=()=>{
      try{tx.abort();}catch{}
      rejectCancellation(new Error('M26_PRIMARY_STORAGE_TIMEOUT'));
    };
    signal.addEventListener('abort',abort,{once:true});
    try{assertReadLive(signal);return await Promise.race([operation(),cancelled]);}
    finally{signal.removeEventListener('abort',abort);}
  }
  function requestResult(request){return new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(clone(request.result));request.onerror=()=>reject(request.error||new Error('M26_INDEXED_DB_REQUEST_FAILED'));});}
  return Object.freeze({
    async get(key,{signal}={}){const db=await open();assertReadLive(signal);const tx=db.transaction(storeName,'readonly');return cancellableRead(tx,signal,()=>requestResult(tx.objectStore(storeName).get(String(key))));},
    async set(key,value,{signal}={}){const payload=clone(value);await transaction('readwrite',(store,resolve,reject)=>{const request=store.put(payload,String(key));request.onerror=()=>reject(request.error);request.onsuccess=()=>{};},signal);return clone(value);},
    async remove(key,{signal}={}){await transaction('readwrite',(store,resolve,reject)=>{const request=store.delete(String(key));request.onerror=()=>reject(request.error);request.onsuccess=()=>{};},signal);},
    async setIfEqual(key,expected,value,{signal}={}){
      const logical=String(key),snapshot=clone(expected),payload=clone(value);
      const outcome=await transaction('readwrite',store=>{
        const result={written:false};const read=store.get(logical);
        read.onsuccess=()=>{
          if(!sameRecord(read.result,snapshot))return;
          const put=store.put(payload,logical);put.onsuccess=()=>{result.written=true;};
        };
        return result;
      },signal);
      return outcome.written;
    },
    async removeIfEqual(key,expected,{signal}={}){
      const logical=String(key),snapshot=clone(expected);
      // Comparison and deletion share the same readwrite transaction. Return
      // success only after commit, not when the delete request succeeds.
      const outcome=await transaction('readwrite',(store)=>{
        const result={removed:false};const read=store.get(logical);
        read.onsuccess=()=>{
          if(read.result===undefined||!sameRecord(read.result,snapshot))return;
          const del=store.delete(logical);del.onsuccess=()=>{result.removed=true;};
        };
        return result;
      },signal);
      return outcome.removed;
    },
    // Compare both records in the same transaction: a concurrent first
    // archive cannot change the key proof between validation and a new save.
    async setIfEqualGuarded(key,expected,value,guardKey,guardExpected,{signal}={}){
      const logical=String(key),guard=String(guardKey),snapshot=clone(expected),proof=clone(guardExpected),payload=clone(value);
      if(logical===guard)return false;
      const outcome=await transaction('readwrite',store=>{
        const result={written:false};const read=store.get(guard);
        read.onsuccess=()=>{
          if(!sameRecord(read.result,proof))return;
          const active=store.get(logical);active.onsuccess=()=>{
            if(!sameRecord(active.result,snapshot))return;
            const put=store.put(payload,logical);put.onsuccess=()=>{result.written=true;};
          };
        };return result;
      },signal);return outcome.written;
    },
    // Atomic transfer: a finished checkpoint is never deleted before its
    // history record exists. A conflicting source or destination is untouched.
    async moveIfEqual(from,to,expected,{signal}={}){
      const source=String(from),target=String(to),snapshot=clone(expected);
      if(source===target)return false;
      const outcome=await transaction('readwrite',store=>{
        const result={moved:false};const read=store.get(source);
        read.onsuccess=()=>{
          if(read.result===undefined||!sameRecord(read.result,snapshot))return;
          const existing=store.get(target);
          existing.onsuccess=()=>{
            if(existing.result!==undefined)return;
            const put=store.add(snapshot,target);
            put.onsuccess=()=>{const del=store.delete(source);del.onsuccess=()=>{result.moved=true;};};
          };
        };
        return result;
      },signal);
      return outcome.moved;
    },
    async keys(prefix='',{signal}={}){
      const db=await open();assertReadLive(signal);const tx=db.transaction(storeName,'readonly');return cancellableRead(tx,signal,()=>new Promise((resolve,reject)=>{const store=tx.objectStore(storeName);const out=[];const request=store.openKeyCursor();request.onerror=()=>reject(request.error);request.onsuccess=()=>{const cursor=request.result;if(!cursor){resolve(out.filter((key)=>key.startsWith(String(prefix))).sort(compareKeys));return;}out.push(String(cursor.key));cursor.continue();};}));
    },
    async entries(prefix='',{signal}={}){
      const db=await open(),wanted=String(prefix);assertReadLive(signal);
      const tx=db.transaction(storeName,'readonly'),store=tx.objectStore(storeName);
      // One consistent readonly snapshot instead of one transaction per key.
      // Limit the cursor to the owner namespace when IDBKeyRange is available.
      if(typeof store.openCursor!=='function'){
        const out=[];for(const key of await this.keys(wanted,{signal}))out.push([key,await this.get(key,{signal})]);return out;
      }
      return cancellableRead(tx,signal,()=>new Promise((resolve,reject)=>{
        const out=[];
        const range=wanted&&typeof globalThis.IDBKeyRange?.lowerBound==='function'?globalThis.IDBKeyRange.lowerBound(wanted):undefined;
        const request=store.openCursor(range);
        const fail=()=>reject(request.error||tx.error||new Error('M26_INDEXED_DB_REQUEST_FAILED'));
        request.onerror=fail;tx.onerror=fail;tx.onabort=fail;
        tx.oncomplete=()=>resolve(out.sort((a,b)=>compareKeys(a[0],b[0])));
        request.onsuccess=()=>{
          const cursor=request.result;
          if(!cursor)return;
          const key=String(cursor.key);
          if(key.startsWith(wanted))out.push([key,clone(cursor.value)]);
          else if(range)return;
          cursor.continue();
        };
      }));
    },
    async clear(prefix='',{signal}={}){for(const key of await this.keys(prefix,{signal})){if(signal?.aborted)throw new Error('M26_PRIMARY_STORAGE_TIMEOUT');await this.remove(key,{signal});}},
  });
}

export const M26_BROWSER_PRIMARY_STORAGE_DEADLINE_MS=2000;
export const M26_BROWSER_PRIMARY_STORAGE_RETRY_MS=30_000;

function browserPrimaryDeadline(value){
  const number=Number(value);
  if(!Number.isFinite(number))return M26_BROWSER_PRIMARY_STORAGE_DEADLINE_MS;
  return Math.min(10_000,Math.max(25,Math.trunc(number)));
}

function withBrowserPrimaryDeadline(operation,deadlineMs){
  const controller=new AbortController();
  let timer=null;
  const timeout=new Promise((_,reject)=>{
    timer=globalThis.setTimeout(
      ()=>{reject(new Error('M26_PRIMARY_STORAGE_TIMEOUT'));controller.abort();},
      deadlineMs
    );
  });
  return Promise.race([
    Promise.resolve().then(()=>operation(controller.signal)),
    timeout,
  ]).finally(()=>{
    if(timer!==null)globalThis.clearTimeout(timer);
  });
}

export function createBrowserKeyValueStore(options={}){
  const memory=createMemoryKeyValueStore();
  let session=null,sessionMirrors=null,primary=null;
  let primaryTimedOut=false,primaryRetryAt=0,primaryProbe=null;
  const retryClock=typeof options.primaryRetryClock==='function'?options.primaryRetryClock:()=>globalThis.performance?.now?.()??Date.now();
  const primaryDeadlineMs=browserPrimaryDeadline(options.primaryDeadlineMs);

  try{
    const storage=options.sessionStorageImpl??globalThis.sessionStorage;
    const prefix=options.sessionPrefix||'iberfit:m26:session-kv:';
    session=createWebStorageKeyValueStore({storage,prefix});
    // A separate namespace marks only copies confirmed by IndexedDB.
    // Historical unmarked values may be session-only drafts; do not
    // reinterpret or silently discard them during an app upgrade.
    sessionMirrors=createWebStorageKeyValueStore({
      storage,prefix:'__m26_kv_confirmed_mirror__:'+JSON.stringify(prefix)+':',
    });
  }catch{}

  try{primary=createIndexedDbKeyValueStore(options);}catch{}
  // Explicit in-memory repositories are distinct from browser persistence.
  const deleted=new Set();
  let mutationTail=Promise.resolve();
  function serializeMutation(operation){
    const pending=mutationTail.then(operation);
    mutationTail=pending.catch(()=>{});
    return pending;
  }
  async function sessionAttempt(operation){
    if(!session)return false;
    try{await operation();return true;}catch{return false;}
  }

  async function primaryCall(operation,fallbackValue){
    if(!primary)return fallbackValue;
    // After a timeout, keep the fast fallback during a cooldown. Recovery is
    // demand-driven: no polling, no replay of a timed-out write, no merge.
    // Concurrent callers wait for one bounded probe rather than stampeding IDB.
    if(primaryProbe){await primaryProbe;return primaryCall(operation,fallbackValue);}
    const probing=primaryTimedOut;
    if(probing&&retryClock()<primaryRetryAt)return fallbackValue;
    const attempt=async()=>{
      try{
        const result=await withBrowserPrimaryDeadline(operation,primaryDeadlineMs);
        if(probing){primaryTimedOut=false;primaryRetryAt=0;}
        return result;
      }catch(error){
        if(probing||String(error?.message||'')==='M26_PRIMARY_STORAGE_TIMEOUT'){
          primaryTimedOut=true;
          primaryRetryAt=retryClock()+M26_BROWSER_PRIMARY_STORAGE_RETRY_MS;
        }
        return fallbackValue;
      }
    };
    if(!probing)return attempt();
    const pending=attempt();
    primaryProbe=pending;
    try{return await pending;}
    finally{if(primaryProbe===pending)primaryProbe=null;}
  }

  async function read(key){
    const logical=String(key);
    if(deleted.has(logical))return undefined;
    let fallback,confirmedMirror=false;
    if(session){
      try{
        fallback=await session.get(logical);
        if(fallback!==undefined){
          confirmedMirror=(await sessionMirrors?.get(logical))===true;
          if(!confirmedMirror)return fallback;
        }
      }catch{}
    }
    // A confirmed mirror is not an independent write. A successful
    // canonical read (including absence after a deletion in another tab)
    // takes precedence. On genuine primary failure retain the same-tab
    // recovery path instead of mistaking failure for a missing record.
    const canonical=await primaryCall(async signal=>({value:await primary.get(logical,{signal})}),null);
    return canonical===null?fallback:canonical.value;
  }
  async function retireSessionMirror(logical){
    if(!sessionMirrors)return;
    await sessionMirrors.remove(logical);
    if(await sessionMirrors.get(logical)!==undefined)throw new Error('M26_STORAGE_STALE_COPY');
  }
  async function dropSessionCopy(logical){
    await session.remove(logical);
    if(await session.get(logical)!==undefined)throw new Error('M26_STORAGE_STALE_COPY');
    await retireSessionMirror(logical);
  }
  async function removeCopies(logical){
    const sessionOk=!session||await sessionAttempt(async()=>{
      await dropSessionCopy(logical);
    });
    const primaryOk=!primary||await primaryCall(async signal=>{
      await primary.remove(logical,{signal});
      return (await primary.get(logical,{signal}))===undefined;
    },false);
    if((!session&&!primary)||!sessionOk||!primaryOk)throw new Error('M26_STORAGE_DELETE_UNVERIFIED');
  }
  return Object.freeze({
    async get(key){await mutationTail;return read(key);},
    async set(key,value){
      // Capture the input at invocation, before waiting behind another write.
      // Keep the existing serialized ordering and stale-mirror protocol.
      const logical=String(key),payload=clone(value);
      if(payload===undefined)throw new Error('M26_STORAGE_VALUE_INVALID');
      return serializeMutation(async()=>{
        const sessionOk=await sessionAttempt(async()=>{
          // Clear previous mirror provenance BEFORE storing an independent
          // fallback. A failed/aborted primary write must not hide that draft.
          await retireSessionMirror(logical);
          await session.set(logical,payload);
        });
        const primaryOk=await primaryCall(async signal=>{await primary.set(logical,payload,{signal});return true;},false);
        if(!sessionOk&&!primaryOk)throw new Error('M26_STORAGE_PERSISTENCE_FAILED');
        // When one copy is stale, retire it before reporting success.
        if(!sessionOk&&session&&!await sessionAttempt(()=>dropSessionCopy(logical)))throw new Error('M26_STORAGE_STALE_COPY');
        if(primaryOk&&sessionOk){
          const marked=await sessionAttempt(async()=>{
            await sessionMirrors.set(logical,true);
            if(await sessionMirrors.get(logical)!==true)throw new Error('M26_STORAGE_STALE_COPY');
          });
          // A mirror that cannot be classified cannot safely shadow a
          // confirmed IndexedDB value. Preserve the canonical value.
          if(!marked&&!await sessionAttempt(()=>dropSessionCopy(logical)))throw new Error('M26_STORAGE_STALE_COPY');
        }
        // The independent session fallback is authoritative for this tab.
        // A failed primary put does not establish that the durable record is
        // obsolete: another tab may have committed a newer record meanwhile.
        // Preserve both copies; only an explicit removal or a successful
        // subsequent write may change the primary. Never delete on put failure.
        deleted.delete(logical);
        return clone(payload);
      });
    },
    async remove(key){
      return serializeMutation(async()=>{
        const logical=String(key);
        deleted.add(logical);
        await memory.remove(logical);
        await removeCopies(logical);
        deleted.delete(logical);
      });
    },
    async setIfEqual(key,expected,value,{allowIndependentFallback=false,throwOnUnavailable=false}={}){
      const logical=String(key),snapshot=clone(expected),payload=clone(value);
      if(payload===undefined)throw new Error('M26_STORAGE_VALUE_INVALID');
      return serializeMutation(async()=>{
        let local,mirror=false;
        if(session){try{local=await session.get(logical);mirror=(await sessionMirrors?.get(logical))===true;}catch{if(throwOnUnavailable)throw new Error('M26_STORAGE_PERSISTENCE_FAILED');return false;}}
        // A divergent independent fallback is evidence, not a stale mirror.
        if(local!==undefined&&!mirror&&!sameRecord(local,snapshot))return false;
        if(primary){
          const written=await primaryCall(signal=>primary.setIfEqual(logical,snapshot,payload,{signal}),null);
          if(written!==true){
            // A definitive CAS mismatch is a conflict, never a fallback.
            // Only unknown/unavailable primary permits a same-tab draft, and
            // only from the exact local baseline. Do not remove primary data.
            if(written!==null)return false;
            if(!allowIndependentFallback||!session||!sameRecord(local,snapshot)){if(throwOnUnavailable)throw new Error('M26_STORAGE_PERSISTENCE_FAILED');return false;}
            const saved=await sessionAttempt(async()=>{
              await retireSessionMirror(logical);
              if(!await session.setIfEqual(logical,local,payload)||!sameRecord(await session.get(logical),payload))throw new Error('M26_STORAGE_STALE_COPY');
            });
            if(saved)deleted.delete(logical);
            else if(throwOnUnavailable)throw new Error('M26_STORAGE_PERSISTENCE_FAILED');
            return saved;
          }
          if(session){
            const mirrored=await sessionAttempt(async()=>{
              // Keep confirmed mirror provenance during replacement. If the
              // mirror write fails, the old confirmed copy cannot shadow IDB.
              if(!await session.setIfEqual(logical,local,payload))throw new Error('M26_STORAGE_STALE_COPY');
              await sessionMirrors.set(logical,true);
              if(await sessionMirrors.get(logical)!==true)throw new Error('M26_STORAGE_STALE_COPY');
            });
            // Do not blindly delete a changed fallback after a failed mirror write.
            if(!mirrored)throw new Error('M26_STORAGE_STALE_COPY');
          }
        }else if(!session){if(throwOnUnavailable)throw new Error('M26_STORAGE_PERSISTENCE_FAILED');return false;}
        else if(!await session.setIfEqual(logical,snapshot,payload))return false;
        deleted.delete(logical);return true;
      });
    },
    async removeIfEqual(key,expected){
      const logical=String(key),snapshot=clone(expected);
      return serializeMutation(async()=>{
        // Never remove a newer independent same-tab fallback, nor delete a
        // canonical copy when its transactional comparison is unavailable.
        let local,mirror=false;
        if(session){try{local=await session.get(logical);mirror=(await sessionMirrors?.get(logical))===true;}catch{return false;}}
        if(local!==undefined&&!mirror&&!sameRecord(local,snapshot))return false;
        if(primary){
          const removed=await primaryCall(signal=>primary.removeIfEqual(logical,snapshot,{signal}),false);
          if(!removed)return false;
        }else if(!session)return false;
        if(session&&local!==undefined){
          // Retire the exact mirror we observed (even if older). Do not
          // retire a replacement value or its provenance marker.
          const removed=await sessionAttempt(async()=>{
            if(!await session.removeIfEqual(logical,local))throw new Error('M26_STORAGE_DELETE_UNVERIFIED');
            if(await session.get(logical)===undefined)await retireSessionMirror(logical);
          });
          if(!removed)return false;
        }else if(!primary)return false;
        await memory.removeIfEqual(logical,snapshot);
        deleted.delete(logical);
        return true;
      });
    },
    async keys(prefix=''){
      await mutationTail;
      qaStage('rc64-browser-storage-keys-start');
      let sessionKeys=[];
      if(session){try{sessionKeys=await session.keys(prefix);}catch{}}
      qaStage('rc64-browser-storage-session-keys-ready');
      qaStage('rc64-browser-storage-primary-keys-start');
      const primaryKeys=await primaryCall(signal=>primary.keys(prefix,{signal}),null);
      qaStage('rc64-browser-storage-primary-keys-ready');
      let mirrors=new Set();
      if(primaryKeys!==null&&sessionMirrors){try{mirrors=new Set(await sessionMirrors.keys(prefix));}catch{}}
      const memoryKeys=await memory.keys(prefix);
      qaStage('rc64-browser-storage-memory-keys-ready');
      const eligibleSessionKeys=sessionKeys.filter(key=>!mirrors.has(key));
      const keys=[...new Set([...eligibleSessionKeys,...(primaryKeys||[]),...memoryKeys])].filter(key=>!deleted.has(key)).sort(compareKeys);
      qaStage('rc64-browser-storage-keys-ready');
      return keys;
    },
    async entries(prefix=''){
      qaStage('rc64-browser-storage-entries-start');
      await mutationTail;
      // Read each backing store once; keep the established session-first
      // precedence and same-tab fallback when IndexedDB is unavailable.
      let sessionEntries=[];
      qaStage('rc64-browser-storage-keys-start');
      if(session){try{sessionEntries=await session.entries(prefix);}catch{}}
      qaStage('rc64-browser-storage-session-keys-ready');
      qaStage('rc64-browser-storage-primary-keys-start');
      const primaryEntries=await primaryCall(signal=>primary.entries(prefix,{signal}),null);
      qaStage('rc64-browser-storage-primary-keys-ready');
      qaStage('rc64-browser-storage-memory-keys-ready');
      qaStage('rc64-browser-storage-keys-ready');
      qaStage('rc64-browser-storage-entry-keys-ready');
      const merged=new Map(primaryEntries||[]);
      let mirrors=new Set();
      if(primaryEntries!==null&&sessionMirrors){try{mirrors=new Set(await sessionMirrors.keys(prefix));}catch{}}
      for(const [key,value] of sessionEntries){
        if(mirrors.has(key))continue;
        if(value!==undefined||!merged.has(key))merged.set(key,value);
      }
      const out=[...merged].filter(([key])=>!deleted.has(key)).sort((a,b)=>compareKeys(a[0],b[0]));
      qaStage('rc64-browser-storage-entries-ready');
      return out;
    },
    async clear(prefix=''){
      return serializeMutation(async()=>{
        const wanted=String(prefix);
        let sessionOk=!session,primaryOk=!primary;
        if(session)sessionOk=await sessionAttempt(async()=>{
          for(const key of await session.keys(wanted))deleted.add(key);
          await session.clear(wanted);
          if((await session.keys(wanted)).length)throw new Error('M26_STORAGE_DELETE_UNVERIFIED');
          await sessionMirrors?.clear(wanted);
        });
        if(primary)primaryOk=await primaryCall(async signal=>{
          for(const key of await primary.keys(wanted,{signal}))deleted.add(key);
          await primary.clear(wanted,{signal});
          return (await primary.keys(wanted,{signal})).length===0;
        },false);
        await memory.clear(wanted);
        if((!session&&!primary)||!sessionOk||!primaryOk)throw new Error('M26_STORAGE_DELETE_UNVERIFIED');
        for(const key of deleted)if(key.startsWith(wanted))deleted.delete(key);
      });
    },
  });
}
