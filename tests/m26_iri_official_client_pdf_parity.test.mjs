import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const renderer=()=>fs.readFileSync(new URL('../supabase/functions/iberfit-iri-report-emission-v1/index.ts',import.meta.url),'utf8');

test('official Client PDF has a dedicated premium editorial renderer',()=>{
  const source=renderer();
  assert.match(source,/function renderClientPdf/u);
  assert.match(source,/if\(audience==='cliente'\)return renderClientPdf/u);
  assert.match(source,/const TEMPLATE_VERSION='m26-iri-report-premium-v4'/u);
  assert.match(source,/page\.drawText\('Tu punto'/u);
  assert.match(source,/page\.drawText\('de partida\.'/u);
  assert.match(source,/Movimiento y movilidad/u);
  assert.match(source,/Capacidad de esfuerzo/u);
  assert.match(source,/Qué merece atención/u);
  assert.match(source,/Qué repetiremos para saber si mejoras/u);
  assert.match(source,/Tu punto de partida queda documentado/u);
});

test('official Client PDF keeps human ratings separate from normative comparability',()=>{
  const source=renderer();
  assert.match(source,/pdfClientAreaMetric\(page,fonts,'Movimiento y movilidad',ratings\.movement/u);
  assert.match(source,/pdfClientAreaMetric\(page,fonts,'Fuerza',ratings\.strength/u);
  assert.match(source,/pdfClientAreaMetric\(page,fonts,'Recuperación',ratings\.recovery/u);
  assert.match(source,/COMPARABILIDAD NORMATIVA/u);
  assert.match(source,/No se presenta una nota global cuando la cobertura normativa es parcial/u);
  assert.match(source,/baremo compatible/u);
  assert.match(source,/valoración orientativa/u);
  assert.match(source,/referencia individual/u);
});

test('official Client PDF preserves privacy, evidence and longitudinal comparability',()=>{
  const source=renderer();
  assert.match(source,/PRIVACIDAD DE LAS IMÁGENES/u);
  assert.match(source,/no existe permiso específico para publicarlas/u);
  assert.match(source,/El archivo original se incorpora íntegro al final de este informe emitido/u);
  assert.match(source,/Qué repetiremos para saber si mejoras/u);
  assert.match(source,/esta página no puntúa resultados/u);
  assert.match(source,/await appendExternal\(document,externalBytes,annex\)/u);
  assert.match(source,/output\.attach\(externalBytes\.bytes,externalBytes\.fileName/u);
  assert.match(source,/output\.copyPages\(source,indices\)/u);
  assert.match(source,/for\(const page of pages\)output\.addPage\(page\)/u);
});

test('Coach/Admin renderer remains on the deterministic technical path',()=>{
  const source=renderer();
  assert.match(source,/audience==='cliente'\?'Diagnóstico inicial IRI':'Dossier técnico IRI'/u);
  assert.match(source,/Cribado y condiciones relevantes/u);
  assert.match(source,/Protocolos registrados/u);
  assert.match(source,/pdf-lib\/deterministic-v1/u);
});


test('SIGNATURE official PDF uses shared recovery view and honors explicitly blocked photos',()=>{
 const source=renderer();assert.match(source,/const cardio=recoveryReportView\(originalCardio/u);assert.match(source,/cardio\.recoveryEvidenceNote/u);assert.match(source,/photoReport\?\.photosAllowed===false/u);assert.match(source,/Sentadilla libre · 60 s: /u);assert.match(source,/'Orientativa IBERFIT'/u);
});


test('SIGNATURE IRI official PDF uses first-party report type and exact vector signature for both audiences',()=>{
 const source=renderer();assert.match(source,/import fontkit from 'npm:@pdf-lib\/fontkit@1\.1\.1'/u);
 assert.match(source,/doc\.registerFontkit\(documentFontkit\(fontkit\)\)/u);assert.match(source,/report-inter-regular\.ttf/u);assert.match(source,/report-serif-regular\.ttf/u);
 assert.match(source,/await iriReportFonts\(doc,appOrigin,true\)/u);
 assert.match(source,/await iriReportFonts\(doc,appOrigin,false\)/u);
 assert.match(source,/drawNorteSignature\(page,norte/u);assert.match(source,/drawNorteSignature\(cover,norte/u);
});


test('IRI assembles the complete annex before one serialization and avoids unused technical serif',()=>{
 const source=renderer();
 assert.match(source,/clientEditorial\?iriReportFontBytes\(appOrigin,'report-serif-regular\.ttf'\):Promise\.resolve\(null\)/u);
 const tech=source.split('async function renderPdf(')[1].split('async function appendExternal(')[0];
 assert.doesNotMatch(tech,/fonts\.serif\b/u);
 assert.doesNotMatch(source,/PDFDocument\.load\(mainBytes\)/u);
 assert.equal((source.match(/document\.save\(/gu)||[]).length,1);
 // The QA-only phase marker must not move serialization ahead of the annex.
 assert.match(source,/await appendExternal\(document,externalBytes,annex\);\s*mark\('annex-complete'\);\s*const pdf=new Uint8Array\(await document\.save\(\{useObjectStreams:true,addDefaultPage:false\}\)\);\s*mark\('serialization-complete'\);/u);
 const issue=source.split('async function issueReport(')[1].split('async function safeHistory(')[0];
 assert.ok(issue.indexOf('const pdf=new Uint8Array(await document.save')<issue.indexOf('artifactHash=await sha256(pdf)'));
 assert.match(issue,/artifactHash=await sha256\(pdf\)/u);
 assert.match(issue,/if\(deploymentRef\(String\(Deno\.env\.get\('SUPABASE_URL'\)\|\|''\)\)===QA_REF\)/u);
});


test('IRI technical PDF retains exact compact brand fonts without runtime subset reconstruction',()=>{
 const source=renderer();
 assert.match(source,/const subset=clientEditorial;/u);
 for(const name of ['regular','bold','serifBold'])assert.ok(source.includes('doc.embedFont('+name+',{subset})'));
 assert.match(source,/new WeakMap<object,Map<string,number>>\(\)/u);
 assert.match(source,/font\.widthOfTextAtSize\(value,size\)/u);
 assert.match(source,/if\(cache\.size<1024\)cache\.set\(key,width\)/u);
 assert.match(source,/wrapReportWords\(words,\(line:string\)=>iriPdfWidth\(font,size,line\),maxWidth,maxLines\)/u);
 const budget=fs.readFileSync(new URL('../supabase/functions/iberfit-iri-report-emission-v1/layout-budget.js',import.meta.url),'utf8');
 assert.match(budget,/const cache=new Map\(\)/u);
 assert.match(budget,/chars\+value\.length<=65536/u);
 assert.match(budget,/const run=original\(value,\.\.\.args\)/u);
 assert.match(budget,/lines\.length<maxLines/u);
 assert.match(budget,/if\(measure\(phrase\(lo\)\)>maxWidth\)/u);
 assert.match(budget,/while\(hi-lo>1\)/u);
 assert.match(source,/pdfWrap\(font,size,value,width,maxLines\)/u);
 assert.match(source,/pdfWrap\(fonts\.regular,8\.45,item,w-40,3\)/u);
});


test('IRI photographic rendering preserves verified original bytes and never silently omits authorized images',()=>{
 const source=renderer();
 assert.match(source,/sha256:capture\.sha256/u);
 assert.match(source,/expectedHash&&String\(expectedHash\)\.toLowerCase\(\)!==digest/u);
 assert.match(source,/embedLosslessPng\(doc,bytes\)\|\|await doc\.embedPng\(bytes\)/u);
 assert.equal((source.match(/drawIriPhoto\(page,image,\{/gu)||[]).length,2);
 const helper=fs.readFileSync(new URL('../supabase/functions/iberfit-iri-report-emission-v1/lossless-png.js',import.meta.url),'utf8');
 assert.match(helper,/nativeImages\.get\(image\)!==page\.doc/u);
 assert.match(helper,/page\.node\.newXObject\('Image',image\.ref\)/u);
 assert.match(helper,/page\.pushOperators\(pushGraphicsState\(\),translate\(x,y\),scale\(width,height\),drawObject\(key\),popGraphicsState\(\)\)/u);
 assert.doesNotMatch(helper,/PDFImage\.of\(/u);
 assert.match(source,/const iriPdfImages=new WeakMap<object,Map<string,any>>\(\)/u);
 assert.match(source,/if\(images\.size<4\)images\.set\(digest,image\)/u);
 assert.equal((source.match(/await pdfImage\(doc,String\(photos\[i\]\?\.url\|\|''\),photos\[i\]\?\.sha256\)/gu)||[]).length,2);
 assert.doesNotMatch(source,/if\(!image\)continue/u);
});
