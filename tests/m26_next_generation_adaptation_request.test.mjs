import test from 'node:test';
import assert from 'node:assert/strict';
import {CLIENT_SERVICE_PROMPTS,clientServicePrompt,appendCommunicationPrompt} from '../src/m26/communication/client-service-prompts.js';
const expected=['agenda','adaptar','viaje','tecnica','habitos','informe','hotel','jetlag','retomar','recuperacion'];
test('NG02A exposes a single immediate adaptation shortcut while preserving every existing option',()=>{
 assert.deepEqual(CLIENT_SERVICE_PROMPTS.map(x=>x.key),expected);
 assert.equal(CLIENT_SERVICE_PROMPTS.filter(x=>x.group==='executive').length,4);
 assert.equal(new Set(CLIENT_SERVICE_PROMPTS.map(x=>x.key)).size,expected.length);
});
test('NG02A asks about session, time and equipment and requires Coach confirmation',()=>{
 const {draft}=clientServicePrompt('adaptar');
 for(const text of ['Sesión o fecha','[minutos]','Material y espacio','confirmar cualquier cambio','planificación publicada'])assert.ok(draft.includes(text),text);
 assert.ok(draft.length<4000);
});
test('NG02A localized adaptation drafts are complete, bounded and immutable',()=>{
 const labels={es:'Adaptar mi sesión',en:'Adapt my workout',fr:'Adapter ma séance',pt:'Adaptar a minha sessão'};
 const drafts=new Set();for(const [language,label] of Object.entries(labels)){
 const prompt=clientServicePrompt('adaptar',{language});assert.equal(prompt.label,label);assert.ok(Object.isFrozen(prompt));assert.ok(prompt.draft.length>100&&prompt.draft.length<4000);assert.match(prompt.draft,/\[[^\]]+\]/u);drafts.add(prompt.draft);}
 assert.equal(drafts.size,4);
});
test('NG02A locale fallback and unknown keys are safe',()=>{
 assert.equal(clientServicePrompt('adaptar',{language:'xx'}),clientServicePrompt('adaptar'));
 for(const key of ['__proto__','constructor','missing',null])assert.equal(clientServicePrompt(key,{language:'en'}),null);
 assert.equal(clientServicePrompt('adaptar',{language:'__proto__'}),clientServicePrompt('adaptar'));
});
test('NG02A adaptation request preserves unsent free text and repeated taps do not duplicate it',()=>{
 const draft=clientServicePrompt('adaptar').draft;const text=appendCommunicationPrompt('Tengo 25 minutos',draft);
 assert.ok(text.startsWith('Tengo 25 minutos\n\n'));assert.equal(appendCommunicationPrompt(text,draft),text);
});
test('NG02A preserves every original Spanish draft and fallback',()=>{
 for(const key of expected)assert.equal(clientServicePrompt(key,{language:'es'}),clientServicePrompt(key));
});
