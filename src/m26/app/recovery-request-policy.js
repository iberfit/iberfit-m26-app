// Shared fail-closed policy for full and lightweight access surfaces.
export const RECOVERY_REQUEST_CONFIRMATION='Si el correo corresponde a una cuenta QA autorizada, recibirás un enlace para crear una contraseña nueva.';
export const RECOVERY_REQUEST_CONFIRMATION_PUBLIC='Si el correo corresponde a una cuenta IBERFIT, recibirás un enlace para crear una contraseña nueva.';
export const RECOVERY_LINK_INVALID='El enlace de recuperación no es válido o ha caducado. Solicita uno nuevo.';
export function recoveryRequestConfirmation(runtime){
  return runtime?.qaOnly
    ?RECOVERY_REQUEST_CONFIRMATION
    :RECOVERY_REQUEST_CONFIRMATION_PUBLIC;
}
export function recoveryRedirectForRuntime(runtime,locationLike=globalThis.location){
  if(!runtime?.enabled)throw new Error('M26_BACKEND_DISABLED');
  const host=String(runtime?.host||locationLike?.hostname||'').trim().toLowerCase();

  if(runtime?.qaOnly){
    if(host&&host!=='m26-canary.iberfit.cl')throw new Error('M26_RECOVERY_REDIRECT_INVALID');
    return 'https://m26-canary.iberfit.cl/';
  }

  if(['app.iberfit.cl','coach.iberfit.cl'].includes(host)){
    return `https://${host}/`;
  }

  if(['localhost','127.0.0.1','::1','[::1]'].includes(host)){
    const protocol=String(locationLike?.protocol||'http:').toLowerCase();
    if(!['http:','https:'].includes(protocol))throw new Error('M26_RECOVERY_REDIRECT_INVALID');
    const rawPort=String(locationLike?.port||'').trim();
    if(rawPort&&!/^\d{1,5}$/u.test(rawPort))throw new Error('M26_RECOVERY_REDIRECT_INVALID');
    const port=rawPort?`:${rawPort}`:'';
    const hostname=['::1','[::1]'].includes(host)?'[::1]':host;
    return `${protocol}//${hostname}${port}/`;
  }

  throw new Error('M26_RECOVERY_REDIRECT_INVALID');
}
export function recoveryNetworkError(error){
  const code=String(error?.message||error||'');
  if(error?.status===0||/TIMEOUT|NETWORK|FETCH|Failed to fetch/i.test(code))return 'No fue posible conectar. Comprueba tu conexión a internet e inténtalo de nuevo.';
  return 'No fue posible enviar el enlace en este momento. Inténtalo de nuevo más tarde.';
}
