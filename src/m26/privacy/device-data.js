import {evidenceNumber} from '../domain/evidence-signal.js';

const EMPTY_TELEMETRY=Object.freeze({
  totalCount:0,
  pendingCount:0,
  terminalCount:0,
  dueCount:0,
});

function count(value){return evidenceNumber(value,{min:0,integer:true});}
function safeCount(value){return count(value)??0;}
function safeFailureCode(error,fallback){
  const code=String(error?.code||error?.message||'');
  return /^M26_[A-Z0-9_]{1,100}$/u.test(code)?code:fallback;
}
function availableMethod(target,name){
  return typeof target?.[name]==='function'?()=>target[name]():null;
}

async function inspect(label,fn,fallback,failures,validate=Array.isArray){
  try{
    const value=await fn();
    if(!validate(value))throw new Error('M26_DEVICE_INSPECTION_INVALID_RESULT');
    return value;
  }catch(error){
    failures.push(Object.freeze({
      source:label,
      code:safeFailureCode(error,'M26_DEVICE_DATA_INSPECTION_FAILED'),
    }));
    return fallback;
  }
}

export async function inspectOwnerDeviceData({
  operations,
  drafts,
  recovery,
  telemetry,
  wearables,
  sessionTemplates,
  encryptedRecovery,
  ordinaryJournal,
}={}){
  const failures=[];

  const operationRows=await inspect(
    'operations',
    ()=>operations?.list?.()??Promise.reject(new Error('M26_DEVICE_OPERATIONS_INSPECT_UNAVAILABLE')),
    [],
    failures
  );
  const draftRows=await inspect(
    'drafts',
    ()=>drafts?.list?.()??Promise.reject(new Error('M26_DEVICE_DRAFTS_INSPECT_UNAVAILABLE')),
    [],
    failures
  );
  const recoveryRows=await inspect(
    'recovery',
    async()=>{
      const rows=await (recovery?.list?.({includeSettled:true})??Promise.reject(new Error('M26_DEVICE_RECOVERY_INSPECT_UNAVAILABLE')));
      const conflicts=typeof recovery?.listConflicts==='function'?await recovery.listConflicts():[];
      if(!Array.isArray(rows)||!Array.isArray(conflicts))throw new Error('M26_DEVICE_INSPECTION_INVALID_RESULT');
      return [...rows,...conflicts];
    },
    [],
    failures
  );
  // Optional until the encrypted archive is mounted. A locked ciphertext
  // cannot yield a trustworthy count; warn instead of claiming zero drafts.
  if(encryptedRecovery!==undefined){
    const pending=await inspect('encryptedRecovery',
      ()=>encryptedRecovery?.inspectPending?.()??Promise.reject(new Error('M26_DEVICE_ENCRYPTED_RECOVERY_INSPECT_UNAVAILABLE')),
      null,failures,value=>typeof value?.present==='boolean'&&value.countKnown===!value.present);
    if(pending?.present)failures.push(Object.freeze({source:'encryptedRecovery',code:'M26_DEVICE_ENCRYPTED_RECOVERY_COUNT_UNKNOWN'}));
  }
  if(ordinaryJournal!==undefined){
    const pending=await inspect('ordinaryJournal',
      ()=>ordinaryJournal?.inspectPending?.()??Promise.reject(new Error('M26_DEVICE_ORDINARY_JOURNAL_INSPECT_UNAVAILABLE')),
      null,failures,value=>typeof value?.present==='boolean'&&value.countKnown===false);
    if(pending)failures.push(Object.freeze({source:'ordinaryJournal',code:'M26_DEVICE_ORDINARY_JOURNAL_COUNT_UNKNOWN'}));
  }
  const telemetrySummary=await inspect(
    'telemetry',
    ()=>telemetry?.summary?.()??Promise.reject(new Error('M26_DEVICE_TELEMETRY_INSPECT_UNAVAILABLE')),
    EMPTY_TELEMETRY,
    failures,
    value=>value!==null&&typeof value==='object'&&count(value.totalCount)!==null
      &&['pendingCount','terminalCount','dueCount'].every(key=>value[key]===undefined||count(value[key])!==null)
  );
  const wearablePending=await inspect(
    'wearables',
    ()=>wearables?.pendingCount?.()??Promise.reject(new Error('M26_DEVICE_WEARABLE_INSPECT_UNAVAILABLE')),
    0,
    failures,
    value=>count(value)!==null
  );
  const templateRows=await inspect(
    'sessionTemplates',
    async()=>sessionTemplates?.list?.()??Promise.reject(new Error('M26_DEVICE_TEMPLATES_INSPECT_UNAVAILABLE')),
    [],
    failures
  );

  const operationCount=Array.isArray(operationRows)?operationRows.length:0;
  const draftCount=Array.isArray(draftRows)?draftRows.length:0;
  const recoveryCount=Array.isArray(recoveryRows)?recoveryRows.length:0;
  const telemetryTotal=safeCount(telemetrySummary?.totalCount);
  const telemetryPending=safeCount(telemetrySummary?.pendingCount);
  const telemetryTerminal=safeCount(telemetrySummary?.terminalCount);
  const wearablePendingCount=safeCount(wearablePending);
  const templateCount=Array.isArray(templateRows)?templateRows.length:0;

  const atRiskCount=
    operationCount+
    draftCount+
    recoveryCount+
    telemetryTotal+
    wearablePendingCount;

  return Object.freeze({
    operationCount,
    draftCount,
    recoveryCount,
    telemetryTotal,
    telemetryPending,
    telemetryTerminal,
    wearablePendingCount,
    templateCount,
    atRiskCount,
    knownLocalCount:atRiskCount+templateCount,
    inspectionFailures:Object.freeze([...failures]),
    inspectionComplete:failures.length===0,
  });
}

