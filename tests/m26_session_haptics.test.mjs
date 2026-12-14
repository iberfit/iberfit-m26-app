import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SESSION_HAPTICS_STORAGE_KEY,
  createSessionHapticsController,
  sessionHapticsEnabled,
  setSessionHapticsEnabled,
  sessionHapticPattern,
  triggerSessionHaptic,
} from '../src/m26/experience/session-haptics.js';

function memoryStorage(){
  const values=new Map();
  return {
    getItem:(key)=>values.has(key)?values.get(key):null,
    setItem:(key,value)=>values.set(key,String(value)),
  };
}

test('la háptica está desactivada por defecto y requiere opt-in explícito',()=>{
  const storage=memoryStorage();
  assert.equal(sessionHapticsEnabled(storage),false);
  assert.equal(setSessionHapticsEnabled(true,storage),true);
  assert.equal(storage.getItem(SESSION_HAPTICS_STORAGE_KEY),'true');
  assert.equal(sessionHapticsEnabled(storage),true);
  assert.equal(setSessionHapticsEnabled(false,storage),false);
  assert.equal(sessionHapticsEnabled(storage),false);
});

test('sin consentimiento nunca llama a vibrate',()=>{
  const storage=memoryStorage();
  let calls=0;
  const navigatorLike={vibrate(){calls+=1;return true;}};
  assert.equal(triggerSessionHaptic('setComplete',{storage,navigatorLike}),false);
  assert.equal(calls,0);
});

test('con consentimiento usa patrones breves y distintos para serie y descanso',()=>{
  const storage=memoryStorage();
  setSessionHapticsEnabled(true,storage);
  const calls=[];
  const navigatorLike={vibrate(pattern){calls.push(pattern);return true;}};
  assert.equal(triggerSessionHaptic('setComplete',{storage,navigatorLike}),true);
  assert.equal(triggerSessionHaptic('restComplete',{storage,navigatorLike}),true);
  assert.deepEqual(calls[0],sessionHapticPattern('setComplete'));
  assert.deepEqual(calls[1],sessionHapticPattern('restComplete'));
  assert.notDeepEqual(calls[0],calls[1]);
});

test('navegadores sin Vibration API degradan silenciosamente',()=>{
  const storage=memoryStorage();
  setSessionHapticsEnabled(true,storage);
  assert.equal(triggerSessionHaptic('setComplete',{storage,navigatorLike:{}}),false);
});

import {confirmedSetHapticEligible} from '../src/m26/workflows/session-controller.js';

test('SIGNATURE only new confirmed set receipts emit completion feedback',()=>{
  const base={action:'complete-set',dispatchKind:'command',execution:{syncStatus:'clean'},outcome:{ok:true,value:{ok:true,kind:'ack'}}};
  assert.equal(confirmedSetHapticEligible(base),true);
  assert.equal(confirmedSetHapticEligible({...base,action:'repeat-previous-set'}),true);
  for(const patch of [
    {action:'skip-set'},{action:'finish'},{dispatchKind:'queued'},
    {execution:{syncStatus:'pending'}},
    {outcome:{ok:true,value:{ok:true,kind:'duplicate'}}},
    {outcome:{ok:false,error:new Error('timeout')}},
    {outcome:{ok:true,value:{ok:false,kind:'ack'}}}
  ])assert.equal(confirmedSetHapticEligible({...base,...patch}),false);
});


test('AE360 clock text mutations do not rescan the entire training workspace',async()=>{
  let scans=0,observer;
  const root={addEventListener(){},removeEventListener(){},querySelectorAll(){scans++;return [];},querySelector(){return null;}};
  const scope={MutationObserver:class{constructor(callback){observer=callback;}observe(){}disconnect(){}}};
  const controller=createSessionHapticsController({root,scope});
  controller.mount();await Promise.resolve();
  const initial=scans;assert.ok(initial>0);
  for(let i=0;i<60;i++)observer([{type:'childList',addedNodes:[{nodeType:3}],removedNodes:[{nodeType:3}]}]);
  await Promise.resolve();assert.equal(scans,initial);
  observer([{type:'childList',addedNodes:[{nodeType:1}],removedNodes:[]}]);
  await Promise.resolve();assert.ok(scans>initial);
  const after=scans;
  observer([{type:'attributes',addedNodes:[],removedNodes:[]}]);
  await Promise.resolve();assert.ok(scans>after);
  controller.destroy();
});
