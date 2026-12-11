import test from 'node:test';
import assert from 'node:assert/strict';
import {__clientCreateWizardInternals as wizard} from '../src/m26/admin/client-create-wizard.js';
import {readFileSync} from 'node:fs';

function fixture(){
 const calls=[];const title={focus:()=>calls.push('title')};
 const field={required:true,value:'',type:'text',validity:{valid:false},willValidate:true,focus:()=>calls.push('field')};
 const panel={querySelector:()=>title,querySelectorAll:()=>[field],setAttribute(){}};
 const form={dataset:{},elements:[],querySelectorAll:s=>s==='[data-client-step]'?[]:[],querySelector:s=>s.startsWith('[data-client-step=')?panel:null};
 return {form,calls};
}
test('backward review focuses the step title rather than an empty field',()=>{const {form,calls}=fixture();wizard.setStep(form,2,{focus:true,focusTitle:true});assert.deepEqual(calls,['title']);assert.equal(form.dataset.clientCurrentStep,'2');});
test('forward navigation retains first required invalid control focus',()=>{const {form,calls}=fixture();wizard.setStep(form,2,{focus:true});assert.deepEqual(calls,['field']);});
test('restoration does not move focus',()=>{const {form,calls}=fixture();wizard.setStep(form,2);assert.deepEqual(calls,[]);});
test('draft status announces transitions, not redundant saves',()=>{
 let current='',writes=0,fail=false;const status={get textContent(){return current},set textContent(v){current=v;writes++}};
 const form={dataset:{clientCurrentStep:'2'},elements:[],querySelector:()=>status};
 const storage={setItem(){if(fail)throw Error('unavailable')}};
 assert.ok(wizard.writeDraft(storage,'key',form));assert.equal(writes,1);
 assert.ok(wizard.writeDraft(storage,'key',form));assert.equal(writes,1);
 fail=true;assert.equal(wizard.writeDraft(storage,'key',form),null);assert.match(current,/No se pudo/);assert.equal(writes,2);
 assert.equal(wizard.writeDraft(storage,'key',form),null);assert.equal(writes,2);
 fail=false;assert.ok(wizard.writeDraft(storage,'key',form));assert.equal(writes,3);
});
test('both back and jump paths request title focus and status is a live region',()=>{
 const source=readFileSync(new URL('../src/m26/admin/client-create-wizard.js',import.meta.url),'utf8');
 const render=readFileSync(new URL('../src/m26/admin/route-render.js',import.meta.url),'utf8');
 assert.match(source,/setStep\(form,current-1,\{focus:true,focusTitle:true\}\)/);
 assert.match(source,/setStep\(form,target,\{focus:true,focusTitle:true\}\)/);
 assert.match(render,/<span data-client-draft-status[^>]*role="status"[^>]*aria-atomic="true"/);
});
