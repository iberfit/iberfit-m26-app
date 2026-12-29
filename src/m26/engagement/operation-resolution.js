const descriptions=Object.freeze({
  M26_EXECUTION_SUPERSEDED_BY_COMPLETION:{
    category:'superseded',
    title:'Operación sustituida',
    detail:'Una finalización de sesión posterior ha sustituido este cambio.',
    recommendation:'Comprueba que la sesión finalizada esté correctamente registrada antes de descartar la copia local.'
  },
  M26_OPERATION_CONTRACT_STALE:{
    category:'stale_contract',
    title:'Operación desactualizada',
    detail:'El cambio fue creado con un contrato de operación anterior.',
    recommendation:'Actualiza la aplicación y comprueba el estado actual antes de repetir el cambio.'
  },
  REVISION_CONFLICT:{
    category:'conflict',
    title:'Conflicto de versiones',
    detail:'El cambio no coincide con la revisión esperada.',
    recommendation:'Comprueba la información más reciente antes de realizar otra modificación.'
  },
  M26_AUTH_REQUIRED:{
    category:'authentication',
    title:'Autenticación requerida',
    detail:'La operación necesita una sesión autenticada válida.',
    recommendation:'Comprueba tu sesión y utiliza el mecanismo de recuperación disponible.'
  },
  M26_OPERATION_NOT_RETRYABLE:{
    category:'terminal',
    title:'Reintento no disponible',
    detail:'Esta operación no admite un nuevo intento automático.',
    recommendation:'Comprueba el estado actual antes de crear una nueva operación.'
  }
});

export function classifyOperationResolution(operation){
  const status=String(operation?.status||'');
  const code=String(operation?.errorCode||'');
  const reviewable=status==='rejected'||status==='conflict';

  const known=Object.hasOwn(descriptions,code)
    ?descriptions[code]
    :null;

  let classification;

  if(status==='ack'){
    classification={
      category:'confirmed',
      title:'Operación confirmada',
      detail:'El registro local indica una confirmación.',
      recommendation:'No repitas la operación.'
    };
  }else if(known){
    classification={...known};
  }else if(status==='conflict'){
    classification={
      category:'conflict',
      title:'Conflicto pendiente',
      detail:'No se dispone de un motivo específico reconocido.',
      recommendation:'Comprueba el estado actual antes de repetir el cambio.'
    };
  }else if(status==='pending'){
    classification={
      category:'pending',
      title:'Sincronización pendiente',
      detail:'La operación todavía no está confirmada.',
      recommendation:'Comprueba la conectividad y espera la sincronización.'
    };
  }else{
    classification={
      category:'unknown',
      title:'Revisión necesaria',
      detail:'No se dispone de un motivo específico reconocido.',
      recommendation:'Conserva la operación hasta comprobar el estado del cambio.'
    };
  }

  return Object.freeze({
    ...classification,
    reviewable,
    retryAllowed:status==='pending'&&operation?.retryable!==false,
    obsoleteCandidate:
      status==='rejected'&&
      code==='M26_EXECUTION_SUPERSEDED_BY_COMPLETION',
    automaticDiscardAllowed:false,
    bulkDiscardAllowed:false,
    requiresConfirmation:reviewable
  });
}