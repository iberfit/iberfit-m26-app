// Presentation only. An unknown value cannot certify active access or service.
// Exact labels preserve the semantic difference between pending and active.
const key=value=>typeof value==='string'
  ?value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/[\s-]+/g,'_')
  :'';
const ACTIVE=new Set(['activo','activa','active','habilitado','habilitada','enabled','connected','conectado','conectada','acceso_activo']);
const PENDING=new Set(['invitacion_pendiente','pending_invitation','invitation_pending','invited','invitado','invitada','pendiente','pending']);
const RESTRICTED=new Set(['suspendido','suspendida','suspended','revocado','revocada','revoked','bloqueado','bloqueada','blocked','acceso_revocado','acceso_suspendido']);
export function professionalAccessTone({accessKnown,accessStatus,access}={}){
  if(!accessKnown)return 'neutral';
  const value=key(accessStatus??access);
  if(ACTIVE.has(value))return 'success';
  if(PENDING.has(value))return 'pending';
  if(RESTRICTED.has(value))return 'warning';
  return 'neutral';
}
export function professionalServiceTone(status){
  return ACTIVE.has(key(status))?'success':'neutral';
}
