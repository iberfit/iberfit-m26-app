import {createIndexedDbKeyValueStore} from '../platform/key-value-store.js';
import {createOccurrenceOwnerKeyVault} from '../workflows/occurrence-owner-key.js';
import {createFreeActivityRecovery} from './free-activity-recovery.js';
import {createFreeActivityPersistence} from './free-activity-persistence.js';
// QA only. Deliberately use transactional IndexedDB, not sessionStorage or an
// in-memory fallback. Existing U60 policy requires an explicit recovery phrase;
// a future certified native keystore can replace this pilot unlock UX.
export function createFreeActivityPilotRecovery({identity,getIdentity,projectRef,onStatus,storage=createIndexedDbKeyValueStore(),cryptoImpl=globalThis.crypto}={}){
  const vault=createOccurrenceOwnerKeyVault({ownerId:identity.ownerId,projectRef,cryptoImpl});
  const repo=createFreeActivityRecovery({identity,getIdentity,projectRef,storage,keyVault:vault,cryptoImpl});
  const persistence=createFreeActivityPersistence({repository:repo,onStatus});
  let retired=false,unlocking=false,unlocked=false;
  const owned=()=>{const now=getIdentity();return !retired&&now?.role==='client'&&now.ownerId===identity.ownerId&&now.clientId===identity.clientId;};
  return Object.freeze({persistence,async unlock(phrase){
    if(!owned())throw Error('M26_FREE_RECOVERY_OWNER_CHANGED');
    // A second unlock must not supersede the key of a loaded journal or a
    // first pending derivation. Failed attempts can still be retried.
    if(unlocking||unlocked)throw Error('M26_FREE_RECOVERY_UNLOCK_STATE');
    unlocking=true;
    try{await vault.unlock(phrase);if(!owned())throw Error('M26_FREE_RECOVERY_OWNER_CHANGED');
      const cp=await persistence.load();if(!owned())throw Error('M26_FREE_RECOVERY_OWNER_CHANGED');unlocked=true;return cp;
    }catch(error){vault.lock();throw error;}finally{unlocking=false;}
  },destroy(){retired=true;vault.destroy();return persistence.destroy();}});
}
