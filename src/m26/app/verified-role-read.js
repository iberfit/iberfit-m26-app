// Parallelize independent, authenticated reads only when server role evidence
// is unambiguous. This is a latency optimization, NOT an authorization gate.
// One instance belongs to one hydration pass and is never cached across users.
export function createVerifiedRoleRead({roleEvidence,requestedRole='',role,assertOwner,read}){
  if(!['client','coach','admin'].includes(role)||typeof assertOwner!=='function'||typeof read!=='function')
    throw new Error('M26_VERIFIED_ROLE_READ_INVALID');
  const requested=String(requestedRole||'').trim().toLowerCase();
  let pending=null;
  function start(){
    assertOwner();
    if(!pending)pending=Promise.resolve().then(()=>{
      assertOwner();
      return read();
    });
    return pending;
  }
  // A failure from optional role metadata must not suppress the canonical read.
  // Observe early rejection immediately, even if the primary bootstrap fails.
  const evidence=Promise.resolve(roleEvidence).then(roles=>{
    if(Array.isArray(roles)&&roles.length===1&&roles[0]===role&&(!requested||requested===role))
      return start().then(()=>undefined,()=>undefined);
  }).catch(()=>undefined);
  return Object.freeze({
    async forRole(activeRole){
      assertOwner();
      if(activeRole!==role)return null;
      // The caller has already awaited role metadata for canonical resolution.
      // Do not await speculative work before starting a required role read.
      const result=await start();
      assertOwner();
      return result;
    },
    // A settled observation is useful for deterministic tests; never use it
    // to authorize or delay canonical hydration.
    settled:evidence,
  });
}
