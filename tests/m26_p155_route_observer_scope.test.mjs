import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const section=(text,start,end)=>{
  const a=text.indexOf(start),b=text.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a,'source boundaries must exist: '+start);
  return text.slice(a,b);
};
const wearables=source('src/m26/wearables/controller.js');
const reports=source('src/m26/workflows/iri-external-report-controller.js');
const engagement=source('src/m26/engagement/engagement-controller.js');
const canonical=source('src/m26/canonical-store.js');
const json=value=>JSON.parse(JSON.stringify(value));

test('wearable observer identity path is constant-size across roles and account switches',()=>{
  const context=runInNewContext(section(wearables,'function context(store){','function metric(')+'\ncontext;');
  let snapshot={identity:{id:'coach',role:'coach'},selectedClientId:'private-a'};
  const store={getWorkspaceScopeSnapshot:()=>snapshot,getState:()=>{throw Error('FULL_ARCHIVE_READ');}};
  for(let i=0;i<100;i++)assert.deepEqual(json(context(store)),{role:'coach',clientId:'private-a',ownerId:'coach'});
  snapshot={identity:{id:'client',role:'client',clientId:'own'},selectedClientId:'foreign'};
  assert.deepEqual(json(context(store)),{role:'client',clientId:'own',ownerId:'client'});
  snapshot={identity:null,selectedClientId:null};
  assert.deepEqual(json(context(store)),{role:'',clientId:null,ownerId:null});
  assert.deepEqual(json(context({getState:()=>({identity:{id:'legacy',role:'coach'},selectedClientId:'b'})})),
    {role:'coach',clientId:'b',ownerId:'legacy'});
  const enhance=section(wearables,'  function enhanceControls(){','    const feed=');
  assert.equal((enhance.match(/=context\(store\)/gu)||[]).length,2,
    'one owner read plus the archive active callback; no unconditional duplicate read');
  assert.match(enhance,/const archiveOwner=context\(store\);\s*const \{role\}=archiveOwner/u);
});

test('IRI observer does no state read outside its own route and rechecks real role on entry',()=>{
  let host=null,route=null,reads=0,placed=0,loaded=0,removed=0;
  const sandbox={scanQueued:true,mounted:true,
    root:{querySelector:()=>host},iriRoute:(_root,_context)=>route,
    currentCard:()=>({remove:()=>removed++}),
    currentContext:()=>{reads++;return {assessmentId:'a',canManage:true};},
    placeCard:()=>placed++,load:()=>{loaded++;return Promise.resolve();}};
  const scan=runInNewContext(section(reports,'  function scan() {','  function queueScan() {')+'\nscan;',sandbox);
  scan();assert.equal(reads,0);assert.equal(removed,1);
  host={};route={};scan();
  assert.equal(reads,1);assert.equal(placed,1);assert.equal(loaded,1);
  sandbox.mounted=false;scan();assert.equal(reads,1);
});

test('IRI snapshot includes exact assessment selection and defensively copies only required collections',()=>{
  const state={identity:{id:'coach',role:'coach'},selectedClientId:'a',selectedIriAssessmentId:'iri-a',
    collections:{clients:[{id:'a'}],iriAssessments:[{id:'iri-a',clientId:'a',body:{answer:1}}],
      sessionExecutions:Array.from({length:2000},()=>({private:'x'.repeat(2000)}))}};
  let clones=[];
  const get=runInNewContext(section(canonical,'  function getIriAssessmentSnapshot(){','  // Dated training requires')+'\ngetIriAssessmentSnapshot;',
    {state,clone:value=>{clones.push(value);return structuredClone(value);}});
  const snapshot=get();
  assert.equal(snapshot.selectedIriAssessmentId,'iri-a');
  assert.equal(snapshot.collections.iriAssessments[0].body.answer,1);
  assert.equal('sessionExecutions' in snapshot.collections,false);
  assert.equal(clones.includes(state.collections.sessionExecutions),false);
  snapshot.collections.iriAssessments[0].body.answer=99;
  assert.equal(state.collections.iriAssessments[0].body.answer,1);
});

test('engagement restores only an existing form; stale owner, route and form never receive a draft',async()=>{
  let form=null,reads=0,loads=0,resolveLoad;
  let scope={identity:{id:'coach',role:'coach'},selectedClientId:'a',workspaceRevision:1};
  const field={type:'text',value:''};
  const makeForm=()=>({elements:{namedItem:()=>field}});
  const root={querySelector:()=>form};
  const sandbox={root,mounted:true,store:{getWorkspaceScopeSnapshot:()=>{reads++;return scope;},
    getState:()=>{throw Error('FULL_ARCHIVE_READ');}},
    draftRepository:{load:()=>{loads++;return new Promise(resolve=>{resolveLoad=resolve;});}},
    setStatus:()=>{}};
  const restore=runInNewContext(section(engagement,'  function draftRestoreScope(){','  async function restore(){')+'\nrestoreScope;',sandbox);
  await restore('checkin','form');assert.equal(loads,0);assert.equal(reads,0);
  form=makeForm();let pending=restore('checkin','form');
  scope={...scope,selectedClientId:'b',workspaceRevision:2};resolveLoad({value:{answer:'A'}});
  await pending;assert.equal(field.value,'');
  pending=restore('checkin','form');form=makeForm();resolveLoad({value:{answer:'B'}});
  await pending;assert.equal(field.value,'');
  pending=restore('checkin','form');resolveLoad({value:{answer:'correct'}});
  await pending;assert.equal(field.value,'correct');
  field.value='';pending=restore('checkin','form');sandbox.mounted=false;resolveLoad({value:{answer:'retired'}});
  await pending;assert.equal(field.value,'');
});

test('engagement presentation managers check real mount targets before any historical snapshot',()=>{
  for(const [name,guard] of [['ensureCommercialRenewalManagers','if(!cards.length)'],['ensureActionOutcomeManagers','if(!targets.length)']]){
    const body=section(engagement,'  function '+name+'(){','  function schedule');
    assert.ok(body.indexOf(guard)>=0&&body.indexOf(guard)<body.indexOf('presentationContext()'));
  }
});
