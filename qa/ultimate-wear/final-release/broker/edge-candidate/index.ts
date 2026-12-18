// Review only. Not in supabase/functions; do not deploy this source tree.
// Explicit QA config; no default database secret or signing key.
import pg from 'npm:pg@8.16.3';
import {configureCaptureBroker} from '../server/configured-broker.mjs';
const handle=configureCaptureBroker({
  getEnv:(name:string)=>Deno.env.get(name),
  makePool:(options:pg.PoolConfig)=>new pg.Pool(options)
});
Deno.serve(handle);
