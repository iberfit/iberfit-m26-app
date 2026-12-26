import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderAdminRoute} from '../src/m26/admin/route-render.js';

const client=(status,lifecycle='active')=>({id:'qa-person-'+status,name:'Persona '+status,email:'qa@example.invalid',status:lifecycle,lifecycle:{status:lifecycle},trainingServiceStatus:status,serviceKind:['active','paused'].includes(status)?'training':'none',coachNames:[]});
function rendered(clients){return renderAdminRoute({admin:true,kind:'admin-clientes',canManage:true,clients,leads:[],coaches:[],organization:{timezone:'America/Santiago'},serverTime:'2026-12-25T12:00:00Z'});}
function serviceForm(html,id){const record=html.match(new RegExp('<article[^>]*data-admin-client-id="'+id+'"[\\s\\S]*?<\\/article>'))?.[0];assert.ok(record,id);const form=record.match(/<form[^>]*data-admin-form="client-training-service"[\s\S]*?<\/form>/)?.[0];assert.ok(form,id);return form;}

test('IRI-only never offers ending or pausing a nonexistent service; history remains accessible',()=>{
  const html=rendered([client('none','iri_only')]);
  const form=serviceForm(html,'qa-person-none');
  assert.match(form,/name="expectedStatus" value="none"/);
  assert.match(form,/value="active"/);
  assert.doesNotMatch(form,/value="(?:paused|ended)"/);
  assert.match(html,/Informe IRI/);
});
test('An archived person stays out of the default directory but keeps their record and reactivation control',()=>{
  const html=rendered([client('active'),client('ended','inactive')]);
  assert.match(html,/data-admin-person-select="qa-person-ended"[^>]* hidden/);
  assert.match(html,/data-admin-client-id="qa-person-ended"[^>]* hidden/);
  assert.match(html,/Todas las personas/);
  const form=serviceForm(html,'qa-person-ended');
  assert.match(form,/name="expectedStatus" value="ended"/);
  assert.match(form,/value="active"/);
  assert.doesNotMatch(form,/value="paused"/);
});
test('Active and paused service controls preserve transitions and carry the displayed status',()=>{
  const html=rendered([client('active'),client('paused','paused')]);
  for(const status of ['active','paused']){
    const form=serviceForm(html,'qa-person-'+status);
    assert.match(form,new RegExp('name="expectedStatus" value="'+status+'"'));
    for(const option of ['active','paused','ended'])assert.match(form,new RegExp('value="'+option+'"'));
  }
  const controller=readFileSync(new URL('../src/m26/admin/controller.js',import.meta.url),'utf8');
  assert.match(controller,/expectedStatus=text\(data,'expectedStatus',40\)/);
  assert.match(controller,/V1_TRAINING_SERVICE_REVISION_CONFLICT/);
});
