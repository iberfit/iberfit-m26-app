import {createCaptureAuthority} from '../../autonomy/server/canonical-adapter.mjs';
import {createVerifiedContext,QA_PROJECT_REF,captureEnvironment} from '../../autonomy/server/verified-context.mjs';
import {createRegistry} from './device-registry.mjs';
import {createBrokerHandler} from './handler.mjs';
import {createOwnerHistoryReader} from './owner-history.mjs';
import {createNarrowPool} from './narrow-pool.mjs';
// The deployed runtime must supply an actual dedicated-login pool and pinned
// independent signers. No database password is passed to a browser or watch.
export function createCaptureBroker({enabled=false,enrollmentOnly=false,apiKey,pool,issuerSpki,issuerPin,receiptSpki,receiptPin,signGrant,signReceipt,fetchImpl,clock,projectRef=QA_PROJECT_REF}={}){
 captureEnvironment(projectRef);
 if((enabled===true)===(enrollmentOnly===true))return createBrokerHandler({projectRef});
 const narrow=createNarrowPool(pool),bindVerifiedContext=createVerifiedContext({apiKey,fetchImpl,clock,projectRef});
 const common={projectRef,pool:narrow,bindVerifiedContext,issuerSpki,issuerPin,receiptSpki,receiptPin,signGrant,signReceipt};
 const registry=createRegistry(common);
 if(enrollmentOnly===true)return createBrokerHandler({projectRef,enrollmentOnly:true,apiKey,registry});
 const authority=createCaptureAuthority({...common,enabled:true});
 const ownerHistory=createOwnerHistoryReader(common);
 return createBrokerHandler({projectRef,enabled:true,apiKey,authority,registry,ownerHistory});
}
