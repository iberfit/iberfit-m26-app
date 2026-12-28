import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';

const ROOTS=['src/m26/modules','src/m26/app','src/m26/admin','src/m26/ui','src/m26/workflows','src/m26/wearables','src/m26/onboarding'];
const EXCLUDES=[/i18n(?:-|\.)/,/guided-tour\.js$/,/(?:protocol|catalog|norms|evidence)/,/base\.js$/,/iri-report-document\.js$/,/evolution-report-document\.js$/,/iri-report-visuals\.js$/,/report-workflow\.js$/,/iri-external-report-controller\.js$/,/iri-report-page\.js$/,/contextual-guidance\.js$/,/historical-acquisition\.js$/,/contracts\.js$/,/exercise-video-player\.js$/,/exercise-media\.js$/];
// Fixed-language print templates and machine-readable signed report evidence
// are not runtime UI. Keep the exemption exact; controllers remain scanned.
EXCLUDES.push(/^src\/m26\/workflows\/session-pdf-document\.js$/u,/^src\/m26\/admin\/business-report\.js$/u,/^src\/m26\/workflows\/(?:report-cycle-objective|report-private-detail|report-trend-contract)\.js$/u);
const SPANISH=/[áéíóúüñÁÉÍÓÚÜÑ¿¡]|\b(?:cliente|clientes|sesión|sesiones|entrenamiento|entrenador|agenda|revisar|pendiente|confirmad[oa]s?|disponible|datos|informe|cita|evaluación|progreso|siguiente|guardad[oa]|selecciona|bienestar|sueño|estrés|dispositivo|expediente|planificación|ejercicio|ejercicios|sincronización|contraseña|seguimiento|carga|series|repeticiones)\b/iu;
const QUOTED=/(?:'([^'\\]*(?:\\.[^'\\]*)*)'|"([^"\\]*(?:\\.[^"\\]*)*)"|`([^`\\]*(?:\\.[^`\\]*)*)`)/gs;

function filesUnder(dir,out=[]){
  if(!fs.existsSync(dir))return out;
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
    const target=path.join(dir,entry.name);
    if(entry.isDirectory())filesUnder(target,out);
    else if(/\.(?:js|mjs)$/u.test(entry.name))out.push(target.split(path.sep).join('/'));
  }
  return out;
}
function normalise(value){return String(value||'').replace(/\\'/g,"'").replace(/\\"/g,'"').replace(/\\[nrt]/g,' ').replace(/\s+/g,' ').trim();}
function internalToken(value){
  return /^(?:M26_|https?:|\/|\.|#|data-|aria-|\[data-|m2[67]-|admin-|coach-)/u.test(value)
    || (/^[a-z0-9-]+$/u.test(value)&&value.includes('-'))
    || /(?:\$\{|\.join\(|\breturn\b|\)\)|\}\)|^:\s|^`|`$)/u.test(value);
}
function evaluate(residual,file,line,value,kind){
  const text=normalise(value);
  // Fixed font-coverage probe, not rendered interface copy. Do not exempt the module.
  if(file==='src/m26/workflows/report-print-fonts.js'&&kind==='literal'&&text==='ÁÉÍÓÚ ñ 0123456789')return;
  if(text.length<2||text.length>320||!SPANISH.test(text)||internalToken(text))return;
  if(iberfitSurfaceTranslate(text,{language:'en'})===text)residual.push({file,line,text,kind});
}

test('rendered Spanish UI literals are classified by the i18n surface',()=>{
  const residual=[];
  const files=ROOTS.flatMap((root)=>filesUnder(root)).filter((file)=>!EXCLUDES.some((pattern)=>pattern.test(file)));
  for(const file of files){
    const source=fs.readFileSync(file,'utf8');
    QUOTED.lastIndex=0;
    let match;
    while((match=QUOTED.exec(source))){
      const raw=match[1]??match[2]??match[3]??'';
      if(raw.includes('${'))continue;
      const line=source.slice(0,match.index).split(/\r?\n/u).length;
      if(/[<>]/u.test(raw)){
        for(const hit of raw.matchAll(/>([^<>]+)</gs))evaluate(residual,file,line,hit[1],'text-node');
        for(const hit of raw.matchAll(/(?:placeholder|title|aria-label|aria-description)=["']([^"']+)["']/gs))evaluate(residual,file,line,hit[1],'attribute');
      }else evaluate(residual,file,line,raw,'literal');
    }
  }
  assert.deepEqual(residual,[],`Untranslated visible Spanish UI:\n${residual.map((item)=>`${item.file}:${item.line} ${item.text}`).join('\n')}`);
});

test('M44 A4 report copy is classified as a document template, not an unlocalized UI control',()=>{
 const file=fs.readFileSync('src/m26/workflows/evolution-report-document.js','utf8');
 assert.match(file,/EVOLUCIÓN · TU SEGUIMIENTO/);
 assert.match(file,/EVOLUCIÓN · DOCUMENTO DE TRABAJO INTERNO/);
 assert.match(file,/<html lang="es">/);
 const business=fs.readFileSync('src/m26/admin/business-report.js','utf8');
 assert.match(business,/<html lang="es">/);
 assert.match(business,/IBERFIT · Informe agregado de consulta interna, no archivado ni firmado\./u);
 assert.ok(EXCLUDES.some(pattern=>pattern.test('src/m26/admin/business-report.js')));
  // Exercise the actual walker, including Windows path separators. Exact
  // printable-document exceptions still exclude no interactive controller.
  assert.ok(filesUnder('src/m26/admin').includes('src/m26/admin/business-report.js'));
  assert.ok(filesUnder('src/m26/workflows').includes('src/m26/workflows/report-print-fonts.js'));
  assert.ok(filesUnder('src/m26/workflows').includes('src/m26/workflows/session-controller.js'));
 assert.ok(!EXCLUDES.some(pattern=>pattern.test('src/m26/admin/controller.js')));
 assert.ok(EXCLUDES.some(pattern=>pattern.test('src/m26/workflows/evolution-report-document.js')));
 // Only the fixed-language printable prescription is classified as a document.
 const sessionDocument=fs.readFileSync('src/m26/workflows/session-pdf-document.js','utf8');
 assert.match(sessionDocument,/SESSION_PDF_DOCUMENT_LANGUAGE='es'/);
 assert.ok(EXCLUDES.some(pattern=>pattern.test('src/m26/workflows/session-pdf-document.js')));
 for(const file of ['session-pdf.js','session-controller.js','session-ui.js'])assert.ok(!EXCLUDES.some(pattern=>pattern.test('src/m26/workflows/'+file)));
 assert.ok(!EXCLUDES.some(pattern=>pattern.test('src/m26/app/workflow-controller.js')));
 for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate('Descargar sesión en PDF',{language}),'Descargar sesión en PDF');
 assert.notEqual(iberfitSurfaceTranslate('Indica por qué se retira esta versión',{language:'en'}),'Indica por qué se retira esta versión');
});

