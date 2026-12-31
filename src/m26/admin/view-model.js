import {adminCan,ADMIN_CAPABILITIES,routeAllowedForAdmin,canWriteCoachAvailability} from './permission-policy.js';
import {adminCollection} from './admin-state.js';
import {clientsOverview} from '../modules/domain-selectors.js';
import {deriveClientExperience,experienceNextAction} from '../experience/client-experience.js';
import {hasTrainingService,trainingServiceActive,trainingServiceStatusFrom} from '../domain/training-service.js';
import {buildAdaptiveSessionContext} from '../intelligence/adaptive-context.js';
import {deriveAdaptiveExperience} from '../experience/adaptive-experience.js';
import {coachCapacityEvidence,deriveAdminCommandCenter} from './command-center.js';
import {buildCoachWeeklyCapacity} from './coach-capacity.js';
import {buildBusinessReport} from './business-report.js';
import {deriveAdminOperationsTriage} from './operation-triage.js';
import {deriveAdminAuditTimeline} from './audit-experience.js';
import {readIberfitExperiencePreferences} from '../ui/preferences.js';
import {deriveCoachLaunchJourney,isCoachLaunchPlanningPublished} from '../onboarding/coach-launch-journey.js';
export {deriveCoachLaunchJourney} from '../onboarding/coach-launch-journey.js';
const clone=(v)=>v==null?v:structuredClone(v);
function clientRows(state){
  const life=new Map(adminCollection(state,'clientLifecycle').map((x)=>[String(x.clientId),x]));
  const assignments=new Map();
  for(const x of adminCollection(state,'coachClientAssignments')){
    if(x.status!=='active')continue;
    const list=assignments.get(String(x.clientId))||[];
    list.push(x);
    assignments.set(String(x.clientId),list);
  }
  const coaches=new Map(adminCollection(state,'coachProfiles').map((x)=>[String(x.userId||x.id),x]));
  const profiles=new Map();
  for(const item of state.collections?.clientProfiles||[]){
    const clientId=String(item?.clientId||item?.client_id||'').trim();
    if(!clientId)continue;
    const current=profiles.get(clientId);
    const score=(value)=>[Number(value?.version||0)||0,Number(value?.revision||0)||0];
    const left=current?score(current):[-1,-1];
    const right=score(item);
    if(!current||right[0]>left[0]||(right[0]===left[0]&&right[1]>=left[1]))profiles.set(clientId,item);
  }
  const accessByClient=new Map((state.collections?.clientAccess||[]).map((item)=>[String(item?.clientId||item?.client_id||''),item]));
  const summaries=new Map(clientsOverview(state).map((summary)=>[String(summary?.client?.id||''),summary]));
  return Object.freeze((state.collections?.clients||[]).map((x)=>{
    const id=String(x.id||'');
    const summary=summaries.get(id)||{client:x};
    const experience=deriveClientExperience(summary);
    const structuralNextAction=experienceNextAction(experience,{role:'admin'});
    const rawNow=state?.hydration?.serverTime;
    const parsedNow=rawNow?new Date(rawNow):new Date();
    const now=!Number.isNaN(parsedNow.getTime())?parsedNow:new Date();
    const adaptiveContext=experience.serviceKind==='training'?buildAdaptiveSessionContext(state,id,{now}):null;
    const adaptiveExperience=deriveAdaptiveExperience({experience,baseAction:structuralNextAction,adaptiveContext,role:'admin'});
    const nextAction=experience.serviceKind!=='training'?structuralNextAction:adaptiveExperience.action;
    const rawProfile=profiles.get(id)||null;
    const profile=rawProfile?.profile&&typeof rawProfile.profile==='object'&&!Array.isArray(rawProfile.profile)?clone(rawProfile.profile):{};
    const access=clone(accessByClient.get(id)||null);
    const activeAssignments=Object.freeze(clone(assignments.get(id)||[]));
    const coachNames=Object.freeze(activeAssignments.map((assignment)=>{
      const coach=coaches.get(String(assignment.coachUserId||''));
      return String(coach?.name||coach?.email||'').trim();
    }).filter(Boolean));
    return Object.freeze({
      id,
      name:String(x.name||x.nombre||'Persona'),
      email:String(profile.email||rawProfile?.email||access?.email||x.email||'').trim(),
      revision:Number(x.revision||0)||0,
      status:String(x.status||''),
      modality:String(x.modality||x.modalidad||profile.modality||''),
      profile:Object.freeze(profile),
      access,
      lifecycle:clone(life.get(id)||null),
      lifecycleStatus:String(life.get(id)?.status||x.status||''),
      serviceKind:experience.serviceKind,
      trainingServiceStatus:trainingServiceStatusFrom(x),
      assignments:activeAssignments,
      coachNames,
      primaryCoachName:coachNames[0]||null,
      experience,
      adaptiveExperience,
      nextAction,
    });
  }));
}
function recordId(value){return String(value??'').trim();}
function appointmentCoachId(item={}){return recordId(item.coachUserId??item.coach_user_id??item.coachId??item.coach_id??item.trainerUserId??item.trainer_user_id);}
function appointmentClientId(item={}){return recordId(item.clientId??item.client_id);}
function appointmentStart(item={}){return item.startAt??item.start_at??item.startsAt??item.starts_at??item.scheduledAt??item.scheduled_at??item.date??null;}
function appointmentSessionId(item={}){return recordId(item.sessionId??item.session_id??item.publishedSessionId??item.published_session_id);}
function dateTime(value){const parsed=value?new Date(value):null;return parsed&&!Number.isNaN(parsed.getTime())?parsed:null;}
function normalizeStatus(value){return String(value??'').trim().toLowerCase();}
function userRoles(user={}){
  const roles=Array.isArray(user?.roles)?user.roles:[];
  return new Set([user?.primaryRole,...roles].map((value)=>String(value??'').trim().toLowerCase()).filter(Boolean));
}
function isCoachUser(user={}){return userRoles(user).has('coach');}
const CLIENT_ACCESS_PRIORITY=Object.freeze({activo:0,invitacion_pendiente:1,suspendido:2,sin_acceso:3,revocado:4});
function clientAccessStatus(value){
  const status=normalizeStatus(value);
  return Object.hasOwn(CLIENT_ACCESS_PRIORITY,status)?status:(status||'sin_acceso');
}
function sortClientAccessRows(rows=[]){
  return [...rows].sort((a,b)=>{
    const left=CLIENT_ACCESS_PRIORITY[clientAccessStatus(a?.status)]??99;
    const right=CLIENT_ACCESS_PRIORITY[clientAccessStatus(b?.status)]??99;
    if(left!==right)return left-right;
    return String(b?.updatedAt||b?.updated_at||'').localeCompare(String(a?.updatedAt||a?.updated_at||''));
  });
}
function accessIntegrityIssue(code,detail={}){
  return Object.freeze({code,...detail});
}
export function buildAdminUser360({
  users=[],
  applicationRoles=[],
  clients=[],
  clientAccess=[],
  coachProfiles=[],
  assignments=[],
}={}){
  const orgUsers=(users||[]).map((user)=>Object.freeze(clone(user)));
  const orgUserIds=new Set(orgUsers.map((user)=>recordId(user?.userId||user?.id)).filter(Boolean));
  const clientById=new Map((clients||[]).map((client)=>[recordId(client?.id),client]));
  const coachById=new Map((coachProfiles||[]).map((coach)=>[recordId(coach?.userId||coach?.id),coach]));
  const rolesByUser=new Map();
  for(const role of applicationRoles||[]){
    if(role?.active!==true)continue;
    const userId=recordId(role?.userId||role?.user_id);
    const value=normalizeStatus(role?.role);
    if(!userId||!['client','coach','admin'].includes(value))continue;
    if(!rolesByUser.has(userId))rolesByUser.set(userId,new Set());
    rolesByUser.get(userId).add(value);
  }
  const accessByUser=new Map();
  const integrityIssues=[];
  for(const access of clientAccess||[]){
    const status=clientAccessStatus(access?.status);
    const authUserId=recordId(access?.authUserId??access?.auth_user_id);
    const clientId=recordId(access?.clientId??access?.client_id);
    if(status==='activo'&&!authUserId){
      integrityIssues.push(accessIntegrityIssue('ACTIVE_ACCESS_WITHOUT_AUTH_USER',{clientId,status}));
    }
    if(authUserId&&!orgUserIds.has(authUserId)){
      integrityIssues.push(accessIntegrityIssue('AUTH_USER_OUTSIDE_ORGANIZATION',{authUserId,clientId,status}));
    }
    if(authUserId){
      const list=accessByUser.get(authUserId)||[];
      list.push(access);
      accessByUser.set(authUserId,list);
    }
  }
  for(const [authUserId,rows] of accessByUser){
    if(rows.length>1){
      integrityIssues.push(accessIntegrityIssue('MULTIPLE_CLIENT_ACCESS_LINKS',{authUserId,count:rows.length}));
    }
  }
  const activeAssignments=(assignments||[]).filter((assignment)=>normalizeStatus(assignment?.status||'active')==='active');
  const rows=orgUsers.map((user)=>{
    const userId=recordId(user?.userId||user?.id);
    const roleSet=userRoles(user);
    for(const role of rolesByUser.get(userId)||[])roleSet.add(role);
    const roles=[...roleSet].filter((role)=>['client','coach','admin'].includes(role));
    const primaryRole=normalizeStatus(user?.primaryRole)||roles[0]||'';
    const linkedAccess=sortClientAccessRows(accessByUser.get(userId)||[]);
    const access=linkedAccess[0]||null;
    const clientId=recordId(access?.clientId??access?.client_id);
    const client=clientId?clientById.get(clientId)||null:null;
    const coach=coachById.get(userId)||null;
    const clientAssignments=clientId?activeAssignments.filter((assignment)=>recordId(assignment?.clientId)===clientId):[];
    const coachAssignments=roles.includes('coach')?activeAssignments.filter((assignment)=>recordId(assignment?.coachUserId)===userId):[];
    const assignedCoachNames=clientAssignments.map((assignment)=>{
      const item=coachById.get(recordId(assignment?.coachUserId));
      return String(item?.name||item?.email||'').trim();
    }).filter(Boolean);
    const authEmail=String(user?.email||'').trim();
    const contactEmail=String(access?.email||'').trim();
    const rowIssues=[];
    if(access&&clientId&&!client){
      rowIssues.push(accessIntegrityIssue('CLIENT_LINK_NOT_VISIBLE',{clientId}));
    }
    if(linkedAccess.length>1){
      rowIssues.push(accessIntegrityIssue('MULTIPLE_CLIENT_ACCESS_LINKS',{count:linkedAccess.length}));
    }
    return Object.freeze({
      ...clone(user),
      id:userId,
      userId,
      roles:Object.freeze(roles),
      primaryRole,
      authEmail,
      contactEmail,
      contactEmailDiffers:Boolean(contactEmail&&authEmail&&contactEmail.toLowerCase()!==authEmail.toLowerCase()),
      access:access?Object.freeze({
        id:recordId(access?.id),
        clientId,
        status:clientAccessStatus(access?.status),
        authLinked:Boolean(recordId(access?.authUserId??access?.auth_user_id)),
        invitationAttemptCount:Number(access?.invitationAttemptCount??access?.invitation_attempt_count??0)||0,
        invitationSentAt:access?.invitationSentAt??access?.invitation_sent_at??null,
        activatedAt:access?.activatedAt??access?.activated_at??null,
        updatedAt:access?.updatedAt??access?.updated_at??null,
      }):null,
      client:client?Object.freeze({
        id:clientId,
        name:String(client?.name||'Cliente'),
        modality:String(client?.modality||''),
        lifecycleStatus:String(client?.lifecycle?.status||client?.status||''),
      }):null,
      assignedCoachNames:Object.freeze([...new Set(assignedCoachNames)]),
      coach:coach?Object.freeze({
        name:String(coach?.name||user?.name||'Coach'),
        email:String(coach?.email||authEmail),
        status:String(coach?.status||user?.status||''),
        activeClientCount:coachAssignments.length,
      }):null,
      integrityIssues:Object.freeze(rowIssues),
    });
  }).sort((a,b)=>String(a.name||a.authEmail||'').localeCompare(String(b.name||b.authEmail||''),'es',{sensitivity:'base'}));
  const activeUsers=rows.filter((row)=>isActiveStatus(row.status)).length;
  const pendingInvitations=rows.filter((row)=>row.access?.status==='invitacion_pendiente').length;
  return Object.freeze({
    rows:Object.freeze(rows),
    integrityIssues:Object.freeze(integrityIssues),
    summary:Object.freeze({
      total:rows.length,
      activeUsers,
      pendingInvitations,
      integrityIssueCount:integrityIssues.length,
    }),
  });
}
function isBlockedStatus(value){return /suspend|block|inactive|inactivo|disabled|revoked/u.test(normalizeStatus(value));}
function isActiveStatus(value){return /active|activo|enabled|operational|operativo/u.test(normalizeStatus(value));}
function coachSubjects(coaches=[],users=[]){
  const profiles=new Map();
  for(const coach of coaches||[]){
    const id=recordId(coach?.userId||coach?.id);
    if(id)profiles.set(id,coach);
  }
  const coachUsers=new Map();
  for(const user of users||[]){
    const id=recordId(user?.userId||user?.id);
    if(id&&isCoachUser(user))coachUsers.set(id,user);
  }
  const ids=[...new Set([...profiles.keys(),...coachUsers.keys()])];
  return ids.map((coachId)=>Object.freeze({coachId,coach:profiles.get(coachId)||null,user:coachUsers.get(coachId)||null}));
}
export function buildCoach360Rows({coaches=[],users=[],clients=[],assignments=[],appointments=[],planningSessions=[],sessionExecutions=[],availability=null,timeZone='America/Santiago',now=new Date()}={}){
  const safeNow=dateTime(now)||new Date();
  const clientById=new Map((clients||[]).map((client)=>[recordId(client?.id),client]));
  const activeAssignments=(assignments||[]).filter((assignment)=>String(assignment?.status||'active').toLowerCase()==='active');
  const trainingAssignment=(assignment)=>{
    const client=clientById.get(recordId(assignment?.clientId));
    return trainingServiceActive(client);
  };
  return Object.freeze(coachSubjects(coaches,users).map(({coachId,coach,user})=>{
    const ownAssignments=activeAssignments.filter((assignment)=>recordId(assignment?.coachUserId)===coachId&&trainingAssignment(assignment));
    const clientIds=[...new Set(ownAssignments.map((assignment)=>recordId(assignment?.clientId)).filter(Boolean))];
    const clientIdSet=new Set(clientIds);
    const coachPlanningSessions=(planningSessions||[]).filter((session)=>clientIdSet.has(recordId(session?.clientId??session?.client_id))&&isCoachLaunchPlanningPublished(session));
    const coachExecutions=(sessionExecutions||[]).filter((execution)=>recordId(execution?.startedBy??execution?.started_by)===coachId);
    const coachClients=Object.freeze(clientIds.map((id)=>clientById.get(id)).filter(Boolean).map((client)=>Object.freeze({
      id:recordId(client.id),
      name:String(client.name||'Cliente'),
      email:String(client.email||''),
      status:String(client.lifecycle?.status||client.status||''),
      modality:String(client.modality||''),
      nextActionLabel:String(client.nextAction?.label||client.adaptiveExperience?.action?.label||'Seguimiento'),
    })));
    const sessions=(appointments||[])
      .filter((appointment)=>
        appointmentCoachId(appointment)===coachId&&
        clientIdSet.has(appointmentClientId(appointment))
      )
      .map((appointment)=>{
        const clientId=appointmentClientId(appointment);
        const client=clientById.get(clientId);
        const startAt=appointmentStart(appointment);
        const when=dateTime(startAt);
        return Object.freeze({
          id:recordId(appointment.id||appointment.sessionId||appointment.session_id),
          sessionId:appointmentSessionId(appointment),
          clientId,
          clientName:String(client?.name||appointment.clientName||appointment.client_name||'Cliente'),
          title:String(appointment.title||appointment.name||'Entrenamiento'),
          startAt:startAt==null?'':String(startAt),
          timestamp:when?.getTime()??null,
          status:String(appointment.status||''),
          modality:String(appointment.modality||appointment.modalidad||''),
          location:String(appointment.location||appointment.ubicacion||''),
        });
      })
      .sort((a,b)=>(a.timestamp??Number.MAX_SAFE_INTEGER)-(b.timestamp??Number.MAX_SAFE_INTEGER));
    const upcomingSessions=Object.freeze(sessions.filter((session)=>session.timestamp!=null&&session.timestamp>=safeNow.getTime()&&!/cancel/i.test(session.status)).slice(0,8));
    const recentSessions=Object.freeze([...sessions].filter((session)=>session.timestamp!=null&&session.timestamp<safeNow.getTime()).sort((a,b)=>(b.timestamp??0)-(a.timestamp??0)).slice(0,6));
    const {capacityHours,assignedHours,loadPercent}=coachCapacityEvidence(coach);
    const weeklyCapacity=buildCoachWeeklyCapacity({coachId,availability,appointments,now:safeNow,timeZone});
    const launchJourney=deriveCoachLaunchJourney({coach,user,assignments:ownAssignments,planningSessions:coachPlanningSessions,sessionExecutions:coachExecutions});
    return Object.freeze({
      id:recordId(coach?.id||user?.id||coachId),
      coachId,
      name:String(coach?.name||user?.name||coach?.email||user?.email||'Coach'),
      email:String(coach?.email||user?.email||''),
      status:launchJourney.displayStatus,
      accountStatus:String(user?.status||coach?.status||''),
      launchJourney,
      capacityHours,
      assignedHours,
      loadPercent,
      weeklyCapacity,
      availabilityEditable:Boolean(user&&isCoachUser(user)&&isActiveStatus(user.status)),
      clientCount:coachClients.length,
      clients:coachClients,
      upcomingSessions,
      recentSessions,
      upcomingCount:upcomingSessions.length,
      completedCount:sessions.filter((session)=>/complet|realiz|done/i.test(session.status)).length,
      nextSession:upcomingSessions[0]||null,
      assignmentCount:ownAssignments.length,
    });
  }).sort((a,b)=>a.name.localeCompare(b.name,'es',{sensitivity:'base'})));
}
export function augmentAdminShellViewModel(vm,state){
  if(vm?.mode!=='authenticated'||vm?.identity?.role!=='admin')return vm;
  const preferenceScope=String(vm?.identity?.id||state?.identity?.id||'');
  const contextual=/^admin-(?:expediente|iri|informes|notas)$/u.test(String(vm?.activeArea||''));
  return Object.freeze({
    ...vm,
    selectedClient:contextual?vm.selectedClient:null,
    clientOptions:Object.freeze([]),
    canChangeClient:false,
    experiencePreferences:readIberfitExperiencePreferences(preferenceScope),
    admin:Object.freeze({
      available:state?.admin?.available===true,
      reason:state?.admin?.reason||null,
      organization:clone(state?.admin?.organization||null),
      summary:clone(state?.admin?.summary||{}),
    }),
  });
}
export function createAdminRouteViewModel(base,shellVm,state){const role=String(shellVm?.identity?.role||state?.identity?.role||'');const area=String(shellVm?.activeArea||state?.activeArea||'');if(role!=='admin'||!area.startsWith('admin-'))return base;if(state?.admin?.available!==true)return Object.freeze({...base,admin:true,kind:'admin-unavailable',reason:state?.admin?.reason||'backend_unavailable'});if(!routeAllowedForAdmin(state.admin,area))return Object.freeze({...base,admin:true,kind:'admin-forbidden'});const common={...base,admin:true,area,currentUserId:String(shellVm?.identity?.id||state?.identity?.id||''),organization:clone(state.admin.organization),summary:clone(state.admin.summary),analytics:clone(state.admin.analytics),canOpenAgenda:routeAllowedForAdmin(state.admin,'admin-agenda')};
  if(area==='admin-inicio'){
    const clients=clientRows(state);
    const coaches=Object.freeze(clone(adminCollection(state,'coachProfiles')));
    const tasks=Object.freeze(clone(adminCollection(state,'operationalTasks')));
    const operations=deriveAdminOperationsTriage({
      tasks,users:adminCollection(state,'organizationUsers'),
      now:state?.admin?.serverTime||state?.hydration?.serverTime||new Date(),
      timeZone:state?.admin?.organization?.timezone||'America/Santiago',
    });
    return Object.freeze({...common,kind:'admin-inicio',clients,coaches,
      tasks:Object.freeze(operations.open.slice(0,12).map((item)=>item.task)),
      operationTriage:operations,
      audit:Object.freeze(clone(adminCollection(state,'auditEvents').slice(0,12))),
      commandCenter:deriveAdminCommandCenter({clients,coaches,tasks,operationTriage:operations,availability:state.collections?.coachAvailability||[],appointments:state.collections?.appointments||[],now:state.admin.serverTime||state.hydration?.serverTime||new Date(),timeZone:state.admin.organization?.timezone||'America/Santiago'})});
  }
  if(area==='admin-usuarios'){
    const users=Object.freeze(clone(adminCollection(state,'organizationUsers')));
    const applicationRoles=Object.freeze(clone(adminCollection(state,'applicationRoles')));
    const user360=buildAdminUser360({
      users,
      applicationRoles,
      clients:clientRows(state),
      clientAccess:clone(state.collections?.clientAccess||[]),
      coachProfiles:clone(adminCollection(state,'coachProfiles')),
      assignments:clone(adminCollection(state,'coachClientAssignments')),
    });
    return Object.freeze({...common,kind:'admin-usuarios',users:user360.rows,roles:applicationRoles,user360Summary:user360.summary,accessIntegrityIssues:user360.integrityIssues,canManageStatus:adminCan(state.admin,ADMIN_CAPABILITIES.USER_MANAGE_STATUS),canManageRoles:adminCan(state.admin,ADMIN_CAPABILITIES.ROLE_MANAGE)});
  }
  if(area==='admin-equipo'){
    const coaches=Object.freeze(clone(adminCollection(state,'coachProfiles')));
    const users=Object.freeze(clone(adminCollection(state,'organizationUsers')));
    const clients=clientRows(state);
    const coachById=new Map(coaches.map((coach)=>[String(coach.userId||coach.id),coach]));
    const userById=new Map(users.map((user)=>[String(user.userId||user.id),user]));
    const clientById=new Map(clients.map((client)=>[String(client.id),client]));
    const rawAssignments=Object.freeze(clone(adminCollection(state,'coachClientAssignments')));
    const assignments=Object.freeze(rawAssignments.map((assignment)=>Object.freeze({
      ...assignment,
      coachName:String(coachById.get(String(assignment.coachUserId||''))?.name||coachById.get(String(assignment.coachUserId||''))?.email||userById.get(String(assignment.coachUserId||''))?.name||userById.get(String(assignment.coachUserId||''))?.email||'Coach'),
      clientName:String(clientById.get(String(assignment.clientId||''))?.name||'Cliente'),
    })));
    const rawNow=state?.admin?.serverTime||state?.hydration?.serverTime||new Date();
    const coachProfiles360=buildCoach360Rows({coaches,users,clients,assignments:rawAssignments,appointments:clone(state.collections?.appointments||[]),planningSessions:clone(state.collections?.sessions||[]),sessionExecutions:clone(state.collections?.sessionExecutions||[]),availability:clone(state.collections?.coachAvailability||[]),timeZone:state.admin.organization?.timezone||'America/Santiago',now:rawNow});
    return Object.freeze({...common,kind:'admin-equipo',coaches,coachProfiles360,assignments,clients,canManage:adminCan(state.admin,ADMIN_CAPABILITIES.ASSIGNMENT_MANAGE),canManageAvailability:canWriteCoachAvailability(state.admin),availabilityWritePending:adminCan(state.admin,ADMIN_CAPABILITIES.APPOINTMENT_MANAGE_GLOBAL)&&!canWriteCoachAvailability(state.admin)});
  }
  if(area==='admin-clientes')return Object.freeze({...common,kind:'admin-clientes',serverTime:state.admin.serverTime,leads:Object.freeze(clone(adminCollection(state,'leads'))),clients:clientRows(state),coaches:Object.freeze(clone(adminCollection(state,'coachProfiles'))),canManage:adminCan(state.admin,ADMIN_CAPABILITIES.CLIENT_LIFECYCLE_MANAGE)});
  if(area==='admin-agenda'){
    // Agenda already owns the organization-wide, authorized collections; resolve
    // human labels here without adding network calls or exposing extra client fields.
    const coaches=Object.freeze(clone(adminCollection(state,'coachProfiles')));
    const clientsById=new Map((state.collections?.clients||[]).map((client)=>[
      recordId(client?.id),String(client?.name||client?.nombre||'').trim(),
    ]));
    const coachesById=new Map(coaches.map((coach)=>[
      recordId(coach?.userId||coach?.id),String(coach?.name||coach?.email||'').trim(),
    ]));
    const appointments=Object.freeze((state.collections?.appointments||[]).map((item)=>Object.freeze({
      ...clone(item),
      clientName:clientsById.get(appointmentClientId(item))||String(item?.clientName||item?.client_name||'').trim(),
      coachName:coachesById.get(appointmentCoachId(item))||String(item?.coachName||item?.coach_name||'').trim(),
    })));
    return Object.freeze({...common,kind:'admin-agenda',appointments,coaches});
  }
  if(area==='admin-operaciones'){
    const tasks=Object.freeze(clone(adminCollection(state,'operationalTasks')));
    const operationTriage=deriveAdminOperationsTriage({
      tasks,users:adminCollection(state,'organizationUsers'),
      now:state?.admin?.serverTime||state?.hydration?.serverTime||new Date(),
      timeZone:state?.admin?.organization?.timezone||'America/Santiago',
    });
    return Object.freeze({...common,kind:'admin-operaciones',tasks,operationTriage,
      canManage:adminCan(state.admin,ADMIN_CAPABILITIES.OPERATION_MANAGE)});
  }
  if(area==='admin-comunicacion')return Object.freeze({...common,kind:'admin-comunicacion',templates:Object.freeze(clone(adminCollection(state,'notificationTemplates'))),deliveries:Object.freeze(clone(adminCollection(state,'notificationDeliveries'))),canManage:adminCan(state.admin,ADMIN_CAPABILITIES.MESSAGE_MANAGE_TEMPLATES)});
  if(area==='admin-automatizaciones')return Object.freeze({...common,kind:'admin-automatizaciones',rules:Object.freeze(clone(adminCollection(state,'automationRules'))),canManage:adminCan(state.admin,ADMIN_CAPABILITIES.AUTOMATION_MANAGE)});
  if(area==='admin-analitica'){const clients=clientRows(state);return Object.freeze({...common,kind:'admin-analitica',clients,appointments:Object.freeze(clone(state.collections?.appointments||[])),businessReport:buildBusinessReport(state,clients)});}
  if(area==='admin-auditoria'){
    const events=Object.freeze(clone(adminCollection(state,'auditEvents')));
    const auditTimeline=deriveAdminAuditTimeline({
      events,
      users:adminCollection(state,'organizationUsers'),
      clients:state.collections?.clients||[],
      coaches:adminCollection(state,'coachProfiles'),
      tasks:adminCollection(state,'operationalTasks'),
      timeZone:state.admin.organization?.timezone||'America/Santiago',
      locale:state.admin.organization?.locale||'es-CL',
    });
    return Object.freeze({...common,kind:'admin-auditoria',events,auditTimeline});
  }
  if(area==='admin-configuracion')return Object.freeze({...common,kind:'admin-configuracion',experiencePreferences:readIberfitExperiencePreferences(common.currentUserId),canManage:adminCan(state.admin,ADMIN_CAPABILITIES.ORGANIZATION_SETTINGS_MANAGE)});
  return Object.freeze({...common,kind:'admin-forbidden'});
}