export function ownerDeviceClearPrompt(summary={}){
  const atRisk=safeCount(summary.atRiskCount);
  const failures=Array.isArray(summary.inspectionFailures)
    ?summary.inspectionFailures.length
    :0;

  const base=
    'Los datos que ya están guardados en IBERFIT no se eliminarán. '+
    'Esta acción solo borra los datos locales de esta cuenta en este dispositivo.';

  if(failures||summary.inspectionComplete===false){
    return (
      'No se pudo comprobar por completo si existen datos pendientes de sincronización. '+
      'Si continúas, algunos datos locales podrían perderse de forma permanente. '+
      `${base} ¿Cerrar sesión y borrar los datos de este dispositivo?`
    );
  }

  if(atRisk>0){
    return (
      `Hay ${atRisk} elemento${atRisk===1?'':'s'} local${atRisk===1?'':'es'} `+
      'que pueden no estar sincronizados o confirmados. Si continúas, podrían perderse de forma permanente. '+
      `${base} ¿Cerrar sesión y borrar los datos de este dispositivo?`
    );
  }

  return `${base} ¿Cerrar sesión y borrar los datos de este dispositivo?`;
}

async function clearTarget(name,fn,results,failures){
  try{
    if(typeof fn!=='function'){
      throw new Error('M26_DEVICE_CLEAR_TARGET_UNAVAILABLE');
    }
    const value=await fn();
    if(value===false){
      throw new Error('M26_DEVICE_CLEAR_NOT_CONFIRMED');
    }
    results.push(name);
  }catch(error){
    failures.push(Object.freeze({
      source:name,
      code:safeFailureCode(error,'M26_DEVICE_CLEAR_FAILED'),
    }));
  }
}

export async function clearOwnerDeviceData({
  operations,
  drafts,
  recovery,
  telemetry,
  wearables,
  sessionTemplates,
  productivity,
  clearPreferences,
  encryptedRecovery,
  ordinaryJournal,
  isCurrent=()=>true,
}={}){
  const cleared=[];
  const failures=[];

  const targets=[
    ['operations',availableMethod(operations,'clearOwner')],
    ['drafts',availableMethod(drafts,'clearOwner')],
    ['recovery',availableMethod(recovery,'clearOwner')],
    ['telemetry',availableMethod(telemetry,'clearOwner')],
    ['wearables',availableMethod(wearables,'clearOwner')],
    ['sessionTemplates',availableMethod(sessionTemplates,'clearOwner')],
    ['productivity',availableMethod(productivity,'clearOwner')],
    ['preferences',clearPreferences],
  ];

  if(encryptedRecovery!==undefined)targets.push(['encryptedRecovery',availableMethod(encryptedRecovery,'clearOwner')]);

  const scopeCurrent=()=>{
    try{if(isCurrent()===true)return true;}catch{}
    failures.push(Object.freeze({source:'owner',code:'M26_DEVICE_CLEAR_OWNER_CHANGED'}));
    return false;
  };
  // Do not partially erase other recovery data when ordinary journal safety
  // is unresolved. A staged adapter always refuses generic destructive cleanup.
  if(ordinaryJournal!==undefined){
    if(scopeCurrent())await clearTarget('ordinaryJournal',availableMethod(ordinaryJournal,'clearOwner'),cleared,failures);
    if(failures.length)return Object.freeze({ok:false,attempted:1,cleared:Object.freeze(cleared),failures:Object.freeze(failures)});
  }
  for(const [name,fn] of targets){
    if(!scopeCurrent())break;
    await clearTarget(name,fn,cleared,failures);
  }
  if(!failures.some(failure=>failure.code==='M26_DEVICE_CLEAR_OWNER_CHANGED'))scopeCurrent();

  return Object.freeze({
    ok:failures.length===0,
    attempted:targets.length+(ordinaryJournal!==undefined?1:0),
    cleared:Object.freeze(cleared),
    failures:Object.freeze(failures),
  });
}