test('P0 Free historical loading, offline, failed and retry UI are localized in all supported languages',()=>{
 for(const text of ["Actualizando el expediente histórico completo. Los entrenamientos disponibles siguen accesibles.","El historial antiguo requiere conexión. Tus sesiones disponibles permanecen visibles.","No se ha podido recuperar el historial completo. No se ha perdido ningún registro.","Reintentar historial","Los detalles de sesiones antiguas se consultan sólo cuando los solicitas.","Consultar historial completo"]){
  for(const language of ['en','fr','pt']){
   const translated=iberfitSurfaceTranslate(text,{language});
   assert.notEqual(translated,text,`Missing ${language}: ${text}`);
  }
 }
});

test('SIGNATURE U104 truthful Client calendar remains localized EN/FR/PT including screen-reader link',()=>{
 for(const label of [
  'Sin citas confirmadas esta semana','Citas confirmadas esta semana',
  'La planificación completa está en tu plan.','Ver mi plan','Ver planificación semanal'
 ]){
  for(const language of ['en','fr','pt']){
   const copy=iberfitSurfaceTranslate(label,{language});
   assert.notEqual(copy,label,language+' '+label);
   assert.ok(copy.length>=3);
  }
 }
});

test('U61 calm Client sync and recovery disclosure is localized in all supported languages',()=>{
  for(const text of [
    'cambio pendiente','cambios pendientes','cambio por revisar','cambios por revisar',
    'Revisar cambios pendientes','Estado de tus cambios','Consultar sincronización',
    'Los cambios todavía no confirmados no aparecen como completados.',
  ])for(const language of ['en','fr','pt']){
    const translated=iberfitSurfaceTranslate(text,{language});
    assert.notEqual(translated,text,language+': '+text);
    assert.ok(translated.length>2);
  }
});

