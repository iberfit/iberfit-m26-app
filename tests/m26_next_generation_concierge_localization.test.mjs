import test from 'node:test';
import assert from 'node:assert/strict';
import {CLIENT_SERVICE_PROMPTS,clientServicePrompt,appendCommunicationPrompt} from '../src/m26/communication/client-service-prompts.js';
const languages=['es','en','fr','pt'];
for(const {key} of CLIENT_SERVICE_PROMPTS){
 test('NG02D complete localization '+key,()=>{
  const entries=languages.map(language=>clientServicePrompt(key,{language}));
  assert.equal(new Set(entries.map(e=>e.label)).size,4);assert.equal(new Set(entries.map(e=>e.draft)).size,4);
  for(const entry of entries){assert.equal(entry.key,key);assert.equal(entry.group,entries[0].group);assert.ok(entry.label.length>3&&entry.label.length<60);assert.ok(entry.draft.length>90&&entry.draft.length<4000);assert.match(entry.draft,/\[[^\]]+\]/u);assert.ok(Object.isFrozen(entry));}
  assert.equal(clientServicePrompt(key,{language:'unknown'}),entries[0]);
  for(const entry of entries){const draft=appendCommunicationPrompt('Existing text',entry.draft);assert.equal(appendCommunicationPrompt(draft,entry.draft),draft);assert.ok(draft.startsWith('Existing text\n\n'));}
 });
}
