// Trusted deployment metadata, not peer input. No runtime discovery or fallback.
export function nativeProofEnvironment(runtime){
 if(runtime?.enabled!==true)return null;
 if(runtime.canary===true&&runtime.qaOnly===true&&runtime.host==='m26-canary.iberfit.cl'&&runtime.projectRef==='gjztkdwfmunnzhtvxrsu')
  return Object.freeze({projectRef:runtime.projectRef,production:false,schema:'iberfit.native-binding.bridge.qa.v1'});
 if(runtime.production===true&&runtime.canary===false&&runtime.qaOnly===false&&runtime.host==='app.iberfit.cl'&&runtime.projectRef==='pjhmrhejsoofmouedavw')
  return Object.freeze({projectRef:runtime.projectRef,production:true,schema:'iberfit.native-binding.bridge.production.v1'});
 return null;
}
