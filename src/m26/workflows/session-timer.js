const MAX_ACCUMULATED_MS=365*24*60*60*1000;
function finiteAt(value=Date.now()){const n=value instanceof Date?value.getTime():Number(value);if(!Number.isFinite(n)||n<0)throw new Error('M26_TIMER_AT_INVALID');return n;}
function asMs(value){if(value===null||value===undefined||value==='')return null;const ms=value instanceof Date?value.getTime():new Date(value).getTime();return Number.isFinite(ms)?ms:null;}
function iso(ms){return new Date(finiteAt(ms)).toISOString();}
function accumulated(value){const n=Number(value);return Number.isFinite(n)?Math.max(0,Math.min(n,MAX_ACCUMULATED_MS)):0;}
export function executionElapsedMs(execution,at=Date.now()){
  const base=accumulated(execution?.accumulatedActiveMs);
  if(execution?.status!=='active'||!execution?.activeSince)return base;
  const start=asMs(execution.activeSince);if(start===null)return base;
  const current=finiteAt(at);return Math.min(MAX_ACCUMULATED_MS,base+Math.max(0,current-start));
}
export function freezeExecutionClock(execution,at=Date.now()){
  if(!execution||typeof execution!=='object')throw new Error('M26_EXECUTION_REQUIRED');
  execution.accumulatedActiveMs=executionElapsedMs(execution,at);execution.activeSince=null;return execution;
}
export function resumeExecutionClock(execution,at=Date.now()){
  if(!execution||typeof execution!=='object')throw new Error('M26_EXECUTION_REQUIRED');
  execution.accumulatedActiveMs=accumulated(execution.accumulatedActiveMs);
  if(asMs(execution.activeSince)===null)execution.activeSince=iso(at);
  return execution;
}
export function restRemainingSeconds(execution,at=Date.now()){
  const until=asMs(execution?.restUntil);if(until===null)return 0;
  return Math.max(0,Math.ceil((until-finiteAt(at))/1000));
}

// Presentation-only fraction from the same canonical rest deadline as the timer.
// Old/recovered executions without verifiable start evidence keep numeric seconds.
export function restCountdownProgress(execution,at=Date.now()){
  if(execution?.status!=='active'||!Array.isArray(execution.events))return null;
  const deadline=asMs(execution.restUntil);
  if(deadline===null)return null;
  const current=finiteAt(at);
  const adjustments=[];
  let start=null,expected=null;
  // Bound work even if long historical sessions carry many events.
  for(let i=execution.events.length-1;i>=Math.max(0,execution.events.length-128);i--){
    const event=execution.events[i];
    if(event?.type==='REST_ADJUSTED'){
      const stamp=asMs(event.at),delta=event.payload?.deltaSeconds;
      if(stamp===null||typeof delta!=='number'||!Number.isFinite(delta))return null;
      adjustments.push({stamp,delta});
    }else if(event?.type==='REST_STARTED'){
      const stamp=asMs(event.at),seconds=event.payload?.seconds;
      if(stamp===null||typeof seconds!=='number'||!Number.isFinite(seconds)||seconds<=0||seconds>3600)return null;
      start=stamp;
      expected=start+seconds*1000;
      break;
    }
  }
  if(start===null||start>current||deadline<=start)return null;
  let previous=start;
  for(const {stamp,delta} of adjustments.reverse()){
    if(stamp<previous||stamp>current)return null;
    expected=Math.max(stamp,Math.min(stamp+3600000,expected+delta*1000));
    previous=stamp;
  }
  // Event timestamps can be recorded a few milliseconds after the deadline
  // mutation. Reject non-matching evidence rather than guessing a duration.
  if(Math.abs(expected-deadline)>1000)return null;
  return Math.round(Math.max(0,Math.min(1,(deadline-current)/(deadline-start)))*100);
}

export function recoverExecutionTimers(execution,at=Date.now()){
  if(!execution||typeof execution!=='object')throw new Error('M26_EXECUTION_REQUIRED');
  const current=finiteAt(at);execution.accumulatedActiveMs=accumulated(execution.accumulatedActiveMs);
  const rest=asMs(execution.restUntil);
  execution.restUntil=execution.status==='active'&&rest!==null?iso(rest):null;
  if(execution.status==='active'){
    if(asMs(execution.activeSince)===null)execution.activeSince=iso(current);
    else execution.activeSince=iso(asMs(execution.activeSince));
  }else execution.activeSince=null;
  execution.recoveredAt=iso(current);return execution;
}
export function formatDuration(ms){const total=Math.max(0,Math.floor(accumulated(ms)/1000));const minutes=Math.floor(total/60);const seconds=total%60;return `${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`;}
// Shared predicate for scheduling and firing a Coach-only rest transition.
export function coachRestTransitionEligible(context,{hidden=false,busy=false}={}){
  const role=String(context?.actor?.role||'').trim().toLowerCase();
  const execution=context?.execution;
  return !hidden&&!busy&&['coach','entrenador'].includes(role)&&
    execution?.status==='active'&&execution?.syncStatus==='clean'&&
    !execution.reviewingHistory&&!execution.pendingOperationIds?.length;
}
