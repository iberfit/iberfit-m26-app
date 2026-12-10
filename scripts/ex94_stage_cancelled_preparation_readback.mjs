// Isolated candidate only. Derive a private terminal-only reader from the
// reviewed EX91 generator; never broaden its existing public reader.
import {stageOrdinaryReadback} from './ex91_stage_ordinary_readback.mjs';
export const cancelledReadSignature='private.iberfit_cancelled_preparation_read_ex94_v1(uuid,uuid,uuid,integer)';
function exact(s,a,b){if(s.split(a).length!==2)throw Error('EX94_CANCEL_READ_SOURCE_DRIFT');return s.replace(a,b);}
export function stageCancelledPreparationReadback(){
 let definition=stageOrdinaryReadback().definition;
 definition=exact(definition,'public.iberfit_execution_preparation_read_v1(','private.iberfit_cancelled_preparation_read_ex94_v1(');
 definition=exact(definition,"WHEN 'en_curso' THEN 'activa' WHEN 'pausada' THEN 'pausada' WHEN 'completada' THEN 'cerrada_confirmada'","WHEN 'cancelada' THEN 'cierre_rechazado'");
 definition=exact(definition,"NOT IN ('en_curso','pausada','completada')","IS DISTINCT FROM 'cancelada'");
 return Object.freeze({definition,requiredRevocation:'REVOKE ALL ON FUNCTION '+cancelledReadSignature+' FROM PUBLIC,anon,authenticated,service_role;',rollback:'DROP FUNCTION '+cancelledReadSignature+';',activation:'NO_GO'});
}
