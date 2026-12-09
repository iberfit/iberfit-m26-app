// Fixed Spanish A4 document, NOT an official issued IRI/evolution report.
// Document language intentionally matches the existing IRI/evolution print policy.
export const SESSION_PDF_DOCUMENT_LANGUAGE='es';
// No network, storage, clinical results or publication changes.
import {assertFrozenOccurrencePrescription} from './occurrence-workout-draft.js';
import {readPrescribedPreparation} from './strength-preparation.js';
import {validateSessionDraft} from './session-builder.js';
import {EXERCISE_METRIC_FIELDS,exerciseMeasurementProfile} from '../exercises/measurement-profiles.js';
import {exerciseDisplayName} from '../exercises/names.js';
import {sessionVisibilityLevel,sessionDeliveryModality} from '../rc39/session-policy.js';
import {SESSION_PDF_MARK,SESSION_PDF_WIDTHS} from './session-pdf-brand.js';

const GROUPS=Object.freeze({biserie:'Biserie',triserie:'Triserie',circuito:'Circuito',amrap:'AMRAP',tabata:'Tabata'});
const FIELD_LABELS=Object.freeze({reps:'Repeticiones / tiempo',plannedLoad:'Carga prevista',restSeconds:'Descanso (s)',tempo:'Tempo',targetRpe:'RPE objetivo',targetRir:'RIR objetivo'});
const fail=code=>{throw new Error('M26_SESSION_PDF_'+code);};
const text=v=>String(v??'').normalize('NFC').replace(/\r\n?/g,'\n').replace(/[\t\u00a0]/g,' ').trim();
const present=v=>v!==undefined&&v!==null&&text(v)!=='';
const CP1252='€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
function bytes(value){
  return Array.from(text(value),c=>{
    const n=c.codePointAt(0),special=CP1252.indexOf(c);
    if(n>=32&&n<=126||n>=160&&n<=255)return n;
    if(special>=0&&n>159)return 128+special;
    fail('UNSUPPORTED_TEXT');
  });
}
const HEX=b=>b.map(n=>n.toString(16).padStart(2,'0')).join('').toUpperCase();
function width(value,font,size){return bytes(value).reduce((n,b)=>n+SESSION_PDF_WIDTHS[font][b-32],0)*size/1000;}
function wrap(value,font,size,max){
  const lines=[];
  for(const paragraph of text(value).split('\n')){
    let line='';
    for(const word of paragraph.split(/ +/).filter(Boolean)){
      if(line&&width(line+' '+word,font,size)>max){lines.push(line);line='';}
      if(width(word,font,size)>max){
        for(const c of word){if(line&&width(line+c,font,size)>max){lines.push(line);line='';}line+=c;}
      }else line+=(line?' ':'')+word;
    }
    if(line)lines.push(line);
  }
  return lines;
}
export function sessionPdfRecord(record,catalog,{clientId,sessionId}={}){
  const body=record?.body??record;
  if(!body||typeof body!=='object'||!clientId||!sessionId)fail('SCOPE');
  const ids=[record.id,body.id].filter(present),owners=[record.clientId,record.client_id,body.clientId,body.client_id].filter(present);
  if(!ids.length||ids.some(id=>id!==sessionId)||!owners.length||owners.some(id=>id!==clientId))fail('SCOPE');
  const states=[record.status,record.estado,body.status,body.estado].filter(present).map(s=>String(s).trim().toLowerCase());
  if(!states.length||states.some(s=>!['published','publicado','publicada'].includes(s)))fail('STATE');
  if(sessionVisibilityLevel(record)==='hidden')fail('STATE');
  // Canonical body, never override it with stale outer prescription fields.
  const source={...body,id:sessionId,clientId,status:states[0]};
  if(!validateSessionDraft(source,catalog).ok)fail('INVALID_PLAN');
  return source;
}
export function buildSessionPdfModel(session,catalog,{clientName='',published=false}={}){
  if(text(clientName).length>200)fail('INVALID_PLAN');
  if(!session||(!published&&(session.status!=='draft'||session.previewAccepted!==true))||!validateSessionDraft(session,catalog).ok)fail('INVALID_PLAN');
  if(published&&!['published','publicado','publicada'].includes(String(session.status).toLowerCase()))fail('STATE');
  const linesFor=(id,p)=>{
    const ex=catalog.get(id);if(!ex)fail('INVALID_PLAN');
    const profile=exerciseMeasurementProfile({...ex,measurementProfile:p.measurementProfile});
    const fields=Object.entries(FIELD_LABELS).filter(([key])=>present(p[key])&&(!profile.cardio||!['reps','plannedLoad','tempo','targetRir'].includes(key)))
      .map(([key,label])=>label+': '+text(p[key]));
    for(const [key,field] of Object.entries(EXERCISE_METRIC_FIELDS))if(present(p[key]))fields.push(field.label.replace(' · opcional','')+': '+text(p[key]));
    if(prescriptionAlternative(p)){
      const alternative=catalog.get(p.alternativeId);if(!alternative)fail('INVALID_PLAN');fields.push('Alternativa prevista: '+exerciseDisplayName(alternative,SESSION_PDF_DOCUMENT_LANGUAGE));
    }
    const preparation=readPrescribedPreparation(p,profile);
    const notes=preparation?preparation.prefix:p.prescriptionNotes;
    const guidance=[];
    if(present(notes))guidance.push('Indicaciones: '+text(notes));
    if(present(p.progression))guidance.push('Progresión prevista: '+text(p.progression));
    return {name:exerciseDisplayName(ex,SESSION_PDF_DOCUMENT_LANGUAGE),fields,guidance,...(preparation?{preparation:preparation.rows.map(row=>`${row.reps} × ${row.load}`)}:{})};
  };
  return {title:text(session.title),clientName:text(clientName),duration:session.durationMinutes,
    modality:({presencial:'Presencial con entrenador',guiada_en_app:'Guiada autónoma',online:'Online con entrenador'})[sessionDeliveryModality(session)]||'Modalidad no especificada',published,
    blocks:session.blocks.map((b,i)=>b.type==='exercise'?{
      heading:`${String(i+1).padStart(2,'0')}  ${exerciseDisplayName(catalog.get(b.exerciseId),SESSION_PDF_DOCUMENT_LANGUAGE)}`,
      exercises:[{...linesFor(b.exerciseId,b),name:'',quantity:`${b.sets} ${exerciseMeasurementProfile({...catalog.get(b.exerciseId),measurementProfile:b.measurementProfile}).cardio?(Number(b.sets)===1?'bloque':'bloques'):(Number(b.sets)===1?'serie':'series')}`}],
    }:{heading:`${String(i+1).padStart(2,'0')}  ${GROUPS[b.type]} · ${b.rounds} rondas`,exercises:b.exerciseIds.map((id)=>linesFor(id,b.prescriptions[id]))})};
}
// U60 private-read output only. Never reconstruct a dated prescription from
// the current template, public calendar title, actual results or defaults.
export function buildDatedSessionPdfModel(verified,catalog,{row,clientId}={}){
  const o=verified?.occurrence,p=verified?.prescriptionSnapshot;
  const states=['confirmada','en_curso','completada'];
  if(!o||!p||!row||!clientId||row.clientId!==clientId||o.clientId!==clientId||p.clientId!==clientId||
    !row.id||!row.sessionId||o.id!==row.id||o.sessionId!==row.sessionId||p.sessionId!==row.sessionId||
    !states.includes(row.status)||o.status!==row.status||!Number.isSafeInteger(row.revision)||row.revision<0||o.revision!==row.revision||
    o.localDate!==row.localDate||(o.localTime??null)!==(row.localTime??null)||
    o.timeZone!=='America/Santiago'||(o.appointmentId??null)!==(row.appointmentId??null)||
    !Number.isInteger(o.durationMinutes)||o.durationMinutes!==row.durationMinutes)fail('DATE_SCOPE_CHANGED');
  if(!/^\d{4}-\d{2}-\d{2}$/u.test(o.localDate)||!Number.isFinite(Date.parse(o.localDate+'T12:00:00Z'))||
    new Date(o.localDate+'T12:00:00Z').toISOString().slice(0,10)!==o.localDate||
    (o.localTime!=null&&!/^([01]\d|2[0-3]):[0-5]\d(?::00)?$/u.test(o.localTime)))fail('DATE_SCOPE_CHANGED');
  assertFrozenOccurrencePrescription(p);
  const session={id:o.sessionId,clientId,title:p.title,durationMinutes:o.durationMinutes,
    deliveryModality:'guiada_en_app',status:'published',blocks:p.blocks};
  const model=buildSessionPdfModel(session,catalog,{published:true});
  const [year,month,day]=o.localDate.split('-');
  return {...model,scheduledDate:day+'/'+month+'/'+year+(o.localTime?' · '+o.localTime.slice(0,5):'')};
}
const prescriptionAlternative=p=>present(p.alternativeId);
const PAGE_W=595.28,PAGE_H=841.89,M=44,R=PAGE_W-M,CONTENT=R-M;
const C={forest:'0.043 0.075 0.063',green:'0.075 0.157 0.118',gold:'0.52 0.39 0.18',muted:'0.30 0.36 0.32',rule:'0.81 0.83 0.80',cream:'0.96 0.96 0.94'};
const FONTS={'Helvetica':'F1','Helvetica-Bold':'F2','Times-Roman':'F3'};
// Strictly ASCII PDF syntax; every user string is encoded as a WinAnsi hex string.
// Standard PDF 1.4 pages, streams, Type1 fonts, image and xref only.
export function renderSessionPdf(model){
  const pages=[];let ops=[],y=0,continuation='';
  const draw=(v,x,top,size=10,font='Helvetica',color=C.forest)=>ops.push(`BT /${FONTS[font]} ${size} Tf ${color} rg 1 0 0 1 ${x.toFixed(2)} ${(PAGE_H-top).toFixed(2)} Tm <${HEX(bytes(v))}> Tj ET`);
  const rect=(x,top,w,h,color)=>ops.push(`${color} rg ${x.toFixed(2)} ${(PAGE_H-top-h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`);
  function page(){if(ops.length)pages.push(ops);if(pages.length>=500)fail('TOO_LARGE');ops=[];rect(0,0,PAGE_W,5,C.green);
    ops.push(`q 38 0 0 38 ${M} ${PAGE_H-64} cm /Mark Do Q`);
    draw('IBERFIT',M+48,39,15,'Helvetica-Bold',C.green);draw('ENTRENAMIENTO PERSONAL CON CRITERIO',M+48,52,8,'Helvetica',C.muted);
    draw(model.scheduledDate?'PRESCRIPCIÓN DE FECHA CONFIRMADA':model.published?'SESIÓN PUBLICADA':'BORRADOR REVISADO · NO PUBLICADO',M,84,9,'Helvetica-Bold',C.gold);
    rect(M,94,CONTENT,0.6,C.rule);y=132;
  }
  function ensure(h){if(y+h>784){page();draw('Continuación de la sesión',M,y,9,'Helvetica-Bold',C.muted);y+=15;for(const line of wrap(continuation,'Helvetica-Bold',10,CONTENT-2)){draw(line,M,y,10,'Helvetica-Bold',C.green);y+=14;}y+=5;}}
  function paragraph(v,{font='Helvetica',size=11,color=C.forest,indent=0,leading=size*1.42}={}){
    for(const line of wrap(v,font,size,CONTENT-indent-2)){ensure(leading+2);draw(line,M+indent,y,size,font,color);y+=leading;}
  }
  page();paragraph(model.title,{font:'Times-Roman',size:29,leading:33});
  if(model.clientName)paragraph('Preparado para: '+model.clientName,{size:11,color:C.muted});
  if(model.scheduledDate)paragraph('Fecha programada: '+model.scheduledDate+' · Chile continental',{size:11,color:C.muted});
  y+=7;
  rect(M,y-3,CONTENT,34,C.cream);draw(`${model.duration} min   ·   ${model.blocks.length} ${model.blocks.length===1?'bloque':'bloques'}   ·   ${model.modality}`,M+11,y+18,11,'Helvetica-Bold',C.green);y+=50;
  paragraph('Prescripción prevista. Registra el trabajo realizado por separado.',{size:9,color:C.muted});y+=10;
  for(const block of model.blocks){
    continuation='';ensure(80);y+=6;rect(M,y-17,CONTENT,0.65,C.rule);rect(M,y-10,2.5,14,C.gold);paragraph(block.heading,{font:'Helvetica-Bold',size:14,color:C.green,indent:10,leading:21});y+=2;
    for(const item of block.exercises){
      continuation=block.heading+(item.name?' · '+item.name:'');
      ensure(42);
      if(item.name)paragraph(item.name,{font:'Helvetica-Bold',size:11,indent:10});
      // Strength quantity, reps, load and rest are the primary reading path.
      // All other fields remain explicitly labelled, including zero rest/RIR.
      const primary=[],secondary=[];
      if(item.quantity)primary.push(item.quantity);
      for(const field of item.fields){
        if(field.startsWith('Repeticiones / tiempo: '))primary.push(field.replace('Repeticiones / tiempo: ','Rep. / tiempo: '));
        else if(field.startsWith('Carga prevista: '))primary.push(field.replace('Carga prevista: ','Carga: '));
        else if(field.startsWith('Descanso (s): '))primary.push(field.replace('Descanso (s): ','Descanso: ')+' s');
        else secondary.push(field);
      }
      if(item.preparation?.length){
        ensure(32);paragraph('Series de aproximación · no son trabajo efectivo',{font:'Helvetica-Bold',size:10,color:C.gold,indent:10,leading:14});
        for(const [index,row] of item.preparation.entries())paragraph(`${index+1}. ${row}`,{size:10.5,indent:18,leading:15});
        y+=3;ensure(32);paragraph('Trabajo principal',{font:'Helvetica-Bold',size:10,color:C.green,indent:10,leading:14});
      }
      paragraph(primary.join('   ·   '),{font:'Helvetica-Bold',size:11,color:C.green,indent:10,leading:16});
      if(secondary.length)paragraph(secondary.join('  ·  '),{size:10.5,color:C.muted,indent:10,leading:14});
      for(const line of item.guidance)paragraph(line,{size:10.5,indent:10,leading:15});
      y+=8;
    }y+=11;
  }
  continuation='';ensure(65);rect(M,y,CONTENT,1,C.rule);y+=18;paragraph('Anotaciones de la sesión (opcional)',{font:'Helvetica-Bold',size:10,color:C.muted});
  for(let i=0;i<2;i++){rect(M,y+8,CONTENT,.5,C.rule);y+=19;}
  pages.push(ops);
  if(pages.length>500)fail('TOO_LARGE');
  const objects=['',`<< /Type /Catalog /Pages 2 0 R /Lang (${SESSION_PDF_DOCUMENT_LANGUAGE}) >>`,''];
  for(const name of Object.keys(FONTS))objects.push(`<< /Type /Font /Subtype /Type1 /BaseFont /${name} /Encoding /WinAnsiEncoding >>`);
  const jpg=Array.from(atob(SESSION_PDF_MARK),c=>c.charCodeAt(0));const mark=HEX(jpg)+'>';
  objects.push(`<< /Type /XObject /Subtype /Image /Width 220 /Height 220 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode] /Length ${mark.length} >>\nstream\n${mark}\nendstream`);
  const refs=[];
  pages.forEach((commands,i)=>{
    commands.push(`${C.rule} rg ${M} 42 ${CONTENT} 0.7 re f`);
    ops=commands;draw('IBERFIT · Documento de entrenamiento',M,817,8,'Helvetica',C.muted);draw(`${i+1} / ${pages.length}`,R-45,817,8,'Helvetica-Bold',C.muted);
    const stream=commands.join('\n'),pageId=objects.length,streamId=pageId+1;refs.push(`${pageId} 0 R`);
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> /XObject << /Mark 6 0 R >> >> /Contents ${streamId} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  objects[2]=`<< /Type /Pages /Count ${refs.length} /Kids [${refs.join(' ')}] >>`;
  let output='%PDF-1.4\n',offsets=[0];
  for(let i=1;i<objects.length;i++){offsets.push(output.length);output+=`${i} 0 obj\n${objects[i]}\nendobj\n`;}
  const xref=output.length;output+=`xref\n0 ${objects.length}\n0000000000 65535 f \n${offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(output);
}
