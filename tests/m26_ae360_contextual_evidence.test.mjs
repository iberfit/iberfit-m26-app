import test from 'node:test';
import assert from 'node:assert/strict';
import {buildCoachSessionReviewCues, classifyPreparationCheckin} from '../src/m26/intelligence/session-adjustment-cues.js';
import {renderCoachSessionPreparationContext} from '../src/m26/modules/route-render.js';
import {iberfitSurfaceTranslate} from '../src/m26/ui/i18n-surface.js';
const owner='coach-client-synthetic';
const NOW='2026-12-13T12:00:00Z';
const prep={kind:'next-session-preparation',clientId:owner,generatedAt:NOW,session:{id:'p1',title:'Fuerza A',startable:true},progress:{plannedSessions:8,completedSessions:6,dataQuality:'media',latestCheckinAt:'2026-12-13T11:00:00Z',latestCheckin:{energy:2,pain:3,sleep:0,stress:7,fatigue:11,motivation:null}},reviewRequired:false,reviewReasons:[],evidence:{exerciseMemories:0},decisions:{openCount:0,open:[]},exerciseMemory:[],safety:{coachConfirmationRequired:true,note:'No modifica cargas.'},wellbeingShift:{available:true,checkins:4,compared:3,signals:[{key:'energy',direction:'lower',recent:3,previous:6,delta:-3},{key:'sleep',direction:'lower',recent:2,previous:5,delta:-3},{key:'fatigue',direction:'higher',recent:7,previous:3,delta:4}]}};
const withProgress=(patch)=>({...prep,progress:{...prep.progress,...patch}});
const render=(p=prep)=>renderCoachSessionPreparationContext({kind:'sesion',role:'coach',clientId:owner,rc39:{role:'coach'},nextSessionPreparation:p});
test('AE360 same precise freshness contract for presentation and advice; boundary, absent, future and invalid',()=>{
 for(const [date,status] of [[null,'missing'],['2026-12-10T12:00:00Z','recent'],['2026-12-10T11:59:59.999Z','historical'],['2026-12-13T12:00:01Z','unverified'],['2026-12-13','unverified'],['2026-11-31T12:00:00Z','unverified']])assert.equal(classifyPreparationCheckin(withProgress({latestCheckinAt:date})),status,date);
 assert.equal(classifyPreparationCheckin({...prep,generatedAt:'2026-12-13'}),'unverified');
 assert.equal(classifyPreparationCheckin(withProgress({latestCheckin:null})),'missing');
});
test('AE360 structured evidence is immutable and preserves every valid signal with actual observations',()=>{
 const before=structuredClone(prep);const {items,automaticChange}=buildCoachSessionReviewCues(prep);assert.equal(automaticChange,false);assert.deepEqual(prep,before);
 assert.deepEqual(items.map(x=>x.kind),['pain','wellbeing','trend']);
 assert.deepEqual(items[0].observations,[{label:'Dolor',value:3}]);
 assert.deepEqual(items[1].observations,[{label:'Energía',value:2},{label:'Sueño',value:0},{label:'Estrés',value:7}]);
 assert.deepEqual(items[2].observations,[{label:'Energía',previous:6,recent:3},{label:'Sueño',previous:5,recent:2},{label:'Fatiga',previous:3,recent:7}]);
 for(const x of items){assert.ok(Object.isFrozen(x.observations));assert.ok(x.observations.every(Object.isFrozen));}
});
test('AE360 professional context shows dates honestly, preserves zero, omits invalid scores and distinguishes historical evidence',()=>{
 const h=render();assert.match(h,/data-checkin-freshness="recent"/);assert.match(h,/Sueño<\/small><strong>0\/10/);assert.doesNotMatch(h,/Fatiga<\/small><strong>11/);
 const stale=render(withProgress({latestCheckinAt:'2026-12-09T12:00:00Z'}));assert.match(stale,/data-checkin-freshness="historical"/);assert.doesNotMatch(stale,/data-premium-coach-review/);assert.match(stale,/Sueño<\/small><strong>0\/10/);
 const bad=render(withProgress({latestCheckinAt:'2026-12-13'}));assert.match(bad,/data-checkin-freshness="unverified"/);assert.doesNotMatch(bad,/data-premium-coach-review/);
 const empty=render(withProgress({latestCheckin:null,latestCheckinAt:null}));assert.match(empty,/Sin registro de bienestar confirmado\./);assert.doesNotMatch(empty,/data-checkin-freshness=/);
});
test('AE360 advisory context does not imply green light, keeps existing actions and exposes comparison without technical keys',()=>{
 const h=render();assert.match(h,/Contexto para contrastar/);assert.doesNotMatch(h,/Contexto listo/);assert.match(h,/data-coach-cue="trend"/);assert.match(h,/Promedio anterior/);assert.match(h,/Promedio reciente/);assert.doesNotMatch(h,/energy, sleep/);assert.equal((h.match(/href="#m26-coach-session-cards"/g)||[]).length,1);assert.doesNotMatch(h,/start-published-session|reuse-session/);
 assert.equal(renderCoachSessionPreparationContext({kind:'sesion',role:'coach',clientId:'foreign',rc39:{role:'coach'},nextSessionPreparation:prep}),'');
});
test('AE360 new decision evidence labels and advisory text translated in all supported languages',()=>{
 const items=buildCoachSessionReviewCues(prep).items;
 const texts=['Contexto para contrastar','Registro de las últimas 72 horas','Registro anterior a las últimas 72 horas','Fecha no verificable','Sin registro de bienestar confirmado.','Promedio anterior','Promedio reciente',...items.flatMap(x=>[x.title,x.detail,x.sourceLabel])];
 for(const lang of ['en','fr','pt'])for(const text of texts){assert.ok(text);assert.notEqual(iberfitSurfaceTranslate(text,{language:lang}),text,lang+': '+text);}
});
