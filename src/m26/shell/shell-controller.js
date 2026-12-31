import { guardClientSelection, resolveM26Route } from './route-guard.js';
import { createShellViewModel } from './shell-view-model.js';
import {setMobileMoreOpen,syncMobileMoreBackground,closeUnavailableMobileMore} from './mobile-more-disclosure.js';
import { renderM26Shell } from './shell-render.js';
import {setIberfitLanguage} from '../ui/i18n.js';
import {iberfitDomainTranslate} from '../ui/i18n-domain.js';
import {setIberfitUiLocale} from '../ui/castellano.js';
import {updateIberfitExperiencePreference,resolveIberfitMotionMode,readIberfitExperiencePreferences} from '../ui/preferences.js';
import {enhanceNativeWorkspace,openNativeAdminIntake} from '../ui/native-workspace.js';
import {enhanceCliente360} from '../ui/client-360.js';
import {enhanceProgressContinuity} from '../ui/progress-continuity.js';
import {enhanceExerciseHistoryWindow} from '../ui/exercise-history-window.js';
import {enhanceSessionReadiness,enhanceSessionFocus,teardownSessionFocus} from '../ui/session-readiness.js';
import {buildAdaptiveSessionContext} from '../intelligence/adaptive-context.js';
import {buildSessionEntryDecision} from '../intelligence/session-entry-policy.js';
import {revalidatePendingSessionEntry} from '../intelligence/session-entry-intent.js';
import {createRouteViewModel} from '../modules/route-view-model.js';
import {workContinuationIntentMatches} from '../experience/journey-continuity.js';
import {coachPriorityTaskKey} from '../experience/coach-cockpit.js';
import {runRouteViewTransition} from '../experience/route-view-transitions.js';
import {schedulePriorityNavigation,markMobileMoreCanonicalCommit} from './navigation.js';
import {adminClientContextArea} from '../admin/navigation.js';
import {closeCoachCommandPalette} from '../rc39/shell-enhancer.js';

const ACTION_CENTER_TITLE_ID='m26-coach-action-center-title';
const ACTION_CENTER_CARD_SELECTOR='.m26-coach-priority-card';

function coachActionText(key,params={}){
  return iberfitDomainTranslate(key,{params});
}

// Keyboard support for the existing Client dock menu; native Tab and Escape
// remain available. Never invoke a destination merely by moving focus.
function clientMoreMenuItems(disclosure){
  return [...(disclosure?.querySelectorAll?.('.m26-client-bottom-nav-menu [role="menuitem"]')||[])]
    .filter(item=>!item.disabled&&item.getAttribute?.('aria-disabled')!=='true'&&!item.closest?.('[hidden]'));
}
function professionalMoreItems(disclosure){
  return [...(disclosure?.querySelectorAll?.('.m26-mobile-more-menu [data-m26-area]')||[])]
    .filter(item=>!item.disabled&&item.getAttribute?.('aria-disabled')!=='true'&&!item.closest?.('[hidden]'));
}
function handleClientMoreNavigationKey(event){
  if(event?.defaultPrevented||event?.altKey||event?.ctrlKey||event?.metaKey||event?.shiftKey)return false;
  const key=event?.key;
  if(!['ArrowDown','ArrowUp','Home','End'].includes(key))return false;
  const disclosure=event.target?.closest?.('details.m26-client-bottom-nav-more');
  if(!disclosure)return false;
  const summary=disclosure.querySelector?.(':scope > summary');
  const fromSummary=Boolean(event.target?.closest?.('details.m26-client-bottom-nav-more > summary'));
  const items=clientMoreMenuItems(disclosure);
  const current=event.target?.closest?.('[role="menuitem"]');
  const index=items.indexOf(current);
  if(!items.length||(!fromSummary&&index<0))return false;
  if(fromSummary){
    if(!summary||!['ArrowDown','ArrowUp'].includes(key))return false;
    disclosure.open=true;
    disclosure.setAttribute?.('open','');
    summary.setAttribute?.('aria-expanded','true');
  }else if(!disclosure.open&&!disclosure.hasAttribute?.('open'))return false;
  const last=items.length-1;
  const next=fromSummary?(key==='ArrowUp'?last:0):key==='Home'?0:key==='End'?last:
    key==='ArrowDown'?(index+1)%items.length:(index+last)%items.length;
  event.preventDefault?.();
  items[next].focus?.({preventScroll:true});
  // The opened menu can scroll on compact screens; keep the focused row visible.
  items[next].scrollIntoView?.({block:'nearest',inline:'nearest'});
  return true;
}

function roleScopedArea(state,area){
  const value=String(area||'').trim();
  return String(state?.identity?.role||'').trim().toLowerCase()==='admin'
    ?adminClientContextArea(value)
    :value;
}

function coachTodayViewModel(shellVm,state){
  if(shellVm?.mode!=='authenticated')return null;
  if(shellVm?.identity?.role!=='coach')return null;
  if(shellVm?.activeArea!=='hoy')return null;
  return createRouteViewModel(shellVm,state,new Date());
}

function coachPriorityPanel(root){
  const panels=[...(root?.querySelectorAll?.('.m26-panel.m26-panel-soft')||[])];
  return panels.find((panel)=>{
    if(panel.querySelector?.(ACTION_CENTER_CARD_SELECTOR))return true;
    return String(panel.querySelector?.('h2')?.textContent||'').trim()==='Qué requiere tu decisión';
  })||null;
}

function setCoachActionText(node,value){
  if(node)node.textContent=String(value||'');
}

function addCoachActionWhy(card,next,item){
  const documentLike=card?.ownerDocument;
  if(!documentLike?.createElement||!documentLike?.createTextNode)return;
  const why=documentLike.createElement('p');
  why.dataset.m26ActionWhy='true';
  const label=documentLike.createElement('strong');
  label.textContent=`${coachActionText('coach.actionCenter.whyLabel')}:`;
  why.append(label,documentLike.createTextNode(` ${item.attentionWhy||coachActionText('coach.actionCenter.why.manual-attention')}`));
  next.parentNode?.insertBefore?.(why,next);
}

function enhanceCoachPriorityCard(card,item){
  if(!card||!item)return;
  const action=item.actionCtaLabel||coachActionText('coach.actionCenter.cta.manual-attention');
  const client=item.clientName||coachActionText('coach.client');
  const targetArea=String(item.nextAction?.area||'expediente').trim()||'expediente';

  card.dataset.coachActionType=item.actionType||'manual-attention';
  card.dataset.m26ClientId=String(item.clientId||'');

  setCoachActionText(
    card.querySelector?.('.m26-eyebrow'),
    item.actionTypeLabel||item.stageLabel||coachActionText('coach.actionCenter.type.manual-attention')
  );

  const next=card.querySelector?.('.m26-client-next');
  if(next){
    if(!card.querySelector?.('[data-m26-action-why]'))addCoachActionWhy(card,next,item);
    setCoachActionText(next,`${coachActionText('coach.actionCenter.nextLabel')}: ${action}`);
  }

  const button=card.querySelector?.('[data-m26-select-client]');
  if(button){
    button.dataset.m26CoachAction='true';
    button.dataset.m26ClientId=String(item.clientId||'');
    button.dataset.m26TargetArea=targetArea;
    button.classList?.remove?.('m26-text-action');
    button.classList?.add?.('m26-primary-action');
    button.textContent=action;
    button.setAttribute?.('aria-label',coachActionText('coach.actionCenter.ctaAria',{action,client}));
  }
}

export function matchCoachPriorityTasks(cards,items){
  const byKey=new Map();
  for(const item of (Array.isArray(items)?items:[])){
    const key=coachPriorityTaskKey(item);
    if(!key)continue;
    // Ambiguity must retain the original safe client-record action, not guess.
    byKey.set(key,byKey.has(key)?null:item);
  }
  return Array.from(cards||[],card=>{
    const key=card?.getAttribute?.('data-coach-priority-task');
    const item=byKey.get(key);
    const renderedOwner=card?.querySelector?.('[data-m26-select-client]')?.getAttribute?.('data-m26-select-client');
    return item&&String(item.clientId)===renderedOwner?item:null;
  });
}
export function enhanceCoachActionCenter({root,shellVm,state,coachCockpit}={}){
  // The application supplies the cockpit built while rendering this SAME frame.
  // Fallback remains for standalone consumers of this helper; never rebuild
  // a 20MB history-derived view model when the already-verified cockpit exists.
  const cockpit=coachCockpit===undefined
    ?coachTodayViewModel(shellVm,state)?.coachCockpit
    :coachCockpit;
  if(!cockpit)return false;
  const panel=coachPriorityPanel(root);
  if(!panel)return false;

  panel.dataset.m26CoachActionCenter='true';
  panel.setAttribute?.('aria-labelledby',ACTION_CENTER_TITLE_ID);

  const heading=panel.querySelector?.('.m26-panel-heading');
  const title=heading?.querySelector?.('h2');
  setCoachActionText(heading?.querySelector?.('.m26-eyebrow'),coachActionText('coach.actionCenter.eyebrow'));
  if(title){
    title.id=ACTION_CENTER_TITLE_ID;
    setCoachActionText(title,coachActionText('coach.actionCenter.title'));
  }
  if(Number.isSafeInteger(cockpit.attentionCount)&&cockpit.attentionCount>0){
    setCoachActionText(
      heading?.querySelector?.('.m26-badge'),
      coachActionText('coach.actionCenter.summary',{count:cockpit.attentionCount})
    );
  }

  const items=Array.isArray(cockpit.items)?cockpit.items:[];
  const cards=[...(panel.querySelectorAll?.(ACTION_CENTER_CARD_SELECTOR)||[])];
  const matches=matchCoachPriorityTasks(cards,items);
  cards.forEach((card,index)=>{if(matches[index])enhanceCoachPriorityCard(card,matches[index]);});

  if(!items.length){
    const empty=panel.querySelector?.('.m26-empty');
    if(empty){
      setCoachActionText(empty.querySelector?.('h3'),coachActionText('coach.actionCenter.emptyTitle'));
      setCoachActionText(empty.querySelector?.('p'),coachActionText('coach.actionCenter.emptyBody'));
    }
  }

  return true;
}

