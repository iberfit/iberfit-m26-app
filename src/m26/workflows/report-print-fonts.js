/** Require real embedded brand faces before approving the print layout. A
 * FontFaceSet.ready promise alone also resolves when a face has failed. */
export async function waitForReportTypefaces(doc,timeoutMs=5000){
  if(typeof doc?.fonts?.load!=='function')return false;
  const specifications=['400 12px "IBERFIT Report Inter"','700 12px "IBERFIT Report Inter"','400 12px "IBERFIT Report Serif"','700 12px "IBERFIT Report Serif"'];
  let timer;
  try{
    return await Promise.race([
      Promise.all(specifications.map(spec=>doc.fonts.load(spec,'ÁÉÍÓÚ ñ 0123456789'))).then(groups=>groups.every(faces=>faces.length>0&&faces.every(face=>face.status==='loaded'))&&new Set(groups.flat()).size>=specifications.length),
      new Promise(resolve=>{timer=setTimeout(()=>resolve(false),timeoutMs);}),
    ]);
  }catch{return false;}finally{clearTimeout(timer);}
}
