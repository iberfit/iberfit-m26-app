// Branded, server-owned M44 evolution PDF renderer. pdf-lib injected by Edge.
// Rendering is based on the canonical, redacted, published server snapshot.
import {embedNorteSignature,drawNorteSignature,embedNorteMark,drawNorteMark} from './norte-signature.js';
import {readDatedTrends,trendGeometry,trendReading,formatTrendNumber,readTrainingCalendar,calendarDescription,WELLBEING_BUNDLE_LABEL,wellbeingBundleDescription} from './report-trend-contract.js';
export const M44_PDF_TEMPLATE='iberfit-evolution-a4-brand-v5';
export const M44_ACCEPTED_REPLAY_TEMPLATES=Object.freeze(['iberfit-evolution-a4-brand-v2','iberfit-evolution-a4-brand-v3','iberfit-evolution-a4-brand-v4',M44_PDF_TEMPLATE]);
const W=595.28,H=841.89;
// Keep the public report vocabulary aligned with the existing A4 preview.
const REPORT_LABELS=Object.freeze({'post-session':'Informe post-sesión',weekly:'Resumen semanal',monthly:'Informe mensual',quarterly:'Informe trimestral','year-in-iberfit':'Tu año en IBERFIT',reassessment:'Informe de reevaluación'});
const SOURCE_LABELS=Object.freeze({sessionExecutions:'Sesiones IBERFIT confirmadas','session_execution':'Sesión IBERFIT confirmada','session_execution_period':'Historial de sesiones confirmadas',appointments:'Citas verificadas','appointments+sessionExecutions':'Citas verificadas y sesiones IBERFIT confirmadas',checkins:'Registros de bienestar',trainingCycles:'Planificación publicada IBERFIT','canonical-store':'Historial canónico IBERFIT',wearableDailySummaries:'Datos de dispositivo, solo contexto',professional_followup:'Comparaciones profesionales revisadas'});
const publicLabel=(dictionary,key,fallback)=>Object.hasOwn(dictionary,key)?dictionary[key]:fallback;
const shortDate=value=>value.slice(8,10)+'/'+value.slice(5,7);
const C={forest:[11/255,19/255,16/255],forest2:[19/255,34/255,28/255],gold:[197/255,160/255,89/255],
 cream:[245/255,245/255,240/255],ink:[.075,.133,.11],muted:[.30,.37,.33],rule:[.80,.83,.79],paper:[.993,.985,.963],soft:[.933,.936,.907],darkGold:[.45,.34,.16]};
