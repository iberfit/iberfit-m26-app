import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mountConnected360CoachSharingPanel,mountConnected360AppleTrendsPanel,mountConnected360AppleCoachDetailPanel,mountConnected360AndroidCoachDetailPanel} from '../src/m26/wearables/controller.js';
const clientId='11111111-1111-4111-8111-111111111111',coachId='22222222-2222-4222-8222-222222222222',assignmentId='33333333-3333-4333-8333-333333333333';
class Node{
 constructor(document,tag){this.ownerDocument=document;this.tag=tag;this.children=[];this.parent=null;this.dataset={};this.textContent='';this.events={};this.disabled=false;}
 get isConnected(){return this.tag==='root'||!!this.parent?.isConnected;}
 append(...nodes){for(const n of nodes){n.remove();n.parent=this;this.children.push(n);}}
 remove(){if(this.parent){this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}}
 replaceChildren(...nodes){for(const n of [...this.children])n.remove();this.append(...nodes);}
 contains(n){return this===n||this.children.some(x=>x.contains(n));}
 setAttribute(){} addEventListener(name,fn){this.events[name]=fn;}
 click(){if(!this.disabled)this.events.click?.();}
 find(label){return this.textContent===label?this:this.children.map(n=>n.find(label)).find(Boolean);}
}
const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
function fixture({apple=true,enabled=true,recorded=false,readGate=null}={}){
 const doc={createElement:tag=>new Node(doc,tag),createTextNode:copy=>{const node=new Node(doc,'#text');node.textContent=copy;return node;}},root=new Node(doc,'root'),calls=[];
 let active=true;
 const data={ok:true,schema:apple?'iberfit.connected360.apple-coach-recipients.v1':'iberfit.connected360.coach-recipients.v1',clientId,purpose:apple?'coaching-apple-exercise-days-v1':'coaching-exercise-days-v1',...(apple?{provider:'apple_health'}:{}),recipients:[{coachId,assignmentId,displayName:'Coach prueba',eligible:true,recorded,effective:recorded,revision:recorded?2:0}]};
 const read=async(token,id,{signal})=>{calls.push({kind:'read',token,id,signal});if(readGate)await readGate;return data;};
 const write=async(token,decision,options)=>{calls.push({kind:'write',token,decision,options});};
 const wrong=()=>{throw Error('wrong provider');};
 const transport={connected360AppleCandidateAvailable:()=>enabled,connected360AppleCandidateCoachRecipients:apple?read:wrong,setConnected360AppleCandidateCoachConsent:apple?write:wrong,connected360ProductionCoachRecipients:apple?wrong:read,setConnected360ProductionCoachConsent:apple?wrong:write};
 const mount=()=>mountConnected360CoachSharingPanel(root,{provider:apple?'apple_health':'health_connect',clientId,stillCurrent:()=>active,getToken:async()=>'token',transport});
 return {root,calls,mount,expire:()=>{active=false;}};
}
test('Apple consent panel is gated, demand-only and requires a separate confirmation',async()=>{
 const disabled=fixture({enabled:false});assert.throws(()=>disabled.mount());assert.equal(disabled.calls.length,0);
 const x=fixture(),view=x.mount();assert.equal(x.calls.length,0);
 x.root.find('Gestionar permisos del entrenador').click();await flush();assert.equal(x.calls.length,1);
 x.root.find('Autorizar actividad compartida').click();assert.equal(x.calls.length,1);
 const confirm=x.root.find('Confirmar permiso');x.root.find('Cancelar').click();confirm.click();await flush();assert.equal(x.calls.length,1);
 x.root.find('Autorizar actividad compartida').click();x.root.find('Confirmar permiso').click();await flush();
 assert.equal(x.calls.length,2);assert.deepEqual(x.calls[1].decision,{coachId,assignmentId,expectedRevision:0,allow:true});assert.equal(x.calls[1].options.confirmed,true);view.retire();
});
test('shared panel withdraws only its provider and retires delayed reads',async()=>{
 const x=fixture({apple:false,recorded:true}),view=x.mount();
 x.root.find('Gestionar permisos del entrenador').click();await flush();x.root.find('Retirar permiso').click();x.root.find('Confirmar retirada').click();await flush();
 assert.deepEqual(x.calls[1].decision,{coachId,assignmentId:null,expectedRevision:2,allow:false});view.retire();
 let resolve;const gate=new Promise(r=>{resolve=r;});const y=fixture({readGate:gate}),stale=y.mount();
 y.root.find('Gestionar permisos del entrenador').click();await flush();assert.equal(y.calls.length,1);
 y.expire();stale.retire();assert.equal(y.calls[0].signal.aborted,true);resolve();await flush();assert.equal(y.root.children.length,0);
});

