import {createHash} from 'node:crypto';
import previousRetainedHistory from './m43-qa-retained-history-v12.json' with {type:'json'};
import retainedHistory from './m43-qa-retained-history-v13.json' with {type:'json'};
/**
 * M43 QA-only acceptance controls. Never relax Coach/Client server authorization.
 * Observe the existing synthetic fixture, do not mutate or delete prior history.
 */
export const M43_SYNTHETIC_SESSION_LIMIT=150;
const MARKER='IBERFIT QA M43';
const RETAINED_HISTORY_DIGESTS=new Set(retainedHistory.sha256EntityScopeRevisionAndTitle);
if(retainedHistory.schema!=='iberfit.qa.m43.retained-historical-v13'||retainedHistory.parentLedger!=='m43-qa-retained-history-v12.json'||retainedHistory.parentBlobSha!=='13527ac00abec618f717607b15d89521d4b970fe'||retainedHistory.frozenBeforeUtc!=='2026-12-21T00:36:00Z'||retainedHistory.qaOnly!==true||retainedHistory.sourceProject!=='gjztkdwfmunnzhtvxrsu'
  ||retainedHistory.mode!=='logical_retention_only_no_database_mutation'
  ||RETAINED_HISTORY_DIGESTS.size!==1204 || retainedHistory.newlyVerifiedCompleteSessions!==33
  ||previousRetainedHistory.sha256EntityScopeRevisionAndTitle.length!==1171
  ||previousRetainedHistory.sha256EntityScopeRevisionAndTitle.some(d=>!RETAINED_HISTORY_DIGESTS.has(d))
  ||RETAINED_HISTORY_DIGESTS.size!==retainedHistory.sha256EntityScopeRevisionAndTitle.length
  ||[...RETAINED_HISTORY_DIGESTS].some(d=>!/^[a-f0-9]{64}$/u.test(d)))
  throw Error('M43_RETENTION_CHECKPOINT_INVALID');

// V14 supplemental frozen evidence, QA-only. Verified writer/browser/aggregate jobs:
// 51803846902: 160153114203 / 160155302127 / 160159555625
// 51808403085: 160168092379 / 160172862824 / 160174562667
// Exact terminal fingerprints observed in QA on 2026-12-25; no row mutations.
const verifiedV14=[
  "24ae57572008643e08590632db08afb1246aa4d52a74769594e3b4e33e5a857c",
  "3e5b00e75e6386a5db26e58ccfe770961708e96e73d99878a8de91776e32d4e1",
  "fc5f4d32d01445cf692bca0b3a84b09ded491dfe8d9790888ccbeb367719393d",
  "4b8337f1d43b70013a6ffe229ea7cd4b4af4fd747942a00e8573a12901d18714",
  "cd199be92fb9f5a9375e151f48f07c0eb073c5fd9209e6850cbabffdc1da68f7",
  "e5c6fa7675c3959853295af02e6ba382b553d70b4f3c0f1a0822bc051834d6b2"
];
if(new Set(verifiedV14).size!==6||verifiedV14.some(d=>! /^[a-f0-9]{64}$/u.test(d)||RETAINED_HISTORY_DIGESTS.has(d)))throw Error('M43_V14_RETENTION_INVALID');
for(const digest of verifiedV14)RETAINED_HISTORY_DIGESTS.add(digest);

// V15 supplemental frozen evidence, QA-only. Verified writer/browser/aggregate jobs:
// 51825893368: 160223364062 / 160227694309 / 160229843088
// 51828106372: 160230407208 / 160236442303 / 160243505014
// Exact terminal fingerprints observed in QA on 2026-12-25; no row mutations.
const verifiedV15=[
  "34d3b06b344ea2b9f2054fcae44e8037bc0327c98dc200f1d7fd1f3e5f78911d",
  "74b4923349878b6e3326022b44d75f18433e289dbcca46c991b1f734c08085c0",
  "fff16fc97c271e01565b0cdacd389d250ff09062a5f8bd70427d1d089fb6915f",
  "3a91d9cb86e62e6d8e408a5b23f46299734231d31d73a636a7b03def21cfcaca",
  "e29e6cea88ea3dce237f2bf87dbc3d9cb45b037216c08b14e54642f9a45d05af",
  "f2031909b7f5c7df9099e4d559dc0b9a0ed29bb024aa0ff27d3dd696e693a36a"
];
if(new Set(verifiedV15).size!==6||verifiedV15.some(d=>! /^[a-f0-9]{64}$/u.test(d)||RETAINED_HISTORY_DIGESTS.has(d)))throw Error('M43_V15_RETENTION_INVALID');
for(const digest of verifiedV15)RETAINED_HISTORY_DIGESTS.add(digest);

