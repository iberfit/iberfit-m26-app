import test from 'node:test';
import assert from 'node:assert/strict';
import {clientHealthSummary,clientsOverview} from '../src/m26/modules/domain-selectors.js';
import {appointmentForSession,appointmentSessionId,clientSessionProjection,sessionIdOf,sessionRowsById} from '../src/m26/rc39/session-policy.js';
const owner='synthetic-client',other='another-client';
const now=new Date('2026-12-26T12:00:00Z');
const row=(id,status,overrides={})=>({id,clientId:owner,status,blocks:[{exerciseId:'exercise'}],...overrides});
const appointment=(sessionId,overrides={})=>({id:'a-'+sessionId,sessionId,clientId:owner,status:'confirmada',startAt:'2026-12-27T12:00:00Z',...overrides});
const state=(sessions,appointments)=>({selectedClientId:owner,identity:{role:'coach'},collections:{clients:[{id:owner,name:'QA synthetic'},{id:other,name:'QA other'}],sessions,appointments}});
const prior=(sessions,appointments)=>{
 const bySession=sessionRowsById(appointments.filter(x=>x.clientId===owner),appointmentSessionId);
 return sessions.filter(x=>x.clientId===owner).some(s=>clientSessionProjection(s,appointmentForSession(bySession.get(sessionIdOf(s))||[],s),now).canClientStart);
};
test('Health summary and indexed directory preserve the exact prior autonomous-start policy',()=>{
 const statuses=['draft','borrador','publicada','disponible','published','publicado','active','activo','enabled','habilitado','en_curso','completed','realizada','cancelada','unknown'];
 const delivery=[{}, {deliveryModality:'guiada_en_app',deliveryOwnership:'client_autonomous',clientVisibilityLevel:'full'}, {deliveryModality:'presencial',deliveryOwnership:'coach_led'}, {deliveryModality:'guiada_en_app',deliveryOwnership:'coach_led'}, {deliveryModality:'guiada_en_app',deliveryOwnership:'guided_in_app',clientVisibilityLevel:'hidden'}, {deliveryModality:'invalid',deliveryOwnership:'client_autonomous'}, {deliveryModality:'guiada_en_app',modality:'presencial'}, {blocks:[]}];
 for(const status of statuses)for(const extra of delivery){
  const sessions=[row('old','realizada'),row('candidate',status,extra),row('foreign','disponible',{clientId:other})];
  for(const appointments of [[],[appointment('candidate')],[appointment('candidate',{clientId:other,modality:'guiada_en_app'})],[appointment('candidate',{status:'cancelada'}),appointment('candidate',{modality:'presencial',startAt:'2026-12-28T12:00:00Z'})]]){
   const s=state(sessions,appointments),expected=prior(sessions,appointments);
   assert.equal(clientHealthSummary(s,owner,now).autonomousSessionReady,expected,JSON.stringify({status,extra,appointments}));
   assert.equal(clientsOverview(s,now).find(x=>x.client.id===owner).autonomousSessionReady,expected);
  }
 }
});
test('Large terminal archive is retained in counts, but cannot become an executable session',()=>{
 const sessions=Array.from({length:5000},(_,i)=>row('historical-'+i,'realizada'));
 const appointments=sessions.map(x=>appointment(x.id,{status:'realizada'}));
 const s=state(sessions,appointments);
 const summary=clientHealthSummary(s,owner,now);
 assert.equal(summary.autonomousSessionReady,false);
 assert.equal(summary.counts.sessions,5000);
 assert.equal(s.collections.sessions.length,5000);
});
