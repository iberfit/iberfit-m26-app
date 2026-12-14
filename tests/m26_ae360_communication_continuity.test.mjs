import test from 'node:test';
import assert from 'node:assert/strict';
import {renderCommunicationRoute} from '../src/m26/communication/route-render.js';
import {getIberfitLocale} from '../src/m26/ui/i18n.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const instant='2026-12-13T03:30:00Z';
const actor='actor-1';
const base={communication:true,kind:'communication',communicationIdentityScope:actor,clients:[],canOpenThread:false,notifications:[],threads:[{id:'thread-1',coachName:'Coach de prueba',clientName:'Persona con nombre muy largo',unreadCount:2,messages:[]}]};
function render(role,messages=[],extra={}){return renderCommunicationRoute({...base,role,threads:[{...base.threads[0],messages}],...extra});}
test('AE360 conversation aligns messages from the current perspective without assigning another actor’s message to them',()=>{
 for(const role of ['client','coach']){
  const other=role==='client'?'coach':'client';
  const html=render(role,[{senderRole:role,senderUserId:actor,body:'Own'},{senderRole:role,senderUserId:'different',body:'Other actor'},{senderRole:other,senderUserId:'different',body:'Partner'},{senderRole:role,body:'Legacy'},{senderRole:'coach malicious',body:'Unidentified'}]);
  assert.deepEqual([...html.matchAll(/class="m26-message (is-[\w-]+) (is-[\w-]+)"/gu)].map(x=>x.slice(1)),[[`is-${role}`,'is-outgoing'],[`is-${role}`,'is-incoming'],[`is-${other}`,'is-incoming'],[`is-${role}`,'is-outgoing'],['is-unknown','is-incoming']]);
  assert.match(html,/Remitente no identificado/);assert.doesNotMatch(html,/coach malicious/);
 }
});
test('AE360 timestamps honor the selected locale and Chilean civil time without inventing dates',()=>{
 for(const language of ['es','en','fr','pt']){
  const html=render('client',[{senderRole:'coach',body:'A',createdAt:instant},{senderRole:'coach',body:'B',createdAt:'invalid'}],{language});
  const expected=new Intl.DateTimeFormat(getIberfitLocale(language),{timeZone:'America/Santiago',dateStyle:'medium',timeStyle:'short'}).format(new Date(instant));
  assert.ok(html.includes(expected));assert.equal((html.match(/<time datetime=/gu)||[]).length,1);assert.match(html,/datetime="2026-12-13T03:30:00.000Z"/);
 }
});
test('AE360 condenses only read informational history, preserves every notice and keeps pending actions visible',()=>{
 const notifications=[...Array.from({length:5},(_,i)=>({id:`read-${i}`,status:'read'})),{id:'unread-1',status:'info'},{id:'urgent-1',status:'critical'},{id:'important-1',actionArea:'agenda',status:'read'}];
 const html=render('coach',[],{notifications});
 const detail=html.match(/<details[^>]*data-notification-history[^>]*>[\s\S]*?<\/details>/u)?.[0];assert.ok(detail);
 assert.equal((detail.match(/data-notification-priority="informational"/gu)||[]).length,5);assert.doesNotMatch(detail,/notification-read|action-required|is-important/);
 assert.equal((html.match(/data-notification-priority=/gu)||[]).length,8);
 assert.ok(html.indexOf('value="urgent-1"')<html.indexOf('data-notification-history'));
 assert.ok(html.indexOf('value="unread-1"')<html.indexOf('data-notification-history'));
 assert.ok(html.indexOf('data-notification-history')<html.indexOf('data-m26-web-push-control'));
 assert.doesNotMatch(render('coach',[],{notifications:notifications.slice(0,3)}),/data-notification-history/);
});
test('AE360 user content remains escaped and new labels have four-language coverage',()=>{
 const html=render('client',[{senderRole:'coach',body:'<img src=x onerror=alert(1)>'}]);assert.match(html,/&lt;img src=x onerror=alert\(1\)&gt;/u);assert.doesNotMatch(html,/<img src=x/);
 for(const language of ['en','fr','pt'])for(const label of ['Avisos informativos anteriores','Remitente no identificado'])assert.notEqual(iberfitSurfaceTranslate(label,{language}),label);
});

test('AE360 private text and names are excluded from UI translation without disabling interface translation',()=>{
 const html=render('client',[{senderRole:'coach',body:'Enviar',createdAt:instant}],{threads:[{...base.threads[0],coachName:'Progreso',subject:'Hoy',messages:[{senderRole:'coach',body:'Enviar',createdAt:instant}]}]});
 assert.match(html,/<p data-m26-user-content>Enviar<\/p>/);
 assert.match(html,/<strong data-m26-user-content>Progreso<\/strong>/);
 assert.match(html,/<small class="m45-thread-subject" data-m26-user-content>Hoy<\/small>/);
 assert.match(html,/<time[^>]*data-m26-user-content>/);
 assert.match(html,/<button type="submit" class="m26-primary-action">Enviar<\/button>/);
});
