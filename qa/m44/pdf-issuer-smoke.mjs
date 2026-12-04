import {PDFDocument,PDFName,PDFRawStream,StandardFonts,rgb,pushGraphicsState,translate,scale,drawObject,popGraphicsState} from 'npm:pdf-lib@1.17.1';
import {embedLosslessPng,validatedPngScanlines,drawIriPhoto} from '../../supabase/functions/iberfit-iri-report-emission-v1/lossless-png.js';
import fontkit from 'npm:@pdf-lib/fontkit@1.1.1';
import {renderEvolutionReportPdf,M44_PDF_TEMPLATE} from '../../supabase/functions/iberfit-evolution-report-emission-v1/pdf-renderer.js';

const source={
 reportId:'11111111-1111-4111-8111-111111111111',
 clientId:'22222222-2222-4222-8222-222222222222',
 revision:3,clientName:'Persona QA - IBERFIT',
 reportType:'monthly',periodStart:'2026-09-15',periodEnd:'2026-10-15',
 summary:'Historial confirmado. No atribuimos mejoria sin mediciones comparables. '.repeat(30),
 conclusions:'Interpretacion profesional fundada en registros verificables. '.repeat(35),
 recommendations:'Mantener trabajo progresivo y acordar la siguiente sesion con Coach. '.repeat(25),
 evidence:Array.from({length:20},(_,i)=>({
  label:'Registro verificado '+(i+1),
  text:'Evidencia de entrenamiento confirmada. '.repeat(14),
  source:'sessionExecutions',quality:'confirmada',
 })),
 activitySeries:Array.from({length:13},(_,i)=>({
  from:'2026-10-'+String(i+1).padStart(2,'0'),
  to:'2026-10-'+String(i+1).padStart(2,'0'),
  count:i%3,
 })),
};
const sourceFingerprint=`IBERFIT M44 | ${source.reportId} | revision ${source.revision} | ${'a'.repeat(64)}`;
const brandFonts={
  inter:await Deno.readFile('public/m26/fonts/report-inter-regular.ttf'),
  serif:await Deno.readFile('public/m26/fonts/report-serif-regular.ttf'),
  interBold:await Deno.readFile('public/m26/fonts/report-inter-bold.ttf'),
  serifBold:await Deno.readFile('public/m26/fonts/report-serif-bold.ttf'),
};
const render=(input,fingerprint=sourceFingerprint)=>renderEvolutionReportPdf({
 source:input,sourceFingerprint:fingerprint,pdfLib:{PDFDocument,StandardFonts,rgb},
 fontkit,brandFonts,generatedAt:'2026-10-15T12:00:00.000Z',
});
const {norteSignatureBytes,embedNorteSignature,norteMarkBytes,embedNorteMark,drawNorteMark}=await import('../../supabase/functions/iberfit-evolution-report-emission-v1/norte-signature.js');
const sourceBrand=await PDFDocument.load(norteSignatureBytes(),{updateMetadata:false});
if(sourceBrand.getPageCount()!==1||sourceBrand.getPage(0).getWidth()!==495||sourceBrand.getPage(0).getHeight()!==105)throw Error('NORTE_VECTOR_SOURCE_INVALID');
const brandDoc=await PDFDocument.create();await embedNorteSignature(brandDoc);
const markSource=await PDFDocument.load(norteMarkBytes(),{updateMetadata:false});
if(markSource.getPageCount()!==1||markSource.getPage(0).getWidth()!==390||markSource.getPage(0).getHeight()!==390)throw Error('NORTE_MARK_SOURCE_INVALID');
const mark=await embedNorteMark(brandDoc);
drawNorteMark(brandDoc.addPage([595.28,841.89]),mark,{x:100,y:100,width:180,opacity:.028});
await PDFDocument.load(await brandDoc.save(),{updateMetadata:false});
const result=await render(source);
if(!(result.bytes instanceof Uint8Array)||result.bytes.length<1024||
 !new TextDecoder().decode(result.bytes.slice(0,8)).startsWith('%PDF-'))throw Error('M44_RENDERED_BYTES_NOT_A_PDF');
