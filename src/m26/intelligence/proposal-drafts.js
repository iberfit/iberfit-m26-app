import {createM26Id} from '../platform/id.js';
import {unambiguousTrainingRecordOwner} from '../domain/training-operational-truth.js';
import {trainingServiceActive} from '../domain/training-service.js';
import {importAiProposalAsDraft} from '../workflows/session-builder.js';

const PREFIX='proposal-session-';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function proposalDraftScope(id){
 if(!UUID.test(String(id||'')))throw new Error('M26_PROPOSAL_DRAFT_SCOPE_INVALID');
 return PREFIX+id;
}
export function isProposalDraftScope(scope){return typeof scope==='string'&&scope.startsWith(PREFIX)&&UUID.test(scope.slice(PREFIX.length));}
export function proposalDraftError(code,message){return Object.assign(new Error(code),{userMessage:message});}
export function assertProposalWorkspace(state,{actorId,clientId,area='inteligencia',requireActive=true}={}){
 const identity=state?.identity||{};
 const client=(state?.collections?.clients||[]).find(x=>x?.id===clientId);
 if(!actorId||identity.id!==actorId||!['coach','admin'].includes(identity.role)||!clientId||state.selectedClientId!==clientId||!client||(area&&state.activeArea!==area))throw proposalDraftError('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED','El expediente o la cuenta han cambiado. Vuelve a abrir Inteligencia para continuar.');
 if(requireActive&&!trainingServiceActive(client))throw proposalDraftError('M26_TRAINING_SERVICE_NOT_ACTIVE','El servicio de entrenamiento no está activo. La propuesta no se ha transferido.');
}
function validRecord(record,actorId,clientId){return record?.ownerId===actorId&&record.clientId===clientId&&isProposalDraftScope(record.scope)&&record.value?.draft?.clientId===clientId&&UUID.test(String(record.value.draft.id||''))&&record.value.draft.status==='draft'&&Array.isArray(record.value.draft.blocks)&&record.value.context&&typeof record.value.context==='object'&&!Array.isArray(record.value.context);}
// Session identifiers are global. An occupied identity is not safe to reuse,
// even when its owner or envelope is contradictory. This is not proof of publication.
function sessionFields(record,keys){return [record,record?.body].filter(row=>row&&typeof row==='object'&&!Array.isArray(row)).flatMap(row=>keys.map(key=>row[key])).filter(value=>value!==undefined&&value!==null&&value!=='');}
function sessionIdentityRows(state,id){return id?(state?.collections?.sessions||[]).filter(row=>sessionFields(row,['id','sessionId','session_id']).some(value=>typeof value==='string'&&value.trim().toLowerCase()===String(id).toLowerCase())):[];}
export function proposalDraftAlreadyPublished(state,record){return sessionIdentityRows(state,record?.value?.draft?.id).length>0;}
export function assertNewProposalPublication(state,draft){
 if(sessionIdentityRows(state,draft?.id).length)throw new Error('M26_PROPOSAL_PUBLICATION_OCCUPIED');
}
const PUBLICATION_STATES=new Set(['publicada','published','publicado','disponible']);
export function proposalPublicationVisible(state,draft){
 const rows=sessionIdentityRows(state,draft?.id);
 return Boolean(draft?.clientId&&rows.length&&rows.every(row=>{
  const ids=sessionFields(row,['id','sessionId','session_id']);
  const statuses=sessionFields(row,['status']);
  const visibility=sessionFields(row,['visibleToClient','visible_to_client','clientVisible','client_visible','publishedToClient','published_to_client']);
  return ids.every(id=>typeof id==='string'&&id.trim().toLowerCase()===String(draft.id).toLowerCase())&&unambiguousTrainingRecordOwner(row)===draft.clientId&&statuses.length>0&&statuses.every(status=>PUBLICATION_STATES.has(String(status).trim().toLowerCase()))&&visibility.every(value=>value===true||value==='true'||value===1||value==='1');
 }));
}
export async function listLocalProposalDrafts({repository,actorId,clientId,state}){
 const rows=await repository.list(clientId);
 return rows.filter(x=>validRecord(x,actorId,clientId)&&!proposalDraftAlreadyPublished(state,x)).sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt))).map(x=>({scope:x.scope,title:String(x.value.draft.title||'Propuesta de entrenamiento'),durationMinutes:x.value.draft.durationMinutes,updatedAt:x.updatedAt}));
}
export async function createLocalProposalDraft({repository,actorId,clientId,proposal,catalog,assertCurrent}){
 assertCurrent();
 if(proposal?.clientId!==clientId||proposal.status!=='proposal'||proposal.coachApproved!==false)throw new Error('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED');
 const draft=importAiProposalAsDraft(proposal,catalog);draft.deliveryModality=null;
 // The proposal's private reasoning stays in the local envelope, never in the publication payload.
 const context=structuredClone({estimatedMinutes:proposal.estimatedMinutes,warmup:proposal.warmup,cooldown:proposal.cooldown,rationale:{equipment:proposal.rationale?.equipment,contextPlan:proposal.rationale?.contextPlan},coachQuestion:proposal.coachQuestion||'',contextWarnings:proposal.contextWarnings||[]});
 // One key per proposal, not the single synchronized session-builder slot.
 // Using the proposal id also prevents a repeated click from creating duplicates.
 const scope=proposalDraftScope(proposal.proposalId);
 const record=await repository.saveIfEqual(clientId,scope,undefined,{draft,context});
 assertCurrent();
 if(!validRecord(record,actorId,clientId))throw new Error('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED');
 return record;
}
export async function recoverLocalProposalDraft({repository,actorId,clientId,scope,state,assertCurrent}){
 assertCurrent();if(!isProposalDraftScope(scope))throw new Error('M26_PROPOSAL_DRAFT_SCOPE_INVALID');
 const record=await repository.load(clientId,scope);assertCurrent();
 if(!validRecord(record,actorId,clientId)||proposalDraftAlreadyPublished(state(),record))throw proposalDraftError('M26_PROPOSAL_DRAFT_UNAVAILABLE','Este borrador ya no está disponible. Actualiza la lista de propuestas guardadas.');
 return record;
}
export async function updateLocalProposalDraft({repository,record,draft,assertCurrent}){
 assertCurrent();if(!validRecord(record,record?.ownerId,record?.clientId)||draft?.clientId!==record.clientId||draft.status!=='draft')throw new Error('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED');
 const next=await repository.saveIfEqual(record.clientId,record.scope,record,{draft:structuredClone(draft),context:record.value.context});
 // Caller retains the returned exact baseline, even when a later scope check fails.
 return next;
}
// Explicit recovery creates a new publication identity; neither version is overwritten.
export async function copyLocalProposalDraft({repository,record,draft,state,assertCurrent}){
 assertCurrent();
 if(!validRecord(record,record?.ownerId,record?.clientId)||draft?.clientId!==record.clientId||draft.status!=='draft'||!UUID.test(String(draft.id||''))||!Array.isArray(draft.blocks))throw new Error('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED');
 if(proposalDraftAlreadyPublished(state(),record)||proposalDraftAlreadyPublished(state(),{...record,value:{draft}}))throw new Error('M35_SESSION_CONFIRM_NOT_VISIBLE');
 const original=JSON.stringify(draft),copy=structuredClone(draft);
 copy.id=createM26Id();copy.revision=0;copy.previewAccepted=false;
 // Retain editing context, but give each block its own independent identity.
 for(const block of copy.blocks){const previous=block.id;block.id=createM26Id();if(copy.activeGroupId===previous)copy.activeGroupId=block.id;}
 const scope=proposalDraftScope(copy.id);
 const saved=await repository.saveIfEqual(record.clientId,scope,undefined,{draft:copy,context:structuredClone(record.value.context)});
 assertCurrent();
 if(!validRecord(saved,record.ownerId,record.clientId)||saved.scope!==scope||JSON.stringify(draft)!==original)throw new Error('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED');
 return saved;
}
export async function removeLocalProposalDraft({repository,record,assertCurrent}){
 assertCurrent();if(!validRecord(record,record?.ownerId,record?.clientId))throw new Error('M26_PROPOSAL_DRAFT_CONTEXT_CHANGED');
 return repository.removeIfEqual(record.clientId,record.scope,record);
}

// Publication ACK may advance the in-memory revision. A different payload is
// never allowed to inherit the receipt or delete its saved proposal record.
export function proposalPublicationIntent(draft){
 if(!draft?.id||!draft.clientId)return null;
 const copy=structuredClone(draft);delete copy.revision;
 return Object.freeze({id:draft.id,clientId:draft.clientId,revision:Number(draft.revision||0),content:JSON.stringify(copy)});
}
export function proposalPublicationMatches(intent,draft,ack){
 if(!intent||ack?.ok!==true||!['ack','already_applied'].includes(String(ack.kind||ack.response?.kind||'').toLowerCase()))return false;
 const actual=proposalPublicationIntent(draft),remote=Number(ack.response?.remoteRevision??ack.response?.revision??intent.revision);
 return Boolean(actual&&actual.id===intent.id&&actual.clientId===intent.clientId&&actual.content===intent.content&&Number.isSafeInteger(remote)&&remote>=intent.revision&&actual.revision===remote);
}