// V16 supplemental frozen evidence, QA-only. Verified writer/browser/aggregate jobs:
// 51862396744: 160340263531 / 160342893295 / 160344817794
// 51866756426: 160354315169 / 160357740403 / 160359054311
// Exact terminal fingerprints observed in QA on 2026-12-25; no row mutations.
const verifiedV16=[
  "794c81725973dfe5ab02cd4c58f0b8e1d90da907d6d802693a89125d64abd429",
  "e0c0ea3d2faa321ed4f994296649c12a3ddc7a2e51cbbbe711e892343a9bbcd6",
  "f16e3633254fcc62e28f6a94eedfd9293c8ce4086c3cbb47a0c5e1ede220fcbc",
  "8d09883c310a219ddc129d27763604907927c3257c68e433eebd7092a0560a3f",
  "cb8664d60b38605f8fcc2f7ec3f89230d8e39206f308fd9767e31e077b260451",
  "f537d12910a3c9ca59b81faeb9e4cfccbb8e257733fb97a23d8136c7bb6ca898"
];
if(new Set(verifiedV16).size!==6||verifiedV16.some(d=>! /^[a-f0-9]{64}$/u.test(d)||RETAINED_HISTORY_DIGESTS.has(d)))throw Error('M43_V16_RETENTION_INVALID');
for(const digest of verifiedV16)RETAINED_HISTORY_DIGESTS.add(digest);

// V17 supplemental frozen evidence, QA-only. Verified writer/browser/aggregate jobs:
// 51247377467: 158298241033 / 158304486446 / 158314148137
// 51244591538: 158289199850 / 158289717415 / 158295854703
// 51240094093: 158274281139 / 158278526232 / 158281537745
// 51218119735: 158201264441 / 158202520616 / 158207954868
// 51184354277: 158087940677 / 158091569238 / 158095427987
// 51144318649: 157949391051 / 157952971337 / 157957510203
// 51139315363: 157931958204 / 157938383957 / 157941166434
// 50704542889: 156460986735 / 156465017512 / 156472548258
// 50702532428: 156455020305 / 156456519765 / 156458537499
// Exact terminal fingerprints observed in QA on 2026-12-25; no row mutations.
const verifiedV17=[
  "5a51d68b494d5b751004c46c526436c99cf1e962208f0117a8b89eec4ccdbb80",
  "641126928d80d963b4d0abc4830d30d5956a983878ceca5f30c26bac2dcf2ee4",
  "f4189673bfa6c1beacfb72f62183e0453421e9022e1aa7ea81fc9a3f4c0f5bd6",
  "bb1314f4a7a56ef90bd71586c21b78c41dbcdd1b6857756afa7018c583da7aad",
  "c25000e536f5baecbac3b12ecf35e5ba00307bc690531e5fff575d17e4263950",
  "f9c9958de040a523f4c79e6e2010fbed249339f8753a5e6448b82480e8f10a5d",
  "154ffec72010685d9c45588d7a50a2bd44e78edc9fb12dbd1ee4dc4591396b42",
  "6c76d1340ca4b265e1436e9e584a5e5874d3bd068c449919c304e182cb050eb8",
  "f2f77a42e9bfd99fb1d6caada5702a0cf491b235c636b5612464a81d8dde84a3",
  "09dad47a10f59bb7b99f582c96b03caced94ae5c5f528bd1f939e95bc3c2ae13",
  "331264f663716093cc6d553ec29a4042e981b6edbfe05780f6f3982ceb69669b",
  "88966ac8acbb6401b7d3bca75d2fdc9687a04f5215a3b14a70cc12efbeaa2034",
  "04cc8efda223eadca2f2dbe4a03c45bc76d757332b08c7cb1c8b3a3a71233461",
  "61a1fe5817bf618c4e5da54f58f40992982c709dfa8085aacd12fb50536517a1",
  "ea722a037054c1379a0b690a2f3ed38d5600b23430a8b05fbd5da7c89f3c2833",
  "2f84c2732846df82f99d399e227b1c3d81af8ed824fb5e3e06cb2fac54f153e0",
  "3e955bf4e98ae979e6e473d11c203980860b06029de5d570f2bcdd50b5d6242f",
  "920857f9ef538ee726da8b9e4dfb074ae2eb9baf0fc16cc731211dbc21527cdc",
  "1d4f94863c8f6da43e9ff4061391bb49e40ccd8f2373f8b8e853fefdba5f51a3",
  "60b5dad96a6e779d8d351665664d07058299e294cbe0ba5c00b604bbf68febfc",
  "7fdd194401bd7ef3bce7160f2f33a20f7364ed425b066314982568b38202a812",
  "4f405cb8d99e057f28ac17543ee0d037d30ba40f1b4299fc31f563b39e09af21",
  "7b030e277508c2d246aa34c8e2699706d95d7a160e252c9c37c9952b77e2e4d3",
  "f13d88a698618d0402cfa7597229f87e67084417c7cf1703e98c8d06a12599c1",
  "5e27f1324c4ff092e1a25793fee56b4238b6119828e30ad4af325d48731cf168",
  "b7967c2dd4dc07586a303a67638793d83843748700bf1cdef793f60c753cddbc",
  "cf4fddd8a6d5af31bc5fe66799ef62fd6e4e96c6fa7b891aca8fae77f511ff6e"
];
if(new Set(verifiedV17).size!==27||verifiedV17.some(d=>! /^[a-f0-9]{64}$/u.test(d)||RETAINED_HISTORY_DIGESTS.has(d)))throw Error('M43_V17_RETENTION_INVALID');
for(const digest of verifiedV17)RETAINED_HISTORY_DIGESTS.add(digest);

