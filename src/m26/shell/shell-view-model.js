import {augmentAdminShellViewModel} from '../admin/view-model.js';
import {deriveRoleWorkContinuation} from '../experience/journey-continuity.js';
import {filterAdminMediaReviewNavigation,initialAreaFromPath} from '../admin/media-review.js';
import {augmentRc39ShellViewModel} from '../rc39/view-model.js';
import {normalizeAuthorizedRoles,canSwitchApplication,requiresRoleChoice} from '../rc39/multi-role.js';
import { metricPresentation, selectedClient } from '../production-state.js';
import { areaDefinition, navigationForRole } from './navigation.js';
import { resolveM26Route } from './route-guard.js';
import { assertKnownRole, isCoachRole, roleLabel } from './role-policy.js';
import {clientModalityLabel} from '../domain/modality.js';
import {hasTrainingService,trainingServiceStatusFrom} from '../domain/training-service.js';
import {
  getIberfitLanguage,
  getIberfitLocale,
  iberfitLanguageOptions,
  iberfitLocaleOptions,
} from '../ui/i18n.js';

function clone(value) {
  return value == null ? value : structuredClone(value);
}

function compactClient(client) {
  if (!client) return null;
  return {
    id: client.id,
    name: client.name || 'Cliente sin nombre',
    modality: clientModalityLabel(client.modality || client.modalidad),
    status: client.status || client.estado || null,
    trainingServiceStatus: trainingServiceStatusFrom(client),
  };
}

function operationalStatus(state) {
  const pending = state.pendingOperations?.length || 0;
  const conflicts = state.conflicts?.length || 0;
  const rejected = state.rejectedOperations?.length || 0;
  const kind = conflicts > 0 ? 'conflict' : rejected > 0 ? 'attention' : pending > 0 ? 'pending' : 'clear';
  return Object.freeze({ pending, conflicts, rejected, kind });
}
function filterNavigation(nav,allowed){
  const keep=(items)=>Object.freeze((items||[]).filter((item)=>allowed.has(item.key)));
  return Object.freeze({
    role:nav.role,
    primary:keep(nav.primary),
    context:keep(nav.context),
    tools:keep(nav.tools),
    mobile:keep(nav.mobile),
  });
}
function serviceAwareNavigation(baseNavigation,{role,selected}={}){
  if(!selected||hasTrainingService(selected))return baseNavigation;
  if(role==='client'){
    return filterNavigation(baseNavigation,new Set(['hoy','informes','mensajes','ajustes']));
  }
  if(role==='coach'){
    return filterNavigation(baseNavigation,new Set(['hoy','clientes','agenda','biblioteca','expediente','iri','informes','notas','mensajes','ajustes','verificacion']));
  }
  return baseNavigation;
}

function clientOptions(state, role) {
  const clients = state.collections?.clients || [];
  if (role === 'client') {
    return clients
      .filter((client) => client.id === state.identity?.clientId)
      .map(compactClient);
  }
  return clients.map(compactClient);
}

export function shellRouteRequest(state,locationLike=globalThis.location){
  const active=String(state?.activeArea||'').trim();
  const pathArea=initialAreaFromPath(locationLike?.pathname);
  const role=String(state?.identity?.role||'').trim().toLowerCase();
  if(role==='admin'&&pathArea&&['','admin-inicio','hoy','acceso'].includes(active))return pathArea;
  return active||undefined;
}

function createShellViewModelBase(state) {
  const route = resolveM26Route(state,shellRouteRequest(state));
  if (route.area === 'acceso') {
    return Object.freeze({
      mode: 'access',
      route,
      title: 'Acceso IBERFIT',
      subtitle: 'Identidad y permisos requeridos',
      hydration: clone(state?.hydration || { status: 'idle', error: null }),
    });
  }

  const role = assertKnownRole(state.identity.role);
  const baseNavigation = navigationForRole(role);
  const selected = role === 'client'
    ? (state.collections?.clients || []).find((client) => client.id === state.identity.clientId) || null
    : selectedClient(state);
  const roleNavigation = role==='admin'
    ?filterAdminMediaReviewNavigation(baseNavigation,state)
    :baseNavigation;
  const navigation=serviceAwareNavigation(roleNavigation,{role,selected});
  const definition = areaDefinition(route.area);
  const metrics = state.metrics || {};
  const language=getIberfitLanguage();
  const locale=getIberfitLocale(language);

  return Object.freeze({
    mode: 'authenticated',
    route,
    identity: Object.freeze({
      id: state.identity.id,
      clientId:role==='client'?String(state.identity.clientId||selected?.id||''):null,
      name: state.identity.name || state.identity.displayName || roleLabel(role),
      email: state.identity.email || '',
      role,
      roleLabel: roleLabel(role),
    }),
    navigation,
    activeArea: route.area,
    page: Object.freeze({
      title: definition?.title || 'IBERFIT',
      label: definition?.label || 'IBERFIT',
      scope: definition?.scope || 'global',
    }),
    language,
    locale,
    languageOptions:Object.freeze(iberfitLanguageOptions().map((item)=>Object.freeze({...item}))),
    localeOptions:Object.freeze(iberfitLocaleOptions(language).map((item)=>Object.freeze({...item}))),
    selectedClient: compactClient(selected),
    clientOptions: Object.freeze(clientOptions(state, role)),
    canChangeClient: isCoachRole(role),
    canary: clone(state.canary),
    environment: state.environment || null,
    hydration: clone(state.hydration),
    operations: operationalStatus(state),
    metrics: Object.freeze({
      checkin: metricPresentation(metrics.checkin),
      progress: metricPresentation(metrics.progress),
      iri: metricPresentation(metrics.iri),
    }),
  });
}

function projectApplicationAccessToShell(vm,state){
  if(!vm||vm.mode!=='authenticated')return vm;
  const access=state?.applicationAccess&&typeof state.applicationAccess==='object'
    ?state.applicationAccess
    :{};
  const authorizedRoles=normalizeAuthorizedRoles({
    ...access,
    role:state?.identity?.role||vm?.identity?.role,
  });
  const identity=Object.freeze({...vm.identity,authorizedRoles});
  const policy={...access,role:identity.role,authorizedRoles};
  return Object.freeze({
    ...vm,
    identity,
    canSwitchApplication:canSwitchApplication(policy),
    needsRoleChoice:requiresRoleChoice(policy),
  });
}

/* M26_RC39_SHELL_VIEW_MODEL_WRAPPER */
export function createShellViewModel(state){
  const rc39=augmentRc39ShellViewModel(createShellViewModelBase(state),state);
  const admin=augmentAdminShellViewModel(rc39,state);
  const authorized=projectApplicationAccessToShell(admin,state);
  // Client routes already render a context-aware primary CTA. Do not calculate
  // another expensive Client health summary in the synchronous shell render.
  const workContinuation=authorized?.identity?.role==='client'
    ?null:deriveRoleWorkContinuation(authorized,state);
  return workContinuation?Object.freeze({...authorized,workContinuation}):authorized;
}
