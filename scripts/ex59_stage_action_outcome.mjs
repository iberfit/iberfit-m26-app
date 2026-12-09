// Offline staging only: no database connection or migration. Retain exact source for rollback.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const md5=s=>createHash('md5').update(s).digest('hex');
export const REVIEWED_ACTION_OUTCOME_BODY_MD5='46a3f91a994eae7cb183554955d5ea5f';
const prefix='CREATE OR REPLACE FUNCTION public.iberfit_validate_action_outcome_v26(p_command jsonb)\n RETURNS text\n LANGUAGE plpgsql\n STABLE SECURITY DEFINER\n SET search_path TO \'\'\nAS $function$';
const suffix='$function$\n';
function replaceExact(s,a,b){if(s.split(a).length!==2)throw new Error('EX59_ANCHOR_DRIFT');return s.replace(a,()=>b);}
export function stageActionOutcome(body){
  if(md5(body)!==REVIEWED_ACTION_OUTCOME_BODY_MD5)throw new Error('EX59_UNREVIEWED_SERVER_BODY');
  let candidate=body;
  candidate=replaceExact(candidate,'  v_key text;',`  v_key text;
  v_entity_id uuid;
  v_created_day date;`);
  candidate=replaceExact(candidate,"  if jsonb_typeof(v_patch)<>'object' then return 'ACTION_OUTCOME_PATCH_REQUIRED'; end if;", "  if jsonb_typeof(v_patch) is distinct from 'object' then return 'ACTION_OUTCOME_PATCH_REQUIRED'; end if;");
  candidate=replaceExact(candidate,"    if char_length(coalesce(v_patch->>'outcomeEvidence',''))>1600 then return 'INVALID_ACTION_OUTCOME_EVIDENCE'; end if;",`    if char_length(coalesce(v_patch->>'outcomeEvidence',''))>1600 then return 'INVALID_ACTION_OUTCOME_EVIDENCE'; end if;
    -- Require a nontrivial written observation, not proof of causality.
    if v_patch->>'outcomeStatus' <> 'not_assessable'
       and char_length(regexp_replace(regexp_replace(coalesce(v_patch->>'outcomeEvidence',''),'[[:cntrl:]]',' ','g'),'^[[:space:]]+|[[:space:]]+$','','g')) < 3 then
      return 'INVALID_ACTION_OUTCOME_EVIDENCE';
    end if;`);
  candidate=replaceExact(candidate,"      if to_char(v_value::date,'YYYY-MM-DD')<>v_value then return 'INVALID_ACTION_REVIEWED_DATE'; end if;",`      if to_char(v_value::date,'YYYY-MM-DD')<>v_value then return 'INVALID_ACTION_REVIEWED_DATE'; end if;
      if v_value::date > (now() at time zone 'America/Santiago')::date then return 'INVALID_ACTION_REVIEWED_DATE'; end if;
      v_entity_id := nullif(p_command->>'entityId','')::uuid;
      select (e.created_at at time zone 'America/Santiago')::date into v_created_day
        from public.domain_entities_v26 e
        where e.entity_type='action_outcome' and e.entity_id=v_entity_id and e.client_id=v_client_id;
      if v_created_day is null or v_value::date < v_created_day then return 'INVALID_ACTION_REVIEWED_DATE'; end if;`);
  return Object.freeze({activation:'NO_GO',sourceBodyMd5:md5(body),definition:prefix+candidate+suffix,rollback:prefix+body+suffix});
}
export function historicalActionOutcomeBody(){
 const source=readFileSync(new URL('../supabase/migrations/20260913220500_action_outcome_tracking_v26.sql',import.meta.url),'utf8');
 return source.split('create or replace function public.iberfit_validate_action_outcome_v26(p_command jsonb)')[1].split('as $function$')[1].split('$function$;')[0];
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(process.argv.length!==2)throw new Error('Usage: node scripts/ex59_stage_action_outcome.mjs');
 process.stdout.write(JSON.stringify(stageActionOutcome(historicalActionOutcomeBody()),null,2)+'\n');
}