// V18: QA-only exact terminal fingerprints, read-only observation 2026-12-28.
// Verified successful writer, browser and aggregate jobs for runs:
// 52138987573, 52136146332, 51950486112, 51947975333, 51943867044, 51901839925, 51897977815, 51892063695, 51879937604, 51879647667, 51876243118
// No database mutation; unknown or changed records still consume budget.
const verifiedV18=[
  "569e407d9466799915fb2ed547096fdd5c525e96af24ab5a3786f48310d50cf2",
  "0737fc328721074b93c107b273ec4c27324eff12550bf063bfe8cece7e4b518a",
  "cd367856918b3ae5e5ee80cbb39370bf0d8d6603e49b105d9866d1354715fb47",
  "1eb4d3330078e714918bbf7a7926413fab02b3bef05c650bfe90d15d8ad94b35",
  "a10762c6ff1b8a519268064595a778f2c8791553ddcba79babd25fb494a4cdc5",
  "0d5f380a6409640dc5bd664d5146a4ec08d21437c76383b17794645a9a2e22d7",
  "3b281645fc1dcf022c551342b083e96ffb4745734127ef062e9878cc9f272f60",
  "94c764cf9dafda230787d481ea294364e61de79dc1149188c2969c7b74181233",
  "5f42ef54bc9b75dd26763bc994161129ba48adbf3cb79e133d6307f859dae119",
  "d72f6759f426f139fb3d9ee5869d1a9edfef99afb9ef00e0dd991929539743d4",
  "d3ca70e74a9369d4127c825271fcf9bbe273ac7124294effb7c4ec283247779f",
  "e835c4f8fceafacc5f8a5f99312abb6eb535f9ccc50dc650140d69dc251355e5",
  "abb723096d40307ff4e114c6075a514e566fe7f9972df5521b778639bd1c84ce",
  "e34c0b68222aac06aa3bab07c54c48c4e5a1e54016e24178c6cdbdb288ace9ce",
  "7a27834faa2a9367075375d6a5cee5c97bfff6bdc3cc85dd88cde72bf8441b34",
  "7f3f1c31f531aa637cd8fc105309c59d67d46afd9c3ef0afb7d3e6f6c35e2746",
  "92c4cc88f4deb4be728184397b48ae43e1f7d0b749b9fbe61e70391b5f5678e2",
  "4353873fb676f0b1691a3e99850c5b41040ee9b4c435f16cd00c21c5058d2d9d",
  "08371790a8a0ae131d99ec0abf6b1662c2148bf1d752c984c1d715a908cf1caf",
  "e86d1ae4953673d69e8691d803e82a24126b5e05a757e984b117afc97103f09d",
  "e83d6917e5a6a93a09a610336a76c7b8e6099f6de51ebc72b251bd49e21000ea",
  "22a610a65f234a12fbae8e5ceb16d6c43668de6a3f025bf08dcce55f14c5b6e6",
  "91cd6269ba36ac0b3a603f905fc790aa841a367fdb537a6b1173fa738d5ae570",
  "fdf0fd76f1c2c337d36b6fe1d52d539f374d118d4ab7c842a10de53e0852fd8e",
  "5d02824e5beca862c4ad051ab1d6d297b59228c47e229e85b8549179fd879847",
  "20bc7e776255d994b42ef5725062e522f89593260e8edac9c4d2888699ee6c3d",
  "f3f0208dc8b7a530b4bf10a60457bc1270b5b50776b7d4bd5721023994de35e9",
  "d3835f4e26597a845ae5a49b95f1868201113d5eefe20f10f15c7a5ef866f127",
  "3f1fbf28afd94fc8875491be2aa94472c063d4f461edd71f2be44d85e4e32849",
  "f2e8e748c261fca93a59aadb768b4454365c9398f398a88aea3ec36dc95e971f",
  "192867fb6d313a0fd0a4f7a21adf6ef22f98983687b6a680c13982cb13fef4d1",
  "c28f5df0d56e297ede2717b130c642949dcf6b5dc3d7dad919c8461c67c08d4d",
  "768e5eb56ed94ee3d10f5d94736f33b5b9304d877410808f3e5c0d8684df0c11"
];
if(new Set(verifiedV18).size!==33||verifiedV18.some(d=>! /^[a-f0-9]{64}$/u.test(d)||RETAINED_HISTORY_DIGESTS.has(d)))throw Error('M43_V18_RETENTION_INVALID');
for(const digest of verifiedV18)RETAINED_HISTORY_DIGESTS.add(digest);

