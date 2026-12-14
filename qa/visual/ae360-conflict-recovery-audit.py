"""AE360 conflict recovery: real workflow controller + native forms in isolated Chromium.
Validates protected snapshot, immediate navigation capture, contextual remount, explicit private-copy recovery and discard. No network/server."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json,re,sys
root=Path.cwd().resolve();out=Path(sys.argv[1] if len(sys.argv)>1 else '.tmp/ae360-conflict-recovery');out.mkdir(parents=True,exist_ok=True)
modules={};pattern=re.compile(r'''(\b(?:from\s*|import\s*(?:\(\s*)?))(['"])(\.{1,2}/[^'"\n]+)\2''')
def gather(path):
    path=path.resolve();key='@local/'+path.relative_to(root).as_posix()
    if key in modules:return key
    modules[key]=''
    def replace(match):
        dep=(path.parent/match[3]).resolve()
        if not dep.is_relative_to(root) or not dep.is_file():return match[0]
        return match[1]+match[2]+gather(dep)+match[2]
    modules[key]=pattern.sub(replace,path.read_text()).replace('import.meta.url',json.dumps('https://offline.invalid/'+path.relative_to(root).as_posix()))
    return key
controller=gather(root/'src/m26/app/workflow-controller.js');repository=gather(root/'src/m26/engagement/activity-drafts.js')
results=[]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in [390,1440]:
        page=browser.new_page(viewport={'width':width,'height':900},service_workers='block');page.route('http://**/*',lambda r:r.abort());page.route('https://**/*',lambda r:r.abort())
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)));page.set_content('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div>')
        page.evaluate('''async ({modules,controller,repository})=>{
          const imports=Object.fromEntries(Object.entries(modules).map(([k,v])=>[k,URL.createObjectURL(new Blob([v],{type:'text/javascript'}))]));
          const map=document.createElement('script');map.type='importmap';map.textContent=JSON.stringify({imports});document.head.append(map);
          const {createWorkflowController}=await import(controller);const {createMemoryEngagementDraftRepository}=await import(repository);
          const root=document.querySelector('#app'),tick=()=>new Promise(r=>setTimeout(r,0));const wait=async fn=>{for(let i=0;i<250;i++){if(await fn())return;await tick();}throw Error('condition not reached')};
          const markup=plan=>{const kind=plan?'planning':'report-approval',name=plan?'goal':'summary',action=plan?'plan':'report';return `<button type="button" data-m26-area="hoy">Salir</button><form data-workflow-form="${kind}"><input type="hidden" name="entityId" value="${plan?'c1':''}"><select ${plan?'data-plan-draft-choice':'data-report-draft-choice'}><option value="">Nuevo</option></select><input name="assessmentId" value="iri1"><input name="name" value="Ciclo inicial"><input name="title" value="Informe inicial"><input name="startDate" value="2026-12-01"><input name="endDate" value="2026-12-28"><input name="periodStart" value="2026-12-01"><input name="periodEnd" value="2026-12-28"><input name="weeklyFrequency" value="3"><input name="sessionDurationMinutes" value="60"><input name="modality" value="presencial"><textarea name="${name}">Inicial</textarea><input type="checkbox" name="reviewAccepted" checked><section data-draft-recovery-prompt hidden><strong>Edición recuperable</strong><p data-draft-recovery-copy></p><button type="button" data-draft-recovery-action="restore-draft-recovery">Recuperar</button><button type="button" data-draft-recovery-action="discard-draft-recovery">Descartar</button></section><button type="button" data-workflow-action="save-${action}-draft">Guardar</button><button type="button" data-draft-conflict-copy data-workflow-action="copy-${action}-conflict" hidden>Copia</button><p data-guided-required-progress></p><p data-workflow-status="${plan?'planning':'report'}"></p></form>`};
          window.runRecovery=async ({plan,action,boundary='navigation'})=>{
            const name=plan?'goal':'summary',scope=(plan?'planning-cycle-':'report-approval-')+'c1',real=createMemoryEngagementDraftRepository({ownerId:'actor'});let remoteWrites=0;
            const original={id:'c1',clientId:'client',name:'Ciclo inicial',title:'Informe inicial',assessmentId:'iri1',startDate:'2026-12-01',endDate:'2026-12-28',periodStart:'2026-12-01',periodEnd:'2026-12-28',weeklyFrequency:'3',sessionDurationMinutes:'60',modality:'presencial',[name]:'Versión recuperada',reviewAccepted:true};await real.save('client',scope,original);
            let state={identity:{id:'actor',role:'coach'},activeArea:plan?'planificacion':'informes',selectedClientId:'client',collections:{clients:[{id:'client'}],trainingCycles:[],reports:[]}};const make=()=>createWorkflowController({root,store:{getState:()=>state},commandBus:{execute:async()=>{remoteWrites++;throw Error('unexpected remote write')}},draftRepository:real,getSessionLease:()=> 'lease1',isOnline:()=>true,catalog:{list:()=>[]}});const check=(ok,msg)=>{if(!ok)throw Error(msg)};
            root.innerHTML=markup(plan);let ctrl=make(),form=root.querySelector('form'),field=form.elements.namedItem(name),save=form.querySelector(`[data-workflow-action="save-${plan?'plan':'report'}-draft"]`);ctrl.mount();await wait(()=>form.elements.namedItem('entityId').value==='c1'&&field.value==='Versión recuperada');
            await real.save('client',scope,{...original,[name]:'Otra versión'});field.value='Mi edición';field.dispatchEvent(new Event('input',{bubbles:true}));save.click();await wait(()=>!save.hasAttribute('aria-busy'));await wait(async()=>{const all=await real.list('client');return all.some(x=>String(x.scope).startsWith('draft-recovery-')&&x.value?.draft?.[name]==='Mi edición')});
            check((await real.load('client',scope)).value[name]==='Otra versión','canonical overwritten');
            field.value='Último cambio';field.dispatchEvent(new Event('input',{bubbles:true}));if(boundary==='flush')await ctrl.flushLocalDrafts();else root.querySelector('[data-m26-area]').click();await wait(async()=>{const all=await real.list('client');return all.some(x=>String(x.scope).startsWith('draft-recovery-')&&x.value?.draft?.[name]==='Último cambio')});
            ctrl.destroy();root.innerHTML=markup(plan);ctrl=make();form=root.querySelector('form');ctrl.mount();await wait(()=>!form.querySelector('[data-draft-recovery-prompt]').hidden);
            const prompt=form.querySelector('[data-draft-recovery-prompt]');check(prompt.textContent.includes('Recuper'), 'recovery prompt missing');
            form.querySelector(`[data-draft-recovery-action="${action}"]`).click();await wait(()=>prompt.hidden);
            const remaining=(await real.list('client')).filter(x=>String(x.scope).startsWith('draft-recovery-'));
            check(remaining.length===0,'recovery record not retired');check((await real.load('client',scope)).value[name]==='Otra versión','canonical changed during resolution');
            if(action==='restore-draft-recovery'){
              const currentId=form.elements.namedItem('entityId').value;check(currentId&&currentId!=='c1','recovery did not receive independent identity');check(form.elements.namedItem(name).value==='Último cambio','latest protected edit not restored');const privateScope=(plan?'planning-cycle-':'report-approval-')+currentId;check((await real.load('client',privateScope))?.value?.[name]==='Último cambio','private recovered copy missing');if(!plan)check((await real.load('client',privateScope)).value.reviewAccepted===false,'report review acknowledgement reused');
            }
            check(remoteWrites===0,'recovery used remote command');ctrl.destroy();root.innerHTML='';return {plan,action,boundary,ok:true};
          };
          window.runRecoveryRace=async ({plan,scenario})=>{
            const kind=plan?'planning':'report',fieldName=plan?'goal':'summary',sourceScope=(plan?'planning-cycle-':'report-approval-')+'c1';
            const real=createMemoryEngagementDraftRepository({ownerId:'actor'});let state={identity:{id:'actor',role:'coach'},activeArea:plan?'planificacion':'informes',selectedClientId:'client',collections:{clients:[{id:'client'},{id:'other'}],trainingCycles:[],reports:[]}};
            const draft={id:'c1',clientId:'client',assessmentId:'iri1',name:'Ciclo',title:'Informe',[fieldName]:'Protegido',reviewAccepted:true};
            await real.save('client',sourceScope,{...draft,[fieldName]:'Canónico'});
            await real.save('client','draft-recovery-r1',{recoveryVersion:1,recoveryId:'r1',recoveryKind:kind,clientId:'client',sourceScope,sourceEntityId:'c1',createdAt:new Date().toISOString(),protectedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),draft});
            let writes=0,release;const gate=new Promise(r=>release=r);
            const repo={...real,saveObserved:async (...args)=>{if(args[1]!==sourceScope&&!args[1].startsWith('draft-recovery-')){writes++;await gate;if(scenario==='failure')throw Error('storage unavailable');}return real.saveObserved(...args)}};
            root.innerHTML=markup(plan);const ctrl=createWorkflowController({root,store:{getState:()=>state},commandBus:{execute:async()=>{throw Error('unexpected remote write')}},draftRepository:repo,getSessionLease:()=> 'lease1',catalog:{list:()=>[]}});ctrl.mount();
            const form=root.querySelector('form'),field=form.elements.namedItem(fieldName),panel=form.querySelector('[data-draft-recovery-prompt]'),button=panel.querySelector('[data-draft-recovery-action="restore-draft-recovery"]');
            try{
              await wait(()=>!panel.hidden);button.click();await wait(()=>writes===1);
              if(scenario==='edit'){field.value='Edición posterior';field.dispatchEvent(new Event('input',{bubbles:true}));}
              if(scenario==='client'){state={...state,selectedClientId:'other'};field.value='Otro cliente';}
              if(scenario==='double')button.dispatchEvent(new MouseEvent('click',{bubbles:true}));
              release();await wait(()=>!panel.hasAttribute('aria-busy'));await tick();
              const records=await real.list('client'),copies=records.filter(r=>r.scope!==sourceScope&&!r.scope.startsWith('draft-recovery-'));
              if(scenario==='failure'){if(panel.hidden||button.disabled||!records.some(r=>r.scope==='draft-recovery-r1'))throw Error('failed recovery lost or blocked');}
              else{if(copies.length!==1||copies[0].value[fieldName]!=='Protegido'||writes!==1)throw Error('private copy missing or duplicate');if(scenario==='edit'&&field.value!=='Edición posterior')throw Error('new edit overwritten');if(scenario==='client'&&field.value!=='Otro cliente')throw Error('client context overwritten');if(scenario==='double'&&field.value!=='Protegido')throw Error('copy not adopted');}
              if((await real.load('client',sourceScope)).value[fieldName]!=='Canónico')throw Error('canonical overwritten');
              return {plan,scenario,ok:true};
            }finally{ctrl.destroy();root.innerHTML='';}
          };
          window.runTeardownCapture=async ({plan})=>{
            const name=plan?'goal':'summary',scope=(plan?'planning-cycle-':'report-approval-')+'c1';
            const real=createMemoryEngagementDraftRepository({ownerId:'actor'});const draft={id:'c1',clientId:'client',assessmentId:'iri1',name:'Ciclo',title:'Informe',[name]:'Versión inicial guardada'};await real.save('client',scope,draft);
            let state={identity:{id:'actor',role:'coach'},activeArea:plan?'planificacion':'informes',selectedClientId:'client',collections:{clients:[{id:'client'}],trainingCycles:[],reports:[]}};
            root.innerHTML=markup(plan);const ctrl=createWorkflowController({root,store:{getState:()=>state},commandBus:{execute:async()=>{throw Error('unexpected remote write')}},draftRepository:real,getSessionLease:()=> 'lease1',catalog:{list:()=>[]}});ctrl.mount();const form=root.querySelector('form'),field=form.elements.namedItem(name);await wait(()=>field.value==='Versión inicial guardada'&&form.elements.namedItem('entityId').value==='c1');
            const warnings=[];root.addEventListener('m26:workflow-error',e=>warnings.push(e.detail),{once:true});field.value='Última edición al cerrar';field.dispatchEvent(new Event('input',{bubbles:true}));const pending=ctrl.flushLocalDrafts();ctrl.destroy();root.innerHTML='';state={identity:null,collections:{}};await pending;
            if((await real.load('client',scope))?.value?.[name]!=='Última edición al cerrar')throw Error('teardown lost edit '+JSON.stringify({records:await real.list('client'),warnings}));return {plan,scenario:'teardown',ok:true};
          };
          window.runStaleRecovery=async ({plan})=>{
            const kind=plan?'planning':'report',sourceScope=plan?'planning-cycle-c1':'report-approval-c1';
            let state={identity:{id:'actor',role:'coach'},activeArea:plan?'planificacion':'informes',selectedClientId:'client-a',collections:{clients:[{id:'client-a'},{id:'client-b'}],trainingCycles:[],reports:[]}};
            let calls=0,release;const gate=new Promise(r=>{release=r});
            const fake={ownerId:'actor',clientId:'client-a',scope:'draft-recovery-r1',updatedAt:new Date().toISOString(),confirmed:false,value:{recoveryVersion:1,recoveryId:'r1',recoveryKind:kind,clientId:'client-a',sourceScope,sourceEntityId:'c1',createdAt:new Date().toISOString(),protectedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),draft:{id:'c1',clientId:'client-a',goal:'A',summary:'A'}}};
            const repo={load:async()=>undefined,save:async()=>{throw Error('unexpected save')},saveObserved:async()=>{throw Error('unexpected save')},saveIfEqual:async()=>{throw Error('unexpected save')},removeIfEqual:async()=>true,remove:async()=>{},clearOwner:async()=>{},list:async()=>{calls++;if(calls===2){await gate;return [fake]}return []}};
            root.innerHTML=markup(plan);const ctrl=createWorkflowController({root,store:{getState:()=>state},commandBus:{execute:async()=>{throw Error('unexpected remote write')}},draftRepository:repo,getSessionLease:()=> 'lease1',isOnline:()=>true,catalog:{list:()=>[]}});ctrl.mount();await wait(()=>calls>=2);
            state={...state,selectedClientId:'client-b'};release();await tick();await tick();
            const prompt=root.querySelector('[data-draft-recovery-prompt]');if(!prompt?.hidden)throw Error('stale recovery painted after client switch');
            ctrl.destroy();root.innerHTML='';return {plan,scenario:'stale-client-read',ok:true};
          };
        }''',dict(modules=modules,controller=controller,repository=repository))
        for plan in [True,False]:
            for action in ['restore-draft-recovery','discard-draft-recovery']:
                try:r=page.evaluate('runRecovery',dict(plan=plan,action=action,boundary='navigation'))
                except Exception as e:r={'plan':plan,'action':action,'boundary':'navigation','ok':False,'error':str(e)}
                results.append({'width':width,**r});print(width,r,flush=True)
            try:r=page.evaluate('runRecovery',dict(plan=plan,action='restore-draft-recovery',boundary='flush'))
            except Exception as e:r={'plan':plan,'action':'restore-draft-recovery','boundary':'flush','ok':False,'error':str(e)}
            results.append({'width':width,**r});print(width,r,flush=True)
        for plan in [True,False]:
            try:r=page.evaluate('runStaleRecovery',dict(plan=plan))
            except Exception as e:r={'plan':plan,'scenario':'stale-client-read','ok':False,'error':str(e)}
            results.append({'width':width,**r});print(width,r,flush=True)
        for plan in [True,False]:
            for scenario in ['edit','client','double','failure']:
                try:r=page.evaluate('runRecoveryRace',dict(plan=plan,scenario=scenario))
                except Exception as e:r={'plan':plan,'scenario':scenario,'ok':False,'error':str(e)}
                results.append({'width':width,**r});print(width,r,flush=True)
            try:r=page.evaluate('runTeardownCapture',dict(plan=plan))
            except Exception as e:r={'plan':plan,'scenario':'teardown','ok':False,'error':str(e)}
            results.append({'width':width,**r});print(width,r,flush=True)
        if errors:results.append({'width':width,'action':'page-errors','ok':False,'error':errors})
        page.close()
    browser.close()
(out/'results.json').write_text(json.dumps(results,indent=2))
print(json.dumps({'scenarios':len(results),'passed':sum(bool(x.get('ok')) for x in results),'localModules':len(modules)}))
if not all(x.get('ok') for x in results):sys.exit(1)
