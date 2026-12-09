import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateSymmetricPlateLoading as calc} from '../src/m26/workflows/strength-load-tools.js';
const items=(pairs,unit='kg')=>pairs.map(([mass,n])=>({mass,pairs:n,unit}));
const run=(targetMass,barMass,pairs,unit='kg')=>calc({unit,targetMass,barMass,inventory:items(pairs,unit)});

test('80 kg with an explicitly confirmed 20 kg bar requires 20+10 per side',()=>{
  const r=run('80','20',[[20,1],[10,1],[5,2]]);
  assert.equal(r.status,'exact');assert.equal(r.totalMass,80);assert.equal(r.platesPerSide,2);
  assert.deepEqual(r.perSide,[{mass:20,count:1,unit:'kg'},{mass:10,count:1,unit:'kg'}]);
  assert.equal(r.changesPrescription,false);assert.equal(Object.isFrozen(r.perSide[0]),true);
});
test('finite non-greedy inventory finds the exact target even when largest plate first fails',()=>{
  const r=run(32,20,[[5,1],[3,2]]);
  assert.equal(r.status,'exact');assert.deepEqual(r.perSide,[{mass:3,count:2,unit:'kg'}]);
});
test('minimize plate count, then prefer heavier equal-count solutions',()=>{
  assert.deepEqual(run(44,20,[[8,1],[6,2],[4,1]]).perSide,[{mass:8,count:1,unit:'kg'},{mass:4,count:1,unit:'kg'}]);
  assert.equal(run(44,20,[[12,1],[6,2],[4,3]]).platesPerSide,1);
});
test('missing exact stock is labelled honestly and never rounds above target',()=>{
  const r=run(42,20,[[10,1],[5,1]]);
  assert.equal(r.status,'below-target');assert.equal(r.matchesTarget,false);assert.equal(r.totalMass,40);assert.equal(r.deficit,2);
  assert.equal(r.changesPrescription,false);
});
test('odd quarter-unit target remains non-exact; support decimal comma and fractional plates',()=>{
  const exact=run('22,50','20',[[1.25,1]]);assert.equal(exact.status,'exact');assert.equal(exact.totalMass,22.5);
  const nonexact=run(22.75,20,[[1.25,1],[0.25,1]]);assert.equal(nonexact.totalMass,22.5);assert.equal(nonexact.deficit,0.25);
});
test('a bar-only target never invents inventory or negative mass',()=>{
  const r=run(15,15,[]);assert.equal(r.status,'exact');assert.deepEqual(r.perSide,[]);assert.equal(r.platesPerSide,0);
  assert.equal(run(10,15,[]).reason,'target-below-bar');assert.equal(run(40,15,[]).totalMass,15);
});
test('same unit is explicit; pounds do not get silently converted',()=>{
  const r=run(135,45,[[45,1]],'lb');assert.equal(r.totalMass,135);assert.equal(r.unit,'lb');
  assert.equal(calc({unit:'kg',targetMass:100,barMass:20,inventory:items([[45,1]],'lb')}).reason,'inventory-unit-mismatch');
});
test('fail closed for blank, implicit, out-of-bounds, mixed, duplicate or malformed inputs',()=>{
  for(const value of [null,undefined,'',' ','1e2',true,-1,Infinity,NaN,'20 kg','1.13','1001'])assert.equal(run(value,20,[]).status,'invalid');
  for(const value of [null,undefined,'',0,-1])assert.equal(run(80,value,[]).status,'invalid');
  for(const inventory of [items([[20,1],[20,1]]),items([[0,1]]),items([[5,25]]),items([[5,1.5]]),items([[5,'']]),null,Array.from({length:13},(_,i)=>({unit:'kg',mass:i+1,pairs:1})),[null]])assert.equal(calc({unit:'kg',targetMass:80,barMass:20,inventory}).status,'invalid');
  assert.equal(calc({targetMass:80,barMass:20,inventory:[]}).reason,'unit-required');
});
test('inventory is immutable; actual loaded pairs never exceed counts; randomized exhaustive oracle',()=>{
  let seed=913;const rnd=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};
  for(let i=0;i<180;i++){
    const inventory=items([[5,rnd(4)],[3,rnd(4)],[1,rnd(4)]]),before=JSON.stringify(inventory),target=20+rnd(65)/2;
    let best=0,minPairs=Infinity;
    for(let a=0;a<=inventory[0].pairs;a++)for(let b=0;b<=inventory[1].pairs;b++)for(let c=0;c<=inventory[2].pairs;c++){
      const mass=2*(a*5+b*3+c);if(mass<=target-20&&(mass>best||(mass===best&&a+b+c<minPairs))){best=mass;minPairs=a+b+c;}
    }
    const r=calc({unit:'kg',targetMass:target,barMass:20,inventory});assert.equal(r.totalMass,20+best);assert.equal(r.platesPerSide,minPairs);
    assert.equal(r.matchesTarget,r.totalMass===target);assert.equal(JSON.stringify(inventory),before);
    for(const p of r.perSide)assert.ok(p.count<=inventory.find(x=>x.mass===p.mass).pairs);
  }
});
test('maximum supported search remains bounded, deterministic and symmetric',()=>{
  const inventory=items(Array.from({length:12},(_,i)=>[(i+1)*0.25,24]));
  const r=calc({unit:'kg',targetMass:1000,barMass:20,inventory});
  assert.equal(r.status,'below-target');assert.equal(r.totalMass,956);assert.equal(r.platesPerSide,288);
  assert.deepEqual(calc({unit:'kg',targetMass:1000,barMass:20,inventory}),r);
});