/**
 * A literal fingerprint of an old, completed QA run is not a deletion.
 * Status, server revision, client scope, ID and exact run marker must STILL
 * match the frozen SQL observation or that record again consumes live budget.
 * No user records, active executions, or unknown/malformed rows can qualify.
 */
export function retainedM43HistoricalFingerprint(item,digests=RETAINED_HISTORY_DIGESTS){
  if(item?.entityType!=='session'||item.status!=='completada')return false;
  const title=String(item.body?.title||''),id=String(item.entityId||''),
    clientId=String(item.clientId||''),revision=Number(item.revision);
  if(!(/^IBERFIT QA M43 · multideporte · run-[1-9][0-9]{0,19}-a[1-9][0-9]{0,3}$/u.test(title)
       ||title==='IBERFIT QA M43 · multideporte'
       ||/^IBERFIT QA M43 · sesión interactiva · run-[1-9][0-9]{0,19}-a[1-9][0-9]{0,3}$/u.test(title)
       ||/^IBERFIT QA M43 · running interactivo · run-[1-9][0-9]{0,19}-a[1-9][0-9]{0,3}$/u.test(title))
    ||!/^[a-f0-9-]{36}$/iu.test(id)||!/^[a-f0-9-]{36}$/iu.test(clientId)
    ||!Number.isSafeInteger(revision)||revision<2
    ||String(item.body?.clientId||'')!==clientId
    ||Number(item.body?.revision)!==revision)return false;
  const fingerprint=createHash('sha256').update(
    clientId+':'+id+':'+item.status+':'+revision+':'+title,'utf8').digest('hex');
  return digests.has(fingerprint);
}

