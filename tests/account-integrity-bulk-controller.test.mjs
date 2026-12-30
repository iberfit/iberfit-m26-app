import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createVerificationController,
  buildVerificationCenter
} from '../src/m26/engagement/conflict-center.js';

import {
  createMemoryPersistentOperationRepository
} from '../src/m26/platform/offline-command-repository.js';

async function fixture(){
  const repository=createMemoryPersistentOperationRepository({
    ownerId:'synthetic-controller'
  });

  for(const [operationId,status] of [
    ['r1','rejected'],
    ['r2','rejected'],
    ['p1','pending'],
    ['a1','ack']
  ]){
    await repository.put({
      operationId,status,type:'SYNTHETIC',attempts:1
    });
  }

  const controls=['r1','r2'].map(id=>({
    checked:false,
    getAttribute:()=>id
  }));

  const status={textContent:''};
  const projections=[];
  const events=[];
  let listener;
  let retries=0;

  const root={
    addEventListener(type,fn){listener=fn;},
    removeEventListener(){listener=null;},
    dispatchEvent(event){events.push(event);},
    querySelector(){return status;},
    querySelectorAll(selector){
      return selector.endsWith(':checked')
        ?controls.filter(item=>item.checked)
        :controls;
    }
  };

  const controller=createVerificationController({
    root,repository,
    commandBus:{retry:async()=>{retries++;}},
    store:{
      projectOperations(records){projections.push(records);},
      getState(){return {};}
    }
  });

  controller.mount();

  async function click(action,operationId=null){
    const button={
      disabled:false,
      setAttribute(){},
      removeAttribute(){},
      getAttribute(name){
        return name==='data-verification-action'
          ?action:operationId;
      }
    };

    await listener({target:{closest:()=>button}});
  }

  return {
    repository,controls,status,projections,events,
    controller,click,retries:()=>retries
  };
}

async function withConfirmation(confirm,run){
  const previous=globalThis.confirm;
  globalThis.confirm=confirm;

  try{
    return await run();
  }finally{
    if(previous===undefined)delete globalThis.confirm;
    else globalThis.confirm=previous;
  }
}

test('Collective selection selects and deselects eligible controls',async()=>{
  const f=await fixture();

  await f.click('select_all');
  assert.ok(f.controls.every(item=>item.checked));

  await f.click('select_all');
  assert.ok(f.controls.every(item=>!item.checked));
});

test('Empty selection does not discard or request confirmation',async()=>{
  const f=await fixture();

  await withConfirmation(
    ()=>assert.fail('Unexpected confirmation'),
    ()=>f.click('discard_selected')
  );

  assert.equal((await f.repository.list()).length,4);
  assert.match(f.status.textContent,/Selecciona/);
});

test('Selected operations are discarded and state is refreshed',async()=>{
  const f=await fixture();
  f.controls[0].checked=true;

  await withConfirmation(
    ()=>true,
    ()=>f.click('discard_selected')
  );

  assert.equal(await f.repository.get('r1'),null);
  assert.ok(await f.repository.get('r2'));
  assert.ok(await f.repository.get('p1'));
  assert.ok(await f.repository.get('a1'));

  assert.ok(f.projections.length>0);
  assert.equal(f.projections.at(-1).length,3);
  assert.match(f.status.textContent,/Descartadas: 1/);
});

test('Cancellation preserves all selected records',async()=>{
  const f=await fixture();
  await f.click('select_all');

  await withConfirmation(
    ()=>false,
    ()=>f.click('discard_selected')
  );

  assert.equal((await f.repository.list()).length,4);
});

test('Concurrent collective actions cannot start another discard',async()=>{
  const f=await fixture();
  await f.click('select_all');

  let confirmations=0;

  await withConfirmation(
    ()=>{
      confirmations++;
      return true;
    },
    ()=>Promise.all([
      f.click('discard_selected'),
      f.click('discard_selected')
    ])
  );

  assert.equal(confirmations,1);
  assert.equal((await f.repository.list()).length,2);
});

test('Individual retry requires operation ID',async()=>{
  const f=await fixture();

  await f.click('retry');
  assert.equal(f.retries(),0);
});

test('Unknown actions are ignored',async()=>{
  const f=await fixture();

  await f.click('synthetic_unknown','r1');
  assert.equal(f.projections.length,0);
  assert.equal((await f.repository.list()).length,4);
});

test('Non-retryable pending operations expose inspection only',()=>{
  const center=buildVerificationCenter({
    pendingOperations:[{
      operationId:'p1',
      status:'pending',
      type:'SYNTHETIC',
      retryable:false
    }]
  });

  assert.deepEqual(center.items[0].actions,['inspect']);
});

test('Retryable pending operations never expose discard',()=>{
  const center=buildVerificationCenter({
    pendingOperations:[{
      operationId:'p1',
      status:'pending',
      type:'SYNTHETIC',
      retryable:true
    }]
  });

  assert.deepEqual(center.items[0].actions,['retry','inspect']);
});