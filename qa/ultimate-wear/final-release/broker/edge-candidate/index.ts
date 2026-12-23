// Review only. Not in supabase/functions; do not deploy this source tree.
// Explicit QA config; no default database secret or signing key.
// @ts-types="npm:@types/pg@8.15.5"
import pg from 'npm:pg@8.16.3';
import {configureCaptureBroker} from '../server/configured-broker.mjs';
const handle=configureCaptureBroker({
  getEnv:(name:string)=>Deno.env.get(name),
  makePool:(options:pg.PoolConfig)=>new pg.Pool(options),
  // Fixed labels only. Never print secret values or exception messages.
  onConfiguration:(code:string)=>console.info('CAPTURE_QA_CONFIGURATION_'+code)
});
Deno.serve(handle);
