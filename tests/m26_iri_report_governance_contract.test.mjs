import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createIriReportGovernanceService,IRI_REPORT_EMISSION_FUNCTION,isIriWorkerResourceLimit} from '../src/m26/workflows/iri-external-report-controller.js';

const QA_RUNTIME=Object.freeze({
  enabled:true,
  qaOnly:true,
  projectRef:'gjztkdwfmunnzhtvxrsu',
  url:'https://gjztkdwfmunnzhtvxrsu.supabase.co',
  publishableKey:'test-publishable-key',
  version:'test',
});

test('IRI report governance uses a dedicated authenticated emission broker',async()=>{
  const calls=[];
  const fetchImpl=async(url,options)=>{
    calls.push({url,options});
    return new Response(JSON.stringify({
      ok:true,
      issuanceId:'11111111-1111-4111-8111-111111111111',
      documentId:'22222222-2222-4222-8222-222222222222',
      assessmentId:'33333333-3333-4333-8333-333333333333',
      audience:'cliente',
      version:1,
      artifactSha256:'a'.repeat(64),
      sourceSha256:'b'.repeat(64),
      signedUrl:'https://gjztkdwfmunnzhtvxrsu.supabase.co/storage/v1/object/sign/iberfit-iri-issued-reports/x?token=signed',
      expiresIn:120,
    }),{status:200,headers:{'content-type':'application/json'}});
  };
  const service=createIriReportGovernanceService({runtime:QA_RUNTIME,fetchImpl,uuidFactory:()=> '44444444-4444-4444-8444-444444444444',storage:null});
  const result=await service.issue('token',{assessmentId:'33333333-3333-4333-8333-333333333333',audience:'client'});
  assert.equal(result.version,1);
  assert.equal(result.audience,'cliente');
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,`https://gjztkdwfmunnzhtvxrsu.supabase.co${IRI_REPORT_EMISSION_FUNCTION}`);
  assert.match(String(calls[0].options.headers.authorization),/^Bearer /u);
  assert.deepEqual(JSON.parse(calls[0].options.body),{
    action:'issue',
    assessmentId:'33333333-3333-4333-8333-333333333333',
    audience:'cliente',
    issueRequestId:'44444444-4444-4444-8444-444444444444',
  });
  assert.equal(result.issueRequestId,'44444444-4444-4444-8444-444444444444');
  assert.equal(result.reused,false);
});

test('IRI report governance reuses a request id after failure and rotates it only after success',async()=>{
  const ids=[
    '55555555-5555-4555-8555-555555555555',
    '66666666-6666-4666-8666-666666666666',
  ];
  let uuidIndex=0;
  const bodies=[];
  let call=0;
  const fetchImpl=async(_url,options)=>{
    const payload=JSON.parse(options.body);bodies.push(payload);call+=1;
    if(call===1)return new Response(JSON.stringify({ok:false,code:'IRI_REPORT_TEMPORARY_FAILURE'}),{status:503,headers:{'content-type':'application/json'}});
    return new Response(JSON.stringify({
      ok:true,
      issuanceId:call===2?'11111111-1111-4111-8111-111111111111':'77777777-7777-4777-8777-777777777777',
      issueRequestId:payload.issueRequestId,
      reused:false,
      documentId:'22222222-2222-4222-8222-222222222222',
      assessmentId:payload.assessmentId,
      audience:'cliente',
      version:call===2?1:2,
      artifactSha256:'a'.repeat(64),
      sourceSha256:'b'.repeat(64),
      signedUrl:'https://gjztkdwfmunnzhtvxrsu.supabase.co/storage/v1/object/sign/iberfit-iri-issued-reports/x?token=signed',
      expiresIn:120,
    }),{status:200,headers:{'content-type':'application/json'}});
  };
  const service=createIriReportGovernanceService({
    runtime:QA_RUNTIME,fetchImpl,storage:null,uuidFactory:()=>ids[uuidIndex++],
  });
  const args={assessmentId:'33333333-3333-4333-8333-333333333333',audience:'client'};
  await assert.rejects(()=>service.issue('token',args),/IRI_REPORT_TEMPORARY_FAILURE/u);
  const retry=await service.issue('token',args);
  const deliberate=await service.issue('token',args);
  assert.equal(bodies[0].issueRequestId,ids[0]);
  assert.equal(bodies[1].issueRequestId,ids[0]);
  assert.equal(retry.issueRequestId,ids[0]);
  assert.equal(bodies[2].issueRequestId,ids[1]);
  assert.equal(deliberate.issueRequestId,ids[1]);
  assert.equal(uuidIndex,2);
});

