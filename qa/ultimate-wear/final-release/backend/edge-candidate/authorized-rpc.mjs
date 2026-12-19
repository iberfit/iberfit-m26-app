import {createScopeAuthorityRpc} from './scope-rpc.mjs';
export function createNativeBindingAuthorityRpc(dependencies={}){
 return createScopeAuthorityRpc({...dependencies,kind:'native'});
}
