import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateSymmetricPlateLoading as calculate} from '../src/m26/workflows/strength-load-tools.js';
const input=(target,weights,stock,unit='kg',bar=20)=>({unit,targetMass:target,barMass:bar,inventory:weights.map((mass,i)=>({unit,mass,pairs:stock[i]}))});
function oracle(arg){
 const plates=[...arg.inventory].sort((a,b)=>b.mass-a.mass);let best={mass:arg.barMass,pairs:0,counts:plates.map(()=>0)};
 function better(a,b){if(a.mass!==b.mass)return a.mass>b.mass;if(a.pairs!==b.pairs)return a.pairs<b.pairs;for(let i=0;i<a.counts.length;i++)if(a.counts[i]!==b.counts[i])return a.counts[i]>b.counts[i];return false;}
 function visit(i,mass,pairs,counts){if(mass>arg.targetMass)return;if(i===plates.length){const candidate={mass,pairs,counts};if(better(candidate,best))best=candidate;return;}for(let n=0;n<=plates[i].pairs;n++)visit(i+1,mass+2*n*plates[i].mass,pairs+n,[...counts,n]);}
 visit(0,arg.barMass,0,[]);return {totalMass:best.mass,platesPerSide:best.pairs,perSide:plates.flatMap((p,i)=>best.counts[i]?[{unit:arg.unit,mass:p.mass,count:best.counts[i]}]:[])};
}
function check(arg){const r=calculate(arg),expected=oracle(arg);assert.equal(r.totalMass,expected.totalMass,JSON.stringify(arg));assert.equal(r.platesPerSide,expected.platesPerSide);assert.deepEqual(r.perSide,expected.perSide);assert.equal(r.deficit,arg.targetMass-r.totalMass);assert.equal(r.matchesTarget,r.totalMass===arg.targetMass);assert.equal(r.changesPrescription,false);}
test('NG04C exact and below-target loading, no rounding upwards',()=>{for(const target of [20,20.25,22.5,27,50,82.5,130])check(input(target,[20,10,5,2.5,1.25],[1,2,3,1,2]));});
test('NG04C heavier denomination resolves equal pair solutions',()=>{const r=calculate(input(40,[6,5,4],[1,2,1]));assert.deepEqual(r.perSide,[{mass:6,count:1,unit:'kg'},{mass:4,count:1,unit:'kg'}]);});
test('NG04C bounded inventory defeats greedy selection',()=>check(input(44,[5,4,3],[2,3,0])));
test('NG04C exhaustive small inventory agrees with independent brute-force oracle',()=>{for(let a=0;a<=2;a++)for(let b=0;b<=2;b++)for(let c=0;c<=2;c++)for(let t=0;t<=40;t++)check(input(20+t*.5,[4,2.5,1.25],[a,b,c]));});
test('NG04C deterministic randomized inventories and kg/lb agree with independent oracle',()=>{let seed=417;const rand=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%n;};for(let k=0;k<240;k++){const w=new Set();while(w.size<5)w.add((1+rand(80))/4);check(input(20+rand(480)/4,[...w],Array.from({length:5},()=>rand(4)),k%2?'lb':'kg'));}});
test('NG04C invalid input and contradictory units never produce a prescription',()=>{for(const arg of [input(10,[5],[1]),input(30,[5,5],[1,1]),input(30,[5],[25]),input(30,[.1],[1]),input(1001,[5],[1]),{...input(30,[5],[1]),unit:'lb'},input(30,[5],[-1])])assert.equal(calculate(arg).status,'invalid');});
test('NG04C exact max bounds preserve immutability and stock',()=>{const arg=input(1000,Array.from({length:12},(_,i)=>(i+1)*.25),Array(12).fill(24),'kg',.25);const before=structuredClone(arg);const r=calculate(arg);assert.equal(r.status,'below-target');assert.equal(r.totalMass,936.25);assert.equal(r.platesPerSide,288);assert.ok(Object.isFrozen(r)&&Object.isFrozen(r.perSide)&&r.perSide.every(Object.isFrozen));assert.deepEqual(arg,before);});
test('NG04C empty or unavailable inventory preserves bar mass',()=>{check(input(70,[],[]));check(input(70,[10],[0]));});
