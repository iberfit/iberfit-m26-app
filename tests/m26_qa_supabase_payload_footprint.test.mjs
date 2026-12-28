import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {createQaSupabasePayloadFootprint} from '../qa/rc64/supabase-payload-footprint.mjs';
const QA='https://gjztkdwfmunnzhtvxrsu.supabase.co';
function response(path,{size=100,status=200,throws=false}={}){
 let reads=0;
 return {url:()=>QA+path,status:()=>status,
  body:async()=>{reads++;if(throws)throw Error('unavailable');return Buffer.alloc(size);},
  reads:()=>reads};
}
test('aggregates already received payload sizes without new HTTP or data leaks',async()=>{
 const ctx=new EventEmitter(),m=createQaSupabasePayloadFootprint();
 m.attach(ctx);
 const a=response('/rest/v1/rpc/iberfit_bootstrap_v26?secret=DO_NOT_LOG',{size:2048});
 const b=response('/rest/v1/rpc/iberfit_bootstrap_v26?secret=ALSO_DO_NOT_LOG',{size:1024});
 ctx.emit('response',a);ctx.emit('response',b);
 const out=await m.flush();
 assert.equal(a.reads()+b.reads(),2);
 assert.equal(out.requestsIssuedByObserver,0);
 assert.equal(out.responseBodyPersisted,false);
 assert.equal(out.endpoints[0].group,'rpc:iberfit_bootstrap_v26');
 assert.equal(out.endpoints[0].requests,2);
 assert.equal(out.endpoints[0].meanSampledDecodedBytes,1536);
 assert.ok(!JSON.stringify(out).includes('DO_NOT_LOG'));
});
test('private Storage paths collapse to fixed labels without owner identifier',async()=>{
 const ctx=new EventEmitter(),m=createQaSupabasePayloadFootprint();
 m.attach(ctx);
 ctx.emit('response',response('/storage/v1/object/authenticated/iberfit-profile-avatars/SECRET_OWNER/avatar.webp',{status:404,size:35}));
 const out=await m.flush();
 assert.equal(out.endpoints[0].group,'storage:private-avatar');
 assert.equal(out.endpoints[0].httpErrors,1);
 assert.ok(!JSON.stringify(out).includes('SECRET_OWNER'));
});
test('external origins are never inspected; unrecognized paths are aggregated',async()=>{
 const ctx=new EventEmitter(),m=createQaSupabasePayloadFootprint();
 m.attach(ctx);
 ctx.emit('response',{url:()=> 'https://somewhere.else/private',status:()=>200,
   body:async()=>{throw Error('MUST_NOT_READ')}});
 ctx.emit('response',response('/rest/v1/private_sensitive_table?user=NOT_LOG'));
 const out=await m.flush();
 assert.deepEqual(out.endpoints.map(x=>x.group),['rest:other']);
 assert.ok(!JSON.stringify(out).includes('private_sensitive_table'));
});
test('bounded maximum of three samples per endpoint while counting all requests',async()=>{
 const ctx=new EventEmitter(),m=createQaSupabasePayloadFootprint();m.attach(ctx);
 const items=Array.from({length:11},()=>response('/rest/v1/rpc/iberfit_exercise_catalog_public_v1'));
 items.forEach(r=>ctx.emit('response',r));
 const out=await m.flush();
 assert.equal(out.endpoints[0].requests,11);
 assert.equal(out.endpoints[0].sampledResponses,3);
 assert.equal(items.reduce((n,r)=>n+r.reads(),0),3);
});
test('body API errors never turn QA to pass and HTTP errors stay accounted',async()=>{
 const ctx=new EventEmitter(),m=createQaSupabasePayloadFootprint();m.attach(ctx);
 ctx.emit('response',response('/rest/v1/rpc/iberfit_exercise_catalog_public_v1',{throws:true,status:401}));
 const out=await m.flush();
 assert.equal(out.endpoints[0].httpErrors,1);
 assert.equal(out.endpoints[0].unreadableSamples,1);
 assert.equal(out.endpoints[0].sampledResponses,0);
});