test('IRI report governance rejects signed URLs outside the active Supabase project',async()=>{
  const fetchImpl=async()=>new Response(JSON.stringify({
    ok:true,
    issuanceId:'11111111-1111-4111-8111-111111111111',
    documentId:'22222222-2222-4222-8222-222222222222',
    assessmentId:'33333333-3333-4333-8333-333333333333',
    audience:'cliente',
    version:1,
    artifactSha256:'a'.repeat(64),
    sourceSha256:'b'.repeat(64),
    signedUrl:'https://evil.example/report.pdf',
    expiresIn:120,
  }),{status:200,headers:{'content-type':'application/json'}});
  const service=createIriReportGovernanceService({runtime:QA_RUNTIME,fetchImpl});
  await assert.rejects(
    ()=>service.issue('token',{assessmentId:'33333333-3333-4333-8333-333333333333',audience:'client'}),
    /M26_IRI_REPORT_SIGNED_URL_INVALID/u,
  );
});

test('IRI report history never invents privileged fields for client-safe payloads',async()=>{
  const fetchImpl=async()=>new Response(JSON.stringify({
    ok:true,
    assessmentId:'33333333-3333-4333-8333-333333333333',
    manager:false,
    items:[{
      issuanceId:'11111111-1111-4111-8111-111111111111',
      documentId:'22222222-2222-4222-8222-222222222222',
      assessmentId:'33333333-3333-4333-8333-333333333333',
      audience:'cliente',
      version:2,
      templateVersion:'m26-iri-report-premium-v2',
      engineVersion:'iri-document-governance-2026.10-v1',
      sourceRevision:9,
      artifactSha256:null,
      artifactSizeBytes:12000,
      issuedBy:null,
      issuedAt:'2026-10-03T20:00:00Z',
      withdrawn:false,
      sourceSnapshot:{mustNeverReachBrowser:true},
    }],
  }),{status:200,headers:{'content-type':'application/json'}});
  const service=createIriReportGovernanceService({runtime:QA_RUNTIME,fetchImpl});
  const history=await service.history('token',{assessmentId:'33333333-3333-4333-8333-333333333333'});
  assert.equal(history.manager,false);
  assert.equal(history.items[0].artifactSha256,null);
  assert.equal('sourceSnapshot' in history.items[0],false);
});

test('document-governance migration creates final client-safe immutable state without destructive migration SQL',()=>{
  const sql=fs.readFileSync(new URL('../supabase/migrations/20261003213000_iri_document_governance_v1.sql',import.meta.url),'utf8');
  assert.doesNotMatch(sql,/iri_report_issuance_read_client_v1/u);
  assert.doesNotMatch(sql,/iri_issued_object_read_client_v1/u);
  assert.doesNotMatch(sql,/\\bDROP\\s+POLICY\\b/iu);
  assert.doesNotMatch(sql,/\\bDROP\\s+TRIGGER\\b/iu);
  assert.doesNotMatch(sql,/\\bDO\\s+\\$/iu);
  assert.match(sql,/iri_report_issuance_append_only_v2/u);
  assert.match(sql,/iri_report_withdrawal_append_only_v2/u);
  assert.match(sql,/iri_guard_issued_storage_object_v2/u);
  assert.match(sql,/iberfit_iri_report_history_v1/u);
  assert.match(sql,/iberfit_authorize_iri_report_artifact_v1/u);
  assert.doesNotMatch(sql,/grant select on public\.iri_report_issuances_v1 to anon/iu);
});

