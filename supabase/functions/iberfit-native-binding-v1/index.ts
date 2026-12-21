import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createConfiguredNativeBindingHandler} from './handler.mjs';
// QA only. The legacy offline signer is retired at the real entrypoint,
// even when previous environment opt-ins remain. Identity proof stays available.
const handler=await createConfiguredNativeBindingHandler({getEnv:(name:string)=>Deno.env.get(name),legacyOfflineCaptureAllowed:false});
Deno.serve(handler);
