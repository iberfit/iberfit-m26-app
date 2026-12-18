import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {completionImporter,parseGrant,decodeRecord,digest} from '../server/bilateral.mjs';
const key=()=>{const k=generateKeyPairSync('ec',{namedCurve:'prime256v1'});const spki=k.publicKey.export({format:'der',type:'spki'});return {...k,spki,pin:createHash('sha256').update(spki).digest('hex')}};
const issuer=key(),device=key(),receipt=key(),other=key();
const signed=(k,message)=>({message,signature:sign('sha256',Buffer.from(message,'ascii'),k.privateKey).toString('base64url')});
const ids={project:'gjztkdwfmunnzhtvxrsu',account:'11111111-1111-4111-8111-111111111111',client:'22222222-2222-4222-8222-222222222222',session:'33333333-3333-4333-8333-333333333333',activity:'44444444-4444-4444-8444-444444444444',device:'a'.repeat(64),nonce:'b'.repeat(64),sport:'RUNNING',fence:'9223372036854775807'};
const start=1800000000000;
const message=(changes={})=>{const v={...ids,...changes};return ['IBERFIT_EXCLUSIVE_CAPTURE_V1',v.project,v.account,v.client,v.session,v.device,v.side??'WATCH',v.activity,v.sport,v.nonce,v.fence,v.issued??start,v.expires??start+60000].join('|')};
function wire(changes={}){
 const r={id:ids.activity,sport:ids.sport,state:'FINISHED',start,active:1000,m:2,fixes:2,off:0,partial:0,count:2,sum:180,min:80,max:100,ble:0,wear:2,end:start+1000,...changes};
 const parts=[];const put=(n,write,value)=>{const b=Buffer.alloc(n);b[write](value);parts.push(b)};
 const i=n=>put(4,'writeInt32BE',n),l=n=>put(8,'writeBigInt64BE',BigInt(n)),d=n=>put(8,'writeDoubleBE',n),z=n=>put(1,'writeUInt8',n),s=v=>{const b=Buffer.from(v,'ascii');put(2,'writeUInt16BE',b.length);parts.push(b)};
 i(0x49424133);z(0);i(1);s(r.id);s(r.sport);s(r.state);l(r.start);l(r.active);d(r.m);i(r.fixes);i(r.off);z(r.partial);i(r.count);l(r.sum);i(r.min);i(r.max);i(r.ble);i(r.wear);l(r.end);
 return Buffer.concat(parts).toString('base64url');
}
const payload=(record=wire(),grantMessage=message(),k=device)=>({grant:signed(issuer,grantMessage),record,terminal:signed(k,'IBERFIT_WATCH_TERMINAL_V1|'+digest(grantMessage)+'|'+digest(record)+'|STOPPED_RETIRED_FINISHED')});
const p=payload(),c=parseGrant(p.grant.message);
const exactReceipt='IBERFIT_CANONICAL_IMPORT_V1|'+[digest(p.grant.message),digest(p.record),digest(p.terminal.message),'COMMITTED_CLOSED'].join('|');
// Deliberately simulated transactional adapter: production SQL is not executed.
function fixture(options={}){
 const store={row:null,closed:null,insertions:0,signs:0,calls:[],releases:[],...options.initial};
 let tail=Promise.resolve();
 const flags={...options};
 const pool={async connect(){
   let unlock;const prev=tail;tail=new Promise(r=>{unlock=r});await prev;
   let staged,active=false;
   return {async query(sql,args){
     store.calls.push(sql);
     if(sql==='BEGIN'){active=true;staged={row:structuredClone(store.row),closed:store.closed,insertions:store.insertions};return {}}
     assert.ok(active);
     if(sql.includes('lock_finished')){
       if(flags.reservationConflict)throw Error('reservation conflict');
       const expected='IBERFIT_CANONICAL_IMPORT_V1|'+[digest(args[4]),args[5],digest(args[6]),'COMMITTED_CLOSED'].join('|');
       if(staged.closed&&staged.closed!==expected)throw Error('closed conflict');
       return {rows:[{receipt:staged.closed}]};
     }
     if(sql.includes('close_finished')){
       if(flags.closeFails)throw Error('close failed');
       staged.closed='IBERFIT_CANONICAL_IMPORT_V1|'+[digest(args[4]),args[5],digest(args[6]),'COMMITTED_CLOSED'].join('|');
       return {rows:[{receipt:staged.closed}]};
     }
     if(sql==='ROLLBACK'){active=false;return {}}
     if(sql==='COMMIT'){
       if(flags.commitFails)throw Error('rollback');
       Object.assign(store,staged);if(flags.lostCommit){flags.lostCommit=false;throw Error('ambiguous commit')};active=false;return {};
     }
     assert.fail(sql);
   },get staged(){assert.ok(active);return staged},release(discard){store.releases.push(discard);unlock()}};
 }};
 const authorize=async(db,auth,claims)=>{assert.ok(db.staged);if(flags.revoked||auth!=='valid')return null;return {...claims,spki:device.spki,pin:device.pin,now:start+100000,...flags.identity}};
 const canonical={
  async readLocked(db){return flags.noReadback?null:db.staged.row},
  async insertOriginal(db,claims,record,wire,proof){
   assert.equal(db.staged.row,null);if(flags.insertFails)throw Error('insert failed');
   assert.equal(record.id,claims.activity);
   db.staged.row={...claims,wire:flags.corruptWrite?'corrupt':wire,proof};db.staged.insertions++;
  }
 };
 const complete=completionImporter({pool,issuerSpki:issuer.spki,issuerPin:issuer.pin,receiptSpki:receipt.spki,receiptPin:receipt.pin,authorize,canonical,
  signReceipt:async m=>{assert.equal(store.closed,m);assert.ok(store.row);store.signs++;if(flags.signFails){flags.signFails=false;throw Error('sign failed')};return signed(flags.badSigner?other:receipt,m)}});
 return {complete,store,flags};
}
async function rejected(f,req=p,auth='valid'){await assert.rejects(f.complete(req,auth));assert.equal(f.store.signs,0);assert.equal(f.store.insertions,0);assert.equal(f.store.closed,null)}
test('valid canonical wire exact metrics and 64-bit fence',()=>{const r=decodeRecord(p.record,c);assert.equal(r.meters,2);assert.equal(r.pulse.sum,180);assert.equal(r.endedEpochMs,start+1000);assert.equal(c.fence,'9223372036854775807');assert.ok(Object.isFrozen(r.pulse))});
test('commit then exact independent receipt, no second insert',async()=>{const f=fixture();const a=await f.complete(p,'valid');const b=await f.complete(p,'valid');assert.equal(a.message,exactReceipt);assert.equal(b.message,a.message);assert.equal(f.store.insertions,1);assert.equal(f.store.signs,2);assert.deepEqual(f.store.releases,[false,false]);assert.equal(f.store.calls.filter(s=>s.includes('close_finished')).length,1)});
test('100 concurrent exact retries',async()=>{const f=fixture();const values=await Promise.all(Array.from({length:100},()=>f.complete(p,'valid')));assert.ok(values.every(x=>x.message===exactReceipt));assert.equal(f.store.insertions,1);assert.equal(f.store.signs,100)});
for(const [name,opts] of Object.entries({revoked:{revoked:true},'wrong account':{identity:{account:ids.client}},'wrong client':{identity:{client:ids.account}},'wrong device':{identity:{device:'z'}},'wrong project':{identity:{project:'z'}},'wrong key':{identity:{spki:other.spki,pin:other.pin}},'issuer key as device':{identity:{spki:issuer.spki,pin:issuer.pin}},'future end':{identity:{now:start-400000}},'reservation conflict':{reservationConflict:true},'insert failure':{insertFails:true},'missing persisted readback':{noReadback:true},'changed persisted readback':{corruptWrite:true},'closure failure':{closeFails:true},'commit failure':{commitFails:true}})){
 test(name,async()=>{await rejected(fixture(opts))});
}
test('missing authentication',async()=>rejected(fixture(),p,'invalid'));
for(const [name,record] of Object.entries({'wrong id':wire({id:ids.client}),'wrong sport':wire({sport:'WALKING'}),'not finished':wire({state:'PAUSED'}),'negative time':wire({active:-1}),'missing end':wire({end:-1}),'end before start':wire({end:start-1}),'elapsed > wall':wire({active:5000}),'distance nan':wire({m:NaN}),'distance overflow':wire({m:99999}),'GPS absent':wire({fixes:1}),'screen-off > fixes':wire({off:3}),'noncanonical bool':wire({partial:2}),'unknown pulse':wire({wear:1}),'BLE pulse':wire({ble:1}),'pulse count':wire({count:21602}),'pulse invalid min':wire({min:24}),'pulse sum':wire({sum:179}),'empty pulse with residual sum':wire({count:0,wear:0}),'trailing bytes':Buffer.concat([Buffer.from(wire(),'base64url'),Buffer.from([0])]).toString('base64url'),'padded base64':wire()+'=','truncated wire':wire().slice(0,-5)})){
 test(name,async()=>rejected(fixture(),payload(record)));
}
for(const [name,g] of Object.entries({'phone grant':message({side:'PHONE'}),'zero fence':message({fence:'0'}),'overflow fence':message({fence:'9223372036854775808'}),'noncanonical fence':message({fence:'01'}),'invalid duration':message({expires:start+21600001}),'invalid project':message({project:'bad'}),'invalid sport':message({sport:'constructor'})})){
 test(name,async()=>rejected(fixture(),payload(wire(),g)));
}
test('tampered issuer signature',async()=>rejected(fixture(),{...p,grant:signed(other,p.grant.message)}));
test('tampered terminal signature',async()=>rejected(fixture(),payload(wire(),message(),other)));
test('changed wire with old terminal',async()=>rejected(fixture(),{...p,record:wire({m:3})}));
test('lost commit response: retry uses original durable row',async()=>{const f=fixture({lostCommit:true});await assert.rejects(f.complete(p,'valid'));assert.equal(f.store.signs,0);assert.equal(f.store.insertions,1);assert.equal((await f.complete(p,'valid')).message,exactReceipt);assert.equal(f.store.insertions,1)});
test('signer fails after commit: retry no new row',async()=>{const f=fixture({signFails:true});await assert.rejects(f.complete(p,'valid'));assert.equal(f.store.insertions,1);assert.equal((await f.complete(p,'valid')).message,exactReceipt);assert.equal(f.store.insertions,1)});
test('wrong receipt signer cannot acknowledge',async()=>{const f=fixture({badSigner:true});await assert.rejects(f.complete(p,'valid'));assert.equal(f.store.insertions,1)});
test('closed reservation without canonical row must never be reconstructed silently',async()=>{const f=fixture({initial:{closed:exactReceipt}});await assert.rejects(f.complete(p,'valid'));assert.equal(f.store.insertions,0);assert.equal(f.store.signs,0)});
test('preexisting canonical row without exact provenance rejected',async()=>{const f=fixture({initial:{row:{...c,wire:p.record}}});await assert.rejects(f.complete(p,'valid'));assert.equal(f.store.insertions,0);assert.equal(f.store.signs,0)});
test('different terminal record on closed id rejected',async()=>{const f=fixture();await f.complete(p,'valid');await assert.rejects(f.complete(payload(wire({m:3})),'valid'));assert.equal(f.store.insertions,1);assert.equal(f.store.signs,1)});
test('revoked identity blocks exact retry too',async()=>{const f=fixture();await f.complete(p,'valid');f.flags.revoked=true;await assert.rejects(f.complete(p,'valid'));assert.equal(f.store.signs,1)});
test('key separation required',()=>assert.throws(()=>completionImporter({issuerSpki:issuer.spki,issuerPin:issuer.pin,receiptSpki:issuer.spki,receiptPin:issuer.pin})));
test('zero pulse and distance valid, no fabricated samples',()=>{const r=decodeRecord(wire({count:0,wear:0,sum:0,min:0,max:0,m:0,fixes:0,partial:1}),c);assert.equal(r.pulse.count,0);assert.equal(r.meters,0);assert.equal(r.partial,true)});
test('Java DataOutputStream IBA3 independent cross-language vector',async()=>{
 const {readFile}=await import('node:fs/promises');
 const v=(await readFile(new URL('../../ultimate-completion/tests/wire-vector.txt',import.meta.url),'utf8')).trim();
 assert.equal(v,wire());assert.equal(decodeRecord(v,c).pulse.wearCount,2);
});