export function assessM43SyntheticFixtureBudget(snapshot,{limit=M43_SYNTHETIC_SESSION_LIMIT}={}){
  const entities=snapshot?.data?.m26Entities;
  // Missing or malformed bootstrap cannot be treated as an empty healthy QA.
  if(!Array.isArray(entities))return Object.freeze({count:null,total:null,retained:null,limit,exhausted:true,reason:'BOOTSTRAP_MISSING'});
  const synthetic=entities.filter(item=>
    item?.entityType==='session' &&
    String(item?.body?.title||'').startsWith(MARKER)
  );
  // Preserve original canonical entities AND all execution/event/receipt rows.
  // Only explicitly frozen historical terminal records are excluded from
  // the 150 CURRENT fixture budget; keep an independent total for audits.
  const retained=synthetic.filter(item=>retainedM43HistoricalFingerprint(item)).length;
  const count=synthetic.length-retained;
  return Object.freeze({count,total:synthetic.length,retained,limit,
    exhausted:count>=limit,reason:count>=limit?'M43_SYNTHETIC_HISTORY_CAP':'OK'});
}

/**
 * Exact-run QA handoff between the authenticated writer and browser reader.
 * A historical fixture must never satisfy a new workflow attempt.
 */
export function m43QaRunMarkers({runId,attempt}={}){
  const id=String(runId??''),n=String(attempt??'');
  if(!/^[1-9][0-9]{0,19}$/u.test(id)||!/^[1-9][0-9]{0,3}$/u.test(n))
    throw Error('M43_QA_RUN_PROVENANCE_MISSING_OR_INVALID');
  const suffix='run-'+id+'-a'+n;
  return Object.freeze({
    sessionTitle:'IBERFIT QA M43 · multideporte · '+suffix,
    interactiveSessionTitle:'IBERFIT QA M43 · sesión interactiva · '+suffix,
    runningInteractiveSessionTitle:'IBERFIT QA M43 · running interactivo · '+suffix,
    publishedCycleTitle:'IBERFIT QA M43 · ciclo principal · '+suffix,
    unpublishedCycleTitle:'IBERFIT QA M43 · ciclo no publicado · '+suffix,
  });
}

/** A single real SESION_PUBLICAR ACK must result in available state (M37). */
export function verifyM43AtomicGuidedEnablement({canonical,publishedResult,sessionId,clientId}={}){
  const fail=reason=>Object.freeze({ok:false,reason,revision:null});
  if(!canonical||String(canonical.entityType)!=='session' ||
     String(canonical.entityId)!==String(sessionId)||
     String(canonical.clientId)!==String(clientId))return fail('WRONG_CANONICAL_SCOPE');
  if(canonical.status!=='disponible')return fail('PUBLISHED_NOT_ENABLED');
  const revision=Number(canonical.revision),ackRevision=Number(publishedResult?.remoteRevision);
  if(!Number.isSafeInteger(revision)||revision<2||
     !Number.isSafeInteger(ackRevision)||ackRevision<2 ||
     revision!==ackRevision)return fail('CANONICAL_ACK_REVISION_MISMATCH');
  if(publishedResult?.kind!=='ack'||publishedResult?.duplicate===true)
    return fail('PUBLISH_ACK_MISSING');
  return Object.freeze({ok:true,reason:'OK',revision});
}

/**
 * Recover ONLY a stale, run-marked M43 synthetic Client execution.
 * No direct SQL, no real account, no unmarked workout, no recent run and no
 * ambiguous active state can be repaired automatically.
 */
