// Only bounded, categorical diagnostics. Do not persist raw exception text,
// query strings, headers, credentials, or cross-origin URL paths.
const OUTCOMES=new Set(['ready','missing_export','timeout','type_error','syntax_error','reference_error','other_error','probe_error']);
const STATIC_PATH=/^\/(?:src|m26)\/[A-Za-z0-9_./-]+\.(?:js|mjs|css)$/u;
const isStatic=(item)=>item?.origin==='https://m26-canary.iberfit.cl'&&typeof item.path==='string'&&item.path.length<=220&&STATIC_PATH.test(item.path);
export function buildCanaryImportFailureEvidence({name,outcome,badResponses=[],requestFailures=[],bootstrapWarningCodes=[],blockedMutations=[],forbiddenOrigins=[],pageErrors=[],consoleErrors=[]}={}){
  return {
    schema:'iberfit.prelaunch.canary-import-failure.v1',
    viewport:name==='desktop'||name==='mobile'?name:'unknown',
    outcome:OUTCOMES.has(outcome)?outcome:'other_error',
    staticHttpFailures:badResponses.filter(item=>isStatic(item)&&Number.isInteger(item.status)&&item.status>=400&&item.status<=599).slice(0,40).map(({path,status})=>({path,status})),
    staticRequestFailures:requestFailures.filter(isStatic).slice(0,40).map(({path})=>({path})),
    bootstrapWarningCount:bootstrapWarningCodes.length,
    counts:{badResponses:badResponses.length,requestFailures:requestFailures.length,blockedMutations:blockedMutations.length,forbiddenOrigins:forbiddenOrigins.length,pageErrors:pageErrors.length,consoleErrors:consoleErrors.length},
  };
}
