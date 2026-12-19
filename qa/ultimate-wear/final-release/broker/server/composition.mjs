import {createCaptureAuthority} from '../../autonomy/server/canonical-adapter.mjs';
import {createVerifiedContext} from '../../autonomy/server/verified-context.mjs';
import {createRegistry} from './device-registry.mjs';
import {createBrokerHandler} from './handler.mjs';
import {createOwnerHistoryReader} from './owner-history.mjs';
import {createNarrowPool} from './narrow-pool.mjs';
// The deployed runtime must supply an actual dedicated-login pool and pinned
// independent signers. No database password is passed to a browser or watch.
export function createCaptureBroker({enabled=false,apiKey,pool,issuerSpki,issuerPin,receiptSpki,receiptPin,signGrant,signReceipt,fetchImpl,clock}={}){
 if(enabled!==true)return createBrokerHandler();
 const narrow=createNarrowPool(pool),bindVerifiedContext=createVerifiedContext({apiKey,fetchImpl,clock});
 const common={pool:narrow,bindVerifiedContext,issuerSpki,issuerPin,receiptSpki,receiptPin,signGrant,signReceipt};
 const authority=createCaptureAuthority({...common,enabled:true});
 const registry=createRegistry(common);
 const ownerHistory=createOwnerHistoryReader(common);
 return createBrokerHandler({enabled:true,apiKey,authority,registry,ownerHistory});
}
