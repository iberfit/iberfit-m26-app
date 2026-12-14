import {test,expect} from '@playwright/test';
import {buildEvolutionReportHtml} from '../../src/m26/workflows/evolution-report-document.js';

const synthetic={
  id:'monthly',ready:true,title:'Tu evolución · Octubre 2026',
  periodStart:'2026-09-15',periodEnd:'2026-10-15',
  summary:'Periodo con tres entrenamientos registrados y confirmados. Las observaciones muestran lo realizado sin atribuir causalidad a una única sesión.',
  conclusions:'El historial muestra continuidad registrada, pero la interpretación debe considerar la planificación real, las circunstancias y los datos ausentes.',
  recommendations:'Revisar el próximo bloque con la persona y mantener un registro comparable.',
  evidence:[
    {label:'Sesiones IBERFIT confirmadas',text:'3',source:'sessionExecutions',quality:'confirmada'},
    {label:'Primera ejecución',text:'15 de septiembre de 2026',source:'sessionExecutions',quality:'confirmada'},
    {label:'Última ejecución',text:'14 de octubre de 2026',source:'sessionExecutions',quality:'confirmada'},
  ],
  activitySeries:[
    {from:'2026-09-15',to:'2026-09-21',count:1},
    {from:'2026-09-22',to:'2026-09-28',count:0},
    {from:'2026-09-29',to:'2026-10-05',count:1},
    {from:'2026-10-06',to:'2026-10-12',count:0},
    {from:'2026-10-13',to:'2026-10-15',count:1},
  ],
  sourceType:'session_execution_period',coachComment:'Solo uso profesional; no entregar esta nota privada.',
};
const html=buildEvolutionReportHtml({
  report:synthetic,clientName:'Persona de prueba IBERFIT',
  coachName:'Equipo IBERFIT',publicationStatus:'published',
});
// Serve the real typography, stylesheet and official isotipo from the repo,
 // rather than testing a fallback-font approximation.
async function mount(page,markup=html){
  await page.goto('/qa/rc64/fixture.html');
  await page.setContent(markup,{waitUntil:'domcontentloaded'});
  await expect.poll(()=>page.evaluate(()=>!!document.querySelector('[data-m44-report-css]')?.sheet)).toBe(true);
  await page.evaluate(async()=>{
    await document.fonts.ready;
    const logo=document.querySelector('.m44-brand img');
    if(logo)await logo.decode();
  });
}

test('M44 report is readable without horizontal clipping and contains a table and meaningful date axes',async({page})=>{
  await mount(page);
  await expect(page.locator('.m44-sheet')).toHaveCount(5);
  await expect(page.locator('.m44-activity-table tbody tr')).toHaveCount(5);
  await expect(page.locator('.m44-activity-table tbody td:nth-child(2)')).toHaveText(['7','7','7','7','3']);
  await expect(page.locator('.m44-activity-axis-label')).toHaveText(['0','1']);
  await expect(page.locator('.m44-activity-date')).toHaveCount(5);
  await expect(page.locator('.m44-cover')).toContainText('CONSULTA DE INFORME PUBLICADO EN PLATAFORMA');
  const info=await page.evaluate(()=>({
    innerWidth:window.innerWidth,
    scrollWidth:document.documentElement.scrollWidth,
    chartLabels:[...document.querySelectorAll('.m44-activity-date')].map(node=>node.textContent),
    privateNote:document.body.textContent.includes('Solo uso profesional'),
    pageCount:document.querySelectorAll('.m44-sheet').length,
  }));
  expect(info.scrollWidth).toBeLessThanOrEqual(info.innerWidth+3);
  expect(info.chartLabels).toEqual(['15/09','22/09','29/09','06/10','13/10']);
  expect(info.privateNote).toBe(false);
  expect(info.pageCount).toBe(5);
});
test('M44 printing at true A4 remains free of hidden text and footer collisions',async({page})=>{
  await mount(page);
  await page.emulateMedia({media:'print'});
  const pages=await page.evaluate(()=>[...document.querySelectorAll('.m44-sheet')].map((sheet)=> {
    const content=sheet.querySelector('.m44-page-content'),footer=sheet.querySelector('.m44-foot');
    const bounds=sheet.getBoundingClientRect();
    const foot=footer?.getBoundingClientRect();
    const body=content?.getBoundingClientRect();
    return {
      sheetWidth:bounds.width,sheetHeight:bounds.height,
      overflow:!!content&&(content.scrollHeight>content.clientHeight+2),
      overlap:!!foot&&!!body&&body.bottom>foot.top+2,
    };
  }));
  for(const [idx,result] of pages.entries()){
    expect(result.sheetWidth, 'width sheet '+idx).toBeGreaterThan(790);
    expect(result.sheetHeight,'height sheet '+idx).toBeGreaterThan(1110);
    expect(result.overflow,'content overflow sheet '+idx).toBe(false);
    expect(result.overlap,'footer overlap sheet '+idx).toBe(false);
  }
  const pdf=await page.pdf({format:'A4',printBackground:true,preferCSSPageSize:true});
  expect(pdf.length).toBeGreaterThan(10_000);
  const pagesInPdf=(pdf.toString('latin1').match(/\/Type\s*\/Page\b/gu)||[]).length;
  expect(pagesInPdf).toBe(5);
});


