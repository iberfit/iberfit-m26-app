import test from 'node:test';
import assert from 'node:assert/strict';
import {createClientAvatarController,AVATAR_REVALIDATE_MS} from '../src/m26/profile/client-avatar.js';

const A='10000000-0000-4000-8000-000000000271';
const B='10000000-0000-4000-8000-000000000272';
const flush=async()=>{for(let i=0;i<20;i++)await Promise.resolve();};
const response=(name)=>({status:200,ok:true,blob:async()=>new Blob([name],{type:'image/webp'})});
function harness(){
  let id=A,actor='actor-a',img=null,mutation,scans=0,tokenWait=null;
  const requests=[],listeners=new Map(),revoked=[],created=[];
  const element={
    ownerDocument:{createElement(){return {src:'',setAttribute(){},remove(){img=null;}};}},
    getAttribute(){return id;},querySelector(){return img;},append(child){img=child;},
    classList:{add(){},remove(){}},
  };
  const root={addEventListener(k,fn){listeners.set(k,fn);},removeEventListener(k){listeners.delete(k);},
    querySelector(){return null;},querySelectorAll(){scans++;return [element];}};
  const scope={queueMicrotask,confirm:()=>true,navigator:{onLine:true},
    MutationObserver:class {constructor(fn){mutation=fn;}observe(){}disconnect(){}},
    URL:{createObjectURL(blob){const url='blob:photo-'+created.length;created.push({url,blob});return url;},revokeObjectURL(url){revoked.push(url);}},
    createImageBitmap:async()=>({width:320,height:320,close(){}}),
    document:{createElement:()=>({getContext:()=>({drawImage(){}}),toBlob:fn=>fn(new Blob(['new'],{type:'image/webp'}))})},
  };
  const controller=createClientAvatarController({root,scope,runtime:{url:'https://test.invalid',publishableKey:'test'},
    getIdentity:()=>({id:actor,role:'client',clientId:id}),getToken:()=>tokenWait||Promise.resolve('test-token'),
    fetchImpl:(url,opts)=>new Promise(resolve=>requests.push({url,method:opts.method,resolve})),
  });
  const remove=()=>listeners.get('click')({target:{closest:()=>({disabled:false})}});
  const upload=()=>listeners.get('change')({target:{closest:()=>({files:[{type:'image/png',size:10}],value:'file'})}});
  return {controller,requests,revoked,created,remove,upload,mutate:records=>mutation(records),
    get img(){return img;},get scans(){return scans;},setActor(value){actor=value;},setClient(value){id=value;},setTokenWait(value){tokenWait=value;}};
}

test('confirmed deletion invalidates a pending read; late response cannot resurrect photo',async()=>{
  const h=harness();h.controller.mount();await flush();
  assert.equal(h.requests.length,1);
  h.remove();await flush();assert.equal(h.requests[1].method,'DELETE');
  h.requests[1].resolve({ok:true});await flush();
  h.requests[0].resolve(response('old'));await flush();
  assert.equal(h.img,null);assert.equal(h.created.length,0);
  h.controller.refresh();await flush();assert.equal(h.requests.length,2);
  h.controller.destroy();
});

test('confirmed upload initiates independent verification and ignores older read finishing first',async()=>{
  const h=harness();h.controller.mount();await flush();
  h.upload();await flush();assert.equal(h.requests[1].method,'POST');
  h.requests[1].resolve({ok:true});await flush();assert.equal(h.requests[2].method,'GET');
  h.requests[0].resolve(response('old'));await flush();assert.equal(h.img,null);
  h.controller.refresh();await flush();assert.equal(h.requests.length,3);
  h.requests[2].resolve(response('new'));await flush();
  assert.equal(await h.created[0].blob.text(),'new');assert.equal(h.img.src,h.created[0].url);
  h.controller.destroy();
});

test('scope change rejects old token continuation before download and clears displayed media',async()=>{
  const h=harness();let release;h.setTokenWait(new Promise(resolve=>{release=resolve;}));
  h.controller.mount();await flush();assert.equal(h.requests.length,0);
  h.setActor('actor-b');h.setTokenWait(null);h.mutate([{addedNodes:[{nodeType:3}]}]);await flush();
  assert.equal(h.requests.length,1);release('old-token');await flush();assert.equal(h.requests.length,1);
  h.requests[0].resolve(response('current'));await flush();assert.ok(h.img);
  h.setActor('actor-c');h.mutate([{addedNodes:[{nodeType:3}]}]);await flush();
  assert.equal(h.img,null);assert.equal(h.revoked.length,1);assert.equal(h.requests.length,2);
  h.controller.destroy();
});

test('reused avatar host drops another client image while new scoped request is pending',async()=>{
  const h=harness();h.controller.mount();await flush();h.requests[0].resolve(response('a'));await flush();
  assert.ok(h.img);h.setClient(B);h.mutate([{type:'attributes'}]);await flush();
  assert.equal(h.img,null);assert.match(h.requests[1].url,new RegExp(B));h.controller.destroy();
});

test('600 text-only timer mutations skip DOM scans; structural changes and freshness still refresh',async()=>{
  const h=harness();h.controller.mount();await flush();h.requests[0].resolve(response('a'));await flush();
  const before=h.scans;
  for(let n=0;n<600;n++){h.mutate([{addedNodes:[{nodeType:3}],removedNodes:[{nodeType:3}]}]);await flush();}
  assert.equal(h.scans,before);
  h.mutate([{addedNodes:[{nodeType:1,matches:()=>false}]}]);await flush();assert.ok(h.scans>before);
  const now=Date.now;try{const future=now()+AVATAR_REVALIDATE_MS+1;Date.now=()=>future;
    h.mutate([{addedNodes:[{nodeType:3}]}]);await flush();assert.equal(h.requests.length,2);
  }finally{Date.now=now;h.controller.destroy();}
});

test('unrelated structural scan just before expiry does not delay the next freshness check',async()=>{
  const h=harness(),now=Date.now;let time=now();Date.now=()=>time;
  try{
    h.controller.mount();await flush();h.requests[0].resolve(response('a'));await flush();
    time+=AVATAR_REVALIDATE_MS-1;
    h.mutate([{addedNodes:[{nodeType:1,matches:()=>false}]}]);await flush();assert.equal(h.requests.length,1);
    time+=1;h.mutate([{addedNodes:[{nodeType:3}]}]);await flush();assert.equal(h.requests.length,2);
  }finally{Date.now=now;h.controller.destroy();}
});
