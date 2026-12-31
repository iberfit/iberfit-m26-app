import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const recovery=()=>fs.readFileSync('src/m26/workflows/session-sync-recovery-ui.js','utf8');
const i18n=()=>fs.readFileSync('src/m26/ui/i18n-surface.js','utf8')+'\n'+fs.readFileSync('src/m26/ui/i18n-surface-session.js','utf8');

function actionableMessages(source){
  const block=source.match(/const ACTIONABLE_FAILURE_MESSAGES=Object\.freeze\(\{([\s\S]*?)\}\);/u)?.[1]||'';
  const messages=[];
  for(const line of block.split('\n')){
    const match=line.match(/(?:message:)?'([^']+)'/u);
    if(match&&!match[1].startsWith('[data-'))messages.push(match[1]);
  }
  return [...new Set(messages)];
}

test('todos los mensajes operativos recuperables están clasificados por i18n',()=>{
  const messages=actionableMessages(recovery());
  assert.equal(messages.length,54,'54 mensajes efectivos, sin duplicar REVISION_MISMATCH');
  assert.ok(messages.includes("El descanso ha cambiado. Comprueba el tiempo de la serie actual antes de volver a ajustarlo."));
  assert.ok(messages.includes("Selecciona uno de los tiempos de descanso disponibles."));
  assert.ok(messages.includes('Esta sesión ya figura en los registros disponibles. El borrador se conserva. Revisa su estado antes de volver a publicar.'));
  assert.ok(messages.includes('Confirma la sustitución del borrador antes de usar la plantilla.'));
  assert.ok(messages.includes('El borrador ha cambiado durante la carga. Revísalo y vuelve a confirmar; el borrador se conserva.'));
  assert.ok(messages.includes('La variante, el equipo, el lado o la unidad no coinciden con la serie anterior. Usa «Usar y revisar», comprueba el contexto y confirma la serie manualmente.'));
  assert.equal((recovery().match(/^\s*REVISION_MISMATCH:/gmu)||[]).length,1,'cada código tiene un solo contrato de recuperación');
  assert.ok(messages.includes('La alternativa requiere una prescripción diferente. Conserva lo registrado y selecciona un ejercicio compatible o consulta con tu Coach.'));
  const catalogue=i18n();
  const missing=messages.filter((message)=>!catalogue.includes(`['${message}'`)&&!catalogue.includes(`[${JSON.stringify(message)},`));
  assert.deepEqual(missing,[],'ningún mensaje visible de recuperación puede quedar fuera de ES/EN/FR/PT');
});

test('los mensajes técnicos no se convierten en catálogo visible por accidente',()=>{
  const source=recovery();
  assert.match(source,/if\(!recovery\)return null;/u);
  assert.match(source,/if\(phase==='sync'\)return null;/u);
});