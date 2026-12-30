const reviewable=record=>
  record?.status==='rejected'||record?.status==='conflict';

export async function discardSelectedOperations({
  repository,
  selectedIds,
  confirmSelection,
  isCurrent=()=>true
}){
  if(typeof repository?.list!=='function'||
     typeof repository?.removeIfEqual!=='function'||
     typeof confirmSelection!=='function'){
    throw new Error('M26_BULK_RESOLUTION_DEPENDENCIES_REQUIRED');
  }

  const ids=[...new Set(
    Array.isArray(selectedIds)
      ?selectedIds.filter(id=>typeof id==='string'&&id.length>0)
      :[]
  )];

  const result={
    requested:ids.length,
    discarded:0,
    preserved:0,
    failed:0,
    cancelled:false,
    retired:false
  };

  function finish(){
    result.preserved=result.requested-result.discarded;
    return Object.freeze({...result});
  }

  if(!isCurrent()){
    result.retired=true;
    return finish();
  }

  if(!ids.length)return finish();

  const records=await repository.list();

  if(!isCurrent()){
    result.retired=true;
    return finish();
  }

  const snapshots=[];

  for(const id of ids){
    const matches=records.filter(record=>record.operationId===id);
    if(matches.length!==1||!reviewable(matches[0]))continue;
    snapshots.push(structuredClone(matches[0]));
  }

  if(!snapshots.length)return finish();

  const accepted=await confirmSelection(Object.freeze({
    requested:ids.length,
    eligible:snapshots.length,
    excluded:ids.length-snapshots.length
  }));

  if(!isCurrent()){
    result.retired=true;
    return finish();
  }

  if(accepted!==true){
    result.cancelled=true;
    return finish();
  }

  for(const snapshot of snapshots){
    if(!isCurrent()){
      result.retired=true;
      break;
    }

    try{
      const removed=await repository.removeIfEqual(snapshot);

      if(removed===true)result.discarded++;
      else if(removed!==false)result.failed++;
    }catch{
      result.failed++;
    }

    if(!isCurrent()){
      result.retired=true;
      break;
    }
  }

  return finish();
}