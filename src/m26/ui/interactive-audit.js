export const M26_ACTION_REGISTRY=Object.freeze({
  'logout':{roles:['admin','coach','client'],domain:'shell'},
  'logout-all-sessions':{roles:['admin','coach','client'],domain:'account'},
  'logout-clear-device':{roles:['admin','coach','client'],domain:'shell'},
  'account-password-recovery':{roles:['admin','coach','client'],domain:'account'},
  'add-exercise':{roles:['admin','coach'],domain:'session'},
  // Imported notes are Coach-only, local draft actions; neither publishes nor mutates client records.
  'capture-parse':{roles:['coach'],domain:'session'},
  'capture-confirm':{roles:['coach'],domain:'session'},
  'reuse-exercise-memory':{roles:['admin','coach'],domain:'session'},
  'close-group':{roles:['admin','coach'],domain:'session'},
  'exit-session':{roles:['admin','coach','client'],domain:'session'},
  'remove-block':{roles:['admin','coach'],domain:'session'},
  'restore-block':{roles:['admin','coach'],domain:'session'},
  'clear-library-filters':{roles:['admin','coach'],domain:'session'},
  'load-more-library':{roles:['admin','coach'],domain:'session'},
  'duplicate-block':{roles:['admin','coach'],domain:'session'},
  'add-group':{roles:['admin','coach'],domain:'session'},
  'copy-proposal-draft':{roles:['admin','coach'],domain:'session'},
  'save-draft':{roles:['admin','coach'],domain:'session'},
  'discard-draft':{roles:['admin','coach'],domain:'session'},
  'load-template':{roles:['admin','coach'],domain:'session'},
  'append-template-blocks':{roles:['admin','coach'],domain:'session'},
  'apply-client-duration':{roles:['admin','coach'],domain:'session'},
  'restore-template-load':{roles:['admin','coach'],domain:'session'},
  'save-template':{roles:['admin','coach'],domain:'session'},
  'publish':{roles:['admin','coach'],domain:'session'},
  'preview':{roles:['admin','coach'],domain:'session'},
  'edit-preview':{roles:['admin','coach'],domain:'session'},
  'move-up':{roles:['admin','coach'],domain:'session'},
  'move-down':{roles:['admin','coach'],domain:'session'},
  'start':{roles:['coach','client'],domain:'execution'},
  'complete-set':{roles:['coach','client'],domain:'execution'},
  'rest-target':{roles:['coach','client'],domain:'execution'},
  'interval-start':{roles:['coach','client'],domain:'local-pacing'},
  'interval-pause':{roles:['coach','client'],domain:'local-pacing'},
  'interval-resume':{roles:['coach','client'],domain:'local-pacing'},
  'interval-recovery':{roles:['coach','client'],domain:'local-pacing'},
  'interval-stop':{roles:['coach','client'],domain:'local-pacing'},
  'sync-now':{roles:['coach','client'],domain:'execution'},
  'review-protected-copies':{roles:['coach','client'],domain:'execution'},
  'cancel-protected-review':{roles:['coach','client'],domain:'execution'},
  'resume-local-workout':{roles:['coach','client'],domain:'execution'},
  'review-detached-copies':{roles:['coach','client'],domain:'execution'},
  'review-local-copies':{roles:['coach','client'],domain:'execution'},
  'reuse-planned-set':{roles:['coach'],domain:'execution'},
  'reuse-previous-set':{roles:['coach','client'],domain:'execution'},
  'repeat-previous-set':{roles:['coach'],domain:'execution'},
  'set-rpe-quick':{roles:['coach','client'],domain:'execution'},
  'adjust-set-draft':{roles:['coach'],domain:'execution'},
  'set-session-rpe-quick':{roles:['coach','client'],domain:'execution'},
  'correct-set':{roles:['coach','client'],domain:'execution'},
  'add-set':{roles:['coach'],domain:'execution'},
  'add-group-round':{roles:['coach'],domain:'execution'},
  'extra-group-round-now':{roles:['coach'],domain:'execution'},
  'undo-structure-add':{roles:['coach'],domain:'execution'},
  'extra-set-now':{roles:['coach'],domain:'execution'},
  'skip-set':{roles:['coach','client'],domain:'execution'},
  'skip-exercise':{roles:['coach','client'],domain:'execution'},
  'add-live-exercise':{roles:['coach'],domain:'execution'},
  'previous':{roles:['coach','client'],domain:'execution'},
  'next':{roles:['coach','client'],domain:'execution'},
  'rest-minus':{roles:['coach','client'],domain:'execution'},
  'rest-plus':{roles:['coach','client'],domain:'execution'},
  'substitute':{roles:['coach','client'],domain:'execution'},
  'pause':{roles:['coach','client'],domain:'execution'},
  'resume':{roles:['coach','client'],domain:'execution'},
  'cancel':{roles:['coach','client'],domain:'execution'},
  'finish':{roles:['coach','client'],domain:'execution'},
  'retry':{roles:['admin','coach','client'],domain:'verification'},
  'inspect':{roles:['admin','coach','client'],domain:'verification'},
  'discard_local':{roles:['admin','coach','client'],domain:'verification'},
  'select_all':{roles:['admin','coach','client'],domain:'verification'},
  'discard_selected':{roles:['admin','coach','client'],domain:'verification'},
  'refresh':{roles:['admin','coach','client'],domain:'verification'},
  'install-update':{roles:['admin','coach','client'],domain:'pwa'},
  'save-checkin-draft':{roles:['admin','coach','client'],domain:'engagement'},
  'submit-checkin':{roles:['admin','coach','client'],domain:'engagement'},
  'save-habit-draft':{roles:['admin','coach'],domain:'engagement'},
  'define-habit':{roles:['admin','coach'],domain:'engagement'},
  'log-habit':{roles:['admin','coach','client'],domain:'engagement'},
  'save-private-note':{roles:['admin','coach'],domain:'engagement'},
  'create-client-draft':{roles:['admin','coach'],domain:'workflow'},
  'coach-send-client-invite':{roles:['coach'],domain:'client-access'},
  'complete-iri':{roles:['admin','coach'],domain:'workflow'},
  'save-iri-draft':{roles:['admin','coach'],domain:'workflow'},
  'save-report-draft':{roles:['admin','coach'],domain:'workflow'},
  'copy-report-conflict':{roles:['admin','coach'],domain:'workflow'},
  'prepare-document-draft':{roles:['coach'],domain:'workflow'},
  'iri-prev':{roles:['admin','coach'],domain:'workflow'},
  'iri-next':{roles:['admin','coach'],domain:'workflow'},
  'generate-client-iri-report':{roles:['admin','coach','client'],domain:'workflow'},
  'generate-coach-iri-report':{roles:['admin','coach'],domain:'workflow'},
  'issue-client-iri-report':{roles:['admin','coach'],domain:'workflow'},
  'issue-coach-iri-report':{roles:['admin','coach'],domain:'workflow'},
  'refresh-issued-iri-history':{roles:['admin','coach','client'],domain:'workflow'},
  'open-issued-iri-report':{roles:['admin','coach','client'],domain:'workflow'},
  'withdraw-issued-iri-report':{roles:['admin','coach'],domain:'workflow'},
  'save-plan-draft':{roles:['admin','coach'],domain:'workflow'},
  'copy-plan-conflict':{roles:['admin','coach'],domain:'workflow'},
  'restore-draft-recovery':{roles:['admin','coach'],domain:'workflow'},
  'discard-draft-recovery':{roles:['admin','coach'],domain:'workflow'},
  'validate-plan':{roles:['admin','coach'],domain:'workflow'},
  'create-appointment':{roles:['admin','coach'],domain:'workflow'},
  'confirm-appointment':{roles:['admin','coach'],domain:'workflow'},
  // Cancellation is a Coach-only audited action, authorized again by
  // current JWT scope, appointment status, independent dates and CAS.
  'cancel-appointment':{roles:['coach'],domain:'workflow'},
  // U60: a separate closed-by-default Controller, not legacy workflow
  // dispatch. Audit every emitted action and its exact allowed role.
  'u60-unlock':{roles:['coach','client'],domain:'training360'},
  'u60-calendar':{roles:['coach','client'],domain:'training360'},
  'u60-prev-period':{roles:['coach','client'],domain:'training360'},
  'u60-next-period':{roles:['coach','client'],domain:'training360'},
  'u60-preview':{roles:['coach'],domain:'training360'},
  'u60-publish':{roles:['coach'],domain:'training360'},
  'u60-retry-publish':{roles:['coach'],domain:'training360'},
  'u60-confirm':{roles:['coach'],domain:'training360'},
  'u60-cancel':{roles:['coach'],domain:'training360'},
  'u60-retry-date':{roles:['coach'],domain:'training360'},
  'u60-open':{roles:['coach','client'],domain:'training360'},
  'u60-download-pdf':{roles:['coach'],domain:'training360'},
  'u60-start':{roles:['coach','client'],domain:'training360'},
  'u60-record':{roles:['coach','client'],domain:'training360'},
  'u60-skip':{roles:['coach','client'],domain:'training360'},
  'u60-save':{roles:['coach','client'],domain:'training360'},
  'u60-pause':{roles:['coach','client'],domain:'training360'},
  'u60-resume':{roles:['coach','client'],domain:'training360'},
  'u60-save-close':{roles:['coach','client'],domain:'training360'},
  'u60-complete':{roles:['coach','client'],domain:'training360'},
  'u60-retry-complete':{roles:['coach','client'],domain:'training360'},
  'u60-reconcile':{roles:['coach','client'],domain:'training360'},
  'u60-reopen':{roles:['coach','client'],domain:'training360'},
  'u60-close':{roles:['coach','client'],domain:'training360'},
  'download-session-pdf':{roles:['admin','coach'],domain:'workflow'},
  'reuse-session':{roles:['admin','coach'],domain:'workflow'},
  'open-session-builder':{roles:['admin','coach'],domain:'workflow'},
  'start-published-session':{roles:['coach','client'],domain:'workflow'},
  'generate-intelligence':{roles:['admin','coach'],domain:'workflow'},
  'transfer-intelligence':{roles:['admin','coach'],domain:'workflow'},
  'list-intelligence-drafts':{roles:['admin','coach'],domain:'workflow'},
  'recover-intelligence-draft':{roles:['admin','coach'],domain:'workflow'},
  'manage-publication':{roles:['admin','coach'],domain:'publication'},
  'approve-report':{roles:['admin','coach'],domain:'publication'},
  // M44: Client may open only an authorized published/issued report.
  // Coach/Admin issuance and withdrawal also require backend MFA and client scope.
  'open-published-evolution-report':{roles:['client'],domain:'report-evolution'},
  'issue-evolution-pdf':{roles:['admin','coach'],domain:'report-evolution'},
  'open-issued-evolution-pdf':{roles:['admin','coach','client'],domain:'report-evolution'},
  'show-issued-evolution-history':{roles:['admin','coach','client'],domain:'report-evolution'},
  'withdraw-issued-evolution-pdf':{roles:['admin','coach'],domain:'report-evolution'},
});