// Read the same completed Playwright response; never create a second HTTP fetch.
test('samples browser wire sizes alongside decoded payload without exposing headers or auth',async()=>{
 const ctx=new EventEmitter(),m=createQaSupabasePayloadFootprint();m.attach(ctx);
 let sizeCalls=0;
 const r=response('/rest/v1/rpc/iberfit_bootstrap_v26?access_token=SECRET_NEVER_LOG',{size:1200});
 r.request=()=>({sizes:async()=>{sizeCalls++;return {responseBodySize:246,responseHeadersSize:89};}});
 ctx.emit('response',r);
 const out=await m.flush(),row=out.endpoints[0];
 assert.equal(r.reads(),1);
 assert.equal(sizeCalls,1);
 assert.equal(out.requestsIssuedByObserver,0);
 assert.equal(out.browserWireIsNotSupabaseBilling,true);
 assert.equal(row.sampledDecodedBytes,1200);
 assert.equal(row.sampledBrowserWireBodyBytes,246);
 assert.equal(row.sampledBrowserWireHeadersBytes,89);
 assert.equal(row.browserWireSamples,1);
 assert.equal(row.meanSampledBrowserWireBodyBytes,246);
 assert.ok(!JSON.stringify(out).includes('SECRET_NEVER_LOG'));
});
test('wire telemetry absent/failing is explicit and never fabricated as billable bytes',async()=>{
 const ctx=new EventEmitter(),m=createQaSupabasePayloadFootprint();m.attach(ctx);
 const good=response('/rest/v1/rpc/iberfit_bootstrap_v26');
 const failing=response('/rest/v1/rpc/iberfit_bootstrap_v26');
 failing.request=()=>({sizes:async()=>{throw Error('transport telemetry unavailable')}});
 ctx.emit('response',good);ctx.emit('response',failing);
 const out=await m.flush(),row=out.endpoints[0];
 assert.equal(row.sampledResponses,2);
 assert.equal(row.browserWireSamples,0);
 assert.equal(row.browserWireUnavailable,2);
 assert.equal(row.meanSampledBrowserWireBodyBytes,null);
 assert.equal(out.requestsIssuedByObserver,0);
});

test('canonical bootstrap attribution measures fixed collection labels, never values, IDs or arbitrary keys',async()=>{
 const ctx=new EventEmitter(),m=createQaSupabasePayloadFootprint();m.attach(ctx);
 const sessions=[{id:'SECRET_SESSION',title:'Entrenamiento de José'}];
 const payload={user:{id:'SECRET_USER'},data:{sessions,session_executions:[{id:'SECRET_EXECUTION'}],SECRET_COLLECTION:[{notes:'SECRET_PRIVATE'}]}};
 const body=Buffer.from(JSON.stringify(payload));
 const rpc={url:()=>QA+'/rest/v1/rpc/iberfit_bootstrap_v26',status:()=>200,body:async()=>body};
 ctx.emit('response',rpc);ctx.emit('response',rpc);
 const out=await m.flush(),attr=out.bootstrapAttribution;
 assert.equal(attr.samples,2);
 assert.equal(attr.unavailableSamples,0);
 const section=attr.sections.find(x=>x.section==='sessions');
 assert.equal(section.samplesPresent,2);
 assert.equal(section.arrayRecords,2);
 assert.equal(section.estimatedJsonBytes,2*Buffer.byteLength(JSON.stringify(sessions)));
 assert.equal(section.maxEstimatedJsonBytes,Buffer.byteLength(JSON.stringify(sessions)));
 assert.deepEqual(attr.sections.map(x=>x.section).sort(),['other','sessionExecutions','sessions']);
 assert.ok(!JSON.stringify(out).includes('SECRET_'));
 assert.ok(!JSON.stringify(out).includes('José'));
 assert.equal(out.requestsIssuedByObserver,0);
});
test('bootstrap attribution refuses oversized, malformed and non-success bodies while retaining size measurements',async()=>{
 const ctx=new EventEmitter(),m=createQaSupabasePayloadFootprint();m.attach(ctx);
 ctx.emit('response',response('/rest/v1/rpc/iberfit_bootstrap_v26',{size:20_000_001}));
 ctx.emit('response',response('/rest/v1/rpc/iberfit_bootstrap_v26',{size:50}));
 ctx.emit('response',{url:()=>QA+'/rest/v1/rpc/iberfit_bootstrap_v26',status:()=>403,
   body:async()=>Buffer.from('{"data":{"sessions":[1]}}')});
 const out=await m.flush();
 assert.equal(out.endpoints[0].sampledResponses,3);
 assert.equal(out.bootstrapAttribution.samples,0);
 assert.equal(out.bootstrapAttribution.unavailableSamples,2);
 assert.deepEqual(out.bootstrapAttribution.sections,[]);
});
