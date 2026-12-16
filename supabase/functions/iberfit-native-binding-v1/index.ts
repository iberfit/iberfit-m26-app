import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import {createConfiguredNativeBindingHandler} from './handler.mjs';
// QA only, both gates default closed. Never deploy until SQL/RLS, scope and native pin are certified.
const handler=await createConfiguredNativeBindingHandler({getEnv:(name:string)=>Deno.env.get(name)});
Deno.serve(handler);
