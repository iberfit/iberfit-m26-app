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

test('CP32 exact owner agreement is fail-closed across wrapper/body aliases and malformed values',()=>{
 const keys=['clientId','client_id','clienteId','cliente_id'];
 const samples=[undefined,null,'','client-own',' client-own ','foreign',0,false,1,{},[], 'invalid id'];
 const priorDeclared=(record,keys)=>[record,record?.body&&typeof record.body==='object'&&!Array.isArray(record.body)?record.body:{}].filter(r=>r&&typeof r==='object'&&!Array.isArray(r)).flatMap(r=>keys.filter(k=>Object.hasOwn(r,k)).map(k=>r[k])).filter(v=>v!==null&&v!==undefined&&v!=='');
 const priorSafe=value=>{const id=String(value||'').trim();return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/.test(id)?id:null;};
 const priorAgreed=values=>!values.length||values.some(v=>typeof v!=='string'||!priorSafe(v)||v!==values[0])?null:priorSafe(values[0]);
 for(const a of samples)for(const b of samples)for(const key of keys){
  const record={id:'synthetic',clientId:a,body:{[key]:b}};
  const owners=priorDeclared(record,keys);
  assert.equal(internals.clientIdOf(record,'sessions'),priorAgreed(owners));
  assert.equal(internals.clientIdOf(record,'clients'),priorAgreed([...priorDeclared(record,['id']),...owners]));
 }
 const inherited=Object.create({clientId:'client-own'});
 assert.equal(internals.clientIdOf(inherited,'sessions'),null);
 const nullProto=Object.assign(Object.create(null),{client_id:'client-own'});
 assert.equal(internals.clientIdOf({body:nullProto},'sessions'),'client-own');
 for(const body of [null,[],false,'client-own',0])assert.equal(internals.clientIdOf({clientId:'client-own',body},'sessions'),'client-own');
});

test('CP32 visibility conflicts never disclose synthetic private records',()=>{
 const user={role:'client',clientId:'client-own'};
 const own={id:'own',clientId:'client-own',status:'published',visibleToClient:true};
 const denied=[
  {...own,id:'foreign',body:{cliente_id:'foreign'}},
  {...own,id:'conflicting-status',body:{estado:'draft'}},
  {...own,id:'false',body:{visible_to_client:false}},
  {...own,id:'zero',body:{client_visible:0}},
  {...own,id:'invalid',body:{published_to_client:{}}},
 ];
 const projected=projectCollectionsForRole({trainingCycles:[own,...denied]},user);
 assert.deepEqual(projected.trainingCycles.map(r=>r.id),['own']);
 assertClientProjectionSafe(projected,user);
});
