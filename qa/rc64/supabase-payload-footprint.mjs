// QA-only. Read ALREADY RECEIVED Playwright response bodies for aggregate size attribution only.
// No HTTP calls, payload persistence, URL, identity, header, or JWT logging.
// Decoded response length does not equal Supabase billable Egress.
import {SUPABASE_ORIGIN} from './secure-current-source-auth.mjs';

const KNOWN=new Set([
 'iberfit_bootstrap_v26','iberfit_privileged_assurance_context_v65d',
 'iberfit_authorized_application_roles_v13','iberfit_application_context_v14',
 'iberfit_communication_bootstrap_v14','iberfit_appointment_change_requests_v13',
 'iberfit_notification_preferences_status_v1','iberfit_exercise_catalog_public_v1',
 'iberfit_exercise_measurement_profiles_public_v1','iberfit_exercise_media_manifest_v1',
 'iberfit_privileged_history_page_u38_qa','m26_backend_bootstrap_v43',
 'm26_wearable_bootstrap_v44',
]);
// Fixed labels only. Never derive report labels from server-provided keys.
const BOOTSTRAP_RPC='rpc:iberfit_bootstrap_v26';
const MAX_BOOTSTRAP_ATTRIBUTION_BYTES=20_000_000;
const SECTIONS=new Map([
  ...['clients','clientProfiles','clientAccess','iriAssessments','reports','trainingCycles',
    'sessions','sessionExecutions','appointments','checkins','habits','habitLogs',
    'privateNotes','intelligenceRuns','domainEvents','coachAvailability',
    'wearableConnections','wearableDailySummaries','wearableSyncRuns','m26Entities','metrics']
    .map(key=>[key,key]),
  ...Object.entries({client_profiles:'clientProfiles',client_access:'clientAccess',
    iri_assessments:'iriAssessments',training_cycles:'trainingCycles',cycles:'trainingCycles',
    session_executions:'sessionExecutions',check_ins:'checkins',client_checkins:'checkins',
    client_habits:'habits',habit_logs:'habitLogs',client_habit_logs:'habitLogs',
    private_notes:'privateNotes',coach_private_notes:'privateNotes',intelligence_runs:'intelligenceRuns',
    domain_events:'domainEvents',coach_availability:'coachAvailability',
    wearable_connections:'wearableConnections',wearable_daily_summaries:'wearableDailySummaries',
    wearable_sync_runs:'wearableSyncRuns',m26_entities:'m26Entities'}),
]);
function bootstrapAttribution(bytes){
  if(bytes.byteLength>MAX_BOOTSTRAP_ATTRIBUTION_BYTES)return null;
  try{
    const root=JSON.parse(Buffer.from(bytes).toString('utf8'));
    const data=root?.data;
    if(!data||typeof data!=='object'||Array.isArray(data))return null;
    const rows=new Map();
    for(const [key,value] of Object.entries(data)){
      const section=SECTIONS.get(key)||'other';
      const row=rows.get(section)||{section,estimatedJsonBytes:0,arrayRecords:0};
      row.estimatedJsonBytes+=Buffer.byteLength(JSON.stringify(value),'utf8');
      row.arrayRecords+=Array.isArray(value)?value.length:0;
      rows.set(section,row);
    }
    return [...rows.values()];
  }catch{return null;}
}
function fixedGroup(input){
  try{
    const url=new URL(input);
    if(url.origin!==SUPABASE_ORIGIN)return null;
    const p=url.pathname;
    if(p.startsWith('/rest/v1/rpc/')){
      const rpc=p.slice('/rest/v1/rpc/'.length);
      return KNOWN.has(rpc)?'rpc:'+rpc:'rpc:other';
    }
    if(p==='/rest/v1/domain_command_registry_v26')return 'rest:command-registry';
    if(p.startsWith('/rest/v1/'))return 'rest:other';
    if(p.startsWith('/auth/v1/'))return 'auth';
    if(p.startsWith('/storage/v1/object/authenticated/iberfit-profile-avatars/'))return 'storage:private-avatar';
    if(p.startsWith('/storage/v1/object/'))return 'storage:other-object';
    if(p.startsWith('/functions/v1/'))return 'edge:function';
    return 'other';
  }catch{return null;}
}