// The exact QA Real Write workflow serializes all runs and the browser test
// has a 180s hard timeout; allow a 60s recovery margin before cleanup.
// Every recovery still requires a prior run's exact synthetic marker, Client
// scope, a paused execution, a matching session and canonical CAS revision.
export function assessM43StalePausedRecovery(snapshot,{runId,minAgeMinutes=4}={}){
  const refuse=reason=>Object.freeze({kind:'blocked',reason});
  const data=snapshot?.data?.m26Entities;
  if(!Array.isArray(data))return refuse('BOOTSTRAP_MISSING');
  const active=data.filter(e=>e?.entityType==='session_execution'
    && ['en_curso','pausada'].includes(String(e.status||'')));
  if(active.length===0)return Object.freeze({kind:'none',reason:'NO_ACTIVE_EXECUTIONS'});
  if(active.length!==1)return refuse('AMBIGUOUS_ACTIVE_EXECUTIONS');
  const execution=active[0],body=execution.body||{};
  if(!['pausada','en_curso'].includes(execution.status))
    return refuse('EXECUTION_NOT_RECOVERABLE');
  const session=data.find(e=>e?.entityType==='session'
    && String(e.entityId)===String(body.sessionId)
    && String(e.clientId)===String(execution.clientId));
  if(!session||session.status!=='en_curso')return refuse('SESSION_NOT_IN_PROGRESS');
  const title=String(session.body?.title||'');
  const match=/^IBERFIT QA M43 · sesión interactiva · run-([1-9][0-9]{0,19})-a([1-9][0-9]{0,3})$/u.exec(title);
  if(!match)return refuse('UNMARKED_SESSION');
  if(!/^[1-9][0-9]{0,19}$/u.test(String(runId||'')))return refuse('RUN_PROVENANCE_INVALID');
  if(BigInt(match[1])>=BigInt(runId))return refuse('RUN_NOT_PRIOR');
  if(String(body.id)!==String(execution.entityId)
    || String(body.clientId)!==String(execution.clientId)
    || String(session.clientId)!==String(snapshot?.user?.clientId))
    return refuse('CLIENT_OR_ENTITY_SCOPE');
  const revision=Number(execution.revision);
  if(!Number.isSafeInteger(revision)||revision<1
    ||Number(body.revision)!==revision)return refuse('REVISION_INVALID');
  const now=Date.parse(String(snapshot?.serverTime||''));
  const updated=Date.parse(String(execution.updatedAt||''));
  // In-progress recordings need a larger margin. The second mandatory guard
  // is GitHub's completed-run attestation before the authenticated cancel.
  const safeAgeMinutes=execution.status==='en_curso'
    ?Math.max(minAgeMinutes,8):minAgeMinutes;
  if(!Number.isFinite(now)||!Number.isFinite(updated)||updated>now
    ||now-updated<safeAgeMinutes*60000)return refuse('RUN_NOT_STALE');
  return Object.freeze({kind:'recover',reason:execution.status==='pausada'
      ?'STALE_SYNTHETIC_PAUSED':'STALE_SYNTHETIC_IN_PROGRESS',
    executionId:String(execution.entityId),sessionId:String(session.entityId),
    clientId:String(execution.clientId),revision,priorRunId:match[1]});
}

/**
 * A prior synthetic workout may be interrupted while "en_curso" or "pausada".
 * Never close it until GitHub certifies the exact prior writer+browser run is
 * fully COMPLETED, not just older than the current job.
 */
export async function attestCompletedM43Run(previousRunId,{
  repo=process.env.GITHUB_REPOSITORY,
  token=process.env.GH_ACTIONS_TOKEN,
  fetchImpl=globalThis.fetch,
}={}){
  if(repo!=='iberfit/iberfit-m26-app'||!/^[1-9][0-9]{0,19}$/u.test(String(previousRunId||''))||
    typeof fetchImpl!=='function'||!String(token||'').trim())return false;
  try{
    const response=await fetchImpl(
      'https://api.github.com/repos/'+repo+'/actions/runs/'+previousRunId,{
        redirect:'error',
        signal:AbortSignal.timeout(6_000),
        headers:{'accept':'application/vnd.github+json',
          'x-github-api-version':'2022-11-28',
          'authorization':'Bearer '+token},
      });
    if(!response?.ok)return false;
    const record=await response.json();
    return String(record?.id)===String(previousRunId)
      &&record?.name==='IBERFIT QA Real Write Certification'
      &&record?.repository?.full_name===repo
      &&record?.status==='completed'
      &&['success','failure','cancelled'].includes(String(record?.conclusion||''));
  }catch{return false;}
}


/**
 * M43 shares synthetic QA identities with the one-shot U47 recovery.
 * A deliberately active U47 MUST NOT be cancelled as an "M43 stale fixture".
 * An independently authenticated, service-active QA Client B can run the
 * FULL M43 writer and browser lifecycle while A remains locked. Every
 * identity/lineage/fixture predicate is exact and fail-closed.
 */
