import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {renderAccessUi,preserveRecoveryEmail} from '../src/m26/app/access-ui.js';

const render=(mode,overrides={})=>renderAccessUi({mode,host:'app.iberfit.cl',...overrides});

test('all access modes use the same official signature as the static first paint',()=>{
  const first=readFileSync('public/m26/index.html','utf8');
  const expected=first.match(/<img class="m26-auth-logo"[^>]+>/u)[0];
  for(const mode of ['login','checking-session','recoverable-session','request-recovery','update-password','mfa-required','mfa-challenge','mfa-email-code','post-mfa-loading']){
    const html=render(mode);
    const logo=html.match(/<img\s+class="m26-auth-logo"[^>]+>/u)[0];
    for(const attr of ['src','srcset','width','height','alt']){
      const pattern=new RegExp('\\s'+attr+'="([^"]+)"','u');
      assert.equal(logo.match(pattern)?.[1],expected.match(pattern)?.[1],mode+' '+attr);
    }
    assert.doesNotMatch(html,/class="m26-eyebrow">IBERFIT/u);
  }
});

test('recoverable access displays actionable errors and never describes missing authorization as a connection issue',()=>{
  const context=render('recoverable-session',{message:'M26_ROLE_CONTEXT_MISSING',noticeKind:'error'});
  assert.match(context,/Identidad confirmada · acceso pendiente/u);
  assert.doesNotMatch(context,/No hemos podido completar la conexión|Tu acceso está preparado|>M26_ROLE_CONTEXT_MISSING</u);
  const other=render('recoverable-session',{message:'Comprueba tu conexión.',noticeKind:'error'});
  assert.match(other,/role="alert"[^>]*>Comprueba tu conexión\./u);
  const unavailable=render('recoverable-session',{backendReady:false});
  assert.match(unavailable,/data-auth-action="retry-session"\s+disabled aria-disabled="true"/u);
  assert.doesNotMatch(unavailable,/data-auth-action="use-another-account"\s+disabled/u);
});

test('recovery email survives a synchronous form replacement only, never overwriting browser values or transferring a password',()=>{
  const form=(email,password)=>({querySelector(selector){assert.equal(selector,'input[name="email"]');return email;},password});
  const source={value:'persona@example.test'},secret={value:'private-password'};
  let forms={'[data-auth-form="login"]':form(source,secret)};
  const root={querySelector(selector){return forms[selector]||null;}};
  const next={value:''};
  preserveRecoveryEmail(root,()=>{forms={'[data-auth-form="request-recovery"]':form(next,{value:''})};});
  assert.equal(next.value,source.value);
  const autofilled={value:'other@example.test'};
  preserveRecoveryEmail(root,()=>{forms={'[data-auth-form="request-recovery"]':form(autofilled)};});
  assert.equal(autofilled.value,'other@example.test');
  const newLogin={value:''};
  preserveRecoveryEmail(root,()=>{forms={'[data-auth-form="login"]':form(newLogin)};});
  assert.equal(newLogin.value,'');
  assert.equal(secret.value,'private-password');
});

test('minimal recovery notices change live semantics before setting text and keep one node',()=>{
  const entry=readFileSync('public/m26/app.js','utf8');
  const source=entry.slice(entry.indexOf('function setMinimalAuthNotice('),entry.indexOf('function setMinimalAuthBusy('));
  const attrs=new Map(),changes=[];
  const notice={className:'',setAttribute(k,v){attrs.set(k,v);changes.push(k);},set textContent(v){changes.push('text');this.text=v;},classList:{toggle(){},add(){},remove(){}}};
  let current=null;
  const card={querySelector(){return current;},append(n){current=n;}};
  const context=vm.createContext({minimalAuthCard:()=>card,document:{createElement:()=>notice}});
  vm.runInContext(source,context);
  context.setMinimalAuthNotice('No se pudo conectar','error');
  assert.equal(attrs.get('role'),'alert');assert.equal(attrs.get('aria-live'),'assertive');assert.equal(attrs.get('aria-atomic'),'true');
  assert.ok(changes.indexOf('role')<changes.indexOf('text'));
  context.setMinimalAuthNotice('Puedes continuar');
  assert.equal(current,notice);assert.equal(attrs.get('role'),'status');assert.equal(attrs.get('aria-live'),'polite');
  assert.equal(notice.text,'Puedes continuar');
});