export function createQaSupabasePayloadFootprint(){
  const groups=new Map(),pending=new Set(),contexts=[];
  let closed=false;
  const attribution=new Map();
  let attributionSamples=0,unavailableAttributionSamples=0;
  const onResponse=(response)=>{
    if(closed)return;
    const group=fixedGroup(response.url?.());
    if(!group)return;
    if(!groups.has(group)){
      if(groups.size>=28)return;
      groups.set(group,{group,requests:0,httpErrors:0,sampledResponses:0,
        sampledDecodedBytes:0,maxDecodedBytes:0,unreadableSamples:0,inFlightSamples:0,
      sampledBrowserWireBodyBytes:0,sampledBrowserWireHeadersBytes:0,
      browserWireSamples:0,browserWireUnavailable:0,observedWireResponses:0,
      observedWireBodyBytes:0,observedWireHeadersBytes:0,observedWireUnavailable:0});
    }
    const row=groups.get(group);
    row.requests++;
    if(Number(response.status?.())>=400)row.httpErrors++;
    if(row.sampledResponses+row.unreadableSamples+row.inFlightSamples>=3)return;
    row.inFlightSamples++;
    const work=Promise.resolve().then(()=>response.body()).then(async bytes=>{
      const count=Number(bytes?.byteLength);
      if(!Number.isSafeInteger(count)||count<0)throw Error('UNREADABLE_QA_RESPONSE_SIZE');
      row.sampledDecodedBytes+=count;
      row.maxDecodedBytes=Math.max(row.maxDecodedBytes,count);
      row.sampledResponses++;
      if(group===BOOTSTRAP_RPC&&Number(response.status?.())>=200&&Number(response.status?.())<300){
        const sections=bootstrapAttribution(bytes);
        if(sections){
          attributionSamples++;
          for(const section of sections){
            const aggregate=attribution.get(section.section)||{
              section:section.section,samplesPresent:0,estimatedJsonBytes:0,arrayRecords:0,maxEstimatedJsonBytes:0,
            };
            aggregate.samplesPresent++;
            aggregate.estimatedJsonBytes+=section.estimatedJsonBytes;
            aggregate.arrayRecords+=section.arrayRecords;
            aggregate.maxEstimatedJsonBytes=Math.max(aggregate.maxEstimatedJsonBytes,section.estimatedJsonBytes);
            attribution.set(section.section,aggregate);
          }
        }else unavailableAttributionSamples++;
      }
      // Playwright sizes() is local browser telemetry for this SAME response.
      // It does not issue another request and is NOT Supabase billed Egress.
      try{
        const req=response.request?.();
        const sizes=typeof req?.sizes==='function'?await req.sizes():null;
        const wire=Number(sizes?.responseBodySize);
        const headers=Number(sizes?.responseHeadersSize);
        if(Number.isSafeInteger(wire)&&wire>=0&&Number.isSafeInteger(headers)&&headers>=0){
          row.browserWireSamples++;
          row.sampledBrowserWireBodyBytes+=wire;
          row.sampledBrowserWireHeadersBytes+=headers;
        }else row.browserWireUnavailable++;
      }catch{row.browserWireUnavailable++;}
    }).catch(()=>{row.unreadableSamples++;}).finally(()=>{
      row.inFlightSamples--;pending.delete(work);
    });
    pending.add(work);
  };
  const onFinished=request=>{
    if(closed)return;
    const group=fixedGroup(request.url?.()),row=group?groups.get(group):null;
    if(!row)return;
    // No network call or private data access: Playwright browser accounting.
    const task=Promise.resolve().then(()=>request.sizes()).then(sizes=>{
      const body=Number(sizes?.responseBodySize),headers=Number(sizes?.responseHeadersSize);
      if(!Number.isSafeInteger(body)||body<0||
        !Number.isSafeInteger(headers)||headers<0){
        row.observedWireUnavailable++;
        return;
      }
      row.observedWireResponses++;
      row.observedWireBodyBytes+=body;
      row.observedWireHeadersBytes+=headers;
    }).catch(()=>{row.observedWireUnavailable++;})
      .finally(()=>pending.delete(task));
    pending.add(task);
  };
  return Object.freeze({
    attach(context){
      if(closed||typeof context?.on!=='function')throw Error('QA_EGRESS_CONTEXT_REQUIRED');
      context.on('response',onResponse);
      context.on('requestfinished',onFinished);
      contexts.push(context);
    },
    async flush(){
      closed=true;
      for(const context of contexts){
        context.off?.('response',onResponse);
        context.off?.('requestfinished',onFinished);
      }
      await Promise.allSettled([...pending]);
      const endpoints=[...groups.values()].map(({inFlightSamples,...row})=>({
        ...row,
        meanSampledDecodedBytes:row.sampledResponses
          ?Math.round(row.sampledDecodedBytes/row.sampledResponses):null,
        meanSampledBrowserWireBodyBytes:row.browserWireSamples
          ?Math.round(row.sampledBrowserWireBodyBytes/row.browserWireSamples):null,
      })).sort((a,b)=>b.sampledDecodedBytes-a.sampledDecodedBytes||b.requests-a.requests);
      return {
        schema:'iberfit.qa.supabase.payload-footprint.v1',
        measurement:'sampled_decoded_payload_bytes_not_billable_egress',
        privacy:'aggregate_fixed_endpoint_labels_only',
        responseBodyPersisted:false,
        requestsIssuedByObserver:0,
        browserWireIsNotSupabaseBilling:true,
        observedAllWireResponses:endpoints.reduce((n,x)=>n+x.observedWireResponses,0),
        observedAllWireBodyBytes:endpoints.reduce((n,x)=>n+x.observedWireBodyBytes,0),
        observedAllWireHeadersBytes:endpoints.reduce((n,x)=>n+x.observedWireHeadersBytes,0),
        endpoints,
        bootstrapAttribution:{
          measurement:'estimated_reserialized_json_value_bytes_not_wire_or_billing',
          privacy:'aggregate_fixed_collection_labels_only',
          samples:attributionSamples,unavailableSamples:unavailableAttributionSamples,
          sections:[...attribution.values()].sort((a,b)=>b.estimatedJsonBytes-a.estimatedJsonBytes),
        },
      };
    },
  });
}
