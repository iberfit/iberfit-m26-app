// Offline candidate only. Do not deploy before isolated PostgreSQL and integrated RPC certification.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {stageActionOutcome,historicalActionOutcomeBody} from './ex59_stage_action_outcome.mjs';
const sha256=s=>createHash('sha256').update(s).digest('hex');
const names={preflight:'iberfit_command_preflight_v26',execute:'iberfit_execute_command_v26'};
const reviewed={preflight:'633c92d94d27fa40859781be7b2bc1d8884896ed0a271034b90aa39cd2a1aba0',execute:'a81665bd6620dc7fb398ee2320ea9a65b03de8f7ec2ad7bdb9052d05223ce382'};
function exact(s,a,b){if(s.split(a).length!==2)throw new Error('EX60_ANCHOR_DRIFT');return s.replace(a,()=>b);}
export function historicalActionWrapper(kind){
 if(!Object.hasOwn(names,kind))throw new Error('EX60_UNKNOWN_WRAPPER');
 const source=readFileSync(new URL('../supabase/migrations/20260913220500_action_outcome_tracking_v26.sql',import.meta.url),'utf8');
 return source.split(`create or replace function public.${names[kind]}(p_command jsonb)`)[1].split('as $function$')[1].split('$function$;')[0];
}
const reject=reason=>`return jsonb_build_object('kind','rejected','operationId',v_operation_id,'remoteRevision',null,'reason','${reason}','serverAt',now());`;
// Identity is a historical receipt identity, NOT a fingerprint of the original payload.
const identity=`v_receipt.actor_user_id is not distinct from auth.uid()
      and v_receipt.command_type is not distinct from p_command->>'type'
      and v_receipt.entity_type='action_outcome'
      and v_receipt.entity_id is not distinct from v_replay_entity
      and v_receipt.client_id is not distinct from v_replay_client
      and v_receipt.base_revision is not distinct from v_replay_base`;
const variables=`  v_replay_id uuid;
  v_replay_entity uuid;
  v_replay_client uuid;
  v_replay_base bigint;
  v_receipt public.command_receipts_v26%rowtype;`;
const replay=`    -- Keep authorization and registry checks in front of receipt disclosure.
    begin
      v_replay_id := nullif(p_command->>'operationId','')::uuid;
      v_replay_entity := nullif(p_command->>'entityId','')::uuid;
      v_replay_client := nullif(p_command->>'clientId','')::uuid;
      v_replay_base := nullif(p_command->>'baseRevision','')::bigint;
    exception when invalid_text_representation or numeric_value_out_of_range then
      ${reject('INVALID_COMMAND_IDENTIFIERS')}
    end;
    if auth.uid() is null or v_replay_id is null or v_replay_entity is null or v_replay_client is null
       or v_replay_base is null or v_replay_base<0 or p_command->>'entityType' is distinct from 'action_outcome' then
      ${reject('INVALID_COMMAND_IDENTIFIERS')}
    end if;
    if coalesce(public.iberfit_current_role_v26()::text,'') not in ('admin','coach')
       or not exists(select 1 from public.clients where id=v_replay_client)
       or public.iberfit_can_access_client_v26(v_replay_client) is distinct from true
       or public.iberfit_canary_enabled_v26(v_replay_client) is distinct from true
       or not exists(select 1 from public.domain_command_registry_v26 d where d.command_type=p_command->>'type'
         and d.entity_type='action_outcome' and d.enabled=true and public.iberfit_current_role_v26()::text=any(d.allowed_roles)) then
      ${reject('ACTION_OUTCOME_ACCESS_DENIED')}
    end if;
    -- Serialize action receipts by operation (not merely by entity).
    perform pg_advisory_xact_lock(hashtextextended('action_outcome_operation:'||v_replay_id::text,0));
    select * into v_receipt from public.command_receipts_v26 where operation_id=v_replay_id;
    if found then
      if not (${identity}) then
        ${reject('ACTION_OUTCOME_OPERATION_COLLISION')}
      end if;
      -- Historical ACK only; no mutation, no draft seeding, no new validation of old text.
      return jsonb_build_object('kind','ack','operationId',v_replay_id,'remoteRevision',v_receipt.remote_revision,
        'serverAt',v_receipt.processed_at,'duplicate',true,'receipt',to_jsonb(v_receipt));
    end if;`;
function definition(kind,body){return `CREATE OR REPLACE FUNCTION public.${names[kind]}_pre_training_service_guard_v1(p_command jsonb)\n RETURNS jsonb\n LANGUAGE plpgsql\n SECURITY DEFINER\n SET search_path TO ''\nAS $function$${body}$function$\n`;}
export function stageActionReceiptWrapper(kind,body){
 if(!Object.hasOwn(reviewed,kind)||sha256(body)!==reviewed[kind])throw new Error('EX60_UNREVIEWED_WRAPPER');
 let candidate=exact(body,'  v_operation_id text:=p_command->>\'operationId\';',`  v_operation_id text:=p_command->>'operationId';\n${variables}${kind==='preflight'?'\n  v_response jsonb;':''}`);
 const assurance='perform public.iberfit_require_privileged_assurance_v65d();';
 candidate=exact(candidate,assurance,`${assurance}\n${replay}`);
 if(kind==='execute'){
  // Defense against a receipt inserted by a different legacy command path
  // that does not participate in the action-operation advisory lock.
  const call='  v_response:=public.iberfit_execute_command_v26_pre_action_outcome(p_command);';
  candidate=exact(candidate,call,`${call}
  if v_response->>'kind'='ack' then
    select * into v_receipt from public.command_receipts_v26 where operation_id=v_replay_id;
    if not found or not (${identity}) then
      raise exception 'ACTION_OUTCOME_OPERATION_COLLISION' using errcode='42501';
    end if;
    -- Return canonical receipt, never an unrelated inner response.
    if v_response->'receipt' is distinct from to_jsonb(v_receipt) then
      raise exception 'ACTION_OUTCOME_RECEIPT_MISMATCH' using errcode='42501';
    end if;
  end if;`);
 }else{
  const call='  return public.iberfit_command_preflight_v26_pre_action_outcome(p_command);';
  candidate=exact(candidate,call,`  v_response:=public.iberfit_command_preflight_v26_pre_action_outcome(p_command);
  if v_replay_id is not null and v_response->>'kind'='ack' and (v_response->>'duplicate'='true' or v_response ? 'receipt') then
    select * into v_receipt from public.command_receipts_v26 where operation_id=v_replay_id;
    if not found or not (${identity}) or v_response->'receipt' is distinct from to_jsonb(v_receipt) then
      ${reject('ACTION_OUTCOME_OPERATION_COLLISION')}
    end if;
  end if;
  return v_response;`);
 }
 return Object.freeze({sourceBodySha256:sha256(body),definition:definition(kind,candidate),rollback:definition(kind,body)});
}
export function stageActionReceiptBundle(){return Object.freeze({activation:'NO_GO',validator:stageActionOutcome(historicalActionOutcomeBody()),preflight:stageActionReceiptWrapper('preflight',historicalActionWrapper('preflight')),execute:stageActionReceiptWrapper('execute',historicalActionWrapper('execute'))});}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){if(process.argv.length!==2)throw new Error('Usage: node scripts/ex60_stage_action_receipts.mjs');process.stdout.write(JSON.stringify(stageActionReceiptBundle(),null,2)+'\n');}
