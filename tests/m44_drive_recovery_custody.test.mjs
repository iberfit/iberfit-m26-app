import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {retentionPlan,reconcileDriveCustody} from '../scripts/ops/m44_drive_recovery_custody.mjs';
const folder='fixture_folder',now=Date.parse('2026-12-01T12:00:00Z');
const file=(id,d,date,extra={})=>({id,name:id+'.zip',mimeType:'application/zip',shared:false,trashed:false,parents:[folder],permissions:[{type:'user',role:'owner',emailAddress:'iberfit.cl@gmail.com'}],size:'100',sha256Checksum:d.repeat(64),appProperties:{policy:'iberfit-m44-custody-v1',verified:'yes',sha256:d.repeat(64),runId:'123',sourceSha:'a'.repeat(40),backupUtc:date},...extra});
const current=file('current','a','2026-12-01T11:50:00Z'),prev=file('prev','b','2026-11-30T10:00:00Z'),monthly=file('monthly','c','2026-11-01T10:00:00Z'),old=file('old','d','2026-10-01T10:00:00Z'),dup=file('duplicate','a','2026-11-30T09:00:00Z');
const opts={folderId:folder,currentId:'current',currentDigest:'a'.repeat(64),nowMs:now};
test('retention keeps two newest distinct and one older monthly, trashes duplicates and old managed generations only',()=>{
 const foreign=file('foreign','e','2026-10-01T10:00:00Z',{appProperties:{}});
 const shared=file('shared','f','2026-11-20T10:00:00Z',{shared:true});
 const p=retentionPlan([old,prev,current,dup,monthly,foreign,shared],opts);
 assert.deepEqual(p.keep.map(x=>x.id),['current','prev','monthly']);
 assert.deepEqual(new Set(p.trash.map(x=>x.id)),new Set(['old','duplicate']));
 assert.deepEqual(p.unmanaged.map(x=>x.id),['foreign','shared']);
});
test('no verified replacement, stale replacement, duplicate id, or newer copy stops rotation',()=>{
 assert.throws(()=>retentionPlan([prev,old],opts),/CURRENT_NOT_VERIFIED/);
 assert.throws(()=>retentionPlan([current,prev],{...opts,nowMs:now+3*3600000}),/CURRENT_NOT_VERIFIED/);
 assert.throws(()=>retentionPlan([current,current],opts),/DUPLICATE_ID/);
 assert.throws(()=>retentionPlan([current,file('newer','b','2026-12-01T11:55:00Z')],opts),/NEWER_BACKUP_PRESENT/);
});
test('one recovery point may retain one copy and trash only identical digest',()=>{
 const p=retentionPlan([current,dup],opts);
 assert.deepEqual(p.keep.map(x=>x.id),['current']);assert.deepEqual(p.trash.map(x=>x.id),['duplicate']);
});
test('invalid source blocks all remote requests',async()=>{
 let calls=0;
 await assert.rejects(reconcileDriveCustody({zip:Buffer.from('synthetic'),expectedHash:'a'.repeat(64),fetchImpl:async()=>{calls++;throw Error('unexpected');}}),/SOURCE_INVALID/);
 assert.equal(calls,0);
});

test('custody uses fixed system binaries and isolated Python, with no PATH fallback',()=>{
 const source=readFileSync(new URL('../scripts/ops/m44_drive_recovery_custody.mjs',import.meta.url),'utf8');
 assert.match(source,/execFileSync\('\/usr\/bin\/gh',\['api'/);
 assert.match(source,/execFileSync\('\/usr\/bin\/python3',\['-I','scripts\/ops\/m44_offsite_archive_guard\.py'/);
 assert.doesNotMatch(source,/execFileSync\('(gh|python3)'/);
});
