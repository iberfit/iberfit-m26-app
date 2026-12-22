import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createConfiguredNativeBindingHandler} from './handler.mjs';
// Deployment identity is resolved only from the platform-owned URL and
// separate production secrets. Legacy offline capture remains retired.
import {QA_PROJECT_REF,PRODUCTION_PROJECT_REF} from './scope-rpc.mjs';
const projectRef=Deno.env.get('SUPABASE_URL')==='https://'+PRODUCTION_PROJECT_REF+'.supabase.co'?PRODUCTION_PROJECT_REF:QA_PROJECT_REF;
const handler=await createConfiguredNativeBindingHandler({getEnv:(name:string)=>Deno.env.get(name),projectRef,legacyOfflineCaptureAllowed:false});
Deno.serve(handler);