export function resolveCoachActionNavigation(state,{clientId,targetArea='expediente'}={}){
  if(String(state?.identity?.role||'').trim().toLowerCase()!=='coach'){
    throw new Error('M26_COACH_ACTION_FORBIDDEN');
  }
  const safeClientId=guardClientSelection(state,clientId);
  const requested=String(targetArea||'expediente').trim()||'expediente';
  const candidate={...state,selectedClientId:safeClientId};
  const decision=resolveM26Route(candidate,requested);
  if(!decision.allowed)throw new Error(decision.reason||'M26_ROUTE_FORBIDDEN');
  return Object.freeze({clientId:safeClientId,area:decision.area});
}

export function resolveAdaptiveLayout({width = 1440,coarsePointer = false,touchPoints = 0} = {}) {
  const viewportWidth = Number(width);
  const coarse = Boolean(coarsePointer) || Number(touchPoints || 0) > 0;
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) return 'expanded-pointer';
  if (viewportWidth <= 640) return 'compact-touch';
  if (viewportWidth <= 1179) return 'medium-touch';
  if (coarse) return 'expanded-touch';
  return 'expanded-pointer';
}

export function createShellController({ root, store, renderRoute = () => '', getCoachCockpit = () => undefined }) {
  if (!root?.addEventListener) throw new Error('M26_SHELL_ROOT_REQUIRED');
  if (!store?.getState || !store?.subscribe || !store?.navigate || !store?.selectClient) throw new Error('M26_SHELL_STORE_REQUIRED');

  let unsubscribe = null;
  let renderQueued=false;
  let queuedState=null;
  let needsFreshState=false;
  let generation=0;
  let touchRouteTicket=0;
  let cancelPendingCoachActionFocus=null;
  let lastMarkup='';
  let renderedWorkspaceScope=null;
  let observedInteractionScope=null;
  let scopeReplacementPending=false;
  let adaptiveWindow=null;
  let interactionPointerTarget=null;
  let interactionPointerId=null;
  let interactionFocusTarget=null;
  let interactionReleaseTimer=null;
  let formInteractionTarget=null;
  let pendingI18nContinuitySnapshot=null;
  let commandPaletteScope=null;

  const SHELL_INTERACTIVE_SELECTOR='input,textarea,select,[contenteditable="true"],details > summary,button';
  const SHELL_FOCUS_INTERACTIVE_SELECTOR='input,textarea,select,[contenteditable="true"]';
  const SHELL_TOUCH_TEXT_ENTRY_SELECTOR='textarea,[contenteditable="true"],input:not([type]),input[type="text"],input[type="email"],input[type="tel"],input[type="search"],input[type="url"],input[type="number"],input[type="password"]';
  const INTERACTION_RELEASE_GRACE_MS=900;
  const NATIVE_SELECT_INTERACTION_HOLD_MS=30_000;
  function labelControl(node){
    const label=node?.closest?.('label');
    if(!label)return null;
    const explicit=label.control||null;
    if(explicit&&root.contains?.(explicit)&&explicit.matches?.(SHELL_FOCUS_INTERACTIVE_SELECTOR))return explicit;
    const forId=String(label.getAttribute?.('for')||'').trim();
    if(forId){
      const linked=root.ownerDocument?.getElementById?.(forId)||null;
      if(linked&&root.contains?.(linked)&&linked.matches?.(SHELL_FOCUS_INTERACTIVE_SELECTOR))return linked;
    }
    const nested=label.querySelector?.(SHELL_FOCUS_INTERACTIVE_SELECTOR)||null;
    return nested&&root.contains?.(nested)?nested:null;
  }
  function interactiveControl(node){return node?.closest?.(SHELL_INTERACTIVE_SELECTOR)||labelControl(node)||null;}
  function interactionForm(node){return node?.closest?.('form')||labelControl(node)?.closest?.('form')||null;}
  function focusedInteractiveControl(){
    const active=root.ownerDocument?.activeElement;
    return active&&root.contains?.(active)&&active.matches?.(SHELL_FOCUS_INTERACTIVE_SELECTOR)?active:null;
  }
  function commandWorkspaceKey(){
    const state=store.getWorkspaceScopeSnapshot?.()??store.getState();
    return JSON.stringify([state.identity?.id||'',state.identity?.role||'',state.activeArea||'',state.selectedClientId||'']);
  }
  function onCommandPaletteOpened(){commandPaletteScope=commandWorkspaceKey();}
  function onCommandPaletteClosed(event){
    const scope=commandPaletteScope;
    commandPaletteScope=null;
    const restoreFocus=event.detail?.restoreFocus===true;
    const version=generation;
    queueMicrotask(()=>{
      if(version!==generation||!unsubscribe)return;
      if(!flushDeferredRender()||!restoreFocus)return;
      // A deferred shell replacement must not discard the dialog's return
      // focus, or overwrite a focus the person deliberately chose afterwards.
      queueMicrotask(()=>{
        if(version!==generation||!unsubscribe||scope!==commandWorkspaceKey())return;
        const doc=root.ownerDocument;
        if(doc?.activeElement&&doc.activeElement!==doc.body)return;
        root.querySelector?.('[data-coach-command-open]')?.focus?.({preventScroll:true});
      });
    });
  }
  function commandPaletteInteractionActive(){
    if(commandPaletteScope===null)return false;
    const palette=root.querySelector?.('[data-coach-command-palette]');
    if(!palette||palette.hidden){commandPaletteScope=null;return false;}
    if(commandPaletteScope===commandWorkspaceKey())return true;
    // Do not retain a dialog or its keyboard lease across an external change
    // of actor, role, route or selected client.
    closeCoachCommandPalette(root.ownerDocument,{restoreFocus:false});
    if(palette.contains?.(interactionPointerTarget))releasePointerInteraction({deferRender:false});
    const active=root.ownerDocument?.activeElement;
    if(palette.contains?.(active))active?.blur?.();
    return false;
  }
  function interactionScope(){
    const snapshot=store.getWorkspaceScopeSnapshot?.();
    // Canonical revision is constant-size and distinguishes A→B→A and reset.
    if(Number.isSafeInteger(snapshot?.workspaceRevision))return `revision:${snapshot.workspaceRevision}`;
    const state=snapshot||store.getState();
    return JSON.stringify([state.identity?.id||'',state.identity?.role||'',state.identity?.clientId||'',
      state.activeArea||'',state.selectedClientId||'',state.hydration?.status||'',state.admin?.organization?.id||'']);
  }
  function observeInteractionScope(){
    const next=interactionScope();
    if(observedInteractionScope===null){observedInteractionScope=next;return;}
    if(observedInteractionScope===next)return;
    observedInteractionScope=next;
    // A native control can hold a normal content refresh, never a retired
    // workspace. Do not blur explicitly: that could dispatch a save event
    // against the new context. The replacement removes the obsolete DOM.
    scopeReplacementPending=true;
    renderedWorkspaceScope=null;
    releasePointerInteraction({deferRender:false});
    releaseFormInteraction({deferRender:false});
    interactionFocusTarget=null;
    markTextEntryActive(null);
    pendingI18nContinuitySnapshot=null;
    closeCoachCommandPalette(root.ownerDocument,{restoreFocus:false});
    commandPaletteScope=null;
  }
  function shellInteractionActive(){
    observeInteractionScope();
    if(scopeReplacementPending)return false;
    return Boolean(commandPaletteInteractionActive()||interactionPointerTarget||focusedInteractiveControl()||(formInteractionTarget&&root.contains?.(formInteractionTarget)));
  }
  function touchTextEntry(node){
    const direct=node?.closest?.(SHELL_TOUCH_TEXT_ENTRY_SELECTOR)||null;
    if(direct)return direct;
    const control=labelControl(node);
    return control?.matches?.(SHELL_TOUCH_TEXT_ENTRY_SELECTOR)?control:null;
  }
  function markTextEntryActive(control){
    if(!root?.dataset)return;
    if(control&&root.contains?.(control)&&control.matches?.(SHELL_TOUCH_TEXT_ENTRY_SELECTOR))root.dataset.m26TextEntryActive='true';
    else delete root.dataset.m26TextEntryActive;
  }
  function clearInteractionReleaseTimer(){
    if(interactionReleaseTimer===null)return;
    const clearTimer=adaptiveWindow?.clearTimeout?.bind?.(adaptiveWindow)||globalThis.clearTimeout?.bind?.(globalThis);
    clearTimer?.(interactionReleaseTimer);
    interactionReleaseTimer=null;
  }
  function holdFormInteraction(node){
    const form=interactionForm(node);
    if(!form||!root.contains?.(form))return false;
    formInteractionTarget=form;
    return true;
  }

  function releaseFormInteraction({deferRender=true}={}){
    formInteractionTarget=null;
    if(deferRender)queueMicrotask(flushDeferredRender);
  }


  function releasePointerInteraction({deferRender=true}={}){
    clearInteractionReleaseTimer();
    interactionPointerTarget=null;
    interactionPointerId=null;
    if(deferRender)queueMicrotask(flushDeferredRender);
  }

  function schedulePointerRelease(control){
    clearInteractionReleaseTimer();
    if(!control){
      releasePointerInteraction();
      return;
    }
    const tag=String(control?.tagName||'').toLowerCase();
    if(tag!=='select'&&focusedInteractiveControl()===control){
      releasePointerInteraction();
      return;
    }
    const timeoutMs=tag==='select'?NATIVE_SELECT_INTERACTION_HOLD_MS:INTERACTION_RELEASE_GRACE_MS;
    const setTimer=adaptiveWindow?.setTimeout?.bind?.(adaptiveWindow)||globalThis.setTimeout?.bind?.(globalThis);
    if(typeof setTimer!=='function'){
      releasePointerInteraction();
      return;
    }
    interactionReleaseTimer=setTimer(()=>{
      interactionReleaseTimer=null;
      interactionPointerTarget=null;
      interactionPointerId=null;
      queueMicrotask(flushDeferredRender);
    },timeoutMs);
  }

  function disclosureBaseKey(details){
    if(!details)return '';
    const id=String(details.id||'').trim();
    if(id)return 'id:'+id;
    const data=[...(details.attributes||[])]
      .filter((attr)=>String(attr?.name||'').startsWith('data-'))
      .map((attr)=>String(attr.name)+'='+String(attr.value||''))
      .sort()
      .join('|');
    const classes=[...(details.classList||[])].sort().join('.');
    const summary=String(details.querySelector?.(':scope > summary')?.textContent||'').replace(/\s+/gu,' ').trim().slice(0,160);
    return [classes,data,summary].join('::');
  }


  function captureDisclosureContinuity(){
    const details=[...(root.querySelectorAll?.('details')||[])];
    const seen=new Map();
    const open=[];
    for(const node of details){
      const key=disclosureBaseKey(node);
      const ordinal=seen.get(key)||0;
      seen.set(key,ordinal+1);
      if(node.open||node.hasAttribute?.('open'))open.push(Object.freeze({key,ordinal}));
    }
    return open;
  }

  function restoreDisclosureContinuity(snapshot=[]){
    if(!snapshot?.length)return false;
    const wanted=new Map(snapshot.map((item)=>[item.key+':'+item.ordinal,true]));
    const seen=new Map();
    let restored=false;
    for(const node of root.querySelectorAll?.('details')||[]){
      const key=disclosureBaseKey(node);
      const ordinal=seen.get(key)||0;
      seen.set(key,ordinal+1);
      if(!wanted.has(key+':'+ordinal))continue;
      node.open=true;
      node.setAttribute?.('open','');
      node.querySelector?.(':scope > summary')?.setAttribute?.('aria-expanded','true');
      if(node.matches?.('details.m26-mobile-more'))syncMobileMoreBackground(node,true);
      restored=true;
    }
    return restored;
  }

  function setSettingsOpen(details,open){
    if(!details)return false;
    const next=Boolean(open);
    details.open=next;
    if(next)details.setAttribute?.('open','');
    else details.removeAttribute?.('open');
    details.querySelector?.(':scope > summary')?.setAttribute?.('aria-expanded',next?'true':'false');
    return next;
  }

  function continuitySurface(control){
    if(control?.closest?.('.m26-settings-route'))return 'settings-route';
    if(control?.closest?.('[data-m26-motion-preference-route]'))return 'admin-motion-route';
    if(control?.closest?.('details.m26-settings-menu'))return 'settings-popover';
    return 'shell';
  }

  function captureControlContinuity(control){
    if(!control)return null;
    const settingsOpen=Boolean(control.closest?.('details.m26-settings-menu')?.open);
    const surface=continuitySurface(control);
    if(control.matches?.('[data-m26-ui-locale]'))return Object.freeze({kind:'locale',settingsOpen,surface});
    if(control.matches?.('[data-m26-ui-language]'))return Object.freeze({kind:'language',value:String(control.value||''),settingsOpen,surface});
    if(control.matches?.('[data-m26-preference]'))return Object.freeze({kind:'preference',path:String(control.getAttribute?.('data-m26-preference')||''),settingsOpen,surface});
    if(control.matches?.('[data-m26-client-select]'))return Object.freeze({kind:'client',settingsOpen:false,surface});
    return null;
  }

  function continuityControls(snapshot){
    if(!snapshot)return [];
    const surfaceRoot=
      snapshot.surface==='settings-route'
        ?root.querySelector?.('.m26-settings-route')
        :snapshot.surface==='admin-motion-route'
          ?root.querySelector?.('[data-m26-motion-preference-route]')
        :snapshot.surface==='settings-popover'
          ?root.querySelector?.('details.m26-settings-menu')
          :root;
    return [...(surfaceRoot?.querySelectorAll?.(SHELL_INTERACTIVE_SELECTOR)||[])];
  }

  function findContinuityControl(snapshot){
    if(!snapshot)return null;
    const controls=continuityControls(snapshot);
    if(snapshot.kind==='locale')return controls.find((node)=>node.matches?.('[data-m26-ui-locale]'))||null;
    if(snapshot.kind==='language')return controls.find((node)=>node.matches?.('[data-m26-ui-language]')&&String(node.value||'')===snapshot.value)||null;
    if(snapshot.kind==='preference')return controls.find((node)=>node.matches?.('[data-m26-preference]')&&String(node.getAttribute?.('data-m26-preference')||'')===snapshot.path)||null;
    if(snapshot.kind==='client')return controls.find((node)=>node.matches?.('[data-m26-client-select]'))||null;
    return null;
  }

  function restoreControlContinuity(snapshot,{defer=false}={}){
    if(!snapshot)return false;
    const apply=()=>{
      if(snapshot.settingsOpen){
        const settings=root.querySelector?.('details.m26-settings-menu');
        if(settings)settings.open=true;
      }
      const replacement=findContinuityControl(snapshot);
      replacement?.focus?.({preventScroll:true});
      return Boolean(replacement);
    };
    if(!defer)return apply();

    const windowLike=adaptiveWindow||root.ownerDocument?.defaultView||globalThis.window||globalThis;
    const version=generation,ticket=touchRouteTicket;
    const before=root.ownerDocument?.activeElement;
    const run=()=>queueMicrotask(()=>{
      if(version!==generation||ticket!==touchRouteTicket||!unsubscribe)return;
      const active=root.ownerDocument?.activeElement;
      // Do not steal focus from a control chosen while localization settled.
      if(active&&active!==before&&active!==root.ownerDocument?.body&&active!==findContinuityControl(snapshot))return;
      apply();
    });
    if(typeof windowLike?.requestAnimationFrame==='function')windowLike.requestAnimationFrame(run);
    else run();
    return true;
  }

  function rerenderPreservingControl(control){
    const snapshot=captureControlContinuity(control);
    releasePointerInteraction({deferRender:false});
    queuedState=null;
    needsFreshState=false;
    lastMarkup='';
    const rendered=renderNow(readShellSnapshot(),{force:true});
    if(snapshot?.kind==='locale'||snapshot?.kind==='language'){
      pendingI18nContinuitySnapshot={snapshot,version:generation,ticket:touchRouteTicket,before:root.ownerDocument?.activeElement};
      restoreControlContinuity(snapshot,{defer:true});
    }else{
      restoreControlContinuity(snapshot);
    }
    return rendered;
  }

  function onI18nSwitchSettled(){
    const pending=pendingI18nContinuitySnapshot;
    pendingI18nContinuitySnapshot=null;
    if(!pending||pending.version!==generation||pending.ticket!==touchRouteTicket||!unsubscribe)return;
    const active=root.ownerDocument?.activeElement;
    if(active&&active!==pending.before&&active!==root.ownerDocument?.body&&active!==findContinuityControl(pending.snapshot))return;
    restoreControlContinuity(pending.snapshot,{defer:true});
  }

  function syncAdaptiveLayout(){
    const target=adaptiveWindow||root.ownerDocument?.defaultView||globalThis.window||null;
    const width=Number(target?.innerWidth)||Number(root?.clientWidth)||1440;
    const coarsePointer=Boolean(target?.matchMedia?.('(pointer: coarse)')?.matches);
    const touchPoints=Number(target?.navigator?.maxTouchPoints||0);
    const layout=resolveAdaptiveLayout({width,coarsePointer,touchPoints});
    if(root?.dataset){
      root.dataset.m26Layout=layout;
      root.dataset.m26Input=coarsePointer||touchPoints>0?'touch':'pointer';
    }
    closeUnavailableMobileMore(root);
    return layout;
  }

  function clearClientSwitchBusy(){
    if(root?.dataset)delete root.dataset.m26ClientSwitching;
    for(const selector of root.querySelectorAll?.('[data-m26-client-select]')||[]){
      selector.removeAttribute?.('aria-busy');
      selector.disabled=false;
    }
  }

  function renderWorkspaceFrame(viewModel){
    const markup=renderM26Shell(viewModel,'');
    if(markup===lastMarkup){clearClientSwitchBusy();return false;}
    closeCoachCommandPalette(root.ownerDocument,{restoreFocus:false});
    root.innerHTML=markup;
    lastMarkup=markup;
    syncAdaptiveLayout();
    clearClientSwitchBusy();
    root.dispatchEvent(new CustomEvent('m26:shell-frame-ready',{bubbles:false,detail:{role:viewModel.identity?.role||'',area:viewModel.activeArea||''}}));
    return true;
  }


  // Records ONLY route stage names and duration in opted-in QA memory. No
  // identifiers, payloads, private text or network content are ever logged.
  // Production does not allocate the QA diagnostic structure.
  function readShellSnapshot(){
    const performanceLike=root.ownerDocument?.defaultView?.performance;
    const started=performanceLike?.now?.()??0;
    const snapshot=typeof store.getRenderSnapshot==='function'
      ?store.getRenderSnapshot()
      :store.getState();
    const finished=performanceLike?.now?.()??started;
    markQaShellStage('render-snapshot',
      store.getNavigationSnapshot?.()?.activeArea||'',
      finished-started);
    return snapshot;
  }

  function markQaShellStage(phase,area='',elapsedMs=null){
    const qa=globalThis.__IBERFIT_QA_AUTH_INPUT_EVENTS__;
    if(!qa||!Array.isArray(qa.appStageTimes))return;
    const rows=Array.isArray(qa.shellRouteTimings)?qa.shellRouteTimings:(qa.shellRouteTimings=[]);
    rows.push({phase:String(phase).slice(0,40),
      area:String(area).slice(0,30),
      elapsedMs:Number.isFinite(elapsedMs)?Math.round(elapsedMs):null,
      // Monotonic QA-only clock to compare click/commit/paint. No PII or body.
      atMs:Math.round(root.ownerDocument?.defaultView?.performance?.now?.()||0)});
    if(rows.length>60)rows.splice(0,rows.length-60);
  }

  function renderNow(state = readShellSnapshot(),{force=false}={}) {
    if(!force&&shellInteractionActive()){
      queuedState=state;
      return false;
    }
    const shellStartedAt=Date.now();
    const viewModel = createShellViewModel(state);
    const area=String(viewModel.activeArea||'');
    markQaShellStage('view-model',area,Date.now()-shellStartedAt);
    const routeMarkup = viewModel.mode === 'authenticated' ? renderRoute(viewModel, state) : '';
    markQaShellStage('route-markup',area,Date.now()-shellStartedAt);
    const markup=renderM26Shell(viewModel, routeMarkup);
    markQaShellStage('shell-markup',area,Date.now()-shellStartedAt);
    // A visually identical frame can belong to a different account or Client.
    // Never use markup equality alone to retain a previous workspace's DOM.
    const workspaceScope=JSON.stringify([viewModel.mode,state?.identity?.id||'',viewModel.identity?.role||'',area,
      viewModel.identity?.clientId||'',state?.selectedClientId||'',state?.admin?.organization?.id||'']);
    const sameWorkspace=renderedWorkspaceScope===workspaceScope;
    if(markup===lastMarkup&&sameWorkspace){clearClientSwitchBusy();return false;}
    // An external route/role transition can arrive while "Más" is expanded.
    // Never resurrect that old drawer (and its inert workspace) on the new route.
    // Same-route state refreshes still preserve the reader's disclosure state.
    const previousRole=String(root.querySelector?.('.m26-shell')?.getAttribute?.('data-m26-role')||'');
    const previousArea=String(root.querySelector?.('[data-m26-area][aria-current="page"]')?.getAttribute?.('data-m26-area')||'');
    const active=root.ownerDocument?.activeElement;
    const focusedMore=active?.closest?.('details.m26-client-bottom-nav-more,details.m26-mobile-more');
    const professionalMore=focusedMore?.matches?.('details.m26-mobile-more')===true;
    // Native summaries are not editable controls: never hold the render lease
    // just because one is focused. Preserve focus across a same-workspace
    // replacement only for an explicitly identified, unambiguous disclosure.
    const focusedDisclosure=sameWorkspace&&active?.matches?.('details[id] > summary')&&root.contains?.(active)
      ?active.parentElement:null;
    const focusedDisclosureId=focusedDisclosure?.id||null;
    const focusedMoreKey=sameWorkspace&&focusedMore&&root.contains?.(focusedMore)
      ?active.matches?.('summary')?'summary':active.hasAttribute?.('data-m26-client-context-guide-open')?'guide':active.getAttribute?.('data-m26-area')||null
      :null;
    const includeMobileMore=previousRole===String(viewModel.identity?.role||'')&&previousArea===String(viewModel.activeArea||'')&&sameWorkspace;
    if(!includeMobileMore){
      const oldMobileMore=root.querySelector?.('details.m26-mobile-more[open]');
      if(oldMobileMore)setMobileMoreOpen(oldMobileMore,false);
      // Cliente uses a separate production bottom dock, never the shell drawer.
      // An external route/role transition must not resurrect its old disclosure.
      const oldClientMore=root.querySelector?.('details.m26-client-bottom-nav-more[open]');
      if(oldClientMore){
        oldClientMore.open=false;
        oldClientMore.removeAttribute?.('open');
        oldClientMore.querySelector?.(':scope > summary')?.setAttribute?.('aria-expanded','false');
      }
    }
    // Any event delivered after invalidation still belongs to the retired DOM.
    if(scopeReplacementPending){
      releasePointerInteraction({deferRender:false});
      releaseFormInteraction({deferRender:false});
      interactionFocusTarget=null;
      markTextEntryActive(null);
    }
    const disclosureSnapshot=sameWorkspace&&viewModel.mode==='authenticated'?captureDisclosureContinuity():[];
    closeCoachCommandPalette(root.ownerDocument,{restoreFocus:false});
    root.innerHTML = markup;
    lastMarkup=markup;
    restoreDisclosureContinuity(disclosureSnapshot);
    renderedWorkspaceScope=workspaceScope;
    scopeReplacementPending=false;
    markQaShellStage('dom-committed',area,Date.now()-shellStartedAt);
    syncAdaptiveLayout();
    enhanceCoachActionCenter({root,shellVm:viewModel,state,coachCockpit:getCoachCockpit()});
    enhanceNativeWorkspace({root,viewModel});
    enhanceCliente360({root,viewModel,state});
    enhanceProgressContinuity({root,viewModel,state});
    enhanceSessionReadiness({root,viewModel,state});
    enhanceSessionFocus({root,viewModel});
    enhanceExerciseHistoryWindow({root,viewModel});
    revalidatePendingSessionEntry(root,{state,now:new Date(),buildContext:buildAdaptiveSessionContext,buildDecision:buildSessionEntryDecision});
    clearClientSwitchBusy();
    // The old DOM can be replaced by a same-route background refresh while
    // the user navigates the disclosure. Restore only that exact focus.
    if(focusedMoreKey){
      const more=root.querySelector?.(professionalMore?'details.m26-mobile-more':'details.m26-client-bottom-nav-more');
      const summary=more?.querySelector?.(':scope > summary');
      const items=professionalMore?professionalMoreItems(more):clientMoreMenuItems(more);
      const destination=focusedMoreKey==='summary'?summary:
        more?.open?items.find(item=>focusedMoreKey==='guide'
          ?item.hasAttribute?.('data-m26-client-context-guide-open')
          :item.getAttribute?.('data-m26-area')===focusedMoreKey):null;
      const target=destination||summary;
      if(target&&(!target.getClientRects||target.getClientRects().length>0))target.focus?.({preventScroll:true});
    }
    if(!focusedMoreKey&&focusedDisclosureId&&root.ownerDocument?.activeElement===root.ownerDocument?.body){
      const matches=[...(root.querySelectorAll?.('details[id]')||[])].filter(node=>node.id===focusedDisclosureId);
      const target=matches.length===1?matches[0].querySelector?.(':scope > summary'):null;
      if(target&&(!target.getClientRects||target.getClientRects().length>0))target.focus?.({preventScroll:true});
    }
    markQaShellStage('enhancements-complete',area,Date.now()-shellStartedAt);
    root.dispatchEvent(new CustomEvent('m26:shell-rendered',{bubbles:false,detail:{role:viewModel.identity?.role||'',area:viewModel.activeArea||''}}));
    // QA-only elapsed timing: distinguish synchronous event-listener load
    // from deferred microtask/next-frame work, without retaining private data.
    markQaShellStage('shell-event-dispatched',area,Date.now()-shellStartedAt);
    return true;
  }

  function flushDeferredRender(){
    if(renderQueued||(!queuedState&&!needsFreshState)||shellInteractionActive())return false;
    // The latest canonical state wins over a stale captured snapshot.
    const next=needsFreshState?undefined:queuedState;
    queuedState=null;
    interactionPointerTarget=null;
    scheduleRender(next);
    return true;
  }

  function renderSafely(state){
    if(shellInteractionActive()){
      // The deferred frame must read the latest state, not clone an archive
      // during every keystroke or retain an obsolete owner snapshot.
      if(state===undefined){
        needsFreshState=true;
        queuedState=null;
      }else if(!needsFreshState){
        queuedState=state;
      }
      return false;
    }
    const next=needsFreshState||state===undefined?readShellSnapshot():state;
    queuedState=null;
    needsFreshState=false;
    return renderNow(next);
  }

  function scheduleRender(state){
    // Invalidation carries no massive historical payload. Clone once only
    // when actually drawing a frame; discard intermediate obsolete updates.
    if(state===undefined){
      needsFreshState=true;
      queuedState=null;
    }else if(!needsFreshState){
      queuedState=state;
    }
    if(shellInteractionActive())return;
    if(renderQueued)return;
    renderQueued=true;
    const token=generation;
    queueMicrotask(()=>{
      if(token!==generation)return;
      renderQueued=false;
      if(shellInteractionActive())return;
      // A synchronous render may already have consumed this invalidation.
      // Never render the null sentinel as an unauthenticated workspace. A
      // newer invalidation, if present, still belongs to this queued task.
      if(!needsFreshState&&!queuedState)return;
      const next=needsFreshState?readShellSnapshot():queuedState;
      needsFreshState=false;
      queuedState=null;
      renderNow(next);
    });
  }

  function onPointerDown(event){
    if(event.isPrimary===false)return;
    const previous=interactionPointerTarget;
    clearInteractionReleaseTimer();
    const submitControl=event.target?.closest?.('button[type="submit"],input[type="submit"]');
    const pointerForm=interactionForm(event.target);
    if(formInteractionTarget&&(!pointerForm||pointerForm!==formInteractionTarget||submitControl?.closest?.('form')===formInteractionTarget)){
      releaseFormInteraction({deferRender:false});
    }
    if(pointerForm)formInteractionTarget=pointerForm;
    interactionPointerTarget=interactiveControl(event.target);
    interactionPointerId=interactionPointerTarget?(event.pointerId??null):null;
    if(previous&&!interactionPointerTarget&&!formInteractionTarget)queueMicrotask(flushDeferredRender);
  }
  function sameInteractionPointer(event){
    return event?.isPrimary!==false&&(interactionPointerId===null||event?.pointerId===undefined||event.pointerId===interactionPointerId);
  }
  function onPointerRelease(event){
    if(!sameInteractionPointer(event))return;
    const control=interactionPointerTarget;
    const areaButton=event.target?.closest?.('[data-m26-area]');
    const mobileMore=areaButton?.closest?.('details.m26-mobile-more');
    const pointerType=String(event.pointerType||'').toLowerCase();

    if(
      event.isPrimary!==false&&
      mobileMore&&
      areaButton&&
      control===areaButton&&
      ['touch','pen'].includes(pointerType)
    ){
      markMobileMoreCanonicalCommit(event,root.ownerDocument);
      releasePointerInteraction({deferRender:false});
      areaButton.click?.();
      return;
    }

    schedulePointerRelease(control);
  }
  function onPointerCancel(event){
    if(sameInteractionPointer(event))releasePointerInteraction();
  }
  // A mouse/pen may finish outside the shell; never retain the pointer lease
  // indefinitely. Leave the independent editable/form lease untouched.
  function onOutsidePointerEnd(event){
    if(!interactionPointerTarget||!sameInteractionPointer(event)||root.contains?.(event.target))return;
    releasePointerInteraction();
  }
  function onWindowBlur(){
    if(interactionPointerTarget)releasePointerInteraction();
  }
  function onFocusIn(event){
    if(formInteractionTarget&&!formInteractionTarget.contains?.(event.target))releaseFormInteraction({deferRender:false});
    const control=interactiveControl(event.target);
    if(!control)return;
    holdFormInteraction(control);
    interactionFocusTarget=control.matches?.(SHELL_FOCUS_INTERACTIVE_SELECTOR)?control:null;
    markTextEntryActive(touchTextEntry(control));
    const tag=String(control?.tagName||'').toLowerCase();
    if(interactionPointerTarget===control&&!['select','button'].includes(tag)){
      clearInteractionReleaseTimer();
      interactionPointerTarget=null;
      interactionPointerId=null;
    }
  }
  function onFocusOut(event){
    const control=interactiveControl(event.target);
    if(!control)return;
    if(interactionPointerTarget===control&&String(control?.tagName||'').toLowerCase()!=='select'){
      releasePointerInteraction({deferRender:false});
    }
    queueMicrotask(()=>{
      const active=focusedInteractiveControl();
      interactionFocusTarget=active;
      markTextEntryActive(touchTextEntry(active));
      const rawActive=root.ownerDocument?.activeElement;
      if(formInteractionTarget&&rawActive&&rawActive!==root.ownerDocument?.body&&!formInteractionTarget.contains?.(rawActive)){
        releaseFormInteraction();
        return;
      }
      flushDeferredRender();
    });
  }

  function onInputActivity(event){
    const control=interactiveControl(event.target);
    if(!control)return;
    holdFormInteraction(control);
  }

  function onFormSubmit(event){
    const form=event.target?.closest?.('form');
    if(!form||form!==formInteractionTarget)return;
    const active=root.ownerDocument?.activeElement;
    if(active&&form.contains?.(active))active.blur?.();
    interactionFocusTarget=null;
    markTextEntryActive(null);
    releaseFormInteraction({deferRender:false});
  }

  function renderedArea(){
    return String(root.querySelector?.('[data-m26-area][aria-current="page"]')?.getAttribute?.('data-m26-area')||'');
  }

  function reconcileRouteRender(area){
    const expected=String(area||'');
    const version=generation,ticket=touchRouteTicket;
    queueMicrotask(()=>{
      if(version!==generation||ticket!==touchRouteTicket||!unsubscribe)return;
      // Skip an expensive, full-history state clone when the route changed
      // again or its authenticated DOM is already on the intended area.
      const active=store.getNavigationSnapshot?.()?.activeArea;
      if((active!==undefined&&String(active)!==expected)||renderedArea()===expected)return;
      const state=readShellSnapshot();
      if(String(state.activeArea||'')!==expected)return;
      queuedState=null;
      needsFreshState=false;
      lastMarkup='';
      renderNow(state,{force:true});
    });
  }

  function focusMain(){
    const version=generation,ticket=touchRouteTicket;
    queueMicrotask(()=>{
      if(version!==generation||ticket!==touchRouteTicket||!unsubscribe)return;
      const main=root.querySelector?.('#m26-main');
      if(!main)return;
      // Coach U38 may hold a 45-page immutable archive. Native focus with
      // automatic scroll synchronously forces expensive page-wide layout while
      // the freshly rendered directory is waiting for its first paint.
      // Preserve the semantic main landmark/focus without that implicit reflow.
      const coach=store.getNavigationSnapshot?.()?.identity?.role==='coach';
      if(!coach){main.focus?.({preventScroll:false});return;}
      const start=root.ownerDocument?.defaultView?.performance?.now?.()??0;
      main.focus?.({preventScroll:true});
      // The old route's document scroll must not survive a Coach route switch.
      // Reset the known scroll containers directly, without scrollIntoView or
      // a second layout-dependent focus pass. Other roles stay unchanged.
      const documentScroller=root.ownerDocument?.scrollingElement;
      if(documentScroller?.scrollTop>0)documentScroller.scrollTop=0;
      if(main.scrollTop>0)main.scrollTop=0;
      const duration=(root.ownerDocument?.defaultView?.performance?.now?.()??start)-start;
      markQaShellStage('main-focus-scroll-reset',store.getNavigationSnapshot?.()?.activeArea||'',duration);
    });
  }
  const COACH_ACTION_FOCUS_TARGETS=Object.freeze({
    'action-outcome':'[data-m26-coach-focus="action-outcome"]',
    'next-session-preparation':'[data-next-session-preparation]',
  });
  function normalizedCoachActionFocus(value){
    const key=String(value||'').trim();
    return Object.prototype.hasOwnProperty.call(COACH_ACTION_FOCUS_TARGETS,key)?key:'';
  }
  function focusCoachActionTarget(key){
    const safe=normalizedCoachActionFocus(key);
    if(!safe)return false;
    const target=root.querySelector?.(COACH_ACTION_FOCUS_TARGETS[safe]);
    if(!target)return false;
    const reducedMotion=root.ownerDocument?.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches===true;
    try{target.scrollIntoView?.({behavior:reducedMotion?'instant':'smooth',block:'start'});}catch{target.scrollIntoView?.();}
    try{target.focus?.({preventScroll:true});}catch{target.focus?.();}
    return true;
  }
  function scheduleCoachActionTargetFocus(key){
    const safe=normalizedCoachActionFocus(key);
    if(!safe)return null;
    cancelPendingCoachActionFocus?.();
    const version=generation,ticket=touchRouteTicket;
    let active=true;
    const cancel=()=>{
      if(!active)return;
      active=false;
      root.removeEventListener?.('m26:shell-rendered',onRendered);
      if(cancelPendingCoachActionFocus===cancel)cancelPendingCoachActionFocus=null;
    };
    const onRendered=()=>{
      if(!active)return;
      cancel();
      if(version!==generation||ticket!==touchRouteTicket||!unsubscribe)return;
      if(!focusCoachActionTarget(safe))focusMain();
    };
    cancelPendingCoachActionFocus=cancel;
    root.addEventListener?.('m26:shell-rendered',onRendered,{once:true});
    return cancel;
  }

  function markClientSwitchBusy(source){
    if(root?.dataset)root.dataset.m26ClientSwitching='true';
    source?.setAttribute?.('aria-busy','true');
  }

  function switchClient(rawClientId,{openExpediente=false,source=null,preserveSourceFocus=false}={}){
    touchRouteTicket+=1;
    const current=store.getRouteAuthorizationSnapshot?.()??store.getState();
    const requested=String(rawClientId||'').trim();
    if(!requested){
      if(source&&'value' in source)source.value=current.selectedClientId||'';
      clearClientSwitchBusy();
      return false;
    }
    try{
      const clientId=guardClientSelection(current,requested);
      const sameClient=String(current.selectedClientId||'')===String(clientId);
      const alreadyOpen=String(current.activeArea||'')==='expediente';
      if(sameClient&&(!openExpediente||alreadyOpen)){
        clearClientSwitchBusy();
        return false;
      }
      if(openExpediente)markQaShellStage('client-switch-commit','expediente');
      markClientSwitchBusy(source);
      if(!sameClient&&openExpediente&&!alreadyOpen&&typeof store.selectClientAndNavigateFast==='function'){
        store.selectClientAndNavigateFast(clientId,'expediente');
      }else{
        if(!sameClient&&typeof store.selectClientFast==='function')store.selectClientFast(clientId);
        else if(!sameClient)store.selectClient(clientId);
        if(openExpediente&&!alreadyOpen&&typeof store.navigateFast==='function')store.navigateFast('expediente');
        else if(openExpediente&&!alreadyOpen)store.navigate('expediente');
      }
      if(openExpediente)markQaShellStage('client-switch-store-updated','expediente');
      if(preserveSourceFocus&&source)rerenderPreservingControl(source);
      else focusMain();
      return true;
    }catch(error){
      clearClientSwitchBusy();
      if(source&&'value' in source)source.value=(store.getRouteAuthorizationSnapshot?.()??store.getState()).selectedClientId||'';
      root.dispatchEvent(new CustomEvent('m26:access-denied',{bubbles:true,detail:{code:error.message}}));
      return false;
    }
  }

  function openCoachAction(source){
    touchRouteTicket+=1;
    const current=store.getRouteAuthorizationSnapshot?.()??store.getState();
    let cancelTargetFocus=null;
    try{
      const decision=resolveCoachActionNavigation(current,{
        clientId:source?.getAttribute?.('data-m26-client-id')||source?.getAttribute?.('data-m26-select-client'),
        targetArea:source?.getAttribute?.('data-m26-target-area')||'expediente',
      });
      const targetFocus=normalizedCoachActionFocus(source?.getAttribute?.('data-m26-target-focus'));
      const sameClient=String(current.selectedClientId||'')===String(decision.clientId);
      const sameArea=String(current.activeArea||'')===String(decision.area);
      if(sameClient&&sameArea){
        clearClientSwitchBusy();
        return targetFocus?focusCoachActionTarget(targetFocus):false;
      }
      markClientSwitchBusy(source);
      cancelTargetFocus=targetFocus?scheduleCoachActionTargetFocus(targetFocus):null;
      if(!sameClient&&!sameArea&&typeof store.selectClientAndNavigateFast==='function'){
        store.selectClientAndNavigateFast(decision.clientId,decision.area);
      }else{
        if(!sameClient&&typeof store.selectClientFast==='function')store.selectClientFast(decision.clientId);
        else if(!sameClient)store.selectClient(decision.clientId);
        if(!sameArea&&typeof store.navigateFast==='function')store.navigateFast(decision.area);
        else if(!sameArea)store.navigate(decision.area);
      }
      if(!targetFocus)focusMain();
      return true;
    }catch(error){
      cancelTargetFocus?.();
      clearClientSwitchBusy();
      root.dispatchEvent(new CustomEvent('m26:access-denied',{bubbles:true,detail:{code:error.message}}));
      return false;
    }
  }

  function openClientArea(source){
    touchRouteTicket+=1;
    const current=store.getRouteAuthorizationSnapshot?.()??store.getState();
    try{
      const requestedClientId=source?.getAttribute?.('data-m26-client-id')||source?.getAttribute?.('data-m26-select-client');
      const clientId=guardClientSelection(current,requestedClientId);
      const rawTargetArea=String(source?.getAttribute?.('data-m26-open-client-area')||'expediente').trim()||'expediente';
      const targetArea=roleScopedArea(current,rawTargetArea);
      const candidate={...current,selectedClientId:clientId};
      const decision=resolveM26Route(candidate,targetArea);
      if(!decision.allowed)throw new Error(decision.reason||'M26_ROUTE_FORBIDDEN');
      const sameClient=String(current.selectedClientId||'')===String(clientId);
      const sameArea=String(current.activeArea||'')===String(decision.area);
      if(sameClient&&sameArea){
        clearClientSwitchBusy();
        return false;
      }
      markClientSwitchBusy(source);
      if(!sameClient&&!sameArea&&typeof store.selectClientAndNavigateFast==='function'){
        store.selectClientAndNavigateFast(clientId,decision.area);
      }else{
        if(!sameClient&&typeof store.selectClientFast==='function')store.selectClientFast(clientId);
        else if(!sameClient)store.selectClient(clientId);
        if(!sameArea&&typeof store.navigateFast==='function')store.navigateFast(decision.area);
        else if(!sameArea)store.navigate(decision.area);
      }
      focusMain();
      return true;
    }catch(error){
      clearClientSwitchBusy();
      root.dispatchEvent(new CustomEvent('m26:access-denied',{bubbles:true,detail:{code:error.message}}));
      return false;
    }
  }


  // A role-choice dialog is outside the inert application shell. Receive its
  // activation in capture phase so another workspace click handler cannot
  // swallow the explicit, already-authorized choice. Sidebar role changes
  // continue through the normal delegated click handler.
  function dispatchRoleChoice(button){
    touchRouteTicket+=1;
    releasePointerInteraction({deferRender:false});
    releaseFormInteraction({deferRender:false});
    root.dispatchEvent(new CustomEvent('m26:switch-role',{
      bubbles:true,
      detail:{role:button.getAttribute('data-m26-switch-role')},
    }));
  }
  function onRoleChoiceClick(event){
    const button=event.target?.closest?.('.m26-role-choice [data-m26-switch-role]');
    if(!button||!root.contains(button))return;
    event.preventDefault?.();
    event.stopImmediatePropagation?.();
    dispatchRoleChoice(button);
  }

  function onClick(event) {
    const settingsSummary=event.target.closest?.('.m26-settings-menu > summary');
    if(settingsSummary){
      const details=settingsSummary.closest?.('details.m26-settings-menu');
      if(details){
        event.preventDefault?.();
        event.stopPropagation?.();
        releasePointerInteraction({deferRender:false});
        setSettingsOpen(details,!(details.open||details.hasAttribute?.('open')));
        queueMicrotask(flushDeferredRender);
        return;
      }
    }

    const clientMoreSummary=event.target.closest?.('details.m26-client-bottom-nav-more > summary');
    if(clientMoreSummary){
      const details=clientMoreSummary.closest?.('details.m26-client-bottom-nav-more');
      if(details){
        event.preventDefault?.();
        const next=!(details.open||details.hasAttribute?.('open'));
        details.open=next;
        if(next)details.setAttribute?.('open','');
        else details.removeAttribute?.('open');
        clientMoreSummary.setAttribute?.('aria-expanded',next?'true':'false');
        if(next&&event.detail===0){
          const first=clientMoreMenuItems(details)[0];
          first?.focus?.({preventScroll:true});
          first?.scrollIntoView?.({block:'nearest',inline:'nearest'});
        }
        return;
      }
    }

    const mobileMoreSummary=event.target.closest?.('.m26-mobile-more > summary');
    if(mobileMoreSummary){
      const details=mobileMoreSummary.closest?.('details.m26-mobile-more');
      if(details){
        event.preventDefault?.();
        const open=setMobileMoreOpen(details,!(details.open||details.hasAttribute?.('open')));
        // The open summary becomes the dimmed backdrop on compact screens.
        // Keyboard activation needs a visible focus target inside the drawer.
        if(open&&event.detail===0){
          const first=professionalMoreItems(details)[0];
          first?.focus?.({preventScroll:true});
          first?.scrollIntoView?.({block:'nearest',inline:'nearest'});
        }
        return;
      }
    }

    const intakeButton=event.target.closest?.('[data-admin-intake-open]');
    if(intakeButton){
      event.preventDefault?.();
      openNativeAdminIntake(root);
      return;
    }

    const expedienteTab=event.target.closest?.('[data-m26-expediente-tab]');
    if(expedienteTab){
      const host=expedienteTab.closest?.('[data-m26-expediente]');
      const view=String(expedienteTab.getAttribute('data-m26-expediente-tab')||'').trim();
      if(host&&['resumen','contexto','perfil','plan'].includes(view)){
        host.dataset.m26ExpedienteView=view;
        for(const tab of host.querySelectorAll?.('[data-m26-expediente-tab]')||[]){
          const selected=tab.getAttribute('data-m26-expediente-tab')===view;
          tab.setAttribute('aria-selected',selected?'true':'false');
          tab.tabIndex=selected?0:-1;
        }
      }
      return;
    }

    const roleButton=event.target.closest?.('[data-m26-switch-role]');
    if(roleButton){
      dispatchRoleChoice(roleButton);
      return;
    }

    const contextualClientButton=event.target.closest?.('[data-m26-open-client-area]');
    if(contextualClientButton){
      event.preventDefault?.();
      event.stopPropagation?.();
      openClientArea(contextualClientButton);
      return;
    }

    const coachActionButton=event.target.closest?.('[data-m26-coach-action]');
    if(coachActionButton){
      event.preventDefault?.();
      event.stopPropagation?.();
      openCoachAction(coachActionButton);
      return;
    }

    const clientButton = event.target.closest?.('[data-m26-select-client]');
    if (clientButton) {
      switchClient(clientButton.getAttribute('data-m26-select-client'),{openExpediente:true,source:clientButton});
      return;
    }

    const areaButton = event.target.closest?.('[data-m26-area]');
    if (areaButton) {
      // Even selecting the current route supersedes an earlier deferred click.
      const ticket=++touchRouteTicket;
      const mobileMore=areaButton.closest?.('details.m26-mobile-more');
      if(mobileMore)setMobileMoreOpen(mobileMore,false);
      const clientBottomMore=areaButton.closest?.('details.m26-client-bottom-nav-more');
      if(clientBottomMore){
        clientBottomMore.open=false;
        clientBottomMore.removeAttribute?.('open');
        clientBottomMore.querySelector?.(':scope > summary')?.setAttribute?.('aria-expanded','false');
      }
      const rawNextArea = areaButton.getAttribute('data-m26-area');
      // Fail-closed role/service/owner checks still run through the exact
      // route guard, but they must not clone all U38 history just to read
      // identity and a two-client directory.
      const current=store.getRouteAuthorizationSnapshot?.()??store.getState();
      const continuationSource=areaButton.getAttribute('data-m26-work-continuation');
      const continuationIntent=continuationSource?Object.freeze({
        actorId:areaButton.getAttribute('data-m26-work-actor'),role:areaButton.getAttribute('data-m26-work-role'),
        origin:areaButton.getAttribute('data-m26-work-origin'),personId:areaButton.getAttribute('data-m26-work-person')||null,
        key:areaButton.getAttribute('data-m26-work-key'),area:rawNextArea,source:continuationSource,
      }):null;
      if(continuationIntent&&!workContinuationIntentMatches(current,continuationIntent)){
        reconcileRouteRender(current.activeArea);
        focusMain();
        return;
      }
      const nextArea=roleScopedArea(current,rawNextArea);
      const decision = resolveM26Route(current, nextArea);
      if(String(current.activeArea||'')===String(decision.area||'')){
        reconcileRouteRender(decision.area);
        focusMain();
        return;
      }
      releasePointerInteraction({deferRender:false});
      releaseFormInteraction({deferRender:false});
      const documentLike=root.ownerDocument||globalThis.document;
      const windowLike=documentLike?.defaultView||globalThis.window;
      markQaShellStage('route-click',decision.area);
      const version=generation;
      const ownerId=String(current.identity?.id||'');
      const expectedRole=String(current.identity?.role||'');
      const previousArea=String(current.activeArea||'');
      const expectedClientId=String(current.selectedClientId||'');
      const expectedOwnClientId=String(current.identity?.clientId||'');
      const expectedWorkspaceRevision=current.workspaceRevision;
      const intentStillCurrent=()=>{
        if(ticket!==touchRouteTicket||version!==generation||!unsubscribe)return false;
        const latest=store.getWorkspaceScopeSnapshot?.()??store.getState();
        if(String(latest.identity?.id||'')!==ownerId
          ||String(latest.identity?.role||'')!==expectedRole
          ||String(latest.activeArea||'')!==previousArea
          ||String(latest.selectedClientId||'')!==expectedClientId
          ||String(latest.identity?.clientId||'')!==expectedOwnClientId
          ||(expectedWorkspaceRevision!==undefined&&latest.workspaceRevision!==expectedWorkspaceRevision))return false;
        return true;
      };
      const commitRoute=()=>runRouteViewTransition(
        ()=>{
          // Native desktop ViewTransition may invoke this after a newer action.
          if(!intentStillCurrent())return;
          // Authorization may change while the scheduler/animation is pending,
          // even when actor, route and selected client are unchanged. Recheck
          // the original request; never commit a stale destination or an
          // unexpected fallback from a newly restricted service.
          const latest=store.getRouteAuthorizationSnapshot?.()??store.getState();
          const freshDecision=resolveM26Route(latest,roleScopedArea(latest,rawNextArea));
          if(freshDecision.area!==decision.area||freshDecision.allowed!==decision.allowed
            ||freshDecision.reason!==decision.reason||freshDecision.contextClientId!==decision.contextClientId)return;
          if(continuationIntent&&!workContinuationIntentMatches(latest,continuationIntent))return;
          markQaShellStage('route-commit',decision.area);
          // Canonical navigation still emits the same subscribed render.
          // Avoid the unused full-history clone returned by navigate().
          if(typeof store.navigateFast==='function')store.navigateFast(decision.area);
          else store.navigate(decision.area);
          markQaShellStage('route-store-updated',decision.area);
          reconcileRouteRender(decision.area);
          markQaShellStage('route-reconcile-queued',decision.area);
          focusMain();
          markQaShellStage('route-focus-queued',decision.area);
          // Distinguish the synchronous trusted task from the subsequent
          // microtask/render and browser work, without touching the CAS,
          // security decisions, route commit or paint benchmark.
          queueMicrotask(()=>{
            if(store.getNavigationSnapshot?.()?.activeArea===decision.area)
              markQaShellStage('route-microtask-tail',decision.area);
          });
        },
        {documentLike,windowLike,forceSync:String(current.identity?.role||'')==='coach'||resolveIberfitMotionMode(current.identity?.role,readIberfitExperiencePreferences(current.identity?.id).motionMode)!=='expressive'},
      );
      // A touch-initiated click must finish dispatching before the shell can
      // replace its own navigation button. A microtask render during click
      // can stall the browser action on slower Client/Plan surfaces.
      const clientTouch=String(current.identity?.role||'')==='client'&&(
        Number(windowLike?.navigator?.maxTouchPoints||0)>0
        ||windowLike?.matchMedia?.('(pointer: coarse)')?.matches===true
      );
      // Authenticated Coach can carry many thousands of verified records.
      // Never rebuild that route synchronously inside the trusted pointer
      // dispatch: it can freeze the browser before native click completes.
      // The queued commit still enforces the same current account/role/route
      // and controller generation, and remains immediate on the next task.
      const coachPointer=String(current.identity?.role||'')==='coach';
      if((clientTouch||coachPointer)&&typeof windowLike?.setTimeout==='function'){
        // Still defer beyond the trusted click event to avoid reparenting the
        // active hit target, but don't let unrelated timer tasks hold a Coach
        // navigation behind background work. Safari safely uses the timer.
        schedulePriorityNavigation(()=>{
          if(!intentStillCurrent())return;
          commitRoute();
        },{windowLike,priority:coachPointer?'user-blocking':'user-visible'});
      }else commitRoute();
      return;
    }

    const actionButton = event.target.closest?.('[data-m26-action]');
    const action=actionButton?.getAttribute('data-m26-action');
    if(action==='account-password-recovery'){
      root.dispatchEvent(new CustomEvent('m26:account-password-recovery',{bubbles:true}));
      return;
    }
    if(action==='logout'){
      touchRouteTicket+=1;
      root.dispatchEvent(new CustomEvent('m26:logout',{bubbles:true}));
      return;
    }
    if(action==='logout-all-sessions'){
      touchRouteTicket+=1;
      root.dispatchEvent(new CustomEvent('m26:logout-all-sessions',{bubbles:true}));
      return;
    }
    if(action==='logout-clear-device'){
      touchRouteTicket+=1;
      root.dispatchEvent(new CustomEvent('m26:logout-and-clear-device',{bubbles:true}));
      return;
    }
  }

  function onClientMoreKeyCapture(event){
    // Own only the dock's four navigation keys, before other route handlers
    // can consume them. Escape, Tab and all unrelated shortcuts remain native.
    if(handleClientMoreNavigationKey(event))event.stopPropagation?.();
  }
  function onKeyDown(event){
    if(handleClientMoreNavigationKey(event))return;
    if(event?.key!=='Escape')return;
    const disclosure=root.querySelector?.('details.m26-mobile-more[open],details.m26-client-bottom-nav-more[open]');
    if(!disclosure)return;
    event.preventDefault?.();
    event.stopPropagation?.();
    if(disclosure.matches?.('details.m26-mobile-more'))setMobileMoreOpen(disclosure,false);
    else{
      disclosure.open=false;
      disclosure.removeAttribute?.('open');
      disclosure.querySelector?.(':scope > summary')?.setAttribute?.('aria-expanded','false');
    }
    disclosure.querySelector?.(':scope > summary')?.focus?.({preventScroll:true});
    releasePointerInteraction({deferRender:false});
    queueMicrotask(flushDeferredRender);
  }

  function onChange(event) {
    const committedControl=interactiveControl(event.target);
    if(committedControl&&interactionPointerTarget===committedControl){
      releasePointerInteraction({deferRender:false});
    }

    const languageSelector=event.target.closest?.('[data-m26-ui-language]');
    if(languageSelector){
      try{
        setIberfitLanguage(String(languageSelector.value||'').trim());
        rerenderPreservingControl(languageSelector);
      }catch(error){
        root.dispatchEvent(new CustomEvent('m26:access-denied',{bubbles:true,detail:{code:error.message}}));
      }
      return;
    }

    const localeSelector=event.target.closest?.('[data-m26-ui-locale]');
    if(localeSelector){
      try{
        setIberfitUiLocale(String(localeSelector.value||'').trim());
        rerenderPreservingControl(localeSelector);
      }catch(error){
        root.dispatchEvent(new CustomEvent('m26:access-denied',{bubbles:true,detail:{code:error.message}}));
      }
      return;
    }

    // RC71_2_PREFERENCES_CHANGE_BEGIN — stable regression marker; behavior remains fail-closed.
    const preferenceControl=event.target.closest?.('[data-m26-preference]');
    if(preferenceControl){
      const state=store.getSessionActorSnapshot?.()??store.getState();
      const scope=String(state?.identity?.id||'').trim();
      const path=String(preferenceControl.getAttribute('data-m26-preference')||'').trim();
      const value=preferenceControl.type==='checkbox'?Boolean(preferenceControl.checked):String(preferenceControl.value||'').trim();
      try{
        updateIberfitExperiencePreference(scope,path,value);
        rerenderPreservingControl(preferenceControl);
      }catch(error){
        root.dispatchEvent(new CustomEvent('m26:access-denied',{bubbles:true,detail:{code:error.message}}));
      }
      return;
    }

    const selector = event.target.closest?.('[data-m26-client-select]');
    if (!selector){
      if(committedControl&&!committedControl.closest?.('form')&&!shellInteractionActive())queueMicrotask(flushDeferredRender);
      return;
    }
    switchClient(selector.value,{openExpediente:false,source:selector,preserveSourceFocus:true});
  }

  function mount({progressive=false}={}) {
    if (unsubscribe) return;
    generation+=1;
    observedInteractionScope=interactionScope();
    scopeReplacementPending=false;
    adaptiveWindow=root.ownerDocument?.defaultView||globalThis.window||null;
    root.addEventListener('click', onRoleChoiceClick, true);
    root.addEventListener('click', onClick);
    root.addEventListener('keydown',onClientMoreKeyCapture,true);
    root.addEventListener('keydown',onKeyDown);
    root.addEventListener('change', onChange);
    root.addEventListener('input',onInputActivity);
    root.addEventListener('submit',onFormSubmit);
    root.addEventListener('m26:i18n-switch-settled',onI18nSwitchSettled);
    root.addEventListener('m26:command-palette-opened',onCommandPaletteOpened);
    root.addEventListener('m26:command-palette-closed',onCommandPaletteClosed);
    root.addEventListener('pointerdown',onPointerDown,{capture:true,passive:true});
    root.addEventListener('pointerup',onPointerRelease,{capture:true,passive:true});
    root.addEventListener('pointercancel',onPointerCancel,{capture:true,passive:true});
    root.addEventListener('focusin',onFocusIn,true);
    root.addEventListener('focusout',onFocusOut,true);
    adaptiveWindow?.addEventListener?.('pointerup',onOutsidePointerEnd,{capture:true,passive:true});
    adaptiveWindow?.addEventListener?.('pointercancel',onOutsidePointerEnd,{capture:true,passive:true});
    adaptiveWindow?.addEventListener?.('blur',onWindowBlur);
    adaptiveWindow?.addEventListener?.('resize',syncAdaptiveLayout,{passive:true});
    adaptiveWindow?.addEventListener?.('orientationchange',syncAdaptiveLayout,{passive:true});
    // Canonical invalidations avoid eagerly cloning the archived Coach
    // dataset on pointer events. Legacy mock stores retain the same API.
    unsubscribe = typeof store.subscribeInvalidation==='function'
      ?store.subscribeInvalidation(scheduleRender)
      :store.subscribe(scheduleRender);
    syncAdaptiveLayout();
    const state=readShellSnapshot();
    if(progressive){
      const viewModel=createShellViewModel(state);
      if(viewModel.mode==='authenticated'){
        renderWorkspaceFrame(viewModel);
        return;
      }
    }
    renderNow(state);
  }

  function destroy() {
    const openMobileMore=root.querySelector?.('details.m26-mobile-more[open]');
    if(openMobileMore)setMobileMoreOpen(openMobileMore,false);
    closeCoachCommandPalette(root.ownerDocument,{restoreFocus:false});
    commandPaletteScope=null;
    generation+=1;
    renderQueued=false;
    queuedState=null;
    needsFreshState=false;
    pendingI18nContinuitySnapshot=null;
    cancelPendingCoachActionFocus?.();
    clearInteractionReleaseTimer();
    interactionPointerTarget=null;
    interactionPointerId=null;
    interactionFocusTarget=null;
    formInteractionTarget=null;
    markTextEntryActive(null);
    root.removeEventListener('click', onRoleChoiceClick, true);
    root.removeEventListener('click', onClick);
    root.removeEventListener('keydown',onClientMoreKeyCapture,true);
    root.removeEventListener('keydown',onKeyDown);
    root.removeEventListener('change', onChange);
    root.removeEventListener('input',onInputActivity);
    root.removeEventListener('submit',onFormSubmit);
    root.removeEventListener('m26:i18n-switch-settled',onI18nSwitchSettled);
    root.removeEventListener('m26:command-palette-opened',onCommandPaletteOpened);
    root.removeEventListener('m26:command-palette-closed',onCommandPaletteClosed);
    root.removeEventListener('pointerdown',onPointerDown,true);
    root.removeEventListener('pointerup',onPointerRelease,true);
    root.removeEventListener('pointercancel',onPointerCancel,true);
    root.removeEventListener('focusin',onFocusIn,true);
    root.removeEventListener('focusout',onFocusOut,true);
    adaptiveWindow?.removeEventListener?.('pointerup',onOutsidePointerEnd,true);
    adaptiveWindow?.removeEventListener?.('pointercancel',onOutsidePointerEnd,true);
    adaptiveWindow?.removeEventListener?.('blur',onWindowBlur);
    adaptiveWindow?.removeEventListener?.('resize',syncAdaptiveLayout);
    adaptiveWindow?.removeEventListener?.('orientationchange',syncAdaptiveLayout);
    adaptiveWindow=null;
    unsubscribe?.();
    unsubscribe=null;
    teardownSessionFocus({root});
    lastMarkup='';
    renderedWorkspaceScope=null;
    observedInteractionScope=null;
    scopeReplacementPending=false;
    clearClientSwitchBusy();
  }

  return Object.freeze({ mount, destroy, render:renderSafely, scheduleRender });
}
