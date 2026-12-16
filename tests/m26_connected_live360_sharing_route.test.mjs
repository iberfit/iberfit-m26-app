import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {freeActivityCoachRecordedRate} from '../src/m26/activities/free-activity-coach-panel.js';
import {createFreeActivitySharingRoute} from '../src/m26/activities/free-activity-sharing-route.js';
import {createFreeActivitySupabase} from '../src/m26/activities/free-activity-supabase.js';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const runtime={enabled:true,host:'m26-canary.iberfit.cl',qaOnly:true,canary:true,projectRef:'gjztkdwfmunnzhtvxrsu',url:'https://gjztkdwfmunnzhtvxrsu.supabase.co',publishableKey:'synthetic-public-key'};
const recipient={assignmentId:id(4),coachId:id(3),displayName:'Coach sintético'};
const owner={role:'client',actorId:id(1),clientId:id(2),lease:{}};
const coach={...owner,role:'coach',actorId:id(3)};
const tick=()=>new Promise(r=>setImmediate(r));
const res=x=>new Response(JSON.stringify(x),{status:200});
const grant=(allowed=false,revision=1)=>({purpose:'coaching-free-activity-summary-v1',clientId:owner.clientId,coachId:recipient.coachId,assignmentId:recipient.assignmentId,assignmentRevision:7,allowed,revision});
class Element extends EventTarget{
 constructor(tag,doc){super();this.tag=tag;this.ownerDocument=doc;this.children=[];this.parent=null;this.disabled=false;this.attributes={};this.text='';}
 get isConnected(){return this.tag==='root'||Boolean(this.parent?.isConnected);}
 set textContent(v){this.replaceChildren();this.text=String(v);}
 get textContent(){return this.text+this.children.map(x=>typeof x==='string'?x:x.textContent).join('');}
 append(...xs){for(const x of xs){if(typeof x!=='string')x.parent=this;this.children.push(x);}}
 replaceChildren(...xs){for(const x of this.children)if(typeof x!=='string')x.parent=null;this.children=[];this.text='';this.append(...xs);}
 remove(){if(this.parent){this.parent.children=this.parent.children.filter(x=>x!==this);this.parent=null;}}
 setAttribute(k,v){this.attributes[k]=v;}
 click(){if(!this.disabled)this.dispatchEvent(new Event('click'));}
 all(tag){return [...(this.tag===tag?[this]:[]),...this.children.flatMap(x=>typeof x==='string'?[]:x.all(tag))];}
}
function fixture(initial=owner,{respond,confirm=true}={}){
 let auth=initial,notify,confirmed=0,calls=[],release,allow=false,revision=1;
 const doc=new EventTarget();doc.visibilityState='visible';doc.createElement=tag=>new Element(tag,doc);
 const scope=new EventTarget();scope.document=doc;scope.confirm=()=>{confirmed++;return confirm;};
 const root=new Element('root',doc),host=new Element('section',doc);root.append(host);root.querySelector=()=>host.isConnected?host:null;
 const route=createFreeActivitySharingRoute({root,runtime,scope,getScope:()=>auth,subscribeScope:f=>{notify=f;return()=>{notify=null;};},getToken:async()=> 'synthetic-token',ensureCoachAssurance:async()=>{},fetchImpl:async(_url,o)=>{const b=JSON.parse(o.body);calls.push(b);if(respond)return respond(b);if(b.p_operation==='recipients')return res({clientId:owner.clientId,recipients:[recipient]});if(b.p_operation==='grant')return res(grant(allow,revision));if(b.p_operation==='set-grant'){allow=b.p_request.allowed;revision++;return res(grant(allow,revision));}throw Error('unexpected');}});
 return {host,root,doc,scope,route,calls,change:s=>{auth=s;notify?.();},find:text=>host.all('button').find(b=>b.textContent===text),confirmed:()=>confirmed};
}
test('owner route is quiet until demand and authorizes/revokes with recipient CAS',async()=>{const f=fixture();try{assert.equal(f.calls.length,0);f.find('Consultar permisos').click();await tick();f.find('Revisar permiso').click();await tick();f.find('Autorizar acceso').click();await tick();assert.match(f.host.textContent,/Acceso autorizado/);assert.equal(f.confirmed(),1);assert.deepEqual(f.calls.at(-1).p_request,{clientId:owner.clientId,purpose:grant().purpose,assignmentId:recipient.assignmentId,expectedRevision:1,allowed:true,expectedCoachId:recipient.coachId,expectedAssignmentRevision:7});f.find('Revisar permiso').click();await tick();f.find('Retirar acceso').click();await tick();assert.match(f.host.textContent,/Acceso retirado/);assert.equal(f.calls.at(-1).p_request.allowed,false);}finally{f.route.destroy();}});
test('declining explicit confirmation writes nothing',async()=>{const f=fixture(owner,{confirm:false});try{f.find('Consultar permisos').click();await tick();f.find('Revisar permiso').click();await tick();f.find('Autorizar acceso').click();await tick();assert.equal(f.calls.length,2);assert.equal(f.confirmed(),1);}finally{f.route.destroy();}});
test('account switch aborts delayed recipient discovery and clears old host',async()=>{let resolve;const f=fixture(owner,{respond:()=>new Promise(r=>resolve=r)});try{f.find('Consultar permisos').click();await tick();f.change({...owner,actorId:id(9),lease:{}});resolve(res({clientId:owner.clientId,recipients:[recipient]}));await tick();assert.doesNotMatch(f.host.textContent,/Coach sintético/);assert.equal(f.calls.length,1);}finally{f.route.destroy();}});
test('changed recipient cannot be authorized under old display name',async()=>{const f=fixture(owner,{respond:b=>res(b.p_operation==='recipients'?{clientId:owner.clientId,recipients:[recipient]}:{...grant(),coachId:id(9)})});try{f.find('Consultar permisos').click();await tick();f.find('Revisar permiso').click();await tick();assert.equal(f.find('Autorizar acceso'),undefined);assert.match(f.host.textContent,/No se pudo verificar/);}finally{f.route.destroy();}});
test('coach real panel reads only after independent grant and clears on selection change',async()=>{const f=fixture(coach,{respond:b=>{if(b.p_operation==='recipients')return res({clientId:owner.clientId,recipients:[recipient]});if(b.p_operation==='grant')return res(grant(true,2));const r=b.p_request;return res({schema:'iberfit.free-activity.coach-summary-page.v2',coachId:coach.actorId,clientId:r.clientId,assignmentId:r.assignmentId,purpose:r.purpose,consentRevision:r.consentRevision,rows:[{activityId:id(8),origin:'self-recorded',sport:'walking',endedAt:1700000000000,activeMs:120000,distanceMeters:200,gpsPartial:false}],nextCursor:null,overview:{fromMs:1700000000000-2419200000,toMs:1700000000000,sports:[{sport:'walking',count:1,activeMs:120000}]}});}});try{assert.equal(f.calls.length,0);f.find('Consultar actividades compartidas').click();await tick();await tick();assert.deepEqual(f.calls.map(x=>x.p_operation),['recipients','grant','coach-history']);assert.match(f.host.textContent,/Caminata/);assert.match(f.host.textContent,/Últimos 28 días/);f.change({...coach,clientId:id(10)});assert.doesNotMatch(f.host.textContent,/Caminata/);assert.equal(f.calls.length,3);}finally{f.route.destroy();}});
test('coach denied grant never invokes history',async()=>{const f=fixture(coach);try{f.find('Consultar actividades compartidas').click();await tick();assert.deepEqual(f.calls.map(x=>x.p_operation),['recipients','grant']);assert.match(f.host.textContent,/no ha autorizado/);}finally{f.route.destroy();}});
test('strict discovery rejects other actor, duplicate and extraneous data',async()=>{for(const recipients of [[{...recipient,coachId:id(9)}],[recipient,recipient],[{...recipient,secret:'no'}]]){const api=createFreeActivitySupabase({runtime,enabled:true,getScope:()=>coach,getToken:async()=> 'synthetic-token',ensureCoachAssurance:async()=>{},fetchImpl:async()=>res({clientId:owner.clientId,recipients})});try{await assert.rejects(api.recipients(),/RECEIPT/);}finally{api.destroy();}}});
test('unscoped coach cannot read a grant and owner cannot mutate without exact recipient',async()=>{const api=createFreeActivitySupabase({runtime,enabled:true,getScope:()=>coach,getToken:async()=> 'token',fetchImpl:()=>{throw Error('unexpected fetch');}});await assert.rejects(api.grant({assignmentId:recipient.assignmentId}),/SCOPE/);api.destroy();const client=createFreeActivitySupabase({runtime,enabled:true,getScope:()=>owner,getToken:async()=> 'token',fetchImpl:()=>{throw Error('unexpected fetch');}});await assert.rejects(client.setGrant({assignmentId:recipient.assignmentId,expectedRevision:1,allowed:true}),/SCOPE/);client.destroy();});
test('real application mount and SQL remain opt-in, fail closed and assignment revision scoped',()=>{const app=readFileSync(new URL('../src/m26/app/application.js',import.meta.url),'utf8'),render=readFileSync(new URL('../src/m26/modules/route-render.js',import.meta.url),'utf8'),sql=readFileSync(new URL('../qa/sql/connected-live360-postgres-candidate.sql',import.meta.url),'utf8');assert.match(app,/freeActivitySharing:Boolean\(freeActivitySharingScope\(\)\)/);assert.match(app,/connectedLive360PilotHarness!==true\|\|!freeActivityRpcQaAvailable/);assert.match(app,/ensureCoachAssurance:.*ensurePrivilegedActionAssurance/);assert.match(app,/freeActivitySharing\?\.destroy\(\);freeActivitySharing=null/);assert.equal((render.match(/vm\.freeActivitySharing===true\?freeActivitySharingHost\(\)/g)||[]).length,2);assert.match(sql,/expectedCoachId.*expectedAssignmentRevision.*CL360_STALE_RECIPIENT/);assert.doesNotMatch(sql,/^GRANT\s/im);assert.match(sql,/role_name='client' OR a.coach_user_id=actor/);});