test('concurrent competing records: exactly one canonical winner',async()=>{const f=fixture();const q=payload(wire({m:3}));const results=await Promise.allSettled([f.complete(p,'valid'),f.complete(q,'valid')]);assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.filter(x=>x.status==='rejected').length,1);assert.equal(f.store.insertions,1);assert.equal(f.store.signs,1)});
const phoneMessage=message({side:'PHONE'}),phoneWire=wire({ble:1,wear:1});
function phonePayload(record=phoneWire,g=phoneMessage,k=device){
 return {grant:signed(issuer,g),record,terminal:signed(k,'IBERFIT_PHONE_TERMINAL_V1|'+digest(g)+'|'+digest(record)+'|STOPPED_RETIRED_FINISHED')};
}
test('phone completion commits exact original mixed pulse provenance',async()=>{
 const f=fixture();const a=await f.complete(phonePayload(),'valid');const b=await f.complete(phonePayload(),'valid');
 assert.equal(a.message,b.message);assert.equal(f.store.insertions,1);assert.equal(f.store.row.side,'PHONE');
 const r=decodeRecord(phoneWire,parseGrant(phoneMessage));assert.equal(r.pulse.bleCount,1);assert.equal(r.pulse.wearCount,1);
});
test('phone unknown pulse source is retained rather than reclassified',async()=>{const f=fixture();const r=wire({ble:0,wear:0});await f.complete(phonePayload(r),'valid');assert.equal(decodeRecord(r,parseGrant(phoneMessage)).pulse.count,2)});
test('phone invalid pulse counts',async()=>rejected(fixture(),phonePayload(wire({ble:2,wear:1}))));
test('watch cannot use phone terminal domain',async()=>rejected(fixture(),phonePayload(wire(),message())));
test('wrong registered device side',async()=>rejected(fixture({identity:{side:'WATCH'}}),phonePayload()));
test('phone and watch cannot finish same canonical identity',async()=>{const f=fixture();await f.complete(phonePayload(),'valid');await assert.rejects(f.complete(p,'valid'));assert.equal(f.store.insertions,1)});
test('phone lost commit is exact retry',async()=>{const f=fixture({lostCommit:true});await assert.rejects(f.complete(phonePayload(),'valid'));assert.equal(f.store.signs,0);await f.complete(phonePayload(),'valid');assert.equal(f.store.insertions,1)});
test('phone closure still fails on canonical readback',async()=>rejected(fixture({corruptWrite:true}),phonePayload()));