function trendsFixture({enabled=true}={}){
 const doc={createElement:tag=>new Node(doc,tag),createTextNode:copy=>{const node=new Node(doc,'#text');node.textContent=copy;return node;}},root=new Node(doc,'root'),calls=[];
 let current=true;
 const transport={connected360AppleCandidateAvailable:()=>enabled,connected360AppleCandidateOwnerTrends:(token,client,days,{signal})=>new Promise((resolve,reject)=>calls.push({token,client,days,signal,resolve,reject}))};
 const mount=()=>mountConnected360AppleTrendsPanel(root,{clientId,stillCurrent:()=>current,getToken:async()=>'token',transport});
 const result=(days,observedDays=3)=>({provider:'apple_health',windowDays:days,coverage:'observed-only',automaticPlanChange:false,periods:[
 {periodStart:'2026-11-01',periodEnd:'2026-11-27',observedDays,currentOnlyDays:1,retainedOnlyDays:1,mixedDays:1,disciplines:[{sport:'running',observedDays}]},
 {periodStart:'2026-10-04',periodEnd:'2026-10-31',observedDays:1,currentOnlyDays:0,retainedOnlyDays:1,mixedDays:0,disciplines:[{sport:'swimming',observedDays:1}]}]});
 return {root,calls,mount,result,expire:()=>{current=false;}};
}
test('Apple longitudinal panel is demand-only, compares observations and invalidates changed windows',async()=>{
 const denied=trendsFixture({enabled:false});assert.throws(()=>denied.mount());assert.equal(denied.calls.length,0);
 const x=trendsFixture(),view=x.mount(),action=x.root.find('Consultar tendencias');
 assert.equal(x.calls.length,0);action.click();await flush();assert.equal(x.calls.length,1);assert.equal(x.calls[0].days,28);
 const select=view.panel.children.find(n=>n.tag==='label').children[0];
 select.value='90';select.events.change();assert.equal(x.calls[0].signal.aborted,true);
 action.click();await flush();assert.equal(x.calls.length,2);assert.equal(x.calls[1].days,90);
 x.calls[0].resolve(x.result(28));await flush();assert.equal(x.root.find('Actividad registrada por disciplina'),undefined);
 x.calls[1].resolve(x.result(90));await flush();assert.ok(x.root.find('Actividad registrada por disciplina'));
 assert.ok(x.root.find('Solo registros de autorizaciones anteriores'));assert.ok(x.root.find('Natación'));view.retire();
});
test('Apple longitudinal panel does not expose a failed or retired result and allows explicit retry',async()=>{
 const x=trendsFixture(),view=x.mount(),action=x.root.find('Consultar tendencias');
 action.click();await flush();x.calls[0].reject(Error('network'));await flush();
 assert.ok(x.root.find('No se pudieron consultar las tendencias. Puedes reintentar.'));assert.equal(action.disabled,false);
 action.click();await flush();x.expire();view.retire();assert.equal(x.calls[1].signal.aborted,true);
 x.calls[1].resolve(x.result(28));await flush();assert.equal(x.root.children.length,0);
});

