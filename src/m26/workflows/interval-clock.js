// Local pacing clock. It is deliberately not an execution result, restUntil,
// prescription or server event. Every phase is computed from one monotonic
// anchor, so ticks never accumulate drift or fabricate completed sets.
export const PACING_MODES=Object.freeze(['emom','tabata','custom']);
const MAX_DURATION_MS=120*60*1000;
function integer(value,min,max){
  if(typeof value==='string'&&!/^\d+$/.test(value.trim()))return null;
  if(!['string','number'].includes(typeof value))return null;
  const n=Number(value);
  return Number.isSafeInteger(n)&&n>=min&&n<=max?n:null;
}
function time(at){
  if(typeof at!=='number'||!Number.isFinite(at)||at<0)throw new Error('M26_INTERVAL_CLOCK_INVALID_TIME');
  return at;
}
export function intervalClockConfig(input={}){
  const mode=input.mode;
  if(!PACING_MODES.includes(mode))return null;
  const rounds=mode==='tabata'?8:integer(input.rounds,1,60);
  if(rounds===null)return null;
  const workSeconds=mode==='emom'?60:mode==='tabata'?20:integer(input.workSeconds,5,600);
  const restSeconds=mode==='emom'?0:mode==='tabata'?10:integer(input.restSeconds,0,600);
  if(workSeconds===null||restSeconds===null)return null;
  const roundMs=(workSeconds+restSeconds)*1000,totalMs=roundMs*rounds;
  if(totalMs>MAX_DURATION_MS)return null;
  return Object.freeze({mode,rounds,workSeconds,restSeconds,roundMs,totalMs});
}
function stateWith(state,patch){return Object.freeze({...state,...patch});}
export function startIntervalClock(input,at){
  const config=intervalClockConfig(input);
  if(!config)throw new Error('M26_INTERVAL_CLOCK_INVALID_CONFIG');
  return Object.freeze({config,status:'running',elapsedMs:0,anchorMs:time(at),recoveryRound:null,suspendReason:null});
}
export function intervalClockElapsed(state,at){
  const now=time(at);
  if(!state)return 0;
  const {config,elapsedMs,anchorMs,status}=state;
  return Math.min(config.totalMs,Math.max(0,elapsedMs+(status==='running'?Math.max(0,now-anchorMs):0)));
}
export function intervalClockView(state,at){
  if(!state)return null;
  const {config}=state,elapsed=intervalClockElapsed(state,at);
  const finished=elapsed>=config.totalMs;
  const round=finished?config.rounds:Math.floor(elapsed/config.roundMs)+1;
  const offset=finished?config.roundMs:elapsed%config.roundMs;
  const phase=finished?'finished':config.mode==='emom'
    ?state.recoveryRound===round?'recovery':'window'
    :offset>=config.workSeconds*1000?'recovery':'work';
  const end=finished?offset:config.mode==='emom'||phase==='recovery'?config.roundMs:config.workSeconds*1000;
  const status=finished?'finished':state.status;
  return Object.freeze({
    status,phase,round,rounds:config.rounds,elapsedMs:elapsed,
    remainingSeconds:finished?0:Math.ceil((end-offset)/1000),
    totalRemainingSeconds:Math.ceil((config.totalMs-elapsed)/1000),
    elapsedWindows:finished?config.rounds:round-1,
    progress:Math.round(elapsed/config.totalMs*100),
    canMarkRecovery:status==='running'&&config.mode==='emom'&&phase==='window',
    suspendReason:state.suspendReason,
  });
}
export function settleIntervalClock(state,at){
  if(!state)return null;
  if(state.status!=='finished'&&intervalClockElapsed(state,at)>=state.config.totalMs)
    return stateWith(state,{status:'finished',elapsedMs:state.config.totalMs,anchorMs:null,suspendReason:null});
  return state;
}
export function pauseIntervalClock(state,at,reason='manual'){
  const current=settleIntervalClock(state,at);
  if(current?.status!=='running')return current;
  return stateWith(current,{status:'paused',elapsedMs:intervalClockElapsed(current,at),anchorMs:null,suspendReason:reason==='suspended'?'suspended':'manual'});
}
export function resumeIntervalClock(state,at){
  if(state?.status!=='paused')return state;
  return stateWith(state,{status:'running',anchorMs:time(at),suspendReason:null});
}
export function markIntervalRecovery(state,at){
  const current=settleIntervalClock(state,at),view=intervalClockView(current,at);
  if(!view?.canMarkRecovery)return current;
  return stateWith(current,{recoveryRound:view.round});
}
export function intervalTimeText(seconds){
  const n=integer(seconds,0,7200);
  if(n===null)return '—';
  return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
}
