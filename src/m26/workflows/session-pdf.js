import {renderSessionPdf} from './session-pdf-document.js';
export {sessionPdfRecord,buildSessionPdfModel,buildDatedSessionPdfModel,renderSessionPdf} from './session-pdf-document.js';
const fail=code=>{throw new Error('M26_SESSION_PDF_'+code);};

export function downloadSessionPdf(model,{scope=globalThis}={}){
  const data=renderSessionPdf(model);
  const native=scope.IBERFIT_SESSION_PDF_NATIVE;
  if(typeof native?.postMessage==='function'){
    if(data.byteLength>2*1024*1024)fail('TOO_LARGE');
    native.postMessage(new TextDecoder('ascii').decode(data));
    return;
  }
  // Old pinned WebViews cannot navigate to blob URLs; never report a silent download.
  if(scope.IBERFIT_CONNECTED360_NATIVE||scope.IBERFIT_CONNECTED360_QA||
    scope.webkit?.messageHandlers?.iberfitConnected360AppleQa||
    scope.webkit?.messageHandlers?.iberfitConnected360AppleForegroundQa)fail('NATIVE_UNAVAILABLE');
  if(!scope.document?.body||!scope.URL?.createObjectURL||!scope.setTimeout)fail('DOWNLOAD_UNAVAILABLE');
  const url=scope.URL.createObjectURL(new Blob([data],{type:'application/pdf'}));
  try{
    const anchor=scope.document.createElement('a');anchor.href=url;anchor.download='IBERFIT-sesion.pdf';anchor.hidden=true;scope.document.body.append(anchor);
    try{anchor.click();}finally{anchor.remove();}
  }finally{scope.setTimeout(()=>scope.URL.revokeObjectURL(url),60000);}
}

export function invalidateSessionPdfExport(scope=globalThis){
  try{scope.IBERFIT_SESSION_PDF_NATIVE?.postMessage('invalidate');}catch{}
}

export function sessionPdfErrorMessage(error){
  if(String(error?.message||'').includes('NATIVE_UNAVAILABLE'))return 'La descarga de PDF todavía no está disponible en esta versión de la aplicación. Usa el navegador.';
  return String(error?.message||'').includes('UNSUPPORTED_TEXT')
    ?'El PDF contiene caracteres no compatibles. Revisa las indicaciones y vuelve a intentarlo.'
    :'No se pudo preparar el PDF completo. Revisa la sesión y vuelve a intentarlo. No se ha modificado el entrenamiento.';
}
