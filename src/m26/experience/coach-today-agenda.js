// Coach Hoy uses the canonical, bounded upcoming projection as positive evidence.
// Its absence is NOT proof that another appointment has elapsed.
const id=value=>typeof value==='string'?value.trim():'';
// Legacy presentation projections may carry the canonical English status
// in status instead of statusRaw. An explicit raw status always wins.
const confirmed=item=>['confirmada','confirmed'].includes(String(item?.statusRaw??item?.status??'').trim().toLowerCase());

function sameAppointment(today,future){
  if(!id(today?.id)||id(today.id)!==id(future?.id))return false;
  if(!confirmed(today)||!confirmed(future))return false;
  const client=id(today.clientId),session=id(today.sessionId);
  if(client!==id(future.clientId)||session!==id(future.sessionId))return false;
  // Older Coach views omit both client IDs but retain the same bound session.
  // Preserve that existing navigation contract; the start gateway still
  // resolves and authorizes the actual session. Never accept a one-sided ID.
  if(!client&&!session)return false;
  // Compact canonical projections expose date and revision. Never let
  // a contradictory occurrence promote a start action.
  if((today.date!=null||future.date!=null)&&today.date!==future.date)return false;
  if((today.revision!=null||future.revision!=null)&&today.revision!==future.revision)return false;
  return true;
}

export function projectCoachTodayAgenda(appointments=[],upcoming=[]){
  const list=Array.isArray(appointments)?appointments:[];
  const future=Array.isArray(upcoming)?upcoming:[];
  const byId=new Map();
  for(const item of list){
    const key=id(item?.id);
    if(!key)continue;
    // Duplicate identifiers retain all records for inspection but are
    // not sufficient evidence to advertise an executable occurrence.
    byId.set(key,byId.has(key)?null:item);
  }
  const futureCounts=new Map();
  for(const item of future){
    const key=id(item?.id);
    if(key)futureCounts.set(key,(futureCounts.get(key)||0)+1);
  }
  const prioritized=[];
  const known=new Set();
  for(const item of future){
    const key=id(item?.id);
    const today=byId.get(key);
    if(futureCounts.get(key)!==1||!today||!sameAppointment(today,item))continue;
    prioritized.push(today);
    known.add(today);
  }
  return Object.freeze({
    next:prioritized[0]||null,
    nextOutsideToday:future.find(item=>{
      const key=id(item?.id);
      return Boolean(key&&id(item.clientId)&&confirmed(item)&&!byId.has(key)&&futureCounts.get(key)===1);
    })||null,
    ordered:Object.freeze([...prioritized,...list.filter(item=>!known.has(item))]),
    canStart:item=>known.has(item)&&Boolean(id(item.sessionId)),
  });
}