test('longitudinal consent panel is a separate explicit decision and never calls the weekly writer',async()=>{
 const doc={createElement:tag=>new Node(doc,tag),createTextNode:copy=>{const node=new Node(doc,'#text');node.textContent=copy;return node;}},root=new Node(doc,'root'),calls=[];
 const transport={connected360AppleCandidateAvailable:()=>true,connected360AppleCandidateCoachRecipients:()=>{throw Error('weekly read');},setConnected360AppleCandidateCoachConsent:()=>{throw Error('weekly write');},
 connected360AppleCandidateCoachTrendRecipients:async()=>({ok:true,schema:'iberfit.connected360.apple-coach-trend-recipients.v1',provider:'apple_health',clientId,purpose:'coaching-apple-trends-v1',recipients:[{coachId,assignmentId,displayName:'Coach prueba',eligible:true,recorded:false,effective:false,revision:0}]}),
 setConnected360AppleCandidateCoachTrendConsent:async(token,decision,opts)=>calls.push({decision,opts})};
 const view=mountConnected360CoachSharingPanel(root,{provider:'apple_health',longitudinal:true,clientId,stillCurrent:()=>true,getToken:async()=>'token',transport});
 assert.equal(view.panel.dataset.qaAppleCoachTrendSharing,'true');assert.equal(calls.length,0);
 root.find('Gestionar permisos de tendencias').click();await flush();root.find('Autorizar actividad compartida').click();assert.equal(calls.length,0);
 assert.ok(root.find("Confirma el acceso de este entrenador a las comparaciones de Apple Salud de hasta 730 días. El permiso semanal no cambia."));root.find('Confirmar permiso').click();await flush();
 assert.equal(calls.length,1);assert.equal(calls[0].opts.confirmed,true);view.retire();
});

test('Coach longitudinal view uses its own reader, no private counts, and a 30-second display lease',async()=>{
 const doc={createElement:tag=>new Node(doc,tag),createTextNode:copy=>{const node=new Node(doc,'#text');node.textContent=copy;return node;}},root=new Node(doc,'root'),calls=[];
 let current=true,expire=null,cleared=0;
 const transport={connected360AppleCandidateAvailable:()=>true,connected360AppleCandidateCoachTrends:()=>{throw Error('must go through application assurance');},connected360AppleCandidateOwnerTrends:()=>{throw Error('private owner read');}};
 const readProfessional=(days,live,{signal})=>new Promise(resolve=>calls.push({days,live,signal,resolve}));
 const view=mountConnected360AppleTrendsPanel(root,{clientId,stillCurrent:()=>current,transport,readProfessional,
 setTimer:(fn,ms)=>{assert.equal(ms,30000);expire=fn;return 0;},clearTimer:id=>{assert.equal(id,0);cleared++;}});
 const action=root.find('Consultar tendencias');assert.equal(calls.length,0);action.click();await flush();
 assert.equal(calls[0].days,28);assert.equal(calls[0].live(),true);
 const result={provider:'apple_health',purpose:'coaching-apple-trends-v1',windowDays:28,coverage:'observed-only',automaticPlanChange:false,periods:[
 {periodStart:'2026-10-31',periodEnd:'2026-11-27',observedDays:3,disciplines:[{sport:'running',observedDays:3}]},
 {periodStart:'2026-10-03',periodEnd:'2026-10-30',observedDays:1,disciplines:[{sport:'swimming',observedDays:1}]}]};
 calls[0].resolve(result);await flush();
 assert.ok(root.find('Actividad registrada por disciplina'));assert.equal(root.find('Solo registros de autorizaciones anteriores'),undefined);
 expire();assert.equal(cleared,1);assert.equal(root.find('Actividad registrada por disciplina'),undefined);
 action.click();await flush();current=false;view.clear();assert.equal(calls[1].signal.aborted,true);calls[1].resolve(result);await flush();assert.equal(root.find('Actividad registrada por disciplina'),undefined);view.retire();
});
test('Coach longitudinal view rejects an owner response and does not display private history',async()=>{
 const doc={createElement:tag=>new Node(doc,tag),createTextNode:copy=>{const node=new Node(doc,'#text');node.textContent=copy;return node;}},root=new Node(doc,'root');
 const transport={connected360AppleCandidateAvailable:()=>true,connected360AppleCandidateCoachTrends:()=>{}};
 const view=mountConnected360AppleTrendsPanel(root,{clientId,stillCurrent:()=>true,transport,readProfessional:async()=>({provider:'apple_health',windowDays:28,coverage:'observed-only',automaticPlanChange:false,periods:[{},{}]})});
 root.find('Consultar tendencias').click();await flush();assert.ok(root.find("No se pudieron consultar las tendencias autorizadas. Comprueba el permiso específico y vuelve a intentarlo."));assert.equal(root.find('Actividad registrada por disciplina'),undefined);view.retire();
});