const doc=await PDFDocument.load(result.bytes,{updateMetadata:false});
if(doc.getProducer()!==M44_PDF_TEMPLATE)throw Error('M44_PDF_PRODUCER_MISMATCH');
const pages=doc.getPages();
if(pages.length!==result.pages||pages.length<5)throw Error('M44_PDF_PAGINATION_MISMATCH');
if(result.templateVersion!==M44_PDF_TEMPLATE)throw Error('M44_PDF_TEMPLATE_MISMATCH');
if(!String(doc.getTitle()||'').includes('IBERFIT'))throw Error('M44_PDF_BRANDING_NOT_PRESENT');
if(doc.getSubject()!==sourceFingerprint)throw Error('M44_PDF_SOURCE_FINGERPRINT_MISSING');
const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',result.bytes));
if(digest.length!==32)throw Error('M44_PDF_HASH_INVALID');
console.log(JSON.stringify({ok:true,report:'synthetic only',
 pages:pages.length,evidenceRows:source.evidence.length,bytes:result.bytes.length,sha256Bytes:digest.length,template:M44_PDF_TEMPLATE}));

/* Exercise the exact Edge renderer with the maximum twelve distinct canonical
 * professional comparison rows, not the browser preview or a mocked PDF. */
const reassessment={
 ...source,reportType:'reassessment',sourceType:'professional_followup',
 assessmentId:null,sourceAssessmentId:null,assessmentRevision:null,
 sourceAssessmentRevision:null,activitySeries:[],
 evidence:Array.from({length:12},(_,i)=>({
  label:'Prueba de fuerza '+String(i+1).padStart(2,'0'),
  text:'2026-09-15: 20 kg · 2026-10-15: 22 kg. Comparación profesional revisada; no acredita por sí sola un logro.',
  source:'gx-professional:33333333-3333-4333-8333-'+String(i+1).padStart(12,'0')+':1',
  quality:'revisada',
 })),
 technicalDetail:{notes:'NO_PUBLICAR_NOTA_PRIVADA'},
};
const reFingerprint=sourceFingerprint+' | reassessment';
const re=await render(reassessment,reFingerprint);
const reDoc=await PDFDocument.load(re.bytes,{updateMetadata:false});
const rePages=reDoc.getPages();
if(rePages.length!==re.pages||rePages.length<2||reDoc.getSubject()!==reFingerprint||
 reDoc.getProducer()!==M44_PDF_TEMPLATE||!reDoc.getTitle()?.includes('reevaluación'))
 throw Error('M44_REASSESSMENT_PDF_METADATA_INVALID');
for(const page of rePages){
 const {width,height}=page.getSize();
 if(Math.abs(width-595.28)>0.05||Math.abs(height-841.89)>0.05)
  throw Error('M44_REASSESSMENT_PDF_NOT_A4');
}
const row=reassessment.evidence[0];
const mutations=[
 ['missing evidence',{...reassessment,evidence:[]},'M44_PDF_SOURCE_NOT_CANONICAL'],
 ['duplicate publication',{...reassessment,evidence:[row,{...row,label:'Distinto'}]},'M44_PDF_REASSESSMENT_SOURCE_INVALID'],
 ['duplicate indicator',{...reassessment,evidence:[row,{...reassessment.evidence[1],label:row.label}]},'M44_PDF_REASSESSMENT_SOURCE_INVALID'],
 ['IRI link',{...reassessment,assessmentId:'iri-synthetic'},'M44_PDF_REASSESSMENT_SOURCE_INVALID'],
 ['training series',{...reassessment,activitySeries:[{from:source.periodStart,to:source.periodEnd,count:1}]},'M44_PDF_REASSESSMENT_SOURCE_INVALID'],
 ['wrong envelope',{...reassessment,periodStart:'2026-09-14'},'M44_PDF_REASSESSMENT_SOURCE_INVALID'],
 ['device evidence',{...reassessment,evidence:[{...row,source:'  Connected360:synthetic'}]},'M44_PDF_DEVICE_PUBLICATION_NOT_AUTHORIZED'],
 ['device evidence monthly',{...source,evidence:[{...source.evidence[0],source:'connected360:synthetic'}]},'M44_PDF_DEVICE_PUBLICATION_NOT_AUTHORIZED'],
 ['noncanonical quality',{...reassessment,evidence:[{...row,quality:'confirmada'}]},'M44_PDF_REASSESSMENT_SOURCE_INVALID'],
 ['incompatible unit',{...reassessment,evidence:[{...row,text:row.text.replace('22 kg','22 cm')}]},'M44_PDF_REASSESSMENT_SOURCE_INVALID'],
];
for(const [label,input,expected] of mutations){
 let error;
 try{await render(input);}catch(e){error=e;}
 if(error?.message!==expected)throw Error('M44_REASSESSMENT_NEGATIVE_CASE_FAILED: '+label);
}
if(Deno.args.length===1)await Deno.writeFile(Deno.args[0],re.bytes);
else if(Deno.args.length!==0)throw Error('M44_PDF_SMOKE_ARGUMENTS_INVALID');
console.log(JSON.stringify({ok:true,report:'reassessment synthetic only',pages:rePages.length,
 evidenceRows:reassessment.evidence.length,negativeCases:mutations.length,bytes:re.bytes.length}));