import {reserveMessage,reservationIssuer} from '../server/bilateral.mjs';
const request=(changes={})=>Object.freeze({...ids,side:'PHONE',...changes});
const reserveInput=(r=request(),duration=60000,k=device)=>({request:r,duration,proof:signed(k,reserveMessage(r,duration))});
function reserveFixture(options={}){
 const store={row:null,signs:0,commits:0,releases:[]};let tail=Promise.resolve();
 const flags={...options};
 const pool={async connect(){let unlock;const prev=tail;tail=new Promise(r=>unlock=r);await prev;let stage,active=false;
  return {async query(sql,args){
    if(sql==='BEGIN'){active=true;stage=store.row?structuredClone(store.row):null;return {}}
    assert.ok(active);
    if(sql.includes('reserve(')){
      if(flags.busy)throw Error('busy');
      const [project,account,client,session,device,side,activity,sport,nonce,duration]=args;
      const r={project,account,client,session,device,side,activity,sport,nonce,duration};
      if(stage&&JSON.stringify(stage)!==JSON.stringify(r))throw Error('busy or conflict');
      stage=r;
      return {rows:[{grant:message({...r,fence:'1',expires:start+duration,...flags.badGrant})}]};
    }
    if(sql==='ROLLBACK'){active=false;return {}}
    if(sql==='COMMIT'){if(flags.commitFails)throw Error('commit failed');store.row=stage;store.commits++;
      if(flags.ambiguous){flags.ambiguous=false;throw Error('lost commit')};active=false;return {}}
    assert.fail(sql);
  },isActive(){return active},release(discard){store.releases.push(discard);unlock()}};
 }};
 const reserve=reservationIssuer({pool,issuerSpki:issuer.spki,issuerPin:issuer.pin,
   authorizeReserve:async(db,auth,r)=>{assert.ok(db.isActive());return auth==='valid'&&!flags.revoked?{...r,now:start,spki:device.spki,pin:device.pin,...flags.identity}:null},
   canonical:{readLocked:async(db)=>{assert.ok(db.isActive());return flags.legacyRow?{id:ids.activity}:null},noUnresolvedLegacyCapture:async(db)=>{assert.ok(db.isActive());return !flags.legacyBusy}},
   signGrant:async m=>{assert.ok(store.row);store.signs++;if(flags.signFails){flags.signFails=false;throw Error('sign failed')};return signed(flags.badSigner?other:issuer,m)}});
 return {reserve,store,flags};
}
test('reserve signed only after commit with exact original nonce',async()=>{const f=reserveFixture();const e=await f.reserve(reserveInput(),'valid');assert.equal(parseGrant(e.message).side,'PHONE');assert.equal(parseGrant(e.message).nonce,ids.nonce);assert.equal(f.store.commits,1);assert.equal(f.store.signs,1)});
test('exact reserve replay returns same claims',async()=>{const f=reserveFixture();const [a,b]=await Promise.all([f.reserve(reserveInput(),'valid'),f.reserve(reserveInput(),'valid')]);assert.equal(a.message,b.message);assert.equal(f.store.signs,2)});
test('100 concurrent conflicting phone/watch reserves single winner in simulated pool',async()=>{
 const f=reserveFixture();const jobs=Array.from({length:100},(_,i)=>f.reserve(reserveInput(request({side:i%2?'WATCH':'PHONE',nonce:i.toString(16).padStart(64,'0')})),'valid'));
 const r=await Promise.allSettled(jobs);assert.equal(r.filter(x=>x.status==='fulfilled').length,1);assert.equal(f.store.signs,1);assert.equal(f.store.commits,1)
});
for(const [name,opts] of Object.entries({revoked:{revoked:true},busy:{busy:true},'old canonical row':{legacyRow:true},'unresolved legacy capture':{legacyBusy:true},'wrong session':{identity:{session:ids.account}},'wrong project':{identity:{project:'invalid'}},'wrong client':{identity:{client:ids.account}},'wrong device':{identity:{device:'bad'}},'wrong side':{identity:{side:'WATCH'}},'wrong proof key':{identity:{spki:other.spki,pin:other.pin}},'issuer key as device':{identity:{spki:issuer.spki,pin:issuer.pin}},'wrong grant echo':{badGrant:{sport:'CYCLING'}},'wrong grant duration':{badGrant:{expires:start+30000}},'commit failure':{commitFails:true}})){
 test('reserve '+name,async()=>{const f=reserveFixture(opts);await assert.rejects(f.reserve(reserveInput(),'valid'));assert.equal(f.store.row,null);assert.equal(f.store.signs,0)});
}
test('reserve wrong proof signature',async()=>{const f=reserveFixture();await assert.rejects(f.reserve(reserveInput(request(),60000,other),'valid'));assert.equal(f.store.commits,0)});
test('reserve stale proof cannot change sport',async()=>{const f=reserveFixture();const input=reserveInput();await assert.rejects(f.reserve({...input,request:request({sport:'CYCLING'})},'valid'));assert.equal(f.store.commits,0)});
test('reserve wrong duration cannot change proof',async()=>{const f=reserveFixture();await assert.rejects(f.reserve({...reserveInput(),duration:50000},'valid'));assert.equal(f.store.commits,0)});
test('invalid duration bounds',()=>{assert.throws(()=>reserveMessage(request(),0));assert.throws(()=>reserveMessage(request(),21600001));assert.throws(()=>reserveMessage(request(),1.5))});
test('reserve lost commit returns no grant, exact retry',async()=>{const f=reserveFixture({ambiguous:true});await assert.rejects(f.reserve(reserveInput(),'valid'));assert.equal(f.store.signs,0);await f.reserve(reserveInput(),'valid');assert.equal(f.store.signs,1)});
test('reserve signing failure after commit retries exact reservation',async()=>{const f=reserveFixture({signFails:true});await assert.rejects(f.reserve(reserveInput(),'valid'));assert.ok(f.store.row);await f.reserve(reserveInput(),'valid');assert.equal(f.store.signs,2)});
test('reserve incorrect signer rejected',async()=>{const f=reserveFixture({badSigner:true});await assert.rejects(f.reserve(reserveInput(),'valid'));assert.ok(f.store.row)});
test('reserve no authentication',async()=>{const f=reserveFixture();await assert.rejects(f.reserve(reserveInput(),'invalid'));assert.equal(f.store.signs,0)});
import {requestMessage,cancelTerminal,recoveryTerminal,recoveryImporter,decodeJournal} from '../server/bilateral.mjs';
const empty=Buffer.from([0x49,0x42,0x41,0x33,0,0,0,0,0]).toString('base64url');
function checkpoint(changes={}){
 const finished=Buffer.from(wire({state:'RUNNING',end:-1,...changes}),'base64url');
 return Buffer.concat([finished.subarray(0,4),Buffer.from([1]),finished.subarray(9),Buffer.alloc(4)]).toString('base64url');
}
const unverified=wire({end:-1});
const cancelPayload=(r=request(),k=device)=>({request:r,signed:signed(k,cancelTerminal(r))});
const recoveryPayload=(journal=checkpoint({ble:1,wear:1}),kind='INTERRUPTED_CHECKPOINT',g=phoneMessage,k=device)=>{
 return {grant:signed(issuer,g),journal,kind,terminal:signed(k,recoveryTerminal(g,journal,kind))};
};
function recoveryFixture(options={}){
 const store={reservation:options.noReservation?null:{...parseGrant(phoneMessage),closed:null},tombstone:null,archive:null,signs:0,archives:0,calls:[],...options.initial};
 const flags={...options};let tail=Promise.resolve();
 const pool={async connect(){let unlock;const prev=tail;tail=new Promise(r=>unlock=r);await prev;let stage,active=false;
  return {async query(sql,args){
    store.calls.push(sql);
    if(sql==='BEGIN'){active=true;stage={reservation:structuredClone(store.reservation),tombstone:structuredClone(store.tombstone),archive:structuredClone(store.archive),archives:store.archives};return {}}
    assert.ok(active);
    if(sql.includes('cancel_unstarted_bilateral')){
      const [project,account,client,session,device,side,activity,sport,nonce,rd]=args;
      const r={project,account,client,session,device,side,activity,sport,nonce};
      const expected='IBERFIT_CAPTURE_CANCEL_V1|'+rd+'|TOMBSTONE_COMMITTED';
      if(stage.tombstone){
        if(stage.tombstone.receipt!==expected||Object.keys(r).some(k=>r[k]!==stage.tombstone[k]))throw Error('tombstone conflict');
      }else{
        if(stage.reservation){
          if(stage.reservation.closed||Object.keys(r).some(k=>r[k]!==stage.reservation[k]))throw Error('reservation conflict');
          stage.reservation.closed='cancel';
        }
        stage.tombstone={...r,receipt:expected};
      }
      return {rows:[{receipt:flags.badReceipt?'wrong':expected}]};
    }
    if(sql.includes('close_bound_recovery')){
      const [project,activity,device,nonce,g,gs,j,kind,t,ts]=args;
      const c=parseGrant(g),r=stage.reservation;
      if(!r||r.project!==project||r.activity!==activity||r.device!==device||r.nonce!==nonce||Object.keys(c).some(k=>r[k]!==c[k])||stage.tombstone)throw Error('reservation conflict');
      const expected=['IBERFIT_CAPTURE_RECOVERY_V1',digest(g),digest(j),digest(t),kind,'ARCHIVED_CLOSED'].join('|');
      if(r.closed&&(r.closed!==expected||r.gs!==gs||r.ts!==ts))throw Error('closed conflict');
      r.closed=expected;r.gs=gs;r.ts=ts;
      return {rows:[{receipt:flags.badReceipt?'wrong':expected}]};
    }
    if(sql==='ROLLBACK'){active=false;return {}}
    if(sql==='COMMIT'){if(flags.commitFails)throw Error('commit failed');Object.assign(store,stage);if(flags.ambiguous){flags.ambiguous=false;throw Error('lost commit')};active=false;return {}}
    assert.fail(sql);
  },get stage(){assert.ok(active);return stage},release(){unlock()}};
 }};
 const canonical={
  readLocked:async(db)=>{assert.ok(db.stage);return flags.canonicalRow?{id:ids.activity}:null},
  noUnresolvedLegacyCapture:async(db)=>{assert.ok(db.stage);return !flags.legacyBusy},
  readRecoveryLocked:async(db)=>flags.noReadback?null:db.stage.archive,
  archiveRecovery:async(db,c,record,evidence)=>{assert.ok(db.stage);if(flags.archiveFails)throw Error('archive failed');
    assert.ok(record===null||record.endedEpochMs===null);db.stage.archive={...evidence,...(flags.corruptReadback?{kind:'wrong'}:{})};db.stage.archives++}
 };
 const importer=recoveryImporter({pool,issuerSpki:issuer.spki,issuerPin:issuer.pin,receiptSpki:receipt.spki,receiptPin:receipt.pin,
  authorizeRecovery:async(db,auth,c)=>{assert.ok(db.stage);return auth==='valid'&&!flags.revoked?{...c,now:start+100000,spki:device.spki,pin:device.pin,...flags.identity}:null},
  canonical,signReceipt:async m=>{assert.ok(store.tombstone||store.reservation?.closed);store.signs++;if(flags.signFails){flags.signFails=false;throw Error('sign failed')};return signed(flags.badSigner?other:receipt,m)}});
 return {importer,store,flags};
}
test('phone cancel before server reservation creates durable tombstone',async()=>{const f=recoveryFixture({noReservation:true});const p=cancelPayload();const a=await f.importer.cancelUnstarted(p,'valid');assert.equal(a.message,'IBERFIT_CAPTURE_CANCEL_V1|'+digest(requestMessage(p.request))+'|TOMBSTONE_COMMITTED');assert.equal(f.store.tombstone.side,'PHONE');assert.equal(f.store.archives,0)});
test('phone cancel existing unresolved reservation and exact replay',async()=>{const f=recoveryFixture();const p=cancelPayload();const a=await f.importer.cancelUnstarted(p,'valid'),b=await f.importer.cancelUnstarted(p,'valid');assert.equal(a.message,b.message);assert.equal(f.store.reservation.closed,'cancel');assert.equal(f.store.signs,2)});
test('watch cancel domain retained',async()=>{const r=request({side:'WATCH'});const f=recoveryFixture({initial:{reservation:{...parseGrant(message()),closed:null}}});await f.importer.cancelUnstarted(cancelPayload(r),'valid');assert.equal(f.store.tombstone.side,'WATCH')});
test('cancel mismatched side rejected',async()=>{const f=recoveryFixture();await assert.rejects(f.importer.cancelUnstarted(cancelPayload(request({side:'WATCH'})),'valid'));assert.equal(f.store.signs,0)});
test('cancel stale nonce rejected',async()=>{const f=recoveryFixture();await assert.rejects(f.importer.cancelUnstarted(cancelPayload(request({nonce:'c'.repeat(64)})),'valid'));assert.equal(f.store.signs,0)});
test('cancel wrong terminal signature',async()=>{const f=recoveryFixture();await assert.rejects(f.importer.cancelUnstarted(cancelPayload(request(),other),'valid'));assert.equal(f.store.signs,0)});
test('cancel wrong domain rejected',async()=>{const f=recoveryFixture();const p=cancelPayload();p.signed=signed(device,cancelTerminal(request({side:'WATCH'})));await assert.rejects(f.importer.cancelUnstarted(p,'valid'));assert.equal(f.store.signs,0)});
for(const [name,opts] of Object.entries({revoked:{revoked:true},'wrong side':{identity:{side:'WATCH'}},'wrong account':{identity:{account:ids.client}},'old canonical':{canonicalRow:true},'legacy busy':{legacyBusy:true},'bad receipt':{badReceipt:true},'commit fails':{commitFails:true}})){
 test('cancel '+name,async()=>{const f=recoveryFixture(opts);await assert.rejects(f.importer.cancelUnstarted(cancelPayload(),'valid'));assert.equal(f.store.tombstone,null);assert.equal(f.store.reservation.closed,null);assert.equal(f.store.signs,0)});
}
test('cancel lost commit reply replay retained tombstone',async()=>{const f=recoveryFixture({ambiguous:true});const p=cancelPayload();await assert.rejects(f.importer.cancelUnstarted(p,'valid'));assert.ok(f.store.tombstone);assert.equal(f.store.signs,0);await f.importer.cancelUnstarted(p,'valid');assert.equal(f.store.signs,1)});
test('100 cancel retries one immutable tombstone',async()=>{const f=recoveryFixture();const p=cancelPayload();const result=await Promise.all(Array.from({length:100},()=>f.importer.cancelUnstarted(p,'valid')));assert.ok(result.every(x=>x.message===result[0].message));assert.equal(f.store.signs,100);assert.equal(f.store.reservation.closed,'cancel')});
for(const [name,journal,kind] of [['no checkpoint',empty,'NO_CHECKPOINT'],['running',checkpoint(),'INTERRUPTED_CHECKPOINT'],['paused',checkpoint({state:'PAUSED'}),'INTERRUPTED_CHECKPOINT'],['interrupted',checkpoint({state:'INTERRUPTED',partial:1}),'INTERRUPTED_CHECKPOINT'],['unverified end',unverified,'UNVERIFIED_END']]){
 test('phone recovery '+name,async()=>{const f=recoveryFixture();const p=recoveryPayload(journal,kind);const a=await f.importer.recoverBound(p,'valid'),b=await f.importer.recoverBound(p,'valid');assert.equal(a.message,b.message);assert.equal(f.store.archive.kind,kind);assert.equal(f.store.archive.journal,journal);assert.equal(f.store.archives,1);assert.equal(f.store.signs,2)});
}
test('watch recovery exact unchanged proof domain',async()=>{const g=message();const f=recoveryFixture({initial:{reservation:{...parseGrant(g),closed:null}}});const p=recoveryPayload(checkpoint(), 'INTERRUPTED_CHECKPOINT',g);await f.importer.recoverBound(p,'valid');assert.equal(f.store.archive.side,'WATCH')});
for(const [name,journal,kind] of [['completed rejected',wire(),'UNVERIFIED_END'],['active as complete',checkpoint(),'UNVERIFIED_END'],['empty mistaken kind',empty,'INTERRUPTED_CHECKPOINT'],['missing end active wrong',checkpoint({end:start+50}),'INTERRUPTED_CHECKPOINT'],['interrupted not partial',checkpoint({state:'INTERRUPTED'}),'INTERRUPTED_CHECKPOINT'],['negative active',checkpoint({active:-1}),'INTERRUPTED_CHECKPOINT'],['trailing byte',Buffer.concat([Buffer.from(empty,'base64url'),Buffer.from([1])]).toString('base64url'),'NO_CHECKPOINT'],['invalid pulse count',checkpoint({ble:2,wear:1}),'INTERRUPTED_CHECKPOINT']]){
 test('recovery invalid '+name,async()=>{const f=recoveryFixture();await assert.rejects(f.importer.recoverBound(recoveryPayload(journal,kind),'valid'));assert.equal(f.store.archives,0);assert.equal(f.store.signs,0)});
}
for(const [name,opts] of Object.entries({revoked:{revoked:true},'wrong registered side':{identity:{side:'WATCH'}},'existing canonical':{canonicalRow:true},'archive fails':{archiveFails:true},'readback absent':{noReadback:true},'changed readback':{corruptReadback:true},'bad receipt':{badReceipt:true},'commit fails':{commitFails:true},'future start':{identity:{now:start-400000}}})){
 test('bound '+name,async()=>{const f=recoveryFixture(opts);await assert.rejects(f.importer.recoverBound(recoveryPayload(),'valid'));assert.equal(f.store.reservation.closed,null);assert.equal(f.store.archives,0);assert.equal(f.store.signs,0)});
}
test('bound device signature rejected',async()=>{const f=recoveryFixture();await assert.rejects(f.importer.recoverBound(recoveryPayload(checkpoint(),'INTERRUPTED_CHECKPOINT',phoneMessage,other),'valid'));assert.equal(f.store.signs,0)});
test('bound wrong grant signature rejected',async()=>{const f=recoveryFixture();const p=recoveryPayload();p.grant=signed(other,p.grant.message);await assert.rejects(f.importer.recoverBound(p,'valid'));assert.equal(f.store.signs,0)});
test('bound lost commit retry exact original signatures',async()=>{const f=recoveryFixture({ambiguous:true});const p=recoveryPayload();await assert.rejects(f.importer.recoverBound(p,'valid'));assert.equal(f.store.archives,1);assert.equal(f.store.signs,0);await f.importer.recoverBound(p,'valid');assert.equal(f.store.archives,1);assert.equal(f.store.signs,1)});
test('bound signer fails after commit retry exact retained proof',async()=>{const f=recoveryFixture({signFails:true});const p=recoveryPayload();await assert.rejects(f.importer.recoverBound(p,'valid'));await f.importer.recoverBound(p,'valid');assert.equal(f.store.archives,1)});
test('bound conflicting terminal exact canonical evidence',async()=>{const f=recoveryFixture();await f.importer.recoverBound(recoveryPayload(),'valid');await assert.rejects(f.importer.recoverBound(recoveryPayload(checkpoint({m:3})),'valid'));assert.equal(f.store.archives,1)});
test('bound cannot cross existing cancellation',async()=>{const f=recoveryFixture();await f.importer.cancelUnstarted(cancelPayload(),'valid');await assert.rejects(f.importer.recoverBound(recoveryPayload(),'valid'));assert.equal(f.store.archives,0)});
test('cancel cannot cross existing bound recovery',async()=>{const f=recoveryFixture();await f.importer.recoverBound(recoveryPayload(),'valid');await assert.rejects(f.importer.cancelUnstarted(cancelPayload(),'valid'));assert.equal(f.store.tombstone,null)});
test('100 bound exact replays single recovery archive, no completed activity',async()=>{const f=recoveryFixture();const p=recoveryPayload();const result=await Promise.all(Array.from({length:100},()=>f.importer.recoverBound(p,'valid')));assert.ok(result.every(x=>x.message===result[0].message));assert.equal(f.store.archives,1);assert.equal(f.store.signs,100)});
test('concurrent cancel versus bound only one terminal result',async()=>{const f=recoveryFixture();const r=await Promise.allSettled([f.importer.cancelUnstarted(cancelPayload(),'valid'),f.importer.recoverBound(recoveryPayload(),'valid')]);assert.equal(r.filter(x=>x.status==='fulfilled').length,1);assert.equal(f.store.signs,1)});
test('incomplete original record decoded without invented end',()=>{const r=decodeJournal(checkpoint(),parseGrant(phoneMessage),'INTERRUPTED_CHECKPOINT');assert.equal(r.endedEpochMs,null);assert.equal(r.activeMs,1000)});
test('CP22 exact historical WATCH recovery vector unchanged',async()=>{
 const {readFile}=await import('node:fs/promises');
 const [g,j,t,r]=(await readFile(new URL('../../ultimate-bound-recovery/tests/wire-vector.txt',import.meta.url),'utf8')).trim().split('\n');
 assert.equal(recoveryTerminal(g,j,'NO_CHECKPOINT'),t);
 assert.equal(['IBERFIT_CAPTURE_RECOVERY_V1',digest(g),digest(j),digest(t),'NO_CHECKPOINT','ARCHIVED_CLOSED'].join('|'),r);
 assert.equal(decodeJournal(j,parseGrant(g),'NO_CHECKPOINT'),null);
});
