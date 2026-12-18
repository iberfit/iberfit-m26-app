import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,sign,verify} from 'node:crypto';
import {createRegistry,enrollmentMessage,registeredMessage} from '../server/device-registry.mjs';
const key=()=>{const k=generateKeyPairSync('ec',{namedCurve:'prime256v1'});const spki=k.publicKey.export({format:'der',type:'spki'});return {...k,spki,pin:createHash('sha256').update(spki).digest('hex')}};
const dev=key(),receipt=key(),wrong=key();
const signed=(k,message)=>({message,signature:sign('sha256',Buffer.from(message,'ascii'),k.privateKey).toString('base64url')});
const scope={project:'gjztkdwfmunnzhtvxrsu',account:'11111111-1111-4111-8111-111111111111',client:'22222222-2222-4222-8222-222222222222',session:'33333333-3333-4333-8333-333333333333',device:dev.pin,side:'WATCH'};
const session2='55555555-5555-4555-8555-555555555555',spki=dev.spki.toString('base64url'),now=1800000000000;
function fixture(){
 const state={challenge:null,device:null,sessions:[],signs:0,commits:0,revoked:false},flags={};let seq=0;
 const pool={async connect(){let t,bound,open;
  return {async query(sql,args=[]){
   if(sql==='BEGIN'){open=true;t=structuredClone(state);return {}}
   if(sql==='ROLLBACK'){open=false;return {}}
   if(sql==='COMMIT'){if(flags.failCommit)throw Error('commit');Object.assign(state,t);state.commits++;open=false;if(flags.ambiguous){flags.ambiguous=false;throw Error('ambiguous')}return {}}
   assert.ok(open&&bound);const r=sql.includes('revoke_device')?null:JSON.parse(args[0]);
   if(r&&(r.account!==bound.account||r.client!==bound.client||r.session!==bound.session))throw Error('scope');
   if(sql.includes('enrollment_challenge')){
    if(t.revoked||t.device&&t.device.session!==r.session&&t.sessions.includes(r.session))throw Error('stale');
    t.challenge={scope:r,spki:args[1],nonce:args[2],expires:now+60000,used:false};return {rows:[{challenge:{nonce:args[2],expires:now+60000}}]};
   }
   if(sql.includes('enrollment_finish')){
    const h=t.challenge;if(flags.expired||!h||t.revoked||JSON.stringify(r)!==JSON.stringify(h.scope)||args[1]!==h.spki||args[2]!==h.nonce||args[3]!==h.expires)throw Error('invalid challenge');
    if(t.device&&t.device.session!==r.session&&t.sessions.includes(r.session))throw Error('stale');
    t.device={...r};if(!t.sessions.includes(r.session))t.sessions.push(r.session);h.used=true;return {rows:[{enrolled:{device:r.device,session:r.session,result:'registered'}}]};
   }
   if(sql.includes('revoke_device')){if(args[0]!==bound.client||args[1]!==t.device?.device||bound.account!==t.device.account)throw Error('scope');t.revoked=true;return {rows:[{revoked:true}]}}
   assert.fail(sql);
  },bind(a){assert.ok(open);bound=a},release(){}};
 }};
 const registry=createRegistry({pool,bindVerifiedContext:async(db,auth)=>{if(!auth)throw Error('auth');db.bind(auth)},receiptSpki:receipt.spki,receiptPin:receipt.pin,
 entropy:()=> (++seq).toString(16).padStart(64,'0'),signReceipt:async m=>{assert.ok(state.challenge.used);state.signs++;return signed(receipt,m)}});
 const input=async(r=scope)=>{const c=await registry.challenge({scope:r,spki},r);return {scope:r,spki,nonce:c.nonce,expires:c.expires,proof:signed(dev,c.message)}};
 return {registry,state,flags,input};
}
test('actual P-256 device proof, committed independently signed enrollment receipt',async()=>{const f=fixture(),p=await f.input();const result=await f.registry.enroll(p,scope);assert.equal(result.message,registeredMessage(scope,p.nonce,p.expires));assert.ok(verify('sha256',Buffer.from(result.message),receipt.publicKey,Buffer.from(result.signature,'base64url')));assert.equal(f.state.signs,1);assert.equal(f.state.device.session,scope.session)});
test('exact enrollment retry idempotent',async()=>{const f=fixture(),p=await f.input();await f.registry.enroll(p,scope);await f.registry.enroll(p,scope);assert.equal(f.state.sessions.length,1);assert.equal(f.state.signs,2)});
test('rebind preserves old session lineage, old session cannot become current',async()=>{const f=fixture();await f.registry.enroll(await f.input(),scope);const s={...scope,session:session2};await f.registry.enroll(await f.input(s),s);assert.deepEqual(f.state.sessions,[scope.session,session2]);assert.equal(f.state.device.session,session2);await assert.rejects(f.input(scope))});
for(const [name,mutate] of Object.entries({'wrong key':p=>({...p,proof:signed(wrong,p.proof.message)}),'wrong signature domain':p=>({...p,proof:signed(dev,p.proof.message.replace('ENROLL','OTHER'))}),'different session':p=>({...p,scope:{...p.scope,session:session2}}),'nonce modified':p=>({...p,nonce:'f'.repeat(64)}),'expiry changed':p=>({...p,expires:p.expires+1}),'extra field':p=>({...p,token:'not accepted'}),'malformed base64':p=>({...p,spki:p.spki+'='})})){
 test('denies '+name,async()=>{const f=fixture(),p=await f.input();await assert.rejects(f.registry.enroll(mutate(p),scope));assert.equal(f.state.signs,0);assert.equal(f.state.device,null)});
}
test('rejects invalid device pin and curve before DB',async()=>{const f=fixture();await assert.rejects(f.registry.challenge({scope:{...scope,device:wrong.pin},spki},scope));const k=generateKeyPairSync('ec',{namedCurve:'secp384r1'}).publicKey.export({format:'der',type:'spki'});await assert.rejects(f.registry.challenge({scope:{...scope,device:createHash('sha256').update(k).digest('hex')},spki:k.toString('base64url')},scope));assert.equal(f.state.commits,0)});
test('rejects stale/expired challenge and no authentication',async()=>{const f=fixture();const old=await f.input();await f.input();await assert.rejects(f.registry.enroll(old,scope));const p=await f.input();f.flags.expired=true;await assert.rejects(f.registry.enroll(p,scope));await assert.rejects(f.registry.challenge({scope,spki},null));assert.equal(f.state.signs,0)});
test('revocation cannot enroll again',async()=>{const f=fixture(),p=await f.input();await f.registry.enroll(p,scope);await f.registry.revoke({client:scope.client,device:scope.device},scope);assert.equal(f.state.revoked,true);await assert.rejects(f.registry.enroll(p,scope));await assert.rejects(f.input());assert.equal(f.state.signs,1)});
test('wrong owner cannot revoke',async()=>{const f=fixture();await f.registry.enroll(await f.input(),scope);await assert.rejects(f.registry.revoke({client:scope.client,device:scope.device},{...scope,account:scope.client}));assert.equal(f.state.revoked,false)});
test('failed commit no signature, ambiguous commit retry exact',async()=>{const f=fixture(),p=await f.input();f.flags.failCommit=true;await assert.rejects(f.registry.enroll(p,scope));assert.equal(f.state.signs,0);assert.equal(f.state.device,null);f.flags.failCommit=false;f.flags.ambiguous=true;await assert.rejects(f.registry.enroll(p,scope));assert.equal(f.state.signs,0);assert.equal(f.state.device.session,scope.session);await f.registry.enroll(p,scope);assert.equal(f.state.signs,1);assert.equal(f.state.sessions.length,1)});