test('Coach rates use recorded distance and active duration, with discipline-specific units',()=>{
 const x={sport:'running',distanceMeters:5000,activeMs:1800000,gpsPartial:false};
 assert.equal(freeActivityCoachRecordedRate(x),'Ritmo medio registrado: 6:00 min/km');
 assert.equal(freeActivityCoachRecordedRate({...x,sport:'walking'}),'Ritmo medio registrado: 6:00 min/km');
 assert.equal(freeActivityCoachRecordedRate({...x,sport:'cycling'}),'Velocidad media registrada: 10,0 km/h');
});
test('Coach never derives rates from partial GPS, missing data, short distances or unsupported disciplines',()=>{
 const x={sport:'running',distanceMeters:5000,activeMs:1800000,gpsPartial:false};
 for(const patch of [{gpsPartial:true},{gpsPartial:undefined},{distanceMeters:null},{distanceMeters:99},{distanceMeters:NaN},{activeMs:0},{activeMs:999},{activeMs:null},{sport:'swimming'},{sport:'strength'}])assert.equal(freeActivityCoachRecordedRate({...x,...patch}),null);
});
test('Coach real panel displays dated coverage and valid rates without extra traffic or private fields',async()=>{
 const f=fixture(coach,{respond:b=>{
  if(b.p_operation==='recipients')return res({clientId:owner.clientId,recipients:[recipient]});
  if(b.p_operation==='grant')return res(grant(true,2));
  const r=b.p_request,toMs=1700000000000;
  return res({schema:'iberfit.free-activity.coach-summary-page.v2',coachId:coach.actorId,clientId:r.clientId,assignmentId:r.assignmentId,purpose:r.purpose,consentRevision:r.consentRevision,
   rows:[{activityId:id(8),origin:'self-recorded',sport:'running',endedAt:toMs,activeMs:1800000,distanceMeters:5000,gpsPartial:false},{activityId:id(9),origin:'self-recorded',sport:'cycling',endedAt:toMs-1,activeMs:1800000,distanceMeters:5000,gpsPartial:true}],
   nextCursor:null,overview:{fromMs:toMs-2419200000,toMs,sports:[{sport:'running',count:1,activeMs:1800000},{sport:'cycling',count:1,activeMs:1800000}]}});
 }});
 try{f.find('Consultar actividades compartidas').click();await tick();await tick();const shown=f.host.textContent;
  assert.match(shown,/hora de Chile/);assert.match(shown,/Pueden existir actividades solapadas/);assert.match(shown,/Ritmo medio registrado: 6:00 min\/km/);
  assert.match(shown,/registro parcial/);assert.doesNotMatch(shown,/Velocidad media registrada/);assert.doesNotMatch(shown,new RegExp(id(8)));assert.equal(f.calls.length,3);
  f.change({...coach,clientId:id(10)});assert.doesNotMatch(f.host.textContent,/Ritmo medio registrado|hora de Chile/);assert.equal(f.calls.length,3);
 }finally{f.route.destroy();}
});