test('M44 official brand font assets and logo are loaded in the real DOM',async({page,request})=>{
  await mount(page);
  for(const path of [
    '/m26/fonts/inter-latin-wght-normal.woff2',
    '/m26/fonts/source-serif-4-latin-wght-normal.woff2',
    '/m26/fonts/report-inter-regular.ttf',
    '/m26/fonts/report-inter-bold.ttf',
    '/m26/fonts/report-serif-regular.ttf',
    '/m26/fonts/report-serif-bold.ttf',
    '/public/isotipo-iberfit.png',
    '/m26/assets/brand/2027/iberfit-isotipo-dorado.svg',
    '/m26/assets/brand/2027/iberfit-firma-oscuro.svg',
  ]){
    const response=await request.get(path);
    expect(response.status(),path).toBe(200);
    expect((await response.body()).byteLength,path).toBeGreaterThan(300);
  }
  const proof=await page.evaluate(async()=>{
    // A fallback family can make fonts.check() return true even if the named
    // face does not exist. Load both actual static programs for each family.
    const fontPrograms=await Promise.all(['IBERFIT Report Serif','IBERFIT Report Inter'].map(async family=>{
      const [regular,bold]=await Promise.all([400,700].map(weight=>
        document.fonts.load(weight+' 16px "'+family+'"','Áéñ 0123456789')));
      const loaded=faces=>faces.length>0&&faces.every(face=>face.status==='loaded'&&face.family.replace(/["']/gu,'')===family);
      return {family,regular:loaded(regular),bold:loaded(bold),distinct:regular.length>0&&bold.length>0&&regular.every(face=>!bold.includes(face))};
    }));
    return {
      titleFont:getComputedStyle(document.querySelector('.m44-cover h1')).fontFamily,
      bodyFont:getComputedStyle(document.body).fontFamily,
      logoReady:document.querySelector('.m44-brand img')?.naturalWidth>0,
      logoSource:document.querySelector('.m44-brand img')?.currentSrc,
      coverBackground:getComputedStyle(document.querySelector('.m44-cover')).backgroundColor,
      fontPrograms,
    };
  });
  expect(proof.titleFont).toContain('IBERFIT Report Serif');
  expect(proof.bodyFont).toContain('IBERFIT Report Inter');
  expect(proof.logoReady).toBe(true);
  expect(proof.logoSource).toContain('/m26/assets/brand/2027/iberfit-firma-oscuro.svg');
  expect(proof.coverBackground).toBe('rgb(11, 19, 16)');
  expect(proof.fontPrograms).toEqual([
    {family:'IBERFIT Report Serif',regular:true,bold:true,distinct:true},
    {family:'IBERFIT Report Inter',regular:true,bold:true,distinct:true},
  ]);
});


test('M44 full-length canonical evidence is paginated rather than clipped in actual A4',async({page})=>{
  const evidence=Array.from({length:12},(_,i)=>({
    label:'Indicador verificable '+String(i+1),
    text:'Detalle individual de entrenamiento confirmado y procedencia. '.repeat(8).slice(0,490),
    source:'sessionExecutions',quality:'confirmada',
  }));
  const proof=buildEvolutionReportHtml({
    report:{...synthetic,evidence},clientName:'Persona QA',
    publicationStatus:'published',
  });
  await mount(page,proof);
  await page.emulateMedia({media:'print'});
  const results=await page.evaluate(()=>{
    const sheets=[...document.querySelectorAll('.m44-sheet')];
    const lines=[...document.querySelectorAll('.m44-evidence-item')];
    return {
      pages:sheets.length,evidence:lines.length,
      unfit:sheets.flatMap((sheet,index)=>{
        const content=sheet.querySelector('.m44-page-content');
        return content&&content.scrollHeight>content.clientHeight+2?[index]:[];
      }),
      overlapped:sheets.flatMap((sheet,index)=>{
        const body=sheet.querySelector('.m44-page-content')?.getBoundingClientRect();
        const footer=sheet.querySelector('.m44-foot')?.getBoundingClientRect();
        return body&&footer&&body.bottom>footer.top+2?[index]:[];
      }),
    };
  });
  expect(results.evidence).toBe(12);
  expect(results.pages).toBeGreaterThan(5);
  expect(results.unfit).toEqual([]);
  expect(results.overlapped).toEqual([]);
  const pdf=await page.pdf({format:'A4',printBackground:true,preferCSSPageSize:true});
  expect((pdf.toString('latin1').match(/\/Type\s*\/Page\b/gu)||[]).length).toBe(results.pages);
});


test('M44 long summary, Coach interpretation and next steps remain complete in real-font PDF',async({page})=>{
  const summary='Lectura contextual de lo confirmado y sus límites. '.repeat(46);
  const conclusions='Interpretación que no reemplaza la evaluación profesional individual. '.repeat(37);
  const recommendations='Recomendación acordada que preserva la incertidumbre y la prioridad personal. '.repeat(30);
  const coachComment='Nota privada de trabajo, exclusivamente para el Coach responsable. '.repeat(29);
  const markup=buildEvolutionReportHtml({
    report:{...synthetic,summary,conclusions,recommendations,coachComment},
    publicationStatus:'draft',
  });
  await mount(page,markup);
  await page.emulateMedia({media:'print'});
  const proof=await page.evaluate(()=>{
    const sheets=[...document.querySelectorAll('.m44-sheet')];
    return {
      count:sheets.length,
      content:sheets.map(p=>p.textContent).join(' '),
      clipped:sheets.some(sheet=>{
        const body=sheet.querySelector('.m44-page-content');
        const foot=sheet.querySelector('.m44-foot');
        return body&&(body.scrollHeight>body.clientHeight+2||
          (foot&&body.getBoundingClientRect().bottom>foot.getBoundingClientRect().top+2));
      }),
    };
  });
  expect(proof.count).toBeGreaterThan(7);
  expect(proof.content).toContain('Nota privada de trabajo');
  expect(proof.content).toContain('Recomendación acordada');
  expect(proof.content).toContain('Transparencia del informe');
  expect(proof.clipped).toBe(false);
  const pdf=await page.pdf({format:'A4',printBackground:true,preferCSSPageSize:true});
  expect((pdf.toString('latin1').match(/\/Type\s*\/Page\b/gu)||[]).length).toBe(proof.count);
});


test('SIGNATURE report summary keeps metric context readable at 320px',async({page})=>{
 await page.setViewportSize({width:320,height:740});
 await mount(page,buildEvolutionReportHtml({report:{...synthetic,evidence:[...synthetic.evidence,{label:'Constancia',text:'2 de 3 citas programadas cumplidas',source:'appointments+sessionExecutions'},{label:'Bienestar',text:'4 registros en el periodo',source:'checkins'}]},publicationStatus:'published'}));
 await expect(page.locator('.m44-summary-metrics small')).toHaveText('2 de 3 citas programadas');
 await expect(page.locator('.m44-summary-metrics>div')).toHaveCount(3);
 const fit=await page.locator('.m44-summary-metrics').evaluate(el=>[...el.children].every(child=>child.scrollWidth<=child.clientWidth+1));
 expect(fit).toBe(true);
});
