import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,createHash,sign} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {canonicalProjection,createCaptureAuthority} from '../server/canonical-adapter.mjs';
import {parseGrant,decodeRecord,digest,reserveMessage,cancelTerminal,recoveryTerminal} from '../../../ultimate-bilateral-recovery/server/bilateral.mjs';
const key=()=>{const k=generateKeyPairSync('ec',{namedCurve:'prime256v1'});const spki=k.publicKey.export({format:'der',type:'spki'});return {...k,spki,pin:createHash('sha256').update(spki).digest('hex')}};
const issuer=key(),receipt=key(),device=key(),wrong=key();
const signed=(key,message)=>({message,signature:sign('sha256',Buffer.from(message,'ascii'),key.privateKey).toString('base64url')});
const req={project:'gjztkdwfmunnzhtvxrsu',account:'11111111-1111-4111-8111-111111111111',client:'22222222-2222-4222-8222-222222222222',session:'33333333-3333-4333-8333-333333333333',device:device.pin,side:'WATCH',activity:'44444444-4444-4444-8444-444444444444',sport:'RUNNING',nonce:'b'.repeat(64)};
const start=1800000000000,duration=60000,fence='9223372036854775807';
const fields=['project','account','client','session','device','side','activity','sport','nonce'];
const grant=(r=req)=>['IBERFIT_EXCLUSIVE_CAPTURE_V1',...fields.map(k=>r[k]),fence,start,start+duration].join('|');
const wire=readFileSync(new URL('../../../ultimate-completion/tests/wire-vector.txt',import.meta.url),'utf8').trim();
const payload=(r=req,w=wire,k=device)=>{const message=grant(r);return {grant:signed(issuer,message),record:w,terminal:signed(k,'IBERFIT_'+r.side+'_TERMINAL_V1|'+digest(message)+'|'+digest(w)+'|STOPPED_RETIRED_FINISHED')}};
const reserve=(r=req,k=device)=>({request:r,duration,proof:signed(k,reserveMessage(r,duration))});
const claims=parseGrant(grant());
const row=canonicalProjection(claims,decodeRecord(wire,claims));
// Model the new PostgreSQL adapter's result shapes, not actual SQL execution.
// Same transaction closure, actual adapter, projector and crypto run in Node.
function fixture(opts={}){
 const flags={...opts},s={r:null,h:null,closed:null,recovery:null,cancel:null,signs:0,grants:0,insertions:0,calls:[],...opts.initial};
 let tail=Promise.resolve();
 const pool={async connect(){const prev=tail;let release;tail=new Promise(r=>release=r);await prev;let t,active=false;
 return {async query(sql,args=[]){
   s.calls.push(sql);
   if(sql==='BEGIN'){active=true;t=structuredClone({r:s.r,h:s.h,closed:s.closed,recovery:s.recovery,cancel:s.cancel,insertions:s.insertions});return {}}
   assert.ok(active);
   if(sql==='ROLLBACK'){active=false;return {}}
   if(sql==='COMMIT'){if(flags.failCommit)throw Error('commit fail');Object.assign(s,t);if(flags.loseCommit){flags.loseCommit=false;throw Error('ambiguous commit')}active=false;return {}}
   const result=(k,v)=>({rows:[{[k]:v}]});
   if(sql.includes('canonical_context')){
     assert.ok(this.bound);const r=JSON.parse(args[0]);if(flags.revoked||flags.disabled||flags.noConsent)throw Error('authority denied');
     return result('authority',{...r,pin:device.pin,spki:device.spki.toString('hex'),now:start+1000,...flags.authority});
   }
   if(sql.includes('legacy_exclusive'))return result('ok',!flags.legacyBusy);
   if(sql.includes('.reserve(')){
     const r=Object.fromEntries(fields.map((k,i)=>[k,args[i]]));
     if(t.r&&t.r!==grant(r)||t.cancel)throw Error('busy');t.r=grant(r);return result('grant',t.r);
   }
   if(sql.includes('lock_finished')){
     if(t.r!==args[4]||t.cancel||t.recovery)throw Error('not reserved');
     return result('receipt',t.closed);
   }
   if(sql.includes('canonical_read('))return result('saved',flags.missingReadback?null:flags.corruptReadback&&t.h?{...t.h,digest:'0'.repeat(64)}:t.h);
   if(sql.includes('canonical_write')){
     assert.equal(t.h,null);if(flags.failWrite)throw Error('write failure');
     const item=JSON.parse(args[1]);t.h={...item,fence,wire:args[2],proof:JSON.parse(args[3])};t.insertions++;return result('ok',true);
   }
   if(sql.includes('close_finished')){
     if(flags.failClose)throw Error('close failed');
     t.closed=['IBERFIT_CANONICAL_IMPORT_V1',digest(args[4]),args[5],digest(args[6]),'COMMITTED_CLOSED'].join('|');return result('receipt',t.closed);
   }
   if(sql.includes('cancel_unstarted_bilateral')){
     if(t.closed||t.recovery)throw Error('closed');
     t.cancel='IBERFIT_CAPTURE_CANCEL_V1|'+args[9]+'|TOMBSTONE_COMMITTED';return result('receipt',t.cancel);
   }
   if(sql.includes('close_bound_recovery')){
     if(t.r!==args[4]||t.closed||t.cancel)throw Error('closed');
     const kind=args[7],msg=['IBERFIT_CAPTURE_RECOVERY_V1',digest(args[4]),digest(args[6]),digest(args[8]),kind,'ARCHIVED_CLOSED'].join('|');
     t.recovery={project:req.project,account:req.account,client:req.client,activity:req.activity,side:req.side,fence,kind,journal:args[6],receipt:msg};return result('receipt',msg);
   }
   if(sql.includes('canonical_recovery_read'))return result('saved',flags.missingRecovery?null:t.recovery);
   assert.fail(sql);
 },bind(){assert.ok(active);this.bound=true},release(){release()}}}};
 const config={enabled:true,pool,issuerSpki:issuer.spki,issuerPin:issuer.pin,receiptSpki:receipt.spki,receiptPin:receipt.pin,
   bindVerifiedContext:async(db,auth)=>{if(auth!=='verified')throw Error('invalid token');db.bind()},
   signGrant:async m=>{assert.equal(s.r,m);s.grants++;return signed(issuer,m)},
   signReceipt:async m=>{assert.ok([s.closed,s.cancel,s.recovery?.receipt].includes(m));s.signs++;return signed(receipt,m)}};
 return {api:createCaptureAuthority(config),s,flags,config};
}
test('reuses original native projection and preserves partial GPS',()=>{
 assert.equal(row.summary.gpsPartial,true);assert.equal(row.summary.distanceMeters,2);assert.equal(row.summary.heartRate.meanBpm,90);assert.deepEqual(row.summary.heartRate.sourceCounts,{wear_os_health_services:2});
 assert.equal(row.digest,createHash('sha256').update(JSON.stringify(['IBERFIT|free-activity-owner-summary|v1',req.project,req.account,row.summary])).digest('hex'));
});
test('zero observed distance and zero pulses remain null',()=>{
 const r=decodeRecord(wire,claims);const zero=canonicalProjection(claims,{...r,meters:0,fixes:0,pulse:{count:0,sum:0,min:0,max:0,bleCount:0,wearCount:0}});assert.equal(zero.summary.distanceMeters,null);assert.equal(zero.summary.heartRate,null);assert.equal(zero.summary.gpsPartial,true);
});
test('missing end and unknown pulse source are retained, not imported',()=>{
 const r=decodeRecord(wire,claims);assert.throws(()=>canonicalProjection(claims,{...r,endedEpochMs:null}));assert.throws(()=>canonicalProjection(claims,{...r,pulse:{...r.pulse,wearCount:1}}));
});
test('phone mixed source canonical key order',()=>{
 const c=parseGrant(grant({...req,side:'PHONE'}));const r=decodeRecord(wire,c);const p=canonicalProjection(c,{...r,pulse:{...r.pulse,bleCount:1,wearCount:1}});
 assert.deepEqual(Object.keys(p.summary.heartRate.sourceCounts),['ble_direct','wear_os_health_services']);
});
test('closed by default',()=>{assert.throws(()=>createCaptureAuthority());assert.throws(()=>createCaptureAuthority({enabled:true}));});
test('reserve then complete atomic readback; 20 exact concurrent retries',async()=>{
 const f=fixture();const g=await f.api.reserve(reserve(),'verified');assert.equal(g.message,grant());
 const arr=await Promise.all(Array.from({length:20},()=>f.api.complete(payload(),'verified')));
 assert.ok(arr.every(x=>x.message===f.s.closed));assert.equal(f.s.insertions,1);assert.equal(f.s.signs,20);
 assert.ok(f.s.calls.indexOf('COMMIT')<f.s.calls.lastIndexOf('COMMIT'));
});
for(const [label,opts] of Object.entries({revoked:{revoked:true},disabled:{disabled:true},'no consent':{noConsent:true},'wrong account':{authority:{account:req.client}},'wrong session':{authority:{session:req.account}},'wrong key':{authority:{spki:wrong.spki.toString('hex')}},'wrong pin':{authority:{pin:wrong.pin}},'legacy busy':{legacyBusy:true},'commit fails':{failCommit:true},'existing history':{initial:{h:{...row,wire:null}}}})){
 test('reserve denies '+label,async()=>{const f=fixture(opts);await assert.rejects(f.api.reserve(reserve(),'verified'));assert.equal(f.s.grants,0);assert.equal(f.s.r,null)});
}
test('reserve denies unauthenticated and wrong device',async()=>{const f=fixture();await assert.rejects(f.api.reserve(reserve(),'wrong'));await assert.rejects(f.api.reserve(reserve(req,wrong),'verified'));assert.equal(f.s.grants,0)});
for(const [label,opts] of Object.entries({'missing readback':{missingReadback:true},'corrupt readback':{corruptReadback:true},'write fails':{failWrite:true},'close fails':{failClose:true},'commit fails':{failCommit:true},'legacy row not adopted':{initial:{h:{...row,wire:null},r:grant()}},'session mismatch':{authority:{session:req.account}}})){
 test('completion denies '+label,async()=>{const f=fixture({initial:{r:grant()},...opts});await assert.rejects(f.api.complete(payload(),'verified'));assert.equal(f.s.signs,0);assert.equal(f.s.insertions,0);assert.equal(f.s.closed,null)});
}
test('completion denies unknown reservation and wrong signature',async()=>{const f=fixture();await assert.rejects(f.api.complete(payload(),'verified'));await assert.rejects(f.api.complete(payload(req,wire,wrong),'verified'));assert.equal(f.s.signs,0)});
test('lost commit never signs, exact retry signs without duplicate',async()=>{const f=fixture({initial:{r:grant()},loseCommit:true});await assert.rejects(f.api.complete(payload(),'verified'));assert.equal(f.s.signs,0);assert.equal(f.s.insertions,1);await f.api.complete(payload(),'verified');assert.equal(f.s.insertions,1);assert.equal(f.s.signs,1)});
test('cancel unstarted, no history, no late reserve',async()=>{const f=fixture();await f.api.cancelUnstarted({request:req,signed:signed(device,cancelTerminal(req))},'verified');assert.equal(f.s.insertions,0);assert.ok(f.s.cancel);await assert.rejects(f.api.reserve(reserve(),'verified'))});
test('bound recovery no activity counted; evidence read back',async()=>{const f=fixture({initial:{r:grant()}});const g=grant(),journal='SUJBMwAAAAAA',kind='NO_CHECKPOINT';const p={grant:signed(issuer,g),journal,kind,terminal:signed(device,recoveryTerminal(g,journal,kind))};await f.api.recoverBound(p,'verified');assert.equal(f.s.insertions,0);assert.equal(f.s.recovery.kind,kind);assert.equal(f.s.signs,1)});
test('missing recovery readback rolls back and no signature',async()=>{const f=fixture({initial:{r:grant()},missingRecovery:true});const g=grant(),journal='SUJBMwAAAAAA',kind='NO_CHECKPOINT';await assert.rejects(f.api.recoverBound({grant:signed(issuer,g),journal,kind,terminal:signed(device,recoveryTerminal(g,journal,kind))},'verified'));assert.equal(f.s.recovery,null);assert.equal(f.s.signs,0)});
