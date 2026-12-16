// Serialize encrypted checkpoints. Never silently overwrite a competing tab or
// report a volatile checkpoint as durable. Only the latest pending snapshot is
// retained; no per-sample writes, no remote traffic.
export function createFreeActivityPersistence({repository,onStatus=()=>{}}={}){
  if(!['load','save','discard','destroy'].every(k=>typeof repository?.[k]==='function'))throw Error('M26_FREE_PERSISTENCE_CONFIG');
  let handle=null,loaded=false,dead=false,failed=false,queued=null,flight=null,loading=false,discarding=false,terminalQueued=false,running=false,lastAccepted=null;
  const notify=(state)=>{if(!dead)try{onStatus(state);}catch{}};
  function assertReady(){if(dead||!loaded||discarding)throw Error('M26_FREE_PERSISTENCE_NOT_READY');}
  async function load(){if(dead||loaded||loading)throw Error('M26_FREE_PERSISTENCE_NOT_READY');loading=true;
    try{const value=await repository.load();if(dead)throw Error('M26_FREE_PERSISTENCE_RETIRED');handle=value;lastAccepted=value?.checkpoint??null;terminalQueued=value?.checkpoint?.phase==='finished';loaded=true;notify(value?'saved':'ready');if(dead)throw Error('M26_FREE_PERSISTENCE_RETIRED');return value?.checkpoint??null;}
    finally{loading=false;}}
  function pump(){if(dead||failed||running||!queued)return;running=true;
    // Publish the in-flight barrier BEFORE calling observers: a synchronous
    // observer may flush or retire the account from inside notify('saving').
    let settle;const barrier=new Promise(resolve=>{settle=resolve;});flight=barrier;
    void (async()=>{while(queued&&!dead&&!failed){const value=queued;queued=null;notify('saving');if(dead)return;try{
      const next=await repository.save(value,handle);if(dead)return;handle=next;notify(queued?'saving':'saved');
    }catch{if(dead)return;queued=queued??value;failed=true;notify('error');}}})().finally(()=>{flight=null;running=false;if(!dead&&!failed&&queued)pump();settle();});}
  function save(value){assertReady();if(terminalQueued)return false;if(lastAccepted&&(value?.id!==lastAccepted.id||value.capturedAt<lastAccepted.capturedAt||value.activeMs<lastAccepted.activeMs||value.distance<lastAccepted.distance||value.hrCount<lastAccepted.hrCount||value.sets?.length<lastAccepted.sets?.length))throw Error('M26_FREE_PERSISTENCE_STALE');lastAccepted=value;if(value?.phase==='finished')terminalQueued=true;queued=value;pump();return true;}
  async function flush(){assertReady();while(flight)await flight;assertReady();if(failed||queued)throw Error('M26_FREE_PERSISTENCE_UNSAVED');return handle?.checkpoint??null;}
  function retry(){assertReady();if(!failed)return false;failed=false;pump();return true;}
  async function discard({confirmed=false}={}){assertReady();if(confirmed!==true)throw Error('M26_FREE_PERSISTENCE_CONFIRMATION');discarding=true;
    try{while(flight)await flight;if(dead||failed||queued||!handle)throw Error('M26_FREE_PERSISTENCE_UNSAVED');await repository.discard(handle,{confirmed:true});if(dead)return false;handle=null;lastAccepted=null;terminalQueued=false;notify('ready');return true;}
    finally{discarding=false;}}
  const historyAvailable=typeof repository.archive==='function'&&typeof repository.history==='function';
  async function archive(){assertReady();discarding=true;
    try{while(flight)await flight;if(dead||failed||queued||handle?.checkpoint?.phase!=='finished')throw Error('M26_FREE_PERSISTENCE_UNSAVED');
      if(await repository.archive(handle)!==true)throw Error('M26_FREE_PERSISTENCE_ARCHIVE_FAILED');if(dead)return false;
      handle=null;lastAccepted=null;terminalQueued=false;notify('ready');return true;
    }finally{discarding=false;}}
  async function history(){assertReady();const rows=await repository.history();assertReady();return rows;}
  return Object.freeze({load,save,flush,retry,discard,...(historyAvailable?{archive,history}:{}),get failed(){return failed;},destroy(){dead=true;queued=null;handle=null;repository.destroy();return flight??Promise.resolve();}});
}
