import {actionOutcomeEntities,matchesAcknowledgedActionPatch,matchesSupersededAcknowledgedActionPatch} from '../intelligence/action-outcome.js';
import { engagementCapabilities } from './activity-capabilities.js';
import { validatedRuntimeRegistry } from '../command-catalog.js';
import { buildCheckinRegisterCommand,buildCheckinVoidCommand,buildHabitDefineCommand,buildHabitLogCommand,buildHabitArchiveCommand,buildPrivateNoteCreateCommand,buildPrivateNoteUpdateCommand,buildPrivateNoteArchiveCommand,buildCommercialRenewalCommand,buildActionTrackingCommand,buildActionOutcomeCommand } from './command-builders.js';

function roleAllowed(role,allowed){const normalized=String(role||'').toLowerCase()==='client'?'cliente':String(role||'').toLowerCase();if(!allowed.includes(normalized))throw new Error('M26_ENGAGEMENT_ROLE_FORBIDDEN');}
export function createEngagementCommandService({commandBus,installedRegistry=[],getRole=()=>null,isOnline=()=>true}={}){
  if(!commandBus?.execute||!commandBus?.enqueue)throw new Error('M26_ENGAGEMENT_COMMAND_BUS_REQUIRED');const runtime=validatedRuntimeRegistry(installedRegistry);if(!runtime.base.ok)throw new Error('M26_BASE_COMMAND_REGISTRY_INVALID');const registry=runtime.registry;const capabilities=engagementCapabilities(registry);const options=()=>({registry,role:getRole()});
  function requireFeature(feature){if(!capabilities[feature]?.ready)throw new Error(`M26_ENGAGEMENT_BACKEND_REQUIRED:${capabilities[feature]?.missing?.join(',')||feature}`);}
  async function submit(command,{offlineAllowed=false}={}){if(!isOnline()){if(offlineAllowed)return commandBus.enqueue(command);throw new Error('M26_ENGAGEMENT_ONLINE_REQUIRED');}return commandBus.execute(command);}
  return Object.freeze({
    capabilities,runtimeRegistry:registry,
    async registerCheckin(input){requireFeature('checkins');roleAllowed(getRole(),['admin','coach','cliente']);return submit(buildCheckinRegisterCommand(input,options()),{offlineAllowed:true});},
    async voidCheckin(input){requireFeature('checkins');roleAllowed(getRole(),['admin','coach']);return submit(buildCheckinVoidCommand(input,options()));},
    async defineHabit(input){requireFeature('habits');roleAllowed(getRole(),['admin','coach']);return submit(buildHabitDefineCommand(input,options()));},
    async registerHabit(input){requireFeature('habits');roleAllowed(getRole(),['admin','coach','cliente']);return submit(buildHabitLogCommand(input,options()),{offlineAllowed:true});},
    async archiveHabit(input){requireFeature('habits');roleAllowed(getRole(),['admin','coach']);return submit(buildHabitArchiveCommand(input,options()));},
    async createPrivateNote(input){requireFeature('privateNotes');roleAllowed(getRole(),['admin','coach']);if(!isOnline())throw new Error('M26_PRIVATE_NOTE_ONLINE_REQUIRED');return submit(buildPrivateNoteCreateCommand(input,options()));},
    async updatePrivateNote(input){requireFeature('privateNotes');roleAllowed(getRole(),['admin','coach']);if(!isOnline())throw new Error('M26_PRIVATE_NOTE_ONLINE_REQUIRED');return submit(buildPrivateNoteUpdateCommand(input,options()));},
    async archivePrivateNote(input){requireFeature('privateNotes');roleAllowed(getRole(),['admin','coach']);if(!isOnline())throw new Error('M26_PRIVATE_NOTE_ONLINE_REQUIRED');return submit(buildPrivateNoteArchiveCommand(input,options()));},
    async recordCommercialRenewal(input){requireFeature('commercialRenewals');roleAllowed(getRole(),['admin','coach']);if(!isOnline())throw new Error('M26_RENEWAL_ONLINE_REQUIRED');return submit(buildCommercialRenewalCommand(input,options()));},
    async verifyActionReceipts({clientId,records,operationId=null,allowSuperseded=false}={}){
      requireFeature('actionOutcomeTracking');roleAllowed(getRole(),['admin','coach']);
      if(typeof commandBus.reconcileActionReceipts!=='function')return {verified:0,unverified:0};
      const byId=new Map(actionOutcomeEntities(records,clientId).map(item=>[item.id,item]));
      return commandBus.reconcileActionReceipts({clientId,operationId,matches:(command,revision)=>matchesAcknowledgedActionPatch(byId.get(command.entityId),command,revision),matchesSuperseded:allowSuperseded===true&&operationId===null?(command,revision)=>matchesSupersededAcknowledgedActionPatch(byId.get(command.entityId),command,revision,records):null});
    },
    async recoverActionTracking(input){
      requireFeature('actionOutcomeTracking');roleAllowed(getRole(),['admin','coach']);
      return typeof commandBus.recoverActionOperation==='function'?commandBus.recoverActionOperation(buildActionTrackingCommand(input,options())):null;
    },
    async recoverActionOutcome(input){
      requireFeature('actionOutcomeTracking');roleAllowed(getRole(),['admin','coach']);
      return typeof commandBus.recoverActionOperation==='function'?commandBus.recoverActionOperation(buildActionOutcomeCommand(input,options())):null;
    },
    async recordActionTracking(input){
      requireFeature('actionOutcomeTracking');roleAllowed(getRole(),['admin','coach']);if(!isOnline())throw new Error('M26_ACTION_TRACKING_ONLINE_REQUIRED');
      const command=buildActionTrackingCommand(input,options());
      // The repository is scoped to the authenticated owner. Never create a
      // second decision for this client while a prior create is still pending.
      if(typeof commandBus.pending==='function'){
        const unresolved=await commandBus.pending();
        if(unresolved.some(item=>item.type===command.type&&item.entityType===command.entityType&&item.clientId===command.clientId&&item.status==='pending'&&item.operationId!==command.operationId))throw new Error('M26_ACTION_TRACKING_PENDING');
      }
      return submit(command);
    },
    async recordActionOutcome(input){
      requireFeature('actionOutcomeTracking');roleAllowed(getRole(),['admin','coach']);if(!isOnline())throw new Error('M26_ACTION_OUTCOME_ONLINE_REQUIRED');
      const command=buildActionOutcomeCommand(input,options());
      if(typeof commandBus.pending==='function'){
        const unresolved=await commandBus.pending();
        if(unresolved.some(item=>item.entityType===command.entityType&&item.clientId===command.clientId&&item.entityId===command.entityId&&['ACCION_SEGUIMIENTO_REGISTRAR','ACCION_RESULTADO_REGISTRAR'].includes(item.type)&&item.status==='pending'&&item.operationId!==command.operationId))throw new Error('M26_ACTION_OUTCOME_PENDING');
      }
      return submit(command);
    },
  });
}