export function selectM43QaFixtureForU47Isolation(primary,secondary,{runId}={}){
  const original=Object.freeze({label:'A',reason:'PRIMARY_UNCHANGED'});
  const recovery=assessM43StalePausedRecovery(primary,{runId});
  if(recovery.kind!=='blocked'||recovery.reason!=='UNMARKED_SESSION')return original;
  const a=String(primary?.user?.clientId||'');
  const b=String(secondary?.user?.clientId||'');
  if(!/^[0-9a-f]{8}-[0-9a-f-]{27}$/iu.test(a)||
     !/^[0-9a-f]{8}-[0-9a-f-]{27}$/iu.test(b)||a===b)return original;
  const entities=primary?.data?.m26Entities,other=secondary?.data?.m26Entities;
  if(!Array.isArray(entities)||!Array.isArray(other))return original;
  const actives=entities.filter(e=>e?.entityType==='session_execution'&&
    ['en_curso','pausada'].includes(String(e.status||'')));
  const execution=actives[0],body=execution?.body||{};
  const session=entities.find(e=>e?.entityType==='session'&&
    String(e.entityId)==='4d244c01-8966-40f1-8cc7-9e6ec46d1708');
  if(actives.length!==1||execution.status!=='en_curso'||
     String(execution.entityId)!=='16145839-2e7d-48e2-bf0c-e94325f5c54c'||
     String(execution.clientId)!==a||String(body.id)!==String(execution.entityId)||
     String(body.clientId)!==a||
     String(body.sessionId)!=='4d244c01-8966-40f1-8cc7-9e6ec46d1708'||
     session?.status!=='en_curso'||String(session?.clientId)!==a||
     session?.body?.title!=='QA U47 · Running 40738135729-1')return original;
  if(other.some(e=>e?.entityType==='session_execution'&&
    ['en_curso','pausada'].includes(String(e.status||''))))return original;
  const budget=assessM43SyntheticFixtureBudget(secondary);
  if(budget.exhausted||!Number.isSafeInteger(budget.count)||
     budget.count>budget.limit-3||
     !secondary?.data?.clients?.some(c=>String(c?.id)===b&&
       c.trainingServiceStatus==='active'))return original;
  return Object.freeze({label:'B',reason:'EXACT_U47_LOCK_ISOLATION'});
}

/**
 * Preserve the hard 150-session QA budget and all historical rows. When the
 * original synthetic A is genuinely at capacity, use independent synthetic B
 * only after verifying its own QA environment, Client scope, active service,
 * no active/paused execution or in-progress session, and room for all THREE
 * authenticated write+browser fixtures. Missing bootstrap fails closed.
 * The U47 exact-run isolation exception retains priority and identity.
 */
export function selectM43QaFixtureForSafeCapacity(primary,secondary,{runId}={}){
  const u47=selectM43QaFixtureForU47Isolation(primary,secondary,{runId});
  if(u47.label==='B')return u47;
  const sourceBudget=assessM43SyntheticFixtureBudget(primary);
  if(!Number.isSafeInteger(sourceBudget.count)||
    sourceBudget.count<=sourceBudget.limit-3)return u47;
  const a=String(primary?.user?.clientId||'');
  const b=String(secondary?.user?.clientId||'');
  if(primary?.environment!=='QA'||secondary?.environment!=='QA'
    ||!['client','cliente'].includes(String(primary?.user?.role||'').toLowerCase())
    ||!['client','cliente'].includes(String(secondary?.user?.role||'').toLowerCase())
    ||!/^[a-f0-9]{8}-[a-f0-9-]{27}$/iu.test(a)
    ||!/^[a-f0-9]{8}-[a-f0-9-]{27}$/iu.test(b)
    ||a===b)return u47;
  const source=primary?.data?.m26Entities,other=secondary?.data?.m26Entities;
  if(!Array.isArray(source)||!Array.isArray(other)
    ||other.some(e=>!e||String(e.clientId)!==b
      ||(e.entityType==='session_execution'&&['en_curso','pausada'].includes(e.status))
      ||(e.entityType==='session'&&e.status==='en_curso'))
    ||!secondary?.data?.clients?.some(c=>String(c?.id)===b
      &&c.trainingServiceStatus==='active'))return u47;
  const targetBudget=assessM43SyntheticFixtureBudget(secondary);
  if(!Number.isSafeInteger(targetBudget.count)||
    targetBudget.count>targetBudget.limit-3)return u47;
  return Object.freeze({label:'B',reason:'QA_PRIMARY_BUDGET_SAFE_FALLBACK'});
}
