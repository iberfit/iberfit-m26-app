// Local presentation clock for timed IRI protocols. No result is persisted or
// validated by the clock itself. Measure elapsed time, not browser callbacks.
export function createIriCountdown({durationSeconds,now=()=>globalThis.performance?.now?.()??Date.now(),schedule=(fn)=>setInterval(fn,250),cancel=(id)=>clearInterval(id),isCurrent=()=>true,onSecond=()=>{},onComplete=()=>{}}={}){
  if(![60,180].includes(durationSeconds))throw new Error('M26_IRI_TIMER_DURATION_INVALID');
  let remainingMs=durationSeconds*1000,startedAt=null,handle=null,generation=0,finished=false,retired=false;
  let lastSecond=durationSeconds;
  function clear(){generation++;if(handle!==null)cancel(handle);handle=null;startedAt=null;}
  function sample(){
    if(startedAt===null)return remainingMs;
    return Math.max(0,remainingMs-Math.max(0,now()-startedAt));
  }
  function refresh({announce=true,freeze=false}={}){
    if(retired||finished||startedAt===null)return false;
    if(!isCurrent()){stop();return false;}
    const left=sample(),second=Math.ceil(left/1000);
    if(second!==lastSecond){lastSecond=second;onSecond(second,{announce});}
    if(left===0){remainingMs=0;finished=true;clear();onComplete();return false;}
    if(freeze){remainingMs=left;clear();}
    return true;
  }
  function start(){
    if(retired||finished||startedAt!==null||!isCurrent())return false;
    startedAt=now();const ticket=++generation;
    handle=schedule(()=>{if(ticket===generation)refresh();});return true;
  }
  function pause(){
    return refresh({announce:false,freeze:true});
  }
  function stop(){retired=true;clear();}
  return Object.freeze({start,pause,stop,refresh,get running(){return startedAt!==null;},get completed(){return finished;},get retired(){return retired;},get remainingSeconds(){return Math.ceil(sample()/1000);}});
}