test('V59 consent uses independent confirmed decision',async()=>{
 const doc={createElement:tag=>new Node(doc,tag),createTextNode:copy=>{const node=new Node(doc,'#text');node.textContent=copy;return node;}},root=new Node(doc,'root'),calls=[];
 const wrong=()=>{throw Error('wrong purpose');};
 const transport={connected360AppleCandidateAvailable:()=>true,connected360AppleCandidateCoachRecipients:wrong,connected360AppleCandidateCoachTrendRecipients:wrong,setConnected360AppleCandidateCoachConsent:wrong,setConnected360AppleCandidateCoachTrendConsent:wrong,
 connected360AppleCandidateCoachDetailRecipients:async()=>({ok:true,schema:'iberfit.connected360.apple-coach-detail-recipients.v1',provider:'apple_health',clientId,purpose:'coaching-apple-activity-detail-v1',recipients:[{coachId,assignmentId,displayName:'Coach prueba',eligible:true,recorded:false,effective:false,revision:0}]}),
 setConnected360AppleCandidateCoachDetailConsent:async(token,decision,opts)=>calls.push({decision,opts})};
 const options={provider:'apple_health',detail:true,clientId,stillCurrent:()=>true,getToken:async()=>'token',transport};
 assert.throws(()=>mountConnected360CoachSharingPanel(root,{...options,longitudinal:true}));
 const view=mountConnected360CoachSharingPanel(root,options);
 assert.equal(view.panel.dataset.qaAppleCoachDetailSharing,'true');
 root.find("Gestionar permiso de entrenamientos individuales").click();await flush();root.find('Autorizar actividad compartida').click();assert.equal(calls.length,0);
 root.find('Confirmar permiso').click();await flush();assert.equal(calls.length,1);assert.equal(calls[0].opts.confirmed,true);view.retire();
});
test('V59 detail demand paging expires and discards stale responses',async()=>{
 const doc={createElement:tag=>new Node(doc,tag),createTextNode:copy=>{const node=new Node(doc,'#text');node.textContent=copy;return node;}},root=new Node(doc,'root'),calls=[];
 let current=true,expire=null;
 const transport={connected360AppleCandidateAvailable:()=>true,connected360AppleCandidateCoachActivityPage:()=>{throw Error('must use application assurance');}};
 const view=mountConnected360AppleCoachDetailPanel(root,{transport,stillCurrent:()=>current,readProfessional:(cursor,live,{signal})=>new Promise(resolve=>calls.push({cursor,live,signal,resolve})),setTimer:(fn,ms)=>{assert.equal(ms,30000);expire=fn;return 0;},clearTimer:()=>{}});
 const nextCursor={id:clientId,startedAt:'2026-11-28T10:00:00.123456Z'};
 const dto=(next=null)=>({provider:'apple_health',purpose:'coaching-apple-activity-detail-v1',coverage:'partial',rows:[{source:'imported',provider:'apple_health',authorizationState:'current',dayKey:'2026-11-28',dayLabel:'28 noviembre',label:'Carrera',dayDetail:'10:00 · 5 km'}],nextCursor:next});
 assert.equal(calls.length,0);assert.equal(root.find("Página siguiente").disabled,true);
 root.find("Consultar entrenamientos individuales").click();await flush();assert.equal(calls[0].cursor,null);
 calls[0].resolve(dto(nextCursor));await flush();assert.ok(root.find('Carrera'));
 root.find("Página siguiente").click();await flush();assert.equal(calls[1].cursor,nextCursor);assert.equal(root.find('Carrera'),undefined);
 calls[1].resolve(dto());await flush();assert.equal(root.find("Página anterior").disabled,false);
 root.find("Página anterior").click();await flush();assert.equal(calls[2].cursor,null);
 calls[2].resolve(dto(nextCursor));await flush();expire();assert.equal(root.find('Carrera'),undefined);assert.equal(root.find("Página siguiente").disabled,true);
 root.find("Consultar entrenamientos individuales").click();await flush();current=false;view.clear();assert.equal(calls[3].signal.aborted,true);
 calls[3].resolve(dto());await flush();assert.equal(root.find('Carrera'),undefined);view.retire();
});
test('V59 detail refuses owner history and allows explicit retry',async()=>{
 const doc={createElement:tag=>new Node(doc,tag),createTextNode:copy=>{const node=new Node(doc,'#text');node.textContent=copy;return node;}},root=new Node(doc,'root');
 const transport={connected360AppleCandidateAvailable:()=>true,connected360AppleCandidateCoachActivityPage:()=>{}};
 const view=mountConnected360AppleCoachDetailPanel(root,{transport,stillCurrent:()=>true,readProfessional:async()=>({provider:'apple_health',rows:[],nextCursor:null})});
 root.find("Consultar entrenamientos individuales").click();await flush();assert.ok(root.find("No se pudieron consultar los entrenamientos autorizados. Comprueba el permiso específico y vuelve a intentarlo."));
 assert.equal(root.find("Consultar entrenamientos individuales").disabled,false);view.retire();
});

