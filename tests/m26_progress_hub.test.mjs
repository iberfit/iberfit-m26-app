import test from 'node:test';
import assert from 'node:assert/strict';
import {buildProgressHub} from '../src/m26/engagement/index.js';

const NOW=new Date('2026-09-06T12:00:00Z');

function sampleState(){
  return {
    collections:{
      appointments:[
        {id:'a1',clientId:'c1',status:'completed',scheduledAt:'2026-08-20T10:00:00Z'},
        {id:'a2',clientId:'c1',status:'completed',scheduledAt:'2026-08-27T10:00:00Z'},
        {id:'a3',clientId:'c1',status:'completed',scheduledAt:'2026-09-03T10:00:00Z'},
      ],
      sessions:[{id:'s1',clientId:'c1',blocks:[{exerciseId:'squat',exerciseName:'Sentadilla'}]}],
      sessionExecutions:[
        {id:'e1',clientId:'c1',sessionId:'s1',appointmentId:'a1',status:'completed',syncStatus:'clean',completedAt:'2026-08-20T11:00:00Z',results:{x:{exerciseId:'squat',reps:8,loadKg:40,rpe:7}}},
        {id:'e2',clientId:'c1',sessionId:'s1',appointmentId:'a2',status:'completed',syncStatus:'clean',completedAt:'2026-08-27T11:00:00Z',results:{x:{exerciseId:'squat',reps:8,loadKg:45,rpe:7}}},
        {id:'e3',clientId:'c1',sessionId:'s1',appointmentId:'a3',status:'completed',syncStatus:'clean',completedAt:'2026-09-03T11:00:00Z',results:{x:{exerciseId:'squat',reps:8,loadKg:50,rpe:7}}},
      ],
      iriAssessments:[{id:'iri1',clientId:'c1',assessmentDate:'2026-09-01T10:00:00Z',firstSessionCompletedAt:'2026-09-01T11:00:00Z',stepFinalHr:150,stepOneMinuteHr:115,bodyComposition:{weightKg:70},strengthPatterns:{squat:1}}],
      checkins:[
        {id:'ch1',clientId:'c1',createdAt:'2026-09-01T08:00:00Z',energy:8,sleep:7,stress:3,pain:1},
        {id:'ch2',clientId:'c1',createdAt:'2026-09-03T08:00:00Z',energy:8,sleep:8,stress:2,pain:1},
        {id:'ch3',clientId:'c1',createdAt:'2026-09-05T08:00:00Z',energy:7,sleep:7,stress:3,pain:1},
      ],
      wearableDailySummaries:[],
    },
    pendingOperations:[],conflicts:[],rejectedOperations:[],
  };
}

function strengthPillar(state,{loadDirection='unknown'}={}){
  const hub=buildProgressHub(state,'c1',{
    now:NOW,
    loadDirectionForExercise:()=>loadDirection,
  });
  return hub.pillars.find((pillar)=>pillar.id==='strength');
}

test('Progress Hub aggregates existing evidence without a global score',()=>{
  const hub=buildProgressHub(sampleState(),'c1',{now:NOW});
  assert.equal(hub.clientId,'c1');
  assert.equal(hub.totalPillars,5);
  assert.equal(hub.pillars.length,5);
  assert.equal(Object.hasOwn(hub,'score'),false);
  assert.match(hub.note,/sin convertirlas en una puntuación global/u);
  assert.deepEqual(hub.pillars.map((pillar)=>pillar.id),['consistency','strength','volume','wellbeing','activity']);
  assert.equal(hub.pillars.some((pillar)=>pillar.id==='iri'),false);
  assert.equal(hub.diagnosticBaseline.id,'iri-diagnosis');
  assert.equal(hub.diagnosticBaseline.label,'Diagnóstico IRI');
  assert.equal(hub.diagnosticBaseline.contributesToEvolution,false);
  assert.equal(hub.diagnosticBaseline.available,true);
  assert.equal(hub.diagnosticBaseline.reassessmentAvailable,false);
  assert.equal(hub.diagnosticBaseline.coverage,3);
  assert.match(hub.diagnosticBaseline.context,/punto de partida/u);
  assert.match(hub.note,/Diagnóstico IRI se conserva aparte/u);
});

test('Progress Hub strength counts a load increase only when higher load is explicitly better',()=>{
  const strength=strengthPillar(sampleState(),{loadDirection:'higher-is-better'});
  assert.equal(strength.value,1);
  assert.equal(strength.status,'strong');
  assert.match(strength.evidence,/1 con evolución favorable confirmada/u);
  assert.equal(strength.source,'sessionExecutions');
});

