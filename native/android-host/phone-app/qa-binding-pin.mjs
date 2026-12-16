// Public QA verification key only; no private key, remote API or capture authority.
import {createHash,createPublicKey} from 'node:crypto';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

export function validateQaBindingPin({enabled='false',spki='',pin=''}={}){
  if(enabled==='false')return Object.freeze({schema:'iberfit.connected360.qa-pin-config.v1',enabled:false,publicPinSha256:null});
  if(enabled!=='true')throw Error('CL360_PIN_MODE_INVALID');
  if(typeof spki!=='string'||spki.length>512||!(/^[A-Za-z0-9+/]+={0,2}$/u.test(spki))||
    typeof pin!=='string'||!(/^[a-f0-9]{64}$/u.test(pin)))throw Error('CL360_PIN_CONFIG_INVALID');
  const der=Buffer.from(spki,'base64');
  if(der.toString('base64')!==spki)throw Error('CL360_PIN_ENCODING_INVALID');
  let key;
  try{key=createPublicKey({key:der,type:'spki',format:'der'});}catch{throw Error('CL360_PIN_PUBLIC_KEY_INVALID');}
  if(key.asymmetricKeyType!=='ec'||key.asymmetricKeyDetails?.namedCurve!=='prime256v1'||
    !key.export({type:'spki',format:'der'}).equals(der))throw Error('CL360_PIN_CURVE_OR_FORMAT_INVALID');
  if(createHash('sha256').update(der).digest('hex')!==pin)throw Error('CL360_PIN_DIGEST_MISMATCH');
  return Object.freeze({schema:'iberfit.connected360.qa-pin-config.v1',enabled:true,publicPinSha256:pin});
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const report=validateQaBindingPin({enabled:process.env.IBERFIT_CL360_BINDING_PIN_ENABLED??'false',
    spki:process.env.IBERFIT_CL360_BINDING_SPKI??'',pin:process.env.IBERFIT_CL360_BINDING_PIN_SHA256??''});
  // The report has a fixed workspace name; never accept an arbitrary output path.
  if(process.argv.length!==3||process.argv[2]!=='CONNECTED360_QA_PIN_CONFIG.json')throw Error('CL360_PIN_REPORT_PATH_INVALID');
  writeFileSync('CONNECTED360_QA_PIN_CONFIG.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'});
}
