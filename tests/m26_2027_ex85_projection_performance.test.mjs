import test from 'node:test';
import assert from 'node:assert/strict';
import {__roleProjectionInternals as internals,projectCollectionsForRole,assertClientProjectionSafe,projectRemoteRevisionsForRole} from '../src/m26/security/role-projection.js';
const priorNormalize=key=>String(key||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9_]/g,'').replaceAll('_','').toLowerCase();
test('EX85 key normalization retains exact legacy semantics for ASCII and Unicode',()=>{
 const samples=['','body','Coach_Private-Notes','tóken','secrét','__proto__','constructor','p\u0301assword','Key','ＡＰＩ','emoji😀','\u0000raw','a.b/c','İ','ß',null,0];
 for(let i=0;i<=0xffff;i++)samples.push('p'+String.fromCharCode(i)+'_Token');
 for(const input of samples)assert.equal(internals.normalizedKey(input),priorNormalize(input));
 for(const key of ['cóach_notes','sëcret','t_o-k.e/n','__proto__','constructor'])assert.ok(internals.sensitiveKey(key),key);
});
test('EX85 projection preserves measured fields and nested redaction on large history',()=>{
 const user={role:'client',id:'synthetic-user',clientId:'client-own'};
 const own={id:'execution-1',clientId:user.clientId,status:'completada',revision:1,sessionId:'s1',results:{a:{reps:10,loadKg:20,rpe:7,loadBasis:'total',variantId:'v1',equipmentId:'e1',coachNotes:'PRIVATE'},b:{distanceKm:5,paceMinPerKm:'06:15',secret:'PRIVATE'}},feedback:{sessionRpe:7,comment:'Bien',coachPrivateNote:'PRIVATE'}};
 const source={sessionExecutions:Array.from({length:400},(_,i)=>({...own,id:'execution-'+i})).concat({...own,clientId:'foreign'}),privateNotes:[{id:'n',clientId:user.clientId}]};
 const projected=projectCollectionsForRole(source,user);
 assert.equal(projected.sessionExecutions.length,400);assert.deepEqual(projected.privateNotes,[]);
 assert.deepEqual(projected.sessionExecutions[0].results,[{reps:10,loadKg:20,rpe:7,loadBasis:'total',variantId:'v1',equipmentId:'e1'},{distanceKm:5,paceMinPerKm:'06:15'}]);
 assert.deepEqual(projected.sessionExecutions[0].feedback,{sessionRpe:7,comment:'Bien'});
 assert.ok(!JSON.stringify(projected).includes('PRIVATE'));assertClientProjectionSafe(projected,user);
 assert.equal(source.sessionExecutions[0].results.a.coachNotes,'PRIVATE');
});
test('EX85 reusable revision matcher retains exact scope boundaries and values',()=>{
 const user={role:'client',clientId:'client-own'};
 const input={'client-own':1,'session:client-own:abc':2,'x|client-own/y':3,'client-own-other':4,'other:client-ownish':5,'x/client-own':6,'session:foreign':7};
 assert.deepEqual(projectRemoteRevisionsForRole(input,user),{'client-own':1,'session:client-own:abc':2,'x|client-own/y':3,'x/client-own':6});
});