const ACTION_ATTRIBUTE=/data-(?:session-action|m26-action|engagement-action|verification-action|workflow-action|draft-recovery-action|interval-action)=["']([^"']+)["']/;

function stripTags(value=''){return value.replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();}
function hasAccessibleName(attrs,body){return Boolean(stripTags(body)||/aria-label=["'][^"']+["']/.test(attrs)||/aria-labelledby=["'][^"']+["']/.test(attrs));}
function attributeValue(attrs,name){return attrs.match(new RegExp(`${name}=["']([^"']+)["']`,'i'))?.[1]||'';}

export function auditInteractiveMarkup(markup=''){
  const errors=[];
  const ids=new Set();
  const duplicateIds=new Set();
  for(const match of markup.matchAll(/(?:^|\s)id=["']([^"']+)["']/gi)){
    if(ids.has(match[1]))duplicateIds.add(match[1]);
    ids.add(match[1]);
  }
  for(const id of duplicateIds)errors.push(`DUPLICATE_ID:${id}`);

  const buttonPattern=/<button\b([^>]*)>([\s\S]*?)<\/button>/gi;
  let match;
  while((match=buttonPattern.exec(markup))){
    const attrs=match[1];
    const body=match[2];
    if(!/\btype=["'](?:button|submit)["']/.test(attrs))errors.push('BUTTON_TYPE_REQUIRED');
    const action=attrs.match(ACTION_ATTRIBUTE);
    if(action&&!M26_ACTION_REGISTRY[action[1]])errors.push(`ACTION_UNREGISTERED:${action[1]}`);
    if(!hasAccessibleName(attrs,body))errors.push('BUTTON_NAME_REQUIRED');
    if(/\bonclick\s*=/.test(attrs))errors.push('INLINE_HANDLER_FORBIDDEN');
    if(/\bdisabled\b/.test(attrs)&&!/aria-disabled=["']true["']/.test(attrs))errors.push('DISABLED_ARIA_REQUIRED');
  }

  const dialogPattern=/<(?:section|div|aside)\b([^>]*\brole=["']dialog["'][^>]*)>/gi;
  while((match=dialogPattern.exec(markup))){
    const attrs=match[1];
    const label=attributeValue(attrs,'aria-label');
    const labelledBy=attributeValue(attrs,'aria-labelledby');
    if(!label&&!labelledBy)errors.push('DIALOG_NAME_REQUIRED');
    if(labelledBy&&!ids.has(labelledBy))errors.push(`DIALOG_LABEL_TARGET_REQUIRED:${labelledBy}`);
  }

  const alertPattern=/<[^>]+\brole=["']alert["'][^>]*>/gi;
  while((match=alertPattern.exec(markup))){
    if(!/aria-live=["']assertive["']/i.test(match[0]))errors.push('ALERT_LIVE_ASSERTIVE_REQUIRED');
  }

  const mainMatch=markup.match(/<main\b([^>]*)\bid=["']m26-main["']([^>]*)>/i);
  if(mainMatch&&!/tabindex=["']-1["']/i.test(`${mainMatch[1]} ${mainMatch[2]}`))errors.push('MAIN_FOCUS_TARGET_REQUIRED');

  return {ok:errors.length===0,errors};
}

export function assertInteractiveMarkup(markup=''){
  const report=auditInteractiveMarkup(markup);
  if(!report.ok)throw new Error(`M26_ACCESSIBILITY_GATE_FAILED:${report.errors.join(',')}`);
  return report;
}

export function assertActionAllowed(action,role){
  const entry=M26_ACTION_REGISTRY[action];
  return Boolean(entry&&entry.roles.includes(role));
}
