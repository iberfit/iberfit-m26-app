import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {createAdminCommand} from '../src/m26/admin/command-catalog.js';
import {projectAdminSnapshot} from '../src/m26/admin/admin-state.js';
import {canWriteCoachAvailability} from '../src/m26/admin/permission-policy.js';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
// The full SQL contract is preserved with the exact candidate in
// feature/pm08-backend-certification-c29071bf (c29071bf101b).
// This Pages-only candidate must not carry executable release procedures.
test('MASTERY PM08 SQL stays outside the Pages-only candidate until backend certification',()=>{
 for(const name of ['pm08_coach_availability_v1.sql','pm08_coach_availability_v1.rollback.sql']){
  assert.equal(existsSync(new URL('../supabase/release-procedures/'+name,import.meta.url)),false);
 }
});
test('MASTERY availability command cannot be dispatched without global appointment capability',()=>{
 const raw={ok:true,organization:{id:'o'},permissions:['appointment.manage_global'],data:{}};
 const input={type:'ADMIN_COACH_DISPONIBILIDAD_GUARDAR',entityId:'c',reason:'Horario semanal',payload:{coachUserId:'c',action:'create'}};
 const admin=projectAdminSnapshot(raw,{role:'admin'});
 assert.equal(canWriteCoachAvailability(admin),false);
 assert.throws(()=>createAdminCommand(input,admin),/M26_ADMIN_COACH_AVAILABILITY_NOT_ENABLED/u);
 const enabled={...raw,permissions:['appointment.manage_global','coach.availability.write_v1']};
 assert.equal(canWriteCoachAvailability(projectAdminSnapshot(enabled,{role:'admin'})),true);
 assert.equal(createAdminCommand(input,projectAdminSnapshot(enabled,{role:'admin'})).onlineOnly,true);
 assert.equal(canWriteCoachAvailability(projectAdminSnapshot({...raw,permissions:['coach.availability.write_v1']},{role:'admin'})),false);
 assert.equal(canWriteCoachAvailability(projectAdminSnapshot(enabled,{role:'coach'})),false);
 assert.throws(()=>createAdminCommand(input,projectAdminSnapshot({...raw,permissions:[]},{role:'admin'})));
 assert.throws(()=>createAdminCommand(input,projectAdminSnapshot(raw,{role:'coach'})));
});
test('MASTERY forms are restricted to Coach profile and existing admin mutation service',()=>{
 const renderer=read('src/m26/admin/route-render.js'),view=read('src/m26/admin/view-model.js'),controller=read('src/m26/admin/controller.js');
 assert.match(renderer,/canManageAvailability&&coach.availabilityEditable===true/u);
 assert.match(view,/canManageAvailability:canWriteCoachAvailability\(state.admin\)/u);
 assert.match(controller,/if\(!canWriteCoachAvailability\(store.getState\(\).admin\)\)/u);
 assert.match(read('src/m26/admin/command-catalog.js'),/M26_ADMIN_COACH_AVAILABILITY_NOT_ENABLED/u);
 assert.match(controller,/ADMIN_COACH_DISPONIBILIDAD_GUARDAR/u);
 assert.match(controller,/coachAvailabilityMinute/u);
 assert.match(read('src/m26/admin/service.js'),/PRIVILEGED_REAUTH_COMMANDS[^\n]+ADMIN_COACH_DISPONIBILIDAD_GUARDAR/u);
 assert.match(read('src/m26/admin/transport.js'),/rpc\('iberfit_admin_coach_availability_v1',token,\{p_command:command\}\)/u);
});