test('V60 detail consent and view do not inherit Apple or weekly permissions',async()=>{
 const doc={createElement:tag=>new Node(doc,tag),createTextNode:copy=>{const node=new Node(doc,'#text');node.textContent=copy;return node;}},root=new Node(doc,'root'),calls=[];
 const wrong=()=>{throw Error('wrong purpose');},purpose='coaching-health-connect-activity-detail-v1';
 const transport={connected360AndroidDetailCandidateAvailable:()=>true,connected360AppleCandidateAvailable:()=>false,connected360ProductionCoachRecipients:wrong,setConnected360ProductionCoachConsent:wrong,
 connected360AndroidCandidateCoachDetailRecipients:async()=>({ok:true,schema:'iberfit.connected360.android-coach-detail-recipients.v1',provider:'health_connect',clientId,purpose,recipients:[{coachId,assignmentId,displayName:'Coach prueba',eligible:true,recorded:false,effective:false,revision:0}]}),
 setConnected360AndroidCandidateCoachDetailConsent:async(token,decision,opts)=>calls.push({decision,opts}),
 connected360AndroidCandidateCoachActivityPage:wrong};
 const options={provider:'health_connect',detail:true,clientId,stillCurrent:()=>true,getToken:async()=>'token',transport};
 assert.throws(()=>mountConnected360CoachSharingPanel(root,{...options,transport:{...transport,connected360AndroidDetailCandidateAvailable:()=>false}}));
 const view=mountConnected360CoachSharingPanel(root,options);
 assert.equal(view.panel.dataset.qaAndroidCoachDetailSharing,'true');
 root.find('Gestionar permiso de entrenamientos individuales').click();await flush();root.find('Autorizar actividad compartida').click();assert.equal(calls.length,0);
 root.find('Confirmar permiso').click();await flush();assert.equal(calls.length,1);view.retire();
 let page={provider:'apple_health',purpose:'coaching-apple-activity-detail-v1',coverage:'partial',rows:[],nextCursor:null};
 const panel=mountConnected360AndroidCoachDetailPanel(root,{transport,stillCurrent:()=>true,readProfessional:async()=>page,setTimer:()=>1,clearTimer:()=>{}});
 root.find('Consultar entrenamientos individuales').click();await flush();assert.ok(root.find('No se pudieron consultar los entrenamientos autorizados. Comprueba el permiso específico y vuelve a intentarlo.'));
 page={provider:'health_connect',purpose,coverage:'partial',rows:[{source:'imported',provider:'health_connect',authorizationState:'current',dayKey:'2026-11-28',dayLabel:'28 noviembre',label:'Natación',dayDetail:'10:00 · 1000 m'}],nextCursor:null};
 root.find('Consultar entrenamientos individuales').click();await flush();assert.ok(root.find('Natación'));panel.retire();
});

test('UX04A full activity feed mounts the existing authorized trainer controls outside the collapsed device picker',()=>{
 const source=readFileSync(new URL('../src/m26/wearables/controller.js',import.meta.url),'utf8');
 assert.match(source,/feed\?\.dataset\.prodConnected360Feed==='full'\?root\.querySelector\?\.\('\[data-m26-coach-sharing-host\]'\)/u);
 assert.match(source,/if\(sharingTarget\?\.isConnected&&response\.coachConsentAvailable===true/u);
 assert.match(source,/appendCoachSharing\(sharingTarget,\{clientId:expected.clientId,stillCurrent\}\)/u);
 assert.match(source,/item\.retire\(\);coachSharingPanels\.delete\(item\)/u);
});
