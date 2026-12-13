import test from 'node:test';
import assert from 'node:assert/strict';
import {CLIENT_SERVICE_PROMPTS,clientServicePrompt,appendCommunicationPrompt} from '../src/m26/communication/client-service-prompts.js';
test('NG02C return request is optional, in existing occasional group',()=>{
 const p=clientServicePrompt('retomar');assert.ok(p);assert.equal(p.group,'executive');assert.equal(CLIENT_SERVICE_PROMPTS.filter(x=>x.key==='retomar').length,1);
});
test('NG02C requests gradual return without altering or prescribing automatically',()=>{
 const {draft}=clientServicePrompt('retomar');for(const x of ['después de una pausa','Última sesión','Disponibilidad, material','reincorporarme de forma progresiva','confirmes cualquier cambio','plan publicado'])assert.ok(draft.includes(x),x);
});
test('NG02C four complete, immutable localized drafts retain optional context',()=>{
 const labels={es:'Retomar mi entrenamiento',en:'Return to training',fr:'Reprendre mon entraînement',pt:'Retomar o meu treino'};const drafts=new Set();for(const [language,label] of Object.entries(labels)){const p=clientServicePrompt('retomar',{language});assert.equal(p.label,label);assert.ok(Object.isFrozen(p));assert.ok(p.draft.length>100&&p.draft.length<4000);assert.match(p.draft,/\[[^\]]+\]/u);drafts.add(p.draft);}assert.equal(drafts.size,4);
});
test('NG02C preserves free text and repeated tap idempotence',()=>{
 const draft=clientServicePrompt('retomar').draft;const text=appendCommunicationPrompt('Mi mensaje',draft);assert.ok(text.startsWith('Mi mensaje\n\n'));assert.equal(appendCommunicationPrompt(text,draft),text);
});
test('NG02C safe language fallback and unknown keys',()=>{
 for(const language of ['xx','__proto__','constructor'])assert.equal(clientServicePrompt('retomar',{language}),clientServicePrompt('retomar'));assert.equal(clientServicePrompt('__proto__'),null);
});