test('U74 dated remote-write confirmation is translated in EN, FR and PT',()=>{
 const copy='Confirmando operación en el servidor. No repitas la acción.';
 assert.equal(iberfitSurfaceTranslate(copy,{language:'en'}),
  'Confirming the operation with the server. Do not repeat the action.');
 assert.equal(iberfitSurfaceTranslate(copy,{language:'fr'}),
  'Confirmation de l’opération auprès du serveur. Ne répétez pas l’action.');
 assert.equal(iberfitSurfaceTranslate(copy,{language:'pt'}),
  'A confirmar a operação no servidor. Não repita a ação.');
});

test('GX44 and GX10 interactive report controls and unavailable continuity remain localized',()=>{
 for(const text of ['Permite abrir una ventana para imprimir el informe.','No fue posible abrir el informe interno con los permisos actuales.','Datos insuficientes','No hay datos confirmados suficientes para calcular constancia.'])for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate(text,{language}),text,language+': '+text);
});

test('Connected360 swim discipline is localized for both Client and Coach',()=>{
  for(const [language,expected] of Object.entries({en:'Swimming',fr:'Natation',pt:'Natação'}))
    assert.equal(iberfitSurfaceTranslate('Natación',{language}),expected);
});


test('Connected360 Apple active and elapsed measurements are localized independently',()=>{
 for(const language of ['en','fr','pt']){
  const active=iberfitSurfaceTranslate('Duración activa',{language});
  const elapsed=iberfitSurfaceTranslate('Duración total',{language});
  assert.notEqual(active,'Duración activa');assert.notEqual(elapsed,'Duración total');assert.notEqual(active,elapsed);
  assert.notEqual(iberfitSurfaceTranslate('Ritmo activo estimado',{language}),'Ritmo activo estimado');
 }
});

test('Apple activity certification panel is localized in EN FR PT',()=>{
 for(const copy of ["Autorizo guardar las actividades del dispositivo de certificación en esta cuenta de pruebas.","Registrar permiso de actividades (QA)","Importar actividades (QA)","Consultar historial guardado (QA)","Certificación de actividad Apple Salud","Solo Canary y cuenta de pruebas autorizada. Autoriza la prueba local de historial en el iPhone. El permiso de IBERFIT es independiente. No es sincronización automática de producción.","No se pudo confirmar la operación. Revisa los permisos y reintenta; los registros ya guardados se conservan.","Comprobando el permiso del servidor…","Permiso de actividades registrado. Autoriza la lectura local de historial en el iPhone antes de importar.","Registro conservado","Primeras 20 actividades guardadas; hay más registros.","Actividades guardadas en la cuenta de pruebas.","No hay actividades guardadas disponibles.","Consultando historial guardado…","Importando actividades autorizadas…","No se ha iniciado la importación. Comprueba el permiso del servidor y la autorización local.","Quedan páginas por importar; continúa mientras siga vigente la autorización local."])for(const language of ['en','fr','pt'])assert.notEqual(iberfitSurfaceTranslate(copy,{language}),copy,language+': '+copy);
});

test('Connected360 history navigation and continuation are localized',()=>{
 for(const [copy,expected] of [['Anterior',['Previous','Précédent','Anterior']],['Siguiente',['Next','Suivant','Seguinte']],['· continuación',['· continued','· suite','· continuação']]]){
  ['en','fr','pt'].forEach((language,index)=>assert.equal(iberfitSurfaceTranslate(copy,{language}),expected[index]));
 }
});


