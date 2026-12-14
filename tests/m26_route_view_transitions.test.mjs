import assert from 'node:assert/strict';
import test from 'node:test';

import {
  routeViewTransitionsEnabled,
  runRouteViewTransition,
} from '../src/m26/experience/route-view-transitions.js';

function media(matches=false){return {matches};}

test('route view transitions fall back synchronously when unsupported',()=>{
  let updates=0;
  const documentLike={};
  const windowLike={matchMedia:()=>media(false)};
  const transition=runRouteViewTransition(()=>{updates+=1;},{documentLike,windowLike});
  assert.equal(transition,null);
  assert.equal(updates,1);
});

test('route view transitions respect prefers-reduced-motion',()=>{
  let updates=0;
  let starts=0;
  const documentLike={startViewTransition(){starts+=1;}};
  const windowLike={matchMedia:()=>media(true)};
  assert.equal(routeViewTransitionsEnabled({documentLike,windowLike}),false);
  runRouteViewTransition(()=>{updates+=1;},{documentLike,windowLike});
  assert.equal(starts,0);
  assert.equal(updates,1);
});

test('route view transitions use the native API once when supported',()=>{
  let updates=0;
  let starts=0;
  const token={finished:Promise.resolve()};
  const documentLike={
    startViewTransition(callback){
      starts+=1;
      callback();
      return token;
    },
  };
  const windowLike={matchMedia:()=>media(false)};
  assert.equal(routeViewTransitionsEnabled({documentLike,windowLike}),true);
  const transition=runRouteViewTransition(()=>{updates+=1;},{documentLike,windowLike});
  assert.equal(transition,token);
  assert.equal(starts,1);
  assert.equal(updates,1);
});

test('route view transitions fail open without duplicating an invoked update',()=>{
  let updates=0;
  const windowLike={matchMedia:()=>media(false)};
  const beforeCallback={startViewTransition(){throw new Error('unsupported runtime');}};
  runRouteViewTransition(()=>{updates+=1;},{documentLike:beforeCallback,windowLike});
  assert.equal(updates,1);

  updates=0;
  const afterCallback={
    startViewTransition(callback){
      callback();
      throw new Error('late browser failure');
    },
  };
  runRouteViewTransition(()=>{updates+=1;},{documentLike:afterCallback,windowLike});
  assert.equal(updates,1);
});


test('M43 interrupted view transition handles rejected ready without blocking route update',async()=>{
  let updated=0;
  let readyObserved=false;
  const skipped=Object.assign(new Error('Transition was skipped'),{name:'AbortError'});
  const ready={
    then(_onReady,onError){
      readyObserved=true;
      return Promise.reject(skipped).catch(onError);
    },
  };
  const documentLike={startViewTransition(callback){callback();return {
    ready,finished:Promise.resolve(),skipTransition(){},
  };}};
  const windowLike={
    matchMedia:()=>media(false),
    setTimeout:()=>1,
    clearTimeout:()=>{},
  };
  const transition=runRouteViewTransition(()=>{updated+=1;},{documentLike,windowLike});
  assert.ok(transition);
  assert.equal(updated,1);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(readyObserved,true,'native ready promise must be handled even if skipped');
});

test('route view transitions fail soft by skipping a stalled native transition',()=>{
  let updates=0;
  let skips=0;
  let scheduled=null;
  const token={
    finished:new Promise(()=>{}),
    skipTransition(){skips+=1;},
  };
  const documentLike={
    startViewTransition(callback){
      callback();
      return token;
    },
  };
  const windowLike={
    matchMedia:()=>media(false),
    setTimeout(callback,ms){scheduled={callback,ms};return 7;},
    clearTimeout(){},
  };
  const transition=runRouteViewTransition(
    ()=>{updates+=1;},
    {documentLike,windowLike,maxDurationMs:240},
  );
  assert.equal(transition,token);
  assert.equal(updates,1);
  assert.equal(scheduled.ms,240);
  scheduled.callback();
  assert.equal(skips,1);
});


test('U80 Coach route commit bypasses a stalled decorative transition without changing other roles',()=>{
  let updates=0;
  let nativeStarts=0;
  const documentLike={startViewTransition(){nativeStarts+=1;return {
    finished:new Promise(()=>{}),skipTransition(){},
  };}};
  const windowLike={matchMedia:()=>media(false),navigator:{maxTouchPoints:0}};
  const result=runRouteViewTransition(()=>{updates+=1;},{
    documentLike,windowLike,forceSync:true,
  });
  assert.equal(result,null);
  assert.equal(nativeStarts,0,'Coach navigation cannot depend on native animation');
  assert.equal(updates,1,'the route is committed once, immediately');
  assert.equal(routeViewTransitionsEnabled({documentLike,windowLike}),true,
    'native transitions remain available to other roles');
});

test('AE360 stalled callback commits once at deadline and ignores a late native callback',()=>{
  let update,deadline,commits=0,skips=0;
  const token={finished:new Promise(()=>{}),skipTransition(){skips++;}};
  const documentLike={startViewTransition(fn){update=fn;return token;}};
  const windowLike={matchMedia:()=>media(false),setTimeout(fn){deadline=fn;return 1;},clearTimeout(){}};
  runRouteViewTransition(()=>{commits++;},{documentLike,windowLike});
  assert.equal(commits,0);
  deadline();assert.equal(commits,1);assert.equal(skips,1);
  update();update();assert.equal(commits,1);
});

test('AE360 absent native handle commits immediately even when callback never arrived',()=>{
  let commits=0,late;
  const documentLike={startViewTransition(fn){late=fn;return null;}};
  runRouteViewTransition(()=>{commits++;},{documentLike,windowLike:{matchMedia:()=>media(false)}});
  assert.equal(commits,1);late();assert.equal(commits,1);
});

test('AE360 settled native transition without callback recovers without waiting for deadline',async()=>{
  for(const reject of [false,true]){
    let commits=0,late,cleared=0;
    const finished=reject?Promise.reject(new Error('skip')):Promise.resolve();
    const documentLike={startViewTransition(fn){late=fn;return {finished};}};
    const windowLike={matchMedia:()=>media(false),setTimeout(){return 1;},clearTimeout(){cleared++;}};
    runRouteViewTransition(()=>{commits++;},{documentLike,windowLike});
    await Promise.resolve();await Promise.resolve();
    assert.equal(commits,1);assert.equal(cleared,1);late();assert.equal(commits,1);
  }
});

test('AE360 hidden document and throwing media query bypass native transitions safely',()=>{
  let commits=0;
  const fail=()=>{throw new Error('unavailable');};
  for(const options of [
    {documentLike:{visibilityState:'hidden',startViewTransition:fail},windowLike:{matchMedia:()=>media(false)}},
    {documentLike:{startViewTransition:fail},windowLike:{matchMedia:fail}},
  ])runRouteViewTransition(()=>{commits++;},options);
  assert.equal(commits,2);
});
