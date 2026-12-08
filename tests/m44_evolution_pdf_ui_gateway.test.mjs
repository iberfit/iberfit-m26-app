import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=f=>readFile(new URL('../'+f,import.meta.url),'utf8');

test('M44 Coach issue control appears only for a published canonical report',async()=>{
 const s=await read('src/m26/modules/route-render.js');
 assert.match(s,/entity==='report'&&String\(item\.statusRaw\|\|''\)\.toLowerCase\(\)==='publicado'/);
 assert.match(s,/data-workflow-action="issue-evolution-pdf"/);
 assert.match(s,/data-workflow-action="open-issued-evolution-pdf"/);
});
test('M44 Client reads last issued PDF; Coach and Admin issue with active client scope',async()=>{
 const s=await read('src/m26/app/workflow-controller.js');
 const from=s.indexOf('async function handleIssuedEvolutionPdf('),to=s.indexOf('function openPublishedEvolutionReport(',from);
 assert.ok(from>0&&to>from);
 const h=s.slice(from,to);
 for(const expected of ['M44_PDF_OFFLINE_UNAVAILABLE','requireCoach()','requireVisibleClient(clientId)',
 'evolutionPdfActionScope({state,role,clientId,reportId:id,action:issue?',
 'getLatestEvolutionPdf(id)','issueEvolutionReport(id)','downloadEvolutionPdf(result.issuanceId,result.sha256)','popup.location.replace(objectUrl)',
 'popup.close','evolutionPdfActionScope({state,role,clientId,reportId:id,action:issue?'])
  assert.ok(h.includes(expected),expected);
 assert.match(s,/action==='issue-evolution-pdf'/);
 assert.match(s,/action==='open-issued-evolution-pdf'/);
});
test('M44 app constructs isolated verified governance with refresh token on every request',async()=>{
 const s=await read('src/m26/app/application.js');
 assert.match(s,/createEvolutionReportGovernanceService\(\{runtime\}\)/);
 assert.match(s,/evolutionReportGovernance\.issue\(currentToken\(\),\{reportId\}\)/);
 assert.match(s,/evolutionReportGovernance\.latest\(currentToken\(\),\{reportId\}\)/);
});


test('M44 issue archive permits explicit version opening, safe history, and reasoned withdraw only to Coach',async()=>{
 const s=await read('src/m26/app/workflow-controller.js');
 for(const phrase of [
 'function issuedHistoryHost(', 'async function showIssuedEvolutionHistory(',
 'async function withdrawIssuedEvolutionPdf(', 'requireCoach();',
 'history.manager','input.dataset.m44WithdrawReason','open.dataset.issuanceId',
 "action==='show-issued-evolution-history'", "action==='withdraw-issued-evolution-pdf'",
 'No se permiten nuevas descargas',
 ])
 assert.ok(s.includes(phrase),phrase);
 assert.match(s,/caption\.textContent=/);
 assert.match(s,/new Date\(item\.issuedAt\)/);
 assert.match(s,/host\.replaceChildren\(\)/);
 const bounded=s.slice(s.indexOf('async function showIssuedEvolutionHistory('),s.indexOf('async function withdrawIssuedEvolutionPdf('));
 assert.doesNotMatch(bounded,/host\.innerHTML/);
});
test('M44 Client and Coach versions have isolated action gateway with no direct Storage keys',async()=>{
 const s=await read('src/m26/app/application.js');
 for(const symbol of ['getEvolutionPdfHistory:async','openEvolutionPdfById:async','withdrawEvolutionPdf:async',
 'evolutionReportGovernance.history(currentToken()','evolutionReportGovernance.open(currentToken()',
 'evolutionReportGovernance.withdraw(currentToken()'])
 assert.ok(s.includes(symbol),symbol);
});


test('M44 issued report lifecycle presents actionable Spanish recovery messages before generic permissions errors',async()=>{
 const s=await read('src/m26/app/workflow-controller.js');
 const start=s.indexOf('function friendlyError(');
 const end=s.indexOf('\n}\n',start);
 assert.ok(start>=0&&end>start);
 const beginning=s.slice(start,end+2);
 for(const code of ['M44_PDF_ISSUANCE_NOT_AVAILABLE','M44_PDF_WITHDRAWN_REVISION_CANNOT_BE_REISSUED',
 'M44_PDF_REQUEST_TIMEOUT','M44_PDF_BRAND_FONT_FETCH_FAILED','M44_PDF_OFFLINE_UNAVAILABLE',
 'M44_PDF_POPUP_BLOCKED','M44_PDF_WITHDRAW_REASON_REQUIRED'])assert.ok(beginning.includes(code),code);
 assert.ok(beginning.indexOf('M44_PDF_ISSUANCE_NOT_AVAILABLE')<beginning.indexOf('ROLE|FORBIDDEN|CLIENT_CONTEXT'));
});


test('M44 issued-PDF failures route to visible report status, never the session or IRI banner',async()=>{
 const code=await read('src/m26/app/workflow-controller.js');
 assert.match(code,/const isEvolutionPdf=\['issue-evolution-pdf','open-issued-evolution-pdf','show-issued-evolution-history','withdraw-issued-evolution-pdf'\]/);
 assert.match(code,/const scope=isEvolutionPdf\?'report':isIriReport/);
 assert.match(code,/status\(root,scope,friendlyError\(error\),'error'\)/);
});

test('M44 browser preview never places Storage bearerless signed URL in navigation',async()=>{
 const app=await read('src/m26/app/application.js'),view=await read('src/m26/app/workflow-controller.js');
 const start=view.indexOf('async function handleIssuedEvolutionPdf(');
 const end=view.indexOf('function openPublishedEvolutionReport(',start);
 const section=view.slice(start,end);
 assert.match(app,/evolutionReportGovernance\.download\(currentToken\(\),\{issuanceId,sha256\}\)/);
 assert.match(section,/URL\?\.createObjectURL\?\.\(pdf\)/);
 assert.match(section,/URL\?\.revokeObjectURL\?/);
 assert.doesNotMatch(section,/popup\.location\.replace\(result\.signedUrl\)/);
});

test('M44 interactive action registry closes Client/Coach/Admin buttons under their exact privileges',async()=>{
 const {assertActionAllowed}=await import('../src/m26/ui/interactive-audit.js');
 const allowed={
  'open-published-evolution-report':['client'],
  'issue-evolution-pdf':['coach','admin'],
  'open-issued-evolution-pdf':['coach','admin','client'],
  'show-issued-evolution-history':['coach','admin','client'],
  'withdraw-issued-evolution-pdf':['coach','admin'],
 };
 for(const [action,roles] of Object.entries(allowed)){
  for(const role of ['admin','coach','client'])
   assert.equal(assertActionAllowed(action,role),roles.includes(role),action+' '+role);
 }
});

test('UX05C client reports order confirmed periods and keep every existing document gateway',async()=>{
 const {orderClientReports}=await import('../src/m26/modules/route-render.js');
 const rows=[{id:'old',clientContent:{reportPeriodEnd:'2026-10-31'}},{id:'undated'},{id:'new',clientContent:{reportPeriodEnd:'2026-12-06'}}];
 assert.deepEqual(orderClientReports(rows).map(row=>row.id),['new','old','undated']);
 assert.equal(rows[0].id,'old');
 const source=await readFile(new URL('../src/m26/modules/route-render.js',import.meta.url),'utf8');
 assert.match(source,/Consulta el informe publicado\. El PDF oficial, si ha sido emitido/u);
 for(const action of ['open-published-evolution-report','open-issued-evolution-pdf','show-issued-evolution-history'])assert.ok(source.includes(action));
});
