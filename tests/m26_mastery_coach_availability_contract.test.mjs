import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createAdminCommand} from '../src/m26/admin/command-catalog.js';
import {projectAdminSnapshot} from '../src/m26/admin/admin-state.js';
const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
test('MASTERY availability writer is admin-capability and assurance fenced, with existing receipt/audit and CAS',()=>{
 const sql=read('supabase/release-procedures/pm08_coach_availability_v1.sql');
 assert.match(sql,/iberfit_current_role_v26\(\)<>'admin'/u);
 assert.match(sql,/iberfit_require_privileged_assurance_v65d\(\)/u);
 assert.match(sql,/iberfit_assert_org_user_scope_v65e\(v_org,v_coach,true,'coach'\)/u);
 assert.match(sql,/iberfit_assert_global_role_mutation_scope_v65e/u);
 assert.match(sql,/pg_advisory_xact_lock/u);
 assert.match(sql,/commandFingerprint/u);
 assert.match(sql,/revision=v_revision/u);
 assert.match(sql,/a.start_minute<v_end AND a.end_minute>v_start/u);
 assert.match(sql,/INSERT INTO public.iberfit_admin_audit_events/u);
 assert.match(sql,/INSERT INTO public.iberfit_admin_mutation_receipts/u);
 assert.match(sql,/REVOKE ALL ON FUNCTION.*FROM PUBLIC, anon, authenticated/u);
 assert.doesNotMatch(sql,/DELETE FROM|GRANT (?:INSERT|UPDATE|DELETE)/iu);
});
test('MASTERY availability command cannot be dispatched without global appointment capability',()=>{
 const raw={ok:true,organization:{id:'o'},permissions:['appointment.manage_global'],data:{}};
 const input={type:'ADMIN_COACH_DISPONIBILIDAD_GUARDAR',entityId:'c',reason:'Horario semanal',payload:{coachUserId:'c',action:'create'}};
 assert.equal(createAdminCommand(input,projectAdminSnapshot(raw,{role:'admin'})).onlineOnly,true);
 assert.throws(()=>createAdminCommand(input,projectAdminSnapshot({...raw,permissions:[]},{role:'admin'})));
 assert.throws(()=>createAdminCommand(input,projectAdminSnapshot(raw,{role:'coach'})));
});
test('MASTERY forms are restricted to Coach profile and existing admin mutation service',()=>{
 const renderer=read('src/m26/admin/route-render.js'),view=read('src/m26/admin/view-model.js'),controller=read('src/m26/admin/controller.js');
 assert.match(renderer,/canManageAvailability&&coach.availabilityEditable===true/u);
 assert.match(view,/canManageAvailability:adminCan\(state.admin,ADMIN_CAPABILITIES.APPOINTMENT_MANAGE_GLOBAL\)/u);
 assert.match(controller,/ADMIN_COACH_DISPONIBILIDAD_GUARDAR/u);
 assert.match(controller,/coachAvailabilityMinute/u);
 assert.match(read('src/m26/admin/service.js'),/PRIVILEGED_REAUTH_COMMANDS[^\n]+ADMIN_COACH_DISPONIBILIDAD_GUARDAR/u);
 assert.match(read('src/m26/admin/transport.js'),/rpc\('iberfit_admin_coach_availability_v1',token,\{p_command:command\}\)/u);
});
