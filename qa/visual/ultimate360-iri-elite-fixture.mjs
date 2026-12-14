import {normalizeFirstSessionDraft} from '../../src/m26/workflows/iri-first-session.js';
import {buildIriReportHtml,__iriReportInternals as I} from '../../src/m26/workflows/iri-report-document.js';
function draft(){
  return normalizeFirstSessionDraft({
    assessmentDate:'2026-10-03',birthDate:'1991-04-12',sexForNorms:'female',email:'demo@example.com',phone:'+56 9 1111 2222',modality:'presencial',trainingAddress:'Santiago',primaryObjective:'Mejorar fuerza y condición física',trainingExperience:'Intermedia',availability:'Dos tardes',screeningAccepted:'on',
    weightKg:'62.4',heightCm:'166',bodyFatPercent:'20.6',leanMassKg:'49.5',bodyWaterPercent:'54.1',visceralFatLevel:'5',waistCm:'72',bodyCompositionMethod:'Bioimpedancia',bodyCompositionDevice:'Equipo demo',
    ankleLeft1:'11',ankleRight1:'9',posteriorLeft1:'25',posteriorRight1:'24',hipRotationResult:'Simétrica',squatDepth:'Paralela',
    chairStand30s:'18',chairStandValid:'on',pushVariant:'knees-supported',pushUps:'21',pushValid:'on',trxRowRepetitions:'24',trxValid:'on',trxHandleHeightCm:'100',frontPlankSeconds:'92',
    cardioProtocol:'treadmill-3min-field',cardioDurationSeconds:'180',treadmillSpeedKmh:'5.5',treadmillInclinePercent:'2',treadmillLocomotionMode:'marcha',cardioHrMethod:'banda pectoral',cardioRecoveryMode:'de pie',stepFinalHr:'143',stepOneMinuteHr:'112',twoMinuteHr:'98',cardioValid:'on',
    diagnosisStrengths:'Buen control del tronco',diagnosisPriorities:'Mejorar movilidad de tobillo\nAumentar fuerza de tracción',coachInterpretation:'El punto de partida permite orientar prioridades concretas sin extrapolar resultados no medidos.',trainingImplications:'Priorizar movilidad de tobillo y fuerza por patrones manteniendo configuraciones comparables.',initialPlan:'Iniciar un bloque progresivo de fuerza con control técnico y reevaluación.',recommendedFrequency:'2 sesiones por semana',reviewAccepted:'on',
  },{id:'11111111-1111-4111-8111-111111111111'},'CLIENT-DEMO');
}

const [variant='client',scenario='normal']=process.argv.slice(2);
const name=scenario==='long'?'Nombre de demostración con varios nombres y apellidos compuestos para probar la composición editorial del informe':'Persona de demostración';
let input=draft(),externalReport=null;
if(['segmental','segmental-partial','segmental-conflict'].includes(scenario)){
  const segmental={rightArm:{muscleKg:2.1,fatKg:.7,muscleReferencePercent:99,fatReferencePercent:113},leftArm:{muscleKg:2.2,fatKg:.8,muscleReferencePercent:103,fatReferencePercent:119},trunk:{muscleKg:18.5,fatKg:5.9,muscleReferencePercent:97,fatReferencePercent:153},rightLeg:{muscleKg:7.1,fatKg:2.1,muscleReferencePercent:102,fatReferencePercent:120},leftLeg:{muscleKg:7.0,fatKg:2.0,muscleReferencePercent:101,fatReferencePercent:117}};
  // Synthetic fixture independent of any personal source document.
  if(scenario==='segmental-partial'){delete segmental.rightArm;delete segmental.leftArm.fatKg;delete segmental.trunk.fatReferencePercent;}
  if(scenario==='segmental-conflict')segmental.leftLeg.muscleKg=90;
  input={...input,bodyComposition:{...input.bodyComposition,segmental}};
}
if(scenario==='partial')input={...input,bodyComposition:{...input.bodyComposition,bodyFatPercent:null,fatMassKg:null,leanMassKg:null}};
if(scenario==='conflict')input={...input,bodyComposition:{...input.bodyComposition,fatMassKg:35,leanMassKg:43.8}};
if(scenario==='skipped')input={...input,bodyComposition:{...input.bodyComposition,skipped:true}};
if(scenario==='annex'){
  input={...input,bodyComposition:{...input.bodyComposition,measurementConditions:'Medición de demostración realizada con el mismo equipo, horario e hidratación documentados. '+('Condiciones de medición registradas para la prueba de maquetación. ').repeat(5)}};
  // A synthetic vector preview only; no actual customer documents are used by this fixture.
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="700" height="1000"><rect width="700" height="1000" fill="#fff"/><text x="50" y="80" font-size="22">ANEXO SINTÉTICO · DEMOSTRACIÓN</text><rect x="50" y="120" width="600" height="2" fill="#244b39"/></svg>';
  externalReport={assessmentId:input.assessmentId,mimeType:'application/pdf',version:1,visibleToClient:true,printPreview:{kind:'pdf-raster',pages:['data:image/svg+xml;base64,'+Buffer.from(svg).toString('base64')],totalPages:1,truncated:false}};
}
console.log(I.directIriReportHtml(buildIriReportHtml({draft:input,variant,clientName:name,coachName:'Coach de demostración',clientId:'CLIENT-DEMO',externalReport}),variant));
