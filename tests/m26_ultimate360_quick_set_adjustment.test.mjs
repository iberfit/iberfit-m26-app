import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {quickSetAdjustment} from '../src/m26/workflows/session-controller.js';
const adjust=(field,value,direction,loadUnit)=>quickSetAdjustment({field,value,direction,loadUnit});
test('Coach quick adjustments never infer a missing repetition or load',()=>{
 for(const value of ['',null,undefined,'8–12','x','RPE 8','1.5','10001'])assert.equal(adjust('reps',value,1),null);
 for(const value of ['',null,'20','20-25 kg','band','bodyweight','2x20 kg','50 %','1,000.5 kg'])assert.equal(adjust('load',value,1),null);
 assert.equal(adjust('reps','0',-1),null);
 assert.equal(adjust('reps','10000',1),null);
 assert.equal(adjust('reps','8',1),'9');
 assert.equal(adjust('reps','8',-1),'7');
});
test('Coach quick load adjustments preserve observed units without conversion',()=>{
 assert.equal(adjust('load','22,5 kg',1),'23 kg');
 assert.equal(adjust('load','22.5 lb',-1),'22 lb');
 assert.equal(adjust('load','22',1,'kg'),'22.5');
 assert.equal(adjust('load','22 kg',1,'lb'),null);
 assert.equal(adjust('load','22',1,'unexpected'),null);
 assert.equal(adjust('load','0 kg',-1),null);
 assert.equal(adjust('load','22 kg',2),null);
 assert.equal(adjust('rpe','7',1),null);
});
test('Coach quick controls are draft only, unavailable for recorded sets and unauthorized roles',()=>{
 const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const controller=read('src/m26/workflows/session-controller.js');
 const ui=read('src/m26/workflows/session-ui.js');
 const audit=read('src/m26/ui/interactive-audit.js');
 const block=controller.slice(controller.indexOf("if(action==='adjust-set-draft')"),controller.indexOf("if(action==='set-rpe-quick')"));
 assert.match(block,/!isCoachContext\(context\)/);
 assert.match(block,/executionResultForStep/);
 assert.match(block,/dispatchEvent\(new InputEventLike\('input',\{bubbles:true\}\)\)/);
 assert.doesNotMatch(block,/recordSet\(|commandBus|finishExecution/);
 assert.match(ui,/data-session-action="adjust-set-draft"/);
 assert.match(audit,/'adjust-set-draft':\{roles:\['coach'\],domain:'execution'\}/);
});