test('IRI immutable issuance has request-scoped idempotency without blocking later deliberate versions',()=>{
  const sql=fs.readFileSync(new URL('../supabase/migrations/20261004213000_iri_report_issue_idempotency_v1.sql',import.meta.url),'utf8');
  assert.match(sql,/issue_request_id uuid/u);
  assert.match(sql,/iri_report_issue_request_unique_v1/u);
  assert.match(sql,/iberfit_finalize_iri_report_issue_v2/u);
  assert.match(sql,/IRI_REPORT_IDEMPOTENCY_SOURCE_MISMATCH/u);
  assert.match(sql,/'reused',true/u);
  assert.match(sql,/'reused',false/u);
  assert.doesNotMatch(sql,/\bDROP\s+(?:TABLE|COLUMN|SCHEMA|DATABASE)\b/iu);
});

test('server report renderer is decoupled from browser-only external-report controller',()=>{
  const source=fs.readFileSync(new URL('../src/m26/workflows/iri-report-document.js',import.meta.url),'utf8');
  assert.doesNotMatch(source,/iri-external-report-controller\.js/u);
  assert.match(source,/function iriExternalReportAppUrl/u);
  assert.match(source,/issuedArtifactAnnex/u);
});

test('emission broker renders immutable PDFs inside Supabase with IBERFIT tokens',()=>{
  const source=fs.readFileSync(new URL('../supabase/functions/iberfit-iri-report-emission-v1/index.ts',import.meta.url),'utf8');
  assert.match(source,/import \{PDFDocument,StandardFonts,rgb,pushGraphicsState,translate,scale,drawObject,popGraphicsState\} from 'npm:pdf-lib@1\.17\.1'/u);
  assert.match(source,/pdf-lib\/deterministic-v1/u);
  assert.match(source,/scoreIriPerformance/u);
  assert.match(source,/firstSessionCompletion/u);
  assert.match(source,/forest|PDF_C/u);
  assert.match(source,/197\/255,160\/255,89\/255/u);
  assert.match(source,/245\/255,245\/255,240\/255/u);
  assert.match(source,/Fotogrametría/u);
  assert.match(source,/Bioimpedancia original/u);
  assert.doesNotMatch(source,/browser-rendering\/pdf/u);
  assert.doesNotMatch(source,/cloudflare-browser-run/u);
  assert.doesNotMatch(source,/IBERFIT_IRI_RENDERER_/u);
  assert.doesNotMatch(source,/buildIriReportHtml/u);
  assert.doesNotMatch(source,/\.\.\/\.\.\/\.\.\/src\/m26\//u);
  assert.match(source,/artifact_sha256/u);
  assert.match(source,/iberfit_finalize_iri_report_issue_v2/u);
  assert.match(source,/issueRequestId/u);
  const delivery=fs.readFileSync(new URL('../supabase/functions/iberfit-iri-report-emission-v1/finalized-artifact.js',import.meta.url),'utf8');
  assert.match(source,/import \{finishIriArtifactDelivery,authorizeIriArtifactDownload\} from '\.\/finalized-artifact\.js'/u);
  assert.match(source,/authorizeArtifact:\(issuanceId:string\)=>userClient\.rpc\('iberfit_authorize_iri_report_artifact_v1'/u);
  assert.match(delivery,/await authorizeIriArtifactDownload\(\{issuanceId:row\.issuanceId,authorizeArtifact,expected:row\}\)/u);
  assert.match(source,/return finishIriArtifactDelivery\(\{/u);
  assert.match(delivery,/typeof row\.reused!=='boolean'/u);
  assert.match(delivery,/row\.reused===true&&canonicalPath!==expected\.artifactPath/u);
  assert.match(delivery,/storage\.remove\(\[expected\.artifactPath\]\)/u);
  assert.doesNotMatch(source,/remove\(\[artifactPath\]\)/u);
  assert.match(source,/source_sha256/u);
  assert.match(source,/assessmentMeta\?\.protocolVersion/u);
  assert.match(source,/assessmentMeta\?\.completedAt/u);
  assert.match(source,/fonts\.brandMark/u);
  assert.match(source,/pdfStrengthVariant/u);
  assert.match(source,/pdfPhotoMeasurementRows/u);
  assert.match(source,/buildIriPhotogrammetryDecisionSupport/u);
  assert.match(source,/decisionSupportAvailable/u);
  assert.match(source,/iri-evidence-engine\.js/u);
  assert.match(source,/Lectura para entrenamiento/u);
  assert.match(source,/sectionIndex\(\),'Bioimpedancia original'/u);
  assert.doesNotMatch(source,/audience==='cliente'\?'05':'06'/u);
  assert.match(source,/iberfit-signature-carlos\.svg/u);
  assert.match(source,/drawSvgPath\(signaturePath/u);
  assert.match(source,/signatureEligible/u);
});
test('UI separates preview from immutable emission',()=>{
  const route=fs.readFileSync(new URL('../src/m26/modules/route-render.js',import.meta.url),'utf8');
  const controller=fs.readFileSync(new URL('../src/m26/app/workflow-controller.js',import.meta.url),'utf8');
  assert.match(route,/Vista previa Cliente/u);
  assert.match(route,/Emitir y archivar Cliente/u);
  assert.match(route,/data-iri-issued-history/u);
  assert.match(controller,/issue-client-iri-report/u);
  assert.match(controller,/withdraw-issued-iri-report/u);
  assert.match(controller,/Documento emitido y archivado como versión/u);
});


test('report governance reuses the existing report controller module so PWA shell does not grow',()=>{
  const app=fs.readFileSync(new URL('../src/m26/app/application.js',import.meta.url),'utf8');
  const controller=fs.readFileSync(new URL('../src/m26/workflows/iri-external-report-controller.js',import.meta.url),'utf8');
  assert.doesNotMatch(app,/iri-report-governance-service\.js/u);
  assert.match(controller,/export function createIriReportGovernanceService/u);
});


test('issuance authorization is low-friction but withdrawal remains privileged',()=>{
  const issueAuth=fs.readFileSync(new URL('../supabase/migrations/20261003214500_iri_document_governance_issue_auth_v2.sql',import.meta.url),'utf8');
  const base=fs.readFileSync(new URL('../supabase/migrations/20261003213000_iri_document_governance_v1.sql',import.meta.url),'utf8');
  assert.doesNotMatch(issueAuth,/require_privileged_assurance/u);
  assert.match(base,/create or replace function public\.iberfit_withdraw_iri_report_issue_v1/u);
  assert.match(base,/perform public\.iberfit_require_privileged_assurance_v65d\(\)/u);
});

test('QA real-write gate deploys and certifies the exact self-contained report broker',()=>{
  const workflow=fs.readFileSync(new URL('../.github/workflows/qa-real-write-cert.yml',import.meta.url),'utf8');
  const gate=fs.readFileSync(new URL('../scripts/remote-gates/run_qa_iri_report_emission_gate.mjs',import.meta.url),'utf8');
  assert.match(workflow,/supabase@2\.117\.0 functions deploy iberfit-iri-report-emission-v1/u);
  assert.doesNotMatch(workflow,/CLOUDFLARE_/u);
  assert.doesNotMatch(workflow,/IRI_RENDERER_/u);
  assert.doesNotMatch(workflow,/workers\/scripts/u);
  assert.match(workflow,/run_qa_iri_report_emission_gate\.mjs/u);
  assert.match(workflow,/prepare_qa_iri_document_fixture\.mjs/u);
  assert.match(workflow,/qa-fixture-evidence\.json/u);
  assert.match(workflow,/iberfit-qa-iri-document-fixture/u);
  assert.match(workflow,/id-token: write/u);
  assert.match(workflow,/qa-bioimpedance-fixture-evidence\.json/u);
  assert.match(gate,/IRI_REPORT_QA_PDF_MAGIC_INVALID/u);
  assert.match(gate,/clientHistoryPrivateMetadataHidden:true/u);
  assert.match(gate,/withdrawalRequiresPrivilegedAssurance:true/u);
  assert.match(workflow,/qa-issued-report\.pdf/u);
  assert.match(workflow,/qa-issued-client\.pdf/u);
  assert.match(workflow,/qa-issued-coach\.pdf/u);
  assert.match(gate,/fs\.writeFileSync\(pdfEvidencePath,pdfBytes\)/u);
});


test('production promotion deploys the exact self-contained IRI report broker',()=>{
  const workflow=fs.readFileSync(new URL('../.github/workflows/production-promote.yml',import.meta.url),'utf8');
  assert.match(workflow,/Deploy exact IRI report broker to production/u);
  assert.match(workflow,/supabase@2\.117\.0 functions deploy iberfit-iri-report-emission-v1/u);
  assert.ok(workflow.includes('--project-ref "${PROD_SUPABASE_REF}"'));
  assert.match(workflow,/supabase@2\.117\.0 functions list/u);
  assert.doesNotMatch(workflow,/IBERFIT_IRI_RENDERER_/u);
  assert.doesNotMatch(workflow,/iberfit-qa-iri-document-fixture/u);
});

test('QA bioimpedance fixture broker is OIDC-bound and synthetic-only',()=>{
  const broker=fs.readFileSync(new URL('../supabase/functions/iberfit-qa-iri-document-fixture/index.ts',import.meta.url),'utf8');
  assert.match(broker,/const QA_REF="gjztkdwfmunnzhtvxrsu"/u);
  assert.match(broker,/OIDC_AUDIENCE="iberfit-iri-document-qa-fixture"/u);
  assert.match(broker,/EXPECTED_WORKFLOW_PATH="iberfit\/iberfit-m26-app\/\.github\/workflows\/qa-real-write-cert\.yml"/u);
  assert.match(broker,/ASSESSMENT_ID="7a000000-0000-4000-8000-000000000001"/u);
  assert.match(broker,/CLIENT_ID="57f56a87-d04e-47d5-b1cc-8d4939d7c804"/u);
  assert.match(broker,/FILE_NAME="qa-bioimpedancia-sintetica\.pdf"/u);
  assert.match(broker,/realPersonData:false/u);
  assert.match(broker,/fixture sint/u);
  assert.doesNotMatch(broker,/pjhmrhejsoofmouedavw/u);
});


test('IRI user-facing protocol labels and issued traceability stay in natural Spanish',()=>{
  const catalog=fs.readFileSync(new URL('../src/m26/workflows/iri-protocol-catalog.js',import.meta.url),'utf8');
  const vendor=fs.readFileSync(new URL('../supabase/functions/iberfit-iri-report-emission-v1/vendor/workflows/iri-protocol-catalog.js',import.meta.url),'utf8');
  const renderer=fs.readFileSync(new URL('../supabase/functions/iberfit-iri-report-emission-v1/index.ts',import.meta.url),'utf8');
  for(const source of [catalog,vendor]){
    assert.match(source,/Suelo\/colchoneta · referencia inicial adaptada/u);
    assert.match(source,/Adaptada · 60 s · referencia individual/u);
    assert.doesNotMatch(source,/label:'[^']*baseline/iu);
  }
  assert.match(renderer,/iriProtocolById/u);
  assert.match(renderer,/function pdfProtocolSide/u);
  assert.match(renderer,/function pdfProtocolVariant/u);
  assert.doesNotMatch(renderer,/record\?\.variant&&'variante '\+record\.variant/u);
  assert.match(renderer,/Privacidad de las imágenes/u);
  assert.match(renderer,/permiso específico para publicarlas en el documento Cliente/u);
});

test('QA document fixture enriches only the fixed synthetic assessment idempotently',()=>{
  const broker=fs.readFileSync(new URL('../supabase/functions/iberfit-qa-iri-document-fixture/index.ts',import.meta.url),'utf8');
  assert.match(broker,/function enrichedSections/u);
  assert.match(broker,/async function enrichAssessmentFixture/u);
  assert.match(broker,/\.eq\("id",ASSESSMENT_ID\)\.eq\("revision",currentRevision\)/u);
  assert.match(broker,/assessmentFixtureChanged/u);
  assert.match(broker,/priorityRecords/u);
  assert.match(broker,/protocolRecords/u);
  assert.match(broker,/Fixture sintética QA/u);
  assert.doesNotMatch(broker,/pjhmrhejsoofmouedavw/u);
});

test('bioimpedance annex divider distinguishes original evidence from IRI interpretation',()=>{
  const renderer=fs.readFileSync(new URL('../supabase/functions/iberfit-iri-report-emission-v1/index.ts',import.meta.url),'utf8');
  assert.match(renderer,/FORMATO ORIGINAL/u);
  assert.match(renderer,/TRATAMIENTO DOCUMENTAL/u);
  assert.match(renderer,/Evidencia complementaria/u);
  assert.match(renderer,/no inventa métricas a partir de esta hoja/u);
});


test('issued IRI documents never expose raw protocol ids on user-facing pages',()=>{
  const renderer=fs.readFileSync(new URL('../supabase/functions/iberfit-iri-report-emission-v1/index.ts',import.meta.url),'utf8');
  assert.match(renderer,/function pdfProtocolVersion/u);
  assert.match(renderer,/Catálogo IRI/u);
  assert.match(renderer,/pdfProtocolVariant\(record\)/u);
  assert.match(renderer,/pdfProtocolSide\(record\?\.side\)/u);
  assert.doesNotMatch(renderer,/pdfJoin\(\[record\?\.testName,record\?\.variant,record\?\.configuration,record\?\.protocolVersion\]\)/u);
  assert.doesNotMatch(renderer,/'v\. '\+record\.protocolVersion/u);
  const broker=fs.readFileSync(new URL('../supabase/functions/iberfit-qa-iri-document-fixture/index.ts',import.meta.url),'utf8');
  assert.match(broker,/testId:"treadmill-three-minute-field"/u);
});


test('issued IRI trace suppresses non-applicable sides and humanizes technical metadata',()=>{
  const renderer=fs.readFileSync(new URL('../supabase/functions/iberfit-iri-report-emission-v1/index.ts',import.meta.url),'utf8');
  assert.match(renderer,/Object\.prototype\.hasOwnProperty\.call\(labels,side\)/u);
  assert.match(renderer,/function pdfTraceVersion/u);
  assert.match(renderer,/Motor IRI/u);
  assert.match(renderer,/function pdfTraceDateTime/u);
  assert.match(renderer,/timeZone:'America\/Santiago'/u);
  assert.doesNotMatch(renderer,/\[side\]\|\|pdfSafe/u);
});


test('Client reevaluation guidance stays readable while Coach trace remains complete',()=>{
  const renderer=fs.readFileSync(new URL('../supabase/functions/iberfit-iri-report-emission-v1/index.ts',import.meta.url),'utf8');
  assert.match(renderer,/function pdfClientProtocolRows/u);
  assert.match(renderer,/Para comparar bien en la reevaluación/u);
  assert.match(renderer,/group\.sides\.join\(' y '\)/u);
  assert.doesNotMatch(renderer,/QUÉ DEBE REPETIRSE DE FORMA COMPARABLE/u);
  assert.match(renderer,/Protocolos registrados/u);
  assert.match(renderer,/pdfProtocolVersion\(record\?\.protocolVersion\)/u);
});

test('issued IRI uses decision-useful editorial density without decorative filler',()=>{
  const renderer=fs.readFileSync(new URL('../supabase/functions/iberfit-iri-report-emission-v1/index.ts',import.meta.url),'utf8');
  assert.match(renderer,/function pdfEditorialPanel/u);
  assert.match(renderer,/Criterio de planificación/u);
  assert.match(renderer,/Cómo leer esta página/u);
  assert.match(renderer,/Regla de comparabilidad/u);
  assert.match(renderer,/Uso técnico/u);
  assert.match(renderer,/Comparabilidad técnica/u);
  assert.match(renderer,/Criterio de interpretación/u);
  assert.match(renderer,/Reglas de lectura/u);
  assert.match(renderer,/ausencia de dato se interprete como normalidad/u);
  assert.match(renderer,/misma variante y una configuración equivalente/u);
});



test('final IRI issued template uses the premium v3 editorial identity',()=>{
  const renderer=fs.readFileSync(new URL('../supabase/functions/iberfit-iri-report-emission-v1/index.ts',import.meta.url),'utf8');
  assert.match(renderer,/const TEMPLATE_VERSION='m26-iri-report-premium-v4'/u);
  assert.match(renderer,/Lámina fotogramétrica/u);
  assert.match(renderer,/drawNorteSignature\(page,norte,/u);
  assert.match(renderer,/drawNorteSignature\(cover,norte,/u);
  assert.match(renderer,/fonts\.brandMark=await embedNorteMark\(doc\)/u);
  assert.match(renderer,/function pdfNorteWatermark[\s\S]*?drawNorteMark\(page,fonts\.brandMark,[^}]*opacity:\.028/u);
  assert.equal((renderer.match(/pdfNorteWatermark\(page,fonts\);/gu)||[]).length,2);
  assert.doesNotMatch(renderer,/page\.drawRectangle\(\{x,y:y-54,width:w,height:54/u);
});


test('IRI recovers once from an explicitly retired Edge isolate with identical logical request',async()=>{
 const id='44444444-4444-4444-8444-444444444444';
 const calls=[];
 const fetchImpl=async(_url,options)=>{
   const payload=JSON.parse(options.body);calls.push(payload);
   if(calls.length===1)return new Response(JSON.stringify({code:'WORKER_RESOURCE_LIMIT'}),{status:546});
   return new Response(JSON.stringify({ok:true,issuanceId:'11111111-1111-4111-8111-111111111111',issueRequestId:id,
     documentId:'22222222-2222-4222-8222-222222222222',audience:'cliente',version:1,
     signedUrl:'https://gjztkdwfmunnzhtvxrsu.supabase.co/storage/v1/object/sign/iberfit-iri-issued-reports/x?token=signed'}),{status:200});
 };
 const service=createIriReportGovernanceService({runtime:QA_RUNTIME,fetchImpl,uuidFactory:()=>id,storage:null});
 const result=await service.issue('token',{assessmentId:'33333333-3333-4333-8333-333333333333',audience:'client'});
 assert.equal(result.issueRequestId,id);assert.equal(calls.length,2);assert.deepEqual(calls[0],calls[1]);
 assert.equal(isIriWorkerResourceLimit(546,{code:'WORKER_LIMIT'}),true);
 assert.equal(isIriWorkerResourceLimit(403,{code:'WORKER_RESOURCE_LIMIT'}),false);
 assert.equal(isIriWorkerResourceLimit(546,{code:'OTHER'}),false);
});

test('IRI exhaustion recovery is bounded and retains request ID on failure',async()=>{
 const id='44444444-4444-4444-8444-444444444444',calls=[];
 let ids=0;
 const service=createIriReportGovernanceService({runtime:QA_RUNTIME,storage:null,uuidFactory:()=>{ids++;return id;},
   fetchImpl:async(_url,options)=>{calls.push(JSON.parse(options.body));return new Response(JSON.stringify({code:'WORKER_RESOURCE_LIMIT'}),{status:546});}});
 const args={assessmentId:'33333333-3333-4333-8333-333333333333',audience:'coach'};
 await assert.rejects(()=>service.issue('token',args),/WORKER_RESOURCE_LIMIT/u);
 assert.equal(calls.length,2);await assert.rejects(()=>service.issue('token',args),/WORKER_RESOURCE_LIMIT/u);
 assert.equal(calls.length,4);assert.equal(ids,1);assert.ok(calls.every(c=>c.issueRequestId===id));
});

test('IRI committed request recovery happens before reloading annex or rendering and preserves scope',()=>{
 const source=fs.readFileSync(new URL('../supabase/functions/iberfit-iri-report-emission-v1/index.ts',import.meta.url),'utf8');
 const issue=source.split('async function issueReport(')[1].split('async function safeHistory(')[0];
 assert.ok(issue.indexOf('iberfit_authorize_iri_report_issue_v1')<issue.indexOf("const existing=await service.from('iri_report_issuances_v1')"));
 assert.ok(issue.indexOf('const existing=await service.from')<issue.indexOf('const externalBytes=await loadExternalBytes'));
 assert.match(issue,/\.eq\('assessment_id',assessmentId\)\.eq\('audience',audience\)\.eq\('issue_request_id',issueRequestId\)/u);
 assert.match(issue,/row\.issued_by!==actorUserId/u);assert.match(issue,/row\.source_sha256!==sourceHash/u);
 assert.match(issue,/IRI_REPORT_IDEMPOTENCY_SOURCE_MISMATCH/u);
 assert.match(issue,/final:\{data:receipt\}/u);
 const gate=fs.readFileSync(new URL('../scripts/remote-gates/run_qa_iri_report_emission_gate.mjs',import.meta.url),'utf8');
 assert.match(gate,/IRI_REPORT_QA_WORKER_LIMIT_RECOVERY/u);
 assert.match(gate,/immutableReplayVerified:true/u);assert.match(gate,/downloadedHashesVerified:true/u);
 assert.match(gate,/replay\.body\[field\]===result\.body\[field\]/u);
});