test('Progress Hub strength counts a load decrease when lower load is explicitly better',()=>{
  const state=sampleState();
  state.collections.sessionExecutions[0].results.x.loadKg=50;
  state.collections.sessionExecutions[1].results.x.loadKg=45;
  state.collections.sessionExecutions[2].results.x.loadKg=40;
  const strength=strengthPillar(state,{loadDirection:'lower-is-better'});
  assert.equal(strength.value,1);
  assert.equal(strength.status,'strong');
  assert.match(strength.evidence,/1 con evolución favorable confirmada/u);
});

test('Progress Hub keeps an unknown load change descriptive but does not call it improvement',()=>{
  const strength=strengthPillar(sampleState(),{loadDirection:null});
  assert.equal(strength.value,null);
  assert.equal(strength.status,'insufficient');
  assert.match(strength.evidence,/semántica comparable/u);
  assert.match(strength.context,/1 tendencia descriptiva/u);
  assert.doesNotMatch(strength.evidence,/evolución favorable/u);
});

test('Progress Hub preserves missing device data as insufficient instead of zero',()=>{
  const hub=buildProgressHub(sampleState(),'c1',{now:NOW});
  const activity=hub.pillars.find((pillar)=>pillar.id==='activity');
  assert.equal(activity.status,'insufficient');
  assert.equal(activity.value,null);
  assert.match(activity.evidence,/Sin datos recientes/u);
});

test('Progress Hub stays isolated by clientId',()=>{
  const state=sampleState();
  state.collections.sessionExecutions.push({id:'other',clientId:'c2',sessionId:'s1',status:'completed',syncStatus:'clean',completedAt:'2026-09-05T11:00:00Z',results:{x:{exerciseId:'squat',reps:20,loadKg:200}}});
  const hub=buildProgressHub(state,'c1',{now:NOW,loadDirectionForExercise:()=> 'higher-is-better'});
  const strength=hub.pillars.find((pillar)=>pillar.id==='strength');
  assert.equal(strength.value,1);
  assert.doesNotMatch(strength.context,/4 ejecuciones/u);
});

test('Progress Hub returns null without a client',()=>{
  assert.equal(buildProgressHub(sampleState(),null,{now:NOW}),null);
});

test('Progress Hub mantiene un único baseline IRI y no convierte reevaluaciones legacy en evolución',()=>{
  const state=sampleState();
  state.collections.iriAssessments.unshift({
    id:'iri2',clientId:'c1',assessmentDate:'2026-09-05T10:00:00Z',assessmentType:'reevaluacion',
    stepFinalHr:148,stepOneMinuteHr:112,bodyComposition:{weightKg:69.5},strengthPatterns:{squat:2},
  });
  const hub=buildProgressHub(state,'c1',{now:NOW});
  assert.equal(hub.totalPillars,5);
  assert.equal(hub.pillars.some((pillar)=>pillar.source==='iriAssessments'),false);
  assert.equal(hub.diagnosticBaseline.available,true);
  assert.equal(hub.diagnosticBaseline.reassessmentAvailable,false);
  assert.equal(hub.diagnosticBaseline.assessments,1);
  assert.match(hub.diagnosticBaseline.evidence,/Diagnóstico IRI inicial confirmado/u);
  assert.match(hub.diagnosticBaseline.context,/evolución se registran fuera del Diagnóstico IRI/u);
});

test('Progress Hub sin IRI mantiene Evolución disponible sin fabricar un diagnóstico',()=>{
  const state=sampleState();
  state.collections.iriAssessments=[];
  const hub=buildProgressHub(state,'c1',{now:NOW});
  assert.equal(hub.totalPillars,5);
  assert.equal(hub.diagnosticBaseline.available,false);
  assert.equal(hub.diagnosticBaseline.coverage,null);
  assert.match(hub.diagnosticBaseline.evidence,/Sin diagnóstico IRI confirmado/u);
});

test('Progress Hub never calls a status-only or revoked IRI confirmed',()=>{
  const state=sampleState();
  delete state.collections.iriAssessments[0].firstSessionCompletedAt;
  state.collections.iriAssessments[0].status='completed';
  const legacy=buildProgressHub(state,'c1',{now:NOW});
  assert.equal(legacy.diagnosticBaseline.available,false);
  assert.equal(legacy.diagnosticBaseline.coverage,null);
  const confirmed=sampleState().collections.iriAssessments[0];
  state.collections.iriAssessments=[{...confirmed,revision:1},{...confirmed,revision:2,status:'revoked'}];
  assert.equal(buildProgressHub(state,'c1',{now:NOW}).diagnosticBaseline.available,false);
});
