import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createVerifiedRoleRead} from '../src/m26/app/verified-role-read.js';
import {professionalAccessTone,professionalServiceTone} from '../src/m26/ui/professional-status-tone.js';
import {renderClientsRoute} from '../src/m26/modules/route-render.js';
import {rankCoachClientDocuments,normalizeCoachSavedView} from '../src/m26/productivity/coach-productivity.js';

const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return{promise,resolve,reject};};
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const setup=({role='coach',requestedRole='',roles=[role],read}={})=>{
  const evidence=deferred();let calls=0,valid=true;
  const instance=createVerifiedRoleRead({role,requestedRole,roleEvidence:evidence.promise,
    assertOwner:()=>{if(!valid)throw Error('STALE_OWNER');},
    read:()=>{calls++;return read?read():{confirmed:true};}});
  return {instance,evidence,roles,calls:()=>calls,revoke:()=>{valid=false;}};
};
for(const role of ['client','coach','admin']){
  test(role+': independent read starts before canonical bootstrap and is consumed once',async()=>{
    const h=setup({role});h.evidence.resolve([role]);await h.instance.settled;
    assert.equal(h.calls(),1);
    assert.deepEqual(await h.instance.forRole(role),{confirmed:true});
    assert.equal(h.calls(),1);
  });
}
for(const roles of [[],null,['coach','admin'],['client'],['coach','coach']]){
  test('ambiguous/nonmatching evidence does not prefetch: '+JSON.stringify(roles),async()=>{
    const h=setup();h.evidence.resolve(roles);await h.instance.settled;
    assert.equal(h.calls(),0);
    assert.deepEqual(await h.instance.forRole('coach'),{confirmed:true});
    assert.equal(h.calls(),1);
  });
}
test('explicit role selection conflict suppresses prefetch; canonical role reads remain available',async()=>{
  const h=setup({requestedRole:'admin'});h.evidence.resolve(['coach']);await h.instance.settled;
  assert.equal(h.calls(),0);assert.equal(await h.instance.forRole('admin'),null);
  assert.equal(h.calls(),0);
});
test('optional metadata failure preserves canonical read',async()=>{
  const h=setup();h.evidence.reject(Error('metadata unavailable'));await h.instance.settled;
  assert.equal(h.calls(),0);assert.deepEqual(await h.instance.forRole('coach'),{confirmed:true});
});
test('canonical role can start while evidence is pending, with no duplicate RPC',async()=>{
  const result=deferred(),h=setup({read:()=>result.promise});
  const required=h.instance.forRole('coach');await flush();h.evidence.resolve(['coach']);await flush();
  assert.equal(h.calls(),1);result.resolve(null);assert.equal(await required,null);
  await h.instance.settled;assert.equal(h.calls(),1);
});
test('late logout prevents both speculative and canonical reads',async()=>{
  const h=setup();h.revoke();h.evidence.resolve(['coach']);await h.instance.settled;
  assert.equal(h.calls(),0);await assert.rejects(h.instance.forRole('coach'),/STALE_OWNER/);
});
test('owner switch while request is in flight prevents consumer receiving old private data',async()=>{
  const result=deferred(),h=setup({read:()=>result.promise});
  h.evidence.resolve(['coach']);await flush();
  const required=h.instance.forRole('coach');h.revoke();result.resolve({private:true});
  await assert.rejects(required,/STALE_OWNER/);await h.instance.settled;assert.equal(h.calls(),1);
});
test('different canonical role never consumes prefetched result',async()=>{
  const h=setup();h.evidence.resolve(['coach']);await h.instance.settled;
  assert.equal(await h.instance.forRole('client'),null);assert.equal(h.calls(),1);
});
test('speculative rejection is observed and canonical call keeps failure rather than silently retrying',async()=>{
  const h=setup({read:()=>{throw Error('read failed');}});h.evidence.resolve(['coach']);await h.instance.settled;
  await assert.rejects(h.instance.forRole('coach'),/read failed/);assert.equal(h.calls(),1);
});
test('access severity is exact, independent of localization and not derived from a substring',()=>{
  for(const status of ['activo','active','ACTIVO','habilitado','Acceso activo']){
    assert.equal(professionalAccessTone({accessKnown:true,accessStatus:status}), 'success',status);
  }
  for(const status of ['revocado','revoked','suspendido','suspended','Acceso revocado']){
    assert.equal(professionalAccessTone({accessKnown:true,accessStatus:status}), 'warning',status);
  }
  for(const status of ['invitación pendiente','invitado','pending_invitation']){
    assert.equal(professionalAccessTone({accessKnown:true,accessStatus:status}),'pending',status);
  }
  for(const status of ['inactivo','inactive','deshabilitado','desconectado','sin_acceso','configurado','Acceso no configurado','desactivado','unknown','activo pendiente','']){
    assert.equal(professionalAccessTone({accessKnown:true,accessStatus:status}),'neutral',status);
    assert.equal(professionalServiceTone(status),'neutral',status);
  }
  assert.equal(professionalAccessTone({accessKnown:false,accessStatus:'activo'}),'neutral');
  assert.equal(professionalAccessTone({accessKnown:true,accessStatus:'revocado',access:'Active'}),'warning');
});
test('real source wires raw access evidence into both professional surfaces; role consumption remains behind final role gate',()=>{
  const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
  const vm=read('src/m26/modules/route-view-model.js');
  const route=read('src/m26/modules/route-render.js');
  const app=read('src/m26/app/application.js');
  assert.match(vm,/accessStatus: summary\.access \? domainStatus\(summary\.access\) : null/);
  assert.match(route,/const accessTone = professionalAccessTone\(client\)/);
  assert.match(route,/const tone = professionalAccessTone\(data\)/);
  assert.match(route,/badge\(statusText, professionalServiceTone\(statusText\)\)/);
  assert.ok(app.indexOf('const adminRead=')<app.indexOf('const [snapshot,installed'));
  assert.ok(app.indexOf("const activeRole=resolveActiveRole")<app.indexOf("adminRead.forRole(activeRole)"));
  assert.match(app,/activeRole==='coach'&&coachCommunicationRead\)return coachCommunicationRead\.forRole\(activeRole\)/);
  assert.match(app,/runtime.environment==='production'&&runtime.qaOnly===false\s*&&typeof transport.connected360DailyProduction/);
  assert.match(app,/activeRole==='client'&&dailyProductionRead\s*\?dailyProductionRead.forRole\(activeRole\)/);
  assert.match(app,/requireOwner\(\); \/\/ The second wave may finish after logout or account change/);
});