test('SIGNATURE Connected360 chronology and standalone metric labels remain localized',()=>{
  for(const copy of ['Entrenamiento IBERFIT confirmado','Actividad importada · Apple Salud','Actividad importada · Health Connect','Registro conservado de una autorización anterior','Distancia','FC media','Duración activa','Duración total','Ritmo activo estimado','Ritmo total estimado']){
    for(const language of ['en','fr','pt']){
      const translated=iberfitSurfaceTranslate(copy,{language});
      if(language==='pt'&&copy==='Ritmo total estimado')assert.equal(translated,'Ritmo total estimado');
      else assert.notEqual(translated,copy,language+': '+copy);
    }
  }
  assert.equal(iberfitSurfaceTranslate('Entrenamiento IBERFIT confirmado',{language:'en'}),'Confirmed IBERFIT workout');
  assert.equal(iberfitSurfaceTranslate('Entrenamiento IBERFIT confirmado',{language:'es'}),'Entrenamiento IBERFIT confirmado');
});

test('ULTIMATE 360: daily wayfinding labels and all workout entry states are translated',()=>{
 const rows=[
  ['Entreno','Workout','Séance','Treino'],
  ['Historial y progreso confirmado','History and confirmed progress','Historique et progrès confirmés','Histórico e progresso confirmado'],
  ['Sesión lista para empezar','Workout ready to start','Séance prête à commencer','Treino pronto a começar'],
  ['Ver sesiones publicadas','View published workouts','Voir les séances publiées','Ver treinos publicados'],
  ['Historial disponible','History available','Historique disponible','Histórico disponível'],
  ['Entrena, comprueba tu progreso y registra cómo estás.','Train, check your progress and record how you feel.','Entraînez-vous, suivez vos progrès et notez comment vous vous sentez.','Treina, acompanha o teu progresso e regista como te sentes.'],
  ['Decisión prioritaria','Priority decision','Décision prioritaire','Decisão prioritária'],
  ['Ver equipo','View team','Voir l’équipe','Ver equipa'],
 ];
 for(const row of rows) for(const [i,language] of ['es','en','fr','pt'].entries())assert.equal(iberfitSurfaceTranslate(row[0],{language}),row[i],row[0]+' '+language);
});


test('segmental IRI fields have explicit complete EN, FR and PT translations',()=>{
 const fields=['Masa muscular (kg)','Masa grasa (kg)','Músculo · referencia del equipo (%)','Grasa · referencia del equipo (%)','Distribución corporal segmental · opcional','Transcribe únicamente los valores del informe del equipo. Los porcentajes son referencias del equipo, no porcentajes del peso corporal. Deja vacíos los datos no medidos.'];
 const expected=['Muscle · device reference (%)','Muscle · référence de l’appareil (%)','Músculo · referência do equipamento (%)'];
 for(const [index,language] of ['en','fr','pt'].entries()){
  for(const text of fields)assert.notEqual(iberfitSurfaceTranslate(text,{language}),text,`${language}: ${text}`);
  assert.equal(iberfitSurfaceTranslate(fields[2],{language}),expected[index]);
 }
 assert.match(fs.readFileSync('src/m26/workflows/report-print-fonts.js','utf8'),/doc\.fonts\.load\(spec,'ÁÉÍÓÚ ñ 0123456789'\)/u);
});


test('Mastery IRI historical and confirmed states are explicitly localized without invented coverage',()=>{
  const rows=[
    ['Registro histórico','Historical record','Dossier historique','Registo histórico'],
    ['Sin confirmación documental','No documented confirmation','Sans confirmation documentaire','Sem confirmação documental'],
    ['Pendiente de diagnóstico','Assessment pending','Évaluation en attente','Avaliação pendente'],
    ['Diagnóstico confirmado','Confirmed assessment','Évaluation confirmée','Avaliação confirmada'],
    ['Punto de partida, sin comparación longitudinal','Starting point, no longitudinal comparison','Point de départ, sans comparaison longitudinale','Ponto de partida, sem comparação longitudinal'],
    ...Array.from({length:4},(_,i)=>[`${i} de 3 dominios`,`${i} of 3 domains`,`${i} sur 3 domaines`,`${i} de 3 domínios`]),
  ];
  for(const row of rows)for(const [i,language] of ['es','en','fr','pt'].entries())
    assert.equal(iberfitSurfaceTranslate(row[0],{language}),row[i],language+': '+row[0]);
});