// Actual PDF-lib XObject round trip. Independent PNG with known RGB pixels.
const pngBytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAGElEQVR4nGP4z8DAAMHMPKr///9nYGAAAD1WBi9PX6t+AAAAAElFTkSuQmCC'),c=>c.charCodeAt(0));
const pngInfo=await validatedPngScanlines(pngBytes);
const photoDoc=await PDFDocument.create();
const photo=await embedLosslessPng(photoDoc,pngBytes);
const photoOps={pushGraphicsState,translate,scale,drawObject,popGraphicsState};
if(!photo||photo.width!==3||photo.height!==2||!pngInfo)throw Error('IRI_PNG_FAST_PATH_INVALID');
const photoPage=photoDoc.addPage([200,200]);
drawIriPhoto(photoPage,photo,{x:10,y:10,width:150,height:100},photoOps);
const photoPdf=await photoDoc.save();
const photoReload=await PDFDocument.load(photoPdf,{updateMetadata:false});
const resources=photoReload.getPage(0).node.Resources();
const xobjects=resources.lookup(PDFName.of('XObject'));
if(!xobjects.entries().some(([,ref])=>ref.toString()===photo.ref.toString()))throw Error('IRI_PNG_XOBJECT_NOT_PAINTED');
const image=photoReload.context.lookup(photo.ref,PDFRawStream);
if(image.dict.get(PDFName.of('Filter'))?.toString()!=='/FlateDecode'||image.dict.get(PDFName.of('ColorSpace'))?.toString()!=='/DeviceRGB')throw Error('IRI_PNG_FILTER_INVALID');
const params=image.dict.lookup(PDFName.of('DecodeParms'));
if(params.get(PDFName.of('Predictor'))?.toString()!=='15'||params.get(PDFName.of('Columns'))?.toString()!=='3')throw Error('IRI_PNG_PREDICTOR_INVALID');
const content=image.getContents();
if(content.length!==pngInfo.compressed.length||!content.every((v,i)=>v===pngInfo.compressed[i]))throw Error('IRI_PNG_IDAT_CHANGED');
const alphaBytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAIUlEQVR4nAXBsREAEAAAsXBKM+isYv+NXiKOROba9yWMPmQJB5aDXm1LAAAAAElFTkSuQmCC'),c=>c.charCodeAt(0));
if(await embedLosslessPng(photoDoc,alphaBytes)!==null)throw Error('IRI_PNG_ALPHA_FALLBACK_INVALID');
const alpha=await photoDoc.embedPng(alphaBytes);
drawIriPhoto(photoPage,alpha,{x:10,y:120,width:30,height:20},photoOps);
await PDFDocument.load(await photoDoc.save(),{updateMetadata:false});
const other=await PDFDocument.create();
let crossDocRejected=false;
try{drawIriPhoto(other.addPage(),photo,{x:0,y:0,width:1,height:1},photoOps);}catch(e){crossDocRejected=e.message==='IRI_PNG_DOCUMENT_MISMATCH';}
if(!crossDocRejected)throw Error('IRI_PNG_CROSS_DOCUMENT_NOT_REJECTED');
console.log('IRI_LOSSLESS_PNG_PDF_ROUNDTRIP=GREEN');