test('actual Coach directory distinguishes disabled access, pending invitations and unknown service state in visible markup',()=>{
 const fixtures=[
   {id:'a',name:'Fixture A',accessKnown:true,accessStatus:'revocado',access:'Revocado',status:'Inactivo'},
   {id:'b',name:'Fixture B',accessKnown:true,accessStatus:'invitacion_pendiente',access:'Invitación pendiente',status:'Activo'},
   {id:'c',name:'Fixture C',accessKnown:false,access:'Activo',status:'Sin entrenamiento activo'}
 ];
 const markup=renderClientsRoute({role:'coach',clients:fixtures});
 assert.match(markup,/<span class="m26-badge is-warning">Revocado<\/span>/);
 assert.match(markup,/<span class="m26-badge is-neutral">Inactivo<\/span>/);
 assert.match(markup,/<span class="m26-badge is-pending">Invitación pendiente<\/span>/);
 assert.match(markup,/<span class="m26-badge is-neutral">Seguimiento por revisar<\/span>/);
 assert.match(markup,/<span class="m26-badge is-neutral">Acceso no configurado<\/span>/);
 assert.match(markup,/enterkeyhint="search" autocapitalize="none"/);
 assert.doesNotMatch(markup,/is-success">(?:Revocado|Inactivo|Invitación pendiente|Seguimiento por revisar)/);
 assert.equal((markup.match(/data-m26-select-client="/g)||[]).length,3);
});

test('Coach can isolate paused services using existing directory filter and saved-view engine',()=>{
 const clients=[
  {id:'paused',name:'Paused',status:'Activo',accessKnown:true,access:'Activo',accessStatus:'activo',experience:{stage:'paused',stageLabel:'Entrenamiento en pausa',priority:6,serviceKind:'training'}},
  {id:'active',name:'Active',status:'Activo',experience:{stage:'active',stageLabel:'Seguimiento activo',priority:5,serviceKind:'training'}},
 ];
 const html=renderClientsRoute({role:'coach',clients});
 assert.match(html,/<option value="paused">Entrenamiento en pausa<\/option>/);
 assert.match(html,/data-client-stage="paused"/);
 const docs=clients.map(c=>({id:c.id,name:c.name,stage:c.experience.stage}));
 assert.deepEqual(rankCoachClientDocuments(docs,{filters:{stage:'paused'}}).map(c=>c.id),['paused']);
 assert.equal(normalizeCoachSavedView({name:'En pausa',stage:'paused'}).stage,'paused');
});
