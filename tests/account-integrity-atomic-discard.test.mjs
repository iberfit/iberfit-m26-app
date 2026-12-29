import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createVerificationController
} from '../src/m26/engagement/conflict-center.js';

import {
  createMemoryPersistentOperationRepository
} from '../src/m26/platform/offline-command-repository.js';

async function fixture(status='rejected', options={}) {
  const repository=createMemoryPersistentOperationRepository({
    ownerId:'synthetic-coach'
  });

  const operation={
    operationId:'synthetic-operation',
    status,
    type:'SYNTHETIC',
    attempts:1,
    createdAt:'2026-12-29T10:00:00Z',
    updatedAt:'2026-12-29T10:00:00Z'
  };

  await repository.put(operation);

  let listener;
  let confirmations=0;
  const events=[];
  const projections=[];

  const root={
    addEventListener(type,fn){listener=fn;},
    removeEventListener(){listener=null;},
    dispatchEvent(event){events.push(event);}
  };

  const adapter={
    ...repository,
    async remove(){
      throw new Error('UNCONDITIONAL_DELETE_FORBIDDEN');
    },
    async removeIfEqual(record){
      if(options.beforeCAS)
        await options.beforeCAS(repository,record);
      return repository.removeIfEqual(record);
    }
  };

  if(options.noCAS)delete adapter.removeIfEqual;

  const controller=createVerificationController({
    root,
    repository:adapter,
    commandBus:{retry:async()=>{}},
    store:{
      projectOperations(records){projections.push(records);},
      getState(){return {};}
    }
  });

  controller.mount();

  async function discard(){
    const original=globalThis.confirm;

    globalThis.confirm=()=>{
      confirmations++;
      if(options.onConfirm)options.onConfirm(controller);
      return options.accept!==false;
    };

    try{
      const button={
        disabled:false,
        setAttribute(){},
        removeAttribute(){},
        getAttribute(name){
          return name==='data-verification-action'
            ?'discard_local'
            :'synthetic-operation';
        }
      };

      await listener({
        target:{closest:()=>button}
      });
    }finally{
      if(original===undefined)delete globalThis.confirm;
      else globalThis.confirm=original;
    }
  }

  return {
    repository,controller,discard,events,projections,
    operation,
    confirmations:()=>confirmations,
    read:()=>repository.get(operation.operationId)
  };
}

test('P0: confirmed rejected operation is discarded',async()=>{
  const f=await fixture();
  await f.discard();
  assert.equal(await f.read(),null);
  assert.equal(f.confirmations(),1);
});

test('P0: confirmed conflict is discarded',async()=>{
  const f=await fixture('conflict');
  await f.discard();
  assert.equal(await f.read(),null);
});

test('P0: cancellation preserves rejected operation',async()=>{
  const f=await fixture('rejected',{accept:false});
  await f.discard();
  assert.equal((await f.read()).status,'rejected');
});

for(const status of ['pending','ack']){
  test(`P0: ${status} cannot be discarded`,async()=>{
    const f=await fixture(status);
    await f.discard();
    assert.equal((await f.read()).status,status);
    assert.equal(f.confirmations(),0);
  });
}

test('P0: concurrent replacement survives atomic discard',async()=>{
  const f=await fixture('rejected',{
    beforeCAS:async(repository,record)=>{
      await repository.put({
        ...record,
        status:'ack',
        attempts:2
      });
    }
  });

  await f.discard();

  assert.equal((await f.read()).status,'ack');
  assert.equal((await f.read()).attempts,2);
  assert.equal(f.events.length,1);
  assert.equal(
    f.events[0].detail.code,
    'M26_VERIFICATION_OPERATION_CHANGED'
  );
});

test('P0: missing CAS never permits unconditional deletion',async()=>{
  const f=await fixture('rejected',{noCAS:true});
  await f.discard();
  assert.equal((await f.read()).status,'rejected');
  assert.equal(f.events.length,1);
});

test('P0: retired controller cannot discard after confirmation',async()=>{
  const f=await fixture('rejected',{
    onConfirm:controller=>controller.destroy()
  });

  await f.discard();
  assert.equal((await f.read()).status,'rejected');
  assert.equal(f.events.length,0);
});

test('P0: remount cannot authorize previous confirmation',async()=>{
  const f=await fixture('rejected',{
    onConfirm:controller=>{
      controller.destroy();
      controller.mount();
    }
  });

  await f.discard();
  assert.equal((await f.read()).status,'rejected');
});

test('P0: discard preserves operations of another owner',async()=>{
  const f=await fixture();

  const other=createMemoryPersistentOperationRepository({
    ownerId:'synthetic-other-coach'
  });

  await other.put(f.operation);
  await f.discard();

  assert.equal(await f.read(),null);
  assert.equal(
    (await other.get(f.operation.operationId)).status,
    'rejected'
  );
});