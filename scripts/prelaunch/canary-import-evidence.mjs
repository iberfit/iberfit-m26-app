// Only bounded, categorical diagnostics. Do not persist raw exception text,
// query strings, headers, credentials, or cross-origin URL paths.
const OUTCOMES=new Set(['ready','missing_export','timeout','type_error','syntax_error','reference_error','other_error','probe_error']);
const STATIC_PATH=/^\/(?:src|m26)\/[A-Za-z0-9_./-]+\.(?:js|mjs|css)$/u;
const isStatic=(item)=>item?.origin==='https://m26-canary.iberfit.cl'&&typeof item.path==='string'&&item.path.length<=220&&STATIC_PATH.test(item.path);
// Map browser messages to fixed categories only; never persist raw text.
export function classifyCanaryImportMessage(message){
  const text=String(message||'');
  if(/MIME type|non-JavaScript MIME/iu.test(text))return 'module_mime';
  if(/content security policy|violat(?:es|ion).*script-src/iu.test(text))return 'module_csp';
  if(/failed to resolve module specifier|bare specifier/iu.test(text))return 'module_specifier';
  if(/does not provide an export|ambiguous export/iu.test(text))return 'module_export';
  if(/failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed/iu.test(text))return 'module_fetch';
  return 'unclassified';
}
const MESSAGE_CODES=new Set(['module_mime','module_csp','module_specifier','module_export','module_fetch','unclassified']);
const MIME_CODES=new Set(['html','json','css','other','missing']);
export function classifyCanaryModuleMime(value){
  const type=String(value||'').split(';',1)[0].trim().toLowerCase();
  if(/^(?:text|application)\/(?:java|ecma)script$/u.test(type)||/^text\/(?:javascript1\.[0-5]|jscript|livescript|x-javascript|x-ecmascript)$/u.test(type)||/^application\/x-(?:java|ecma)script$/u.test(type))return null;
  if(!type)return 'missing';
  if(type==='text/html'||type==='application/xhtml+xml')return 'html';
  if(type==='application/json'||type==='text/json'||type.endsWith('+json'))return 'json';
  if(type==='text/css')return 'css';
  return 'other';
}
export function buildCanaryImportFailureEvidence({name,outcome,badResponses=[],requestFailures=[],bootstrapWarningCodes=[],blockedMutations=[],forbiddenOrigins=[],pageErrors=[],consoleErrors=[],importMessageCode='',moduleMimeFailures=[]}={}){
  return {
    schema:'iberfit.prelaunch.canary-import-failure.v1',
    viewport:name==='desktop'||name==='mobile'?name:'unknown',
    outcome:OUTCOMES.has(outcome)?outcome:'other_error',
    staticHttpFailures:badResponses.filter(item=>isStatic(item)&&Number.isInteger(item.status)&&item.status>=400&&item.status<=599).slice(0,40).map(({path,status})=>({path,status})),
    staticRequestFailures:requestFailures.filter(isStatic).slice(0,40).map(({path})=>({path})),
    importMessageCode:MESSAGE_CODES.has(importMessageCode)?importMessageCode:'unclassified',
    consoleMessageCodes:[...new Set(consoleErrors.map(item=>classifyCanaryImportMessage(item?.text)))].slice(0,6),
    staticModuleMimeFailures:moduleMimeFailures.filter(item=>isStatic(item)&&/\.(?:js|mjs)$/u.test(item.path)&&MIME_CODES.has(item.mime)&&Number.isInteger(item.status)&&item.status>=200&&item.status<300).slice(0,40).map(({path,status,mime})=>({path,status,mime})),
    bootstrapWarningCount:bootstrapWarningCodes.length,
    counts:{badResponses:badResponses.length,requestFailures:requestFailures.length,blockedMutations:blockedMutations.length,forbiddenOrigins:forbiddenOrigins.length,pageErrors:pageErrors.length,consoleErrors:consoleErrors.length},
  };
}
