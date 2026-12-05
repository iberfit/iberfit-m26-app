import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const migrationPath='supabase/migrations/20260902033214_p0_restore_primary_auth_read_bootstrap_v1.sql';

test('P0 production hotfix separates authenticated reads from privileged mutations',()=>{
  const sql=fs.readFileSync(migrationPath,'utf8');

  for(const name of [
    'iberfit_bootstrap_v26',
    'iberfit_appointment_change_requests_v13',
    'iberfit_admin_bootstrap_v14',
    'iberfit_communication_bootstrap_v14',
    'm26_backend_bootstrap_v43',
    'm26_wearable_bootstrap_v44',
  ]){
    assert.match(sql,new RegExp(`create or replace function public\\.${name}\\(`,'u'));
  }

  assert.doesNotMatch(sql,/iberfit_require_privileged_assurance_v65d\(\)/u);
  assert.doesNotMatch(sql,/create or replace function public\.iberfit_command_preflight_v26\(/u);
  assert.doesNotMatch(sql,/create or replace function public\.iberfit_execute_command_v26\(/u);
  assert.doesNotMatch(sql,/create or replace function public\.iberfit_admin_execute_v14\(/u);

  const hardening=fs.readFileSync(
    'supabase/migrations/20260830044500_rc65_c2_c3_privileged_server_enforcement.sql',
    'utf8'
  );
  assert.match(
    hardening,
    /create or replace function public\.iberfit_command_preflight_v26\([\s\S]*?perform public\.iberfit_require_privileged_assurance_v65d\(\);/u
  );
  assert.match(
    hardening,
    /create or replace function public\.iberfit_execute_command_v26\([\s\S]*?perform public\.iberfit_require_privileged_assurance_v65d\(\);/u
  );
});

test('login surface is premium, responsive, branded and safe on short viewports',()=>{
  const css=fs.readFileSync('public/m26/preauth-critical.css','utf8').replace(/\r\n?/gu,'\n').trimEnd();

  assert.match(css,/\.m26-auth-page\{[^}]*display:grid;[^}]*place-items:center;/u);
  const authCardRule=css.match(/\.m26-auth-card\{([^}]*)\}/u)?.[1]||'';
  assert.match(authCardRule,/margin-block:auto(?:;|$)/u);
  assert.match(authCardRule,/border-radius:12px/u);
  assert.match(css,/PREAUTH PREMIUM DIGITAL V3/u);
  assert.match(css,/\.m26-auth-card\{[^}]*color-scheme:dark[^}]*linear-gradient\(155deg,rgba\(26,46,38,\.96\),rgba\(16,29,24,\.985\)\)[^}]*box-shadow:/u);
  assert.match(css,/url\("\/m26\/assets\/brand\/2027\/iberfit-isotipo-dorado\.svg"\)/u);
  assert.doesNotMatch(css,/color-scheme:light/u);
  assert.doesNotMatch(css,/#fffdf8|#f8f4eb/iu);
  assert.match(css,/\.m26-auth-brand\{[^}]*justify-items:center/u);
  assert.match(css,/\.m26-auth-logo\{[^}]*object-fit:contain/u);
  assert.match(css,/\.m26-password-toggle/u);
  assert.match(css,/\.m26-remember-email/u);
  assert.match(css,/@media\(max-height:760px\) and \(min-width:581px\)/u);
  assert.match(css,/@media\(max-width:580px\)/u);
  assert.match(css,/\.m26-auth-notice\.is-error/u);
  assert.match(css,/linear-gradient\(180deg,#D0AD63,#B88E43\)/u);
  assert.match(css,/\.m26-auth-card \[hidden\]\{display:none!important\}/u);

  const html=fs.readFileSync('public/m26/index.html','utf8');
  assert.equal([...html.matchAll(/<style\b/giu)].length,0);
  assert.match(html,/<link\b[^>]*rel="stylesheet"[^>]*href="\/m26\/preauth-critical\.css"[^>]*data-iberfit-preauth-critical[^>]*>/u);
  assert.match(html,/class="m26-auth-logo" src="\/m26\/assets\/brand\/2027\/iberfit-firma-oscuro\.png"/u);
  assert.match(html,/<img class="m26-auth-logo" src="\/m26\/assets\/brand\/2027\/iberfit-firma-oscuro\.png" srcset="\/m26\/assets\/brand\/2027\/iberfit-firma-oscuro\.svg 1x" width="660" height="140" alt="IBERFIT">/u);
  assert.doesNotMatch(html,/<p class="m26-eyebrow">IBERFIT<\/p>/u);
  assert.match(html,/class="m26-auth-stage"/u);
  assert.match(html,/class="m26-auth-intro"/u);
  assert.match(html,/class="m26-auth-kicker">Acceso privado/u);
  assert.match(html,/data-static-auth-bootstrap="true" data-auth-mode="checking-session" data-auth-state="checking-session"/u);
  assert.match(html,/data-auth-mode="checking-session"/u);
  assert.match(html,/data-auth-state="checking-session"/u);
  assert.match(html,/Preparando tu espacio/u);
  assert.match(html,/<h1 id="m26-auth-title"/u);
  assert.match(html,/data-auth-form="login" aria-label="Acceso a IBERFIT" hidden aria-hidden="true"/u);
  assert.match(html,/data-password-toggle/u);
  assert.match(html,/name="rememberEmail"/u);
  assert.doesNotMatch(html,/m26-notice is-warning/u);
  assert.match(html,/\/src\/m26\/design\/auth-native\.css/u);
  assert.match(html,/\/src\/m26\/design\/iberfit-premium-v3\.css/u);
  assert.match(html,/<meta name="theme-color" content="#0B1310">/u);

  const headers=fs.readFileSync('public/m26/_headers','utf8');
  const csp=headers.split(/\r?\n/u).find((line)=>line.includes('Content-Security-Policy:'))||'';
  const styleSource=csp.match(/style-src\s+([^;]+);/u)?.[1]||'';
  assert.match(styleSource,/(?:^|\s)'self'(?:\s|$)/u);
  assert.doesNotMatch(styleSource,/'unsafe-inline'/u);
});
