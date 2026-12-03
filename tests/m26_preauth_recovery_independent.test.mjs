import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {recoveryRedirectForRuntime,recoveryRequestConfirmation,recoveryNetworkError} from '../src/m26/app/recovery-request-policy.js';

const entry=readFileSync(new URL('../public/m26/app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../public/m26/index.html',import.meta.url),'utf8');
test('lightweight recovery opens from static markup without awaiting workspace modules',()=>{
  assert.match(html,/<template data-minimal-recovery-template>\s*<form data-auth-form="request-recovery" data-minimal-recovery/u);
  const open=entry.slice(entry.indexOf('function showMinimalRecovery('),entry.indexOf('function closeMinimalRecovery('));
  assert.match(open,/password\.value=''/u);
  assert.match(open,/password\.type='password'/u);
  assert.match(open,/login\.replaceWith\(recovery\)/u);
  const close=entry.slice(entry.indexOf('function closeMinimalRecovery('),entry.indexOf('async function submitMinimalRecovery('));
  assert.match(close,/recovery\.replaceWith\(minimalLoginDuringRecovery\)/u);
  assert.doesNotMatch(open,/await|import\(|loadFullApplication|requestPasswordRecovery/u);
  const click=entry.slice(entry.indexOf('async function onMinimalAuthClick('),entry.indexOf('function installMinimalAuthBootstrap('));
  assert.ok(click.indexOf('if(showMinimalRecovery())return;')<click.indexOf('await loadFullApplication();'));
});
test('lightweight recovery preserves shared redirect and enumeration policy',()=>{
  const prod={enabled:true,qaOnly:false,host:'app.iberfit.cl'};
  const qa={enabled:true,qaOnly:true,host:'m26-canary.iberfit.cl'};
  assert.equal(recoveryRedirectForRuntime(prod),'https://app.iberfit.cl/');
  assert.equal(recoveryRedirectForRuntime(qa),'https://m26-canary.iberfit.cl/');
  assert.throws(()=>recoveryRedirectForRuntime({...qa,host:'app.iberfit.cl'}),/REDIRECT_INVALID/u);
  assert.throws(()=>recoveryRedirectForRuntime({...prod,enabled:false}),/BACKEND_DISABLED/u);
  assert.match(recoveryRequestConfirmation(prod),/^Si el correo corresponde/u);
  assert.match(recoveryNetworkError(new Error('Failed to fetch')),/conexión/u);
  const submit=entry.slice(entry.indexOf('async function submitMinimalRecovery('),entry.indexOf('async function onMinimalAuthSubmit('));
  assert.match(submit,/if\(minimalAuthBusy\|\|form.hidden\|\|!form.reportValidity\(\)\)return;/u);
  assert.match(submit,/policy.recoveryRedirectForRuntime\(resolvedRuntime,globalThis.location\)/u);
  assert.match(submit,/\.requestPasswordRecovery\(email,redirect\)/u);
  assert.match(submit,/QA_ACCOUNT_REQUIRED/u);
  assert.doesNotMatch(submit,/loadFullApplication|localStorage|sessionStorage|console\./u);
});