function safe(v,n=2500){
 return String(v??'').replace(/[–—]/gu,'-').replace(/[“”]/gu,'"').replace(/[‘’]/gu,"'").replace(/[\u{10000}-\u{10ffff}]/gu,'')
 .replace(/[^\x20-\xff\n]/gu,' ').replace(/[ \t]+/gu,' ').trim().slice(0,n);
}
// Keep intentional line breaks in professional narrative. The canonical
// database limits each field to 2500 characters; do not silently cut a longer
// snapshot accepted from a future producer.
function narrative(v,fallback){
 const raw=String(v??'').replace(/\r\n?/gu,'\n');
 if(raw.length>2500)throw Error('M44_PDF_NARRATIVE_VOLUME_REVIEW_REQUIRED');
 return safe(raw)||fallback;
}
function validCivilDate(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/u.test(value))return false;
 const day=new Date(value+'T00:00:00.000Z');
 return Number.isFinite(day.getTime())&&day.toISOString().slice(0,10)===value;
}
// The official renderer enforces the same activity contract as the private
// preview. No truncation, coerced zero, overlapping buckets or false dates.
export function validateOfficialActivitySeries(series,start,end){
 if(!validCivilDate(start)||!validCivilDate(end)||start>end||!Array.isArray(series)||series.length>13)return false;
 return series.every((item,index)=>item&&validCivilDate(item.from)&&validCivilDate(item.to)
  &&item.from>=start&&item.to<=end&&item.from<=item.to
  &&Number.isSafeInteger(item.count)&&item.count>=0&&(!index||series[index-1].to<item.from));
}
const PROFESSIONAL_SOURCE=/^gx-professional:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([1-9][0-9]{0,9})$/u;
const professionalSource=value=>{
 const match=typeof value==='string'?value.match(PROFESSIONAL_SOURCE):null;
 return match&&Number(match[2])<=2147483647?match[1]:null;
};
const reservedDeviceEvidence=row=>typeof row?.source==='string'&&row.source.trim().toLowerCase().startsWith('connected360:');
// Defense in depth; live SQL proof and authorization remain mandatory.
export function validateOfficialReassessmentSource(source){
 if(source?.reportType!=='reassessment'||!validCivilDate(source.periodStart)||!validCivilDate(source.periodEnd)
 ||source.periodStart>=source.periodEnd||(Date.parse(source.periodEnd)-Date.parse(source.periodStart))/86400000>366
 ||!Array.isArray(source.evidence)||source.evidence.length<1||source.evidence.length>12
 ||!Array.isArray(source.activitySeries)||source.activitySeries.length!==0
 ||['assessmentId','assessmentRevision','sourceAssessmentId','sourceAssessmentRevision'].some(k=>source[k]!=null))return false;
 const labels=new Set(),refs=new Set();let earliest=null,latest=null;
 for(const row of source.evidence){
  const ref=professionalSource(row?.source);
  if(!ref||refs.has(ref)||typeof row.label!=='string'||!row.label.trim()||labels.has(row.label)
   ||row.quality!=='revisada'||typeof row.text!=='string'||Object.keys(row).length!==4)return false;
  const m=row.text.match(/^(\d{4}-\d{2}-\d{2}): -?\d+(?:,\d+)? (rep|lpm|%|kg|cm|s) · (\d{4}-\d{2}-\d{2}): -?\d+(?:,\d+)? \2\. Comparación profesional revisada; no acredita por sí sola un logro\.$/u);
  if(!m||!validCivilDate(m[1])||!validCivilDate(m[3])||m[1]>=m[3]||m[1]<source.periodStart||m[3]>source.periodEnd)return false;
  refs.add(ref);labels.add(row.label);
  if(earliest===null||m[1]<earliest)earliest=m[1];
  if(latest===null||m[3]>latest)latest=m[3];
 }
 return earliest===source.periodStart&&latest===source.periodEnd;
}
function wrap(font,size,v,width,max=2500){
 const words=safe(v,max).split(/\s+/u).filter(Boolean),lines=[];let line='';
 for(let word of words){
  while(font.widthOfTextAtSize(word,size)>width){
   if(line){lines.push(line);line='';}
   let k=1;while(k<word.length&&font.widthOfTextAtSize(word.slice(0,k+1),size)<=width)k++;
   lines.push(word.slice(0,k));word=word.slice(k);
  }
  if(!word)continue;
  const next=line?line+' '+word:word;
  if(line&&font.widthOfTextAtSize(next,size)>width){lines.push(line);line=word;}
  else line=next;
 }
 if(line)lines.push(line);
 return lines.length?lines:['Sin registro'];
}
export async function renderEvolutionReportPdf({source,sourceFingerprint,pdfLib,brandImageBytes,brandFonts,fontkit,generatedAt}={}){
 if(!source||!pdfLib?.PDFDocument||!pdfLib?.StandardFonts||!pdfLib?.rgb)
  throw Error('M44_PDF_RENDER_INPUT_INVALID');
 if(!/^[0-9a-f]{8}-/iu.test(String(source.reportId||''))||
  !validCivilDate(source.periodStart)||!validCivilDate(source.periodEnd)||source.periodStart>source.periodEnd||
  !Array.isArray(source.evidence)||!source.evidence.length)
  throw Error('M44_PDF_SOURCE_NOT_CANONICAL');
 // Never silently omit authorized evidence from a signed professional report.
 // An extreme payload is rejected for Coach review instead of being clipped.
 if(source.evidence.length>80)throw Error('M44_PDF_EVIDENCE_VOLUME_REVIEW_REQUIRED');
 if(source.evidence.some(reservedDeviceEvidence))throw Error('M44_PDF_DEVICE_PUBLICATION_NOT_AUTHORIZED');
 const reassessment=source.reportType==='reassessment';
 if(reassessment&&!validateOfficialReassessmentSource(source))throw Error('M44_PDF_REASSESSMENT_SOURCE_INVALID');
 if(!validateOfficialActivitySeries(source.activitySeries??[],source.periodStart,source.periodEnd))
  throw Error('M44_PDF_ACTIVITY_SERIES_INVALID');
 const {PDFDocument,StandardFonts,rgb}=pdfLib,doc=await PDFDocument.create();
 // Reject issuance if the actual first-party brand fonts are missing.
 // This is the same Inter/Source Serif identity used by the HTML A4 preview.
 if(!fontkit||!brandFonts?.inter||!brandFonts?.serif)
  throw Error('M44_PDF_BRAND_FONTS_REQUIRED');
 // Embed an actual subset font program, not a raw WOFF2 webfont in FontFile2.
 // Real PDF raster/extraction acceptance must verify glyphs before promotion.
 doc.registerFontkit(fontkit);
 const validFont=b=>b instanceof Uint8Array&&b.length>1000&&b[0]===0&&b[1]===1&&b[2]===0&&b[3]===0;
 if(![brandFonts.serif,brandFonts.inter,brandFonts.serifBold,brandFonts.interBold].every(validFont))
  throw Error('M44_PDF_STATIC_TTF_REQUIRED');
 const serif=await doc.embedFont(brandFonts.serif,{subset:true});
 const sans=await doc.embedFont(brandFonts.inter,{subset:true});
 const serifBold=await doc.embedFont(brandFonts.serifBold,{subset:true});
 const bold=await doc.embedFont(brandFonts.interBold,{subset:true});
 const color=k=>rgb(...C[k]),pages=[];
 const M=43,R=W-M,WIDTH=R-M,BASE=72;
 const fmt=n=>new Intl.NumberFormat('es-CL',{maximumFractionDigits:1}).format(n);
 const humanDate=v=>validCivilDate(v)?v.slice(8,10)+'/'+v.slice(5,7)+'/'+v.slice(0,4):safe(v);
 const reportName=publicLabel(REPORT_LABELS,source.reportType,'Informe de evolución');
 const interval=humanDate(source.periodStart)+' - '+humanDate(source.periodEnd);
 const series=source.activitySeries??[];
 const trends=readDatedTrends(source.evidence,source.periodStart,source.periodEnd);
 const calendar=source.reportType==='year-in-iberfit'?readTrainingCalendar(source.evidence,source.periodStart,source.periodEnd,series):null;
 // Production pdf-lib provides embedPdf; the optional legacy image argument
 // is retained for historical callers and synthetic renderer harnesses.
 const norte=typeof doc.embedPdf==='function'?await embedNorteSignature(doc):null;
 const mark=norte?await embedNorteMark(doc):null;
 let logo=null;
 if(!norte&&brandImageBytes){try{logo=await doc.embedPng(brandImageBytes);}catch{/* wordmark remains */}}
 let current,y,section='Tu seguimiento';
 const text=(v,x,at,size=10,font=sans,c='ink')=>current.drawText(safe(v),{x,y:at,size,font,color:color(c)});
 const line=(x,at,x2,c='rule')=>current.drawLine({start:{x,y:at},end:{x:x2,y:at},thickness:.65,color:color(c)});
 const rect=(x,at,width,height,c)=>current.drawRectangle({x,y:at,width,height,color:color(c)});
 function add(title,first=false){
  current=doc.addPage([W,H]);pages.push(current);section=title;
  rect(0,0,W,H,'paper');rect(0,H-7,W,7,'forest');
  if(first){
   rect(0,H-216,W,209,'forest');
   if(norte)drawNorteSignature(current,norte,{x:M,y:H-49,width:176});
   else text('IBERFIT',M,H-42,17,bold,'cream');
   text('ENTRENAMIENTO PERSONAL CON CRITERIO',M,H-64,7.3,bold,'gold');
   if(logo){const scale=Math.min(49/logo.width,49/logo.height);current.drawImage(logo,{x:R-logo.width*scale,y:H-64,width:logo.width*scale,height:logo.height*scale});}
   let ty=H-103;
   for(const t of wrap(serifBold,33,reportName,WIDTH-4)){text(t,M,ty,33,serifBold,'cream');ty-=36;}
   text('PREPARADO PARA',M,H-158,7.8,bold,'gold');
   for(const [i,t] of wrap(sans,11,safe(source.clientName,100)||'Cliente IBERFIT',WIDTH*.58).entries())text(t,M,H-174-i*13,11,sans,'cream');
   text('PERIODO ANALIZADO',M+WIDTH*.60,H-158,7.8,bold,'gold');
   text(interval,M+WIDTH*.60,H-174,10,sans,'cream');
   y=H-239;
  }else{
   if(mark)drawNorteMark(current,mark,{x:R-20,y:H-41,width:20});
   text('IBERFIT',M,H-36,13,bold,'forest');text(reportName,M+102,H-36,9,sans,'muted');line(M,H-46,R,'gold');
   let ty=H-79;
   for(const t of wrap(serifBold,25,title,WIDTH)){text(t,M,ty,25,serifBold,'forest');ty-=28;}
   y=ty-9;
  }
 }
 function next(){const base=section.replace(/ · continuación$/u,'');add(base+' · continuación');}
 function ensure(h){if(y-h<BASE)next();}
 function block(v,{font=sans,size=10.5,leading=14.5,c='ink',gap=10}={}){
  for(const row of wrap(font,size,v,WIDTH)){
   ensure(leading);text(row,M,y,size,font,c);y-=leading;
  }y-=gap;
 }
 // Draw bounded lines with intentional paragraph spacing. A blank line is
 // never allowed to generate a page on its own. Every new page has its header.
 function narrativeBlock(v,fallback,{dark=false}={}){
  const rows=narrative(v,fallback).split('\n');
  let blank=false;
  for(const raw of rows){
   if(!raw.trim()){blank=true;continue;}
   const lines=wrap(sans,10.5,raw,WIDTH-(dark?30:0));
   for(let i=0;i<lines.length;i++){
    const gap=blank&&i===0?8:0,leading=15;
    ensure(leading+gap+(dark?12:0));
    y-=gap;
    if(dark)rect(M,y-7,WIDTH,leading+gap+1,'forest');
    text(lines[i],M+(dark?15:0),y-1,10.5,sans,dark?'cream':'ink');
    y-=leading;blank=false;
   }
  }
  y-=14;
 }
 function heading(v){ensure(43);line(M,y+7,R);text(safe(v,90).toUpperCase(),M,y-7,8.8,bold,'darkGold');y-=25;}
 const rowText=item=>{const raw=String(item?.text??'');if(raw.length>2500)throw Error('M44_PDF_EVIDENCE_VOLUME_REVIEW_REQUIRED');return safe(raw)||'Sin registro';};
 const rowBy=(labels,src)=>source.evidence.find(e=>labels.includes(e?.label)&&e?.source===src);
 const countValue=item=>{const raw=rowText(item);return /^\d+$/u.test(raw)&&Number.isSafeInteger(Number(raw))?Number(raw):null;};
 const sessions=countValue(rowBy(['Sesiones confirmadas','Sesiones ejecutadas','Sesiones del último año'],'sessionExecutions'));
 const days=countValue(rowBy(['Días con entrenamiento confirmado'],'sessionExecutions'));
 const consistency=rowText(rowBy(['Constancia'],'appointments+sessionExecutions')).match(/^(\d+) de (\d+) citas programadas cumplidas/u);
 const wellbeing=rowText(rowBy(['Bienestar'],'checkins')).match(/^(\d+) registros? en el periodo/u);
 const volumeMatch=rowText(rowBy(['Volumen comparable'],'sessionExecutions')).match(/\((\d+) y (\d+) sesiones; medias (\d+(?:\.\d+)?) y (\d+(?:\.\d+)?) kg·rep\)/u);
 const volume=volumeMatch?volumeMatch.slice(1).map(Number):null;
 const metrics=[];
 if(reassessment)metrics.push([fmt(source.evidence.length),'Comparaciones revisadas']);
 if(sessions!==null)metrics.push([fmt(sessions),'Sesiones confirmadas']);
 if(consistency&&Number(consistency[2])>0&&Number(consistency[1])<=Number(consistency[2]))metrics.push([fmt(100*Number(consistency[1])/Number(consistency[2]))+'%','Citas cumplidas']);
 else if(days!==null)metrics.push([fmt(days),'Días con entrenamiento']);
 if(wellbeing)metrics.push([fmt(Number(wellbeing[1])),'Registros de bienestar']);
 if(metrics.length<3&&days!==null&&!metrics.some(m=>m[1]==='Días con entrenamiento'))metrics.push([fmt(days),'Días con entrenamiento']);
 if(metrics.length<3&&series.length&&sessions===null)metrics.push([fmt(series.reduce((n,r)=>n+r.count,0)),'Sesiones representadas']);
 function metricBand(){
  if(!metrics.length)return;
  const cell=WIDTH/metrics.length;rect(M,y-64,WIDTH,72,'soft');
  metrics.forEach(([v,label],i)=>{const x=M+i*cell+13;if(i)current.drawLine({start:{x:x-13,y:y-53},end:{x:x-13,y:y-4},thickness:.65,color:color('rule')});
   const size=Math.min(27,27*(cell-26)/Math.max(1,serifBold.widthOfTextAtSize(v,27)));text(v,x,y-23,size,serifBold,'forest');
   for(const [j,t] of wrap(sans,8.8,label,cell-26).entries())text(t,x,y-41-j*11,8.8,sans,'muted');
  });y-=84;
 }
 add('Tu seguimiento',true);metricBand();
 heading('El periodo en perspectiva');narrativeBlock(source.summary,'Sin resumen confirmado.');
 const goal=source.evidence.find(r=>r.label==='Objetivo del ciclo vigente'&&r.source==='trainingCycles');
 if(goal){ensure(150);heading('Tu objetivo acordado');block(rowText(goal),{font:serif,size:12,leading:16,gap:10});}
 if(series.length){
  const chartH=133,rows=Math.ceil(series.length/2),required=chartH+rows*16+96;
  if(y-required<BASE)add('Continuidad del entrenamiento');
  heading('Sesiones confirmadas por periodo');
  const max=Math.max(1,...series.map(r=>r.count)),top=y-14,bottom=top-chartH,left=M+24,right=R-4,slot=(right-left)/series.length;
  [0,.5,1].forEach(r=>{const at=bottom+chartH*r;line(left,at,right);const value=max*r;if(Number.isInteger(value))text(String(value),M,at-3,8,sans,'muted');});
  series.forEach((r,i)=>{const bw=Math.min(29,slot*.60),x=left+i*slot+(slot-bw)/2,h=chartH*r.count/max;
   if(h)rect(x,bottom,bw,h,'forest2');
   const v=String(r.count);text(v,x+bw/2-bold.widthOfTextAtSize(v,8.5)/2,bottom+h+6,8.5,bold,'forest');
   const tick=shortDate(r.from);text(tick,x+bw/2-sans.widthOfTextAtSize(tick,7.3)/2,bottom-15,7.3,sans,'muted');
  });
  y=bottom-34;block('Total representado: '+series.reduce((n,r)=>n+r.count,0)+' sesiones confirmadas.',{font:bold,size:10,gap:5});
  const cell=(WIDTH-16)/2;
  series.forEach((r,i)=>{
   const col=i%2,x=M+col*(cell+16);
   if(col===0)ensure(17);
   line(x,y+6,x+cell);
   text(r.from+' a '+r.to,x,y-4,8,sans,'muted');
   const v=String(r.count);text(v,x+cell-bold.widthOfTextAtSize(v,9),y-4,9,bold,'forest');
   if(col===1||i===series.length-1)y-=16;
  });
  y-=9;block('Actividad registrada, no esfuerzo ni adherencia. Cero sesiones confirmadas no demuestra inactividad.',{size:8.5,leading:11,c:'muted',gap:8});
 }
 if(calendar){
  if(y<270)add('Un año, día a día');
  ensure(195);heading('Tu calendario de entrenamiento');
  text(calendar.count+' días',M,y-6,22,serifBold,'forest');text(calendar.weeks+' semanas con registros / '+calendar.longest+' consecutivas',M+145,y-3,10,sans,'muted');
  const step=(WIDTH-25)/Math.max(54,calendar.columns),left=M+20,top=y-40;
  calendar.months.forEach(m=>text(m.month.slice(5),left+m.week*step,top+8,7,sans,'muted'));
  ['L','M','X','J','V','S','D'].forEach((v,i)=>text(v,M+4,top-i*step-6,7,sans,'muted'));
  calendar.cells.forEach(p=>rect(left+p.week*step,top-(p.weekday+1)*step,step-1.6,step-1.6,p.active?'forest2':'soft'));
  y=top-7*step-18;
  block('Verde: día con sesión confirmada. Claro: sin sesión confirmada, no inactividad demostrada.',{size:8.5,leading:11,c:'muted',gap:5});
  const cell=WIDTH/4;
  calendar.months.forEach((m,i)=>{if(i%4===0)ensure(20);const x=M+(i%4)*cell;text(m.month+'  '+m.active+'/'+m.days,x,y,8.5,sans,'ink');if(i%4===3||i===calendar.months.length-1)y-=16;});
  y-=8;
 }
 for(const trend of trends){
  if(y<325)add('Evolución registrada');
  ensure(272);heading('Tendencia: '+trend.label);
  const reading=trendReading(trend),a=reading.first,b=reading.last;
  const axis=trendGeometry(trend),axisLabels=[0,.5,1].map(r=>formatTrendNumber(axis.max*(1-r)));
  const left=M+Math.max(37,...axisLabels.map(t=>sans.widthOfTextAtSize(t,7.5)+8));
  const g=trendGeometry(trend,{width:R-9-left,height:100}),top=y-76,bottom=top-100;
  const half=WIDTH/2-12;
  function valueAt(value,x){const label=formatTrendNumber(value)+' '+trend.unit;const size=Math.min(17,17*half/Math.max(1,serifBold.widthOfTextAtSize(label,17)));text(label,x,y-4,size,serifBold,'forest');}
  valueAt(a.value,M);text('Primera · '+humanDate(a.date),M,y-20,8,sans,'muted');
  valueAt(b.value,M+WIDTH*.55);text('Última · '+humanDate(b.date),M+WIDTH*.55,y-20,8,sans,'muted');
  line(M,y-28,R);
  text('Diferencia entre mediciones',M,y-39,8,sans,'muted');
  text(reading.deltaLabel,M,y-53,11,bold,'forest');
  text(reading.rangeCaption,M+WIDTH*.48,y-39,8,sans,'muted');
  const rangeSize=Math.min(10,10*(WIDTH*.52)/Math.max(1,bold.widthOfTextAtSize(reading.rangeLabel,10)));
  text(reading.rangeLabel,M+WIDTH*.48,y-53,rangeSize,bold,'forest');
  [0,.5,1].forEach((r,i)=>{const at=top-r*100;line(left,at,R-9);const label=axisLabels[i];text(label,left-6-sans.widthOfTextAtSize(label,7.5),at-3,7.5,sans,'muted');});
  for(const [a,b] of g.segments)current.drawLine({start:{x:left+a.x,y:top-a.y},end:{x:left+b.x,y:top-b.y},thickness:1.6,color:color('forest2'),dashArray:[3,2]});
  g.coords.forEach((p,i)=>current.drawCircle({x:left+p.x,y:top-p.y,size:2.7,color:color(i===g.coords.length-1?'gold':'forest2')}));
  text(humanDate(source.periodStart),left,bottom-13,7.8,sans,'muted');
  const end=humanDate(source.periodEnd);text(end,R-9-sans.widthOfTextAtSize(end,7.8),bottom-13,7.8,sans,'muted');
  y=bottom-29;
  block(trend.points.length+' de '+trend.total+' días registrados; medias diarias. La diferencia no acredita por sí sola una mejora. Líneas discontinuas: guía visual, no medición continua. Huecos superiores a '+g.gapDays+' días no se unen.',{size:8.5,leading:11,c:'muted',gap:7});
 }
 // The compact wellbeing bundle may contain multiple series. Preserve each
 // exact displayed daily mean in readable vector text, not only chart points.
 for(let i=0;i<trends.length;i+=2){
  add('Lecturas de referencia');
  block('Valores exactos de las medias diarias incluidas en las gráficas. No se reconstruyen días no disponibles ni se infieren mediciones entre puntos.',{size:9.5,leading:13,c:'muted',gap:16});
  const cell=(WIDTH-22)/2;
  trends.slice(i,i+2).forEach((t,col)=>{
   const x=M+col*(cell+22),right=x+cell;
   text(t.label,x,y,15,serifBold,'forest');text(t.unit,x,y-18,9,sans,'muted');
   rect(x,y-47,cell,19,'soft');text('Fecha',x+6,y-41,8,bold,'muted');
   const label='Media diaria';text(label,right-6-bold.widthOfTextAtSize(label,8),y-41,8,bold,'muted');
   t.points.forEach((p,j)=>{const at=y-66-j*19,v=formatTrendNumber(p.value);text(humanDate(p.date),x+6,at,9,sans,'ink');text(v,right-6-bold.widthOfTextAtSize(v,9),at,9,bold,'forest');line(x,at-5,right);});
  });
  y-=85+Math.max(...trends.slice(i,i+2).map(t=>t.points.length))*19;
 }
 // Preserve every approved evidence row; compact typography and measured
 // keep-together layout replace arbitrary page breaks and orphan rows.
 if(y<235)add('Resultados y comparaciones');
 if(volume&&volume.every(Number.isFinite)&&volume[0]>0&&volume[1]>0&&Math.max(volume[2],volume[3])>0){
  ensure(156);heading('Trabajo de fuerza comparable');
  const max=Math.max(volume[2],volume[3]),barWidth=WIDTH-170;
  for(let i=0;i<2;i++){
   const cy=y-i*34,label=i?'Grupo reciente':'Grupo anterior',v=volume[i+2];
   text(label,M,cy,9.5,bold,'forest');text(String(volume[i])+' sesiones',M,cy-12,8,sans,'muted');
   rect(M+112,cy-8,barWidth,11,'soft');
   if(v>0)rect(M+112,cy-8,barWidth*v/max,11,i?'forest2':'gold');
   const reading=fmt(v)+' kg·rep';text(reading,R-sans.widthOfTextAtSize(reading,9),cy-6,9,sans,'ink');
  }
  y-=80;block('Media de carga × repeticiones en cada grupo. La diferencia de trabajo no equivale a una mejora del rendimiento.',{size:8.5,leading:12,c:'muted',gap:8});
 }
 // Reserve enough room for heading, explanation and the actual first evidence.
 if(y<220)add('Resultados verificables');
 section='Resultados verificables';
 heading('Resultados verificables');
 block('No se rellenan mediciones ausentes con estimaciones.',{size:8.8,leading:12,c:'muted',gap:8});
 for(const [i,item] of source.evidence.entries()){
  const title=safe(item?.label,120);
 const parsedTrend=trends.find(t=>'Tendencia: '+t.label===item?.label);
 const value=item?.label===WELLBEING_BUNDLE_LABEL?wellbeingBundleDescription(source.evidence,source.periodStart,source.periodEnd):parsedTrend?parsedTrend.points.length+' de '+parsedTrend.total+' días registrados ('+parsedTrend.unit+'). '+parsedTrend.points.map(p=>humanDate(p.date)+': '+formatTrendNumber(p.value)).join(' · '):item?.label==='Calendario de entrenamiento'?(calendar?calendarDescription(calendar):'Registro diario no interpretable; requiere revisión.'):rowText(item);
  const provenance='Fuente: '+(professionalSource(item?.source)&&item?.quality==='revisada'?'Comparación profesional contrastada':publicLabel(SOURCE_LABELS,item?.source,safe(item?.source,100)))+' / '+(safe(item?.quality,70)||'registrada');
  const titleLines=wrap(bold,10,title,WIDTH-26),valueLines=wrap(sans,10.2,value,WIDTH-26,Math.max(2500,value.length)),sourceLines=wrap(sans,8,provenance,WIDTH-26);
  // Preserve the evidence title and first reading together; then flow
  // every value and provenance line across pages. A single tall row must
  // never be positioned below the page footer.
  ensure(titleLines.length*13+14+15);line(M,y+6,R);
  text(String(i+1).padStart(2,'0'),M,y-5,8,bold,'darkGold');y-=5;
  for(const t of titleLines){text(t,M+26,y,10,bold,'forest');y-=13;}
  function evidenceLine(t,size,font,c,leading){
   if(y-leading<BASE){next();text(String(i+1).padStart(2,'0')+' / CONT.',M,y,8,bold,'darkGold');y-=18;}
   text(t,M+26,y,size,font,c);y-=leading;
  }
  for(const t of valueLines)evidenceLine(t,10.2,sans,'ink',14);
  for(const t of sourceLines)evidenceLine(t,8,sans,'muted',10);
  y-=9;
 }
 if(y<260)add('Tu siguiente paso');
 section='Tu siguiente paso';
 heading('Interpretación profesional');narrativeBlock(source.conclusions,'Interpretación pendiente.');
 heading('Próximo paso propuesto');narrativeBlock(source.recommendations,'Propuesta pendiente.',{dark:true});
 heading('Transparencia');block('Fuente principal: '+publicLabel(SOURCE_LABELS,source.sourceType,reassessment?'Comparaciones profesionales revisadas':'Evidencia canónica IBERFIT')+'. Periodo: '+interval+'. El diagnóstico inicial IRI se mantiene separado. Los datos de dispositivos no sustituyen una sesión confirmada.',{size:8.5,leading:12,c:'muted',gap:4});
 for(let i=0;i<pages.length;i++){
  current=pages[i];line(M,51,R);text('IBERFIT / EVOLUCIÓN Y SEGUIMIENTO',M,35,7.5,bold,'muted');
  const count=String(i+1)+' / '+String(pages.length);text(count,R-sans.widthOfTextAtSize(count,8),35,8,sans,'muted');
 }
 doc.setTitle('IBERFIT / '+reportName+' / '+safe(source.clientName,70));
 doc.setCreator('IBERFIT');doc.setProducer(M44_PDF_TEMPLATE);
 if(sourceFingerprint)doc.setSubject(String(sourceFingerprint));
 doc.setCreationDate(new Date(generatedAt||new Date().toISOString()));
 const bytes=await doc.save({useObjectStreams:false});
 if(bytes.length<1024||bytes.length>20971520)throw Error('M44_PDF_RENDER_SIZE_INVALID');
 return {bytes,pages:pages.length,templateVersion:M44_PDF_TEMPLATE};
}
