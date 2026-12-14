"""Real workflow controller + native forms in isolated Chromium, memory repository and simulated transport; includes exact-record CAS.
Module specifiers are remapped to local blobs. No server, auth or network."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json, re, sys
root=Path.cwd().resolve()
out=Path(sys.argv[1] if len(sys.argv)>1 else '.tmp/ae360-observed-draft')
out.mkdir(parents=True,exist_ok=True)
modules={}
pattern=re.compile(r'''(\b(?:from\s*|import\s*(?:\(\s*)?))(['"])(\.{1,2}/[^'"\n]+)\2''')
def gather(path):
    path=path.resolve(); key='@local/'+path.relative_to(root).as_posix()
    if key in modules:return key
    modules[key]=''
    def replace(match):
        dep=(path.parent/match[3]).resolve()
        if not dep.is_relative_to(root) or not dep.is_file():return match[0]
        return match[1]+match[2]+gather(dep)+match[2]
    modules[key]=pattern.sub(replace,(Path(sys.argv[2]).read_text() if len(sys.argv)>2 and path.name=='workflow-controller.js' else Path(sys.argv[3]).read_text() if len(sys.argv)>3 and path.name=='planning-draft-safety.js' else path.read_text())).replace("import.meta.url",json.dumps("https://offline.invalid/"+path.relative_to(root).as_posix()))
    return key
controller=gather(root/'src/m26/app/workflow-controller.js')
repository=gather(root/'src/m26/engagement/activity-drafts.js')
results=[]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in [390,1440]:
        page=browser.new_page(viewport={'width':width,'height':844},service_workers='block')
        page.route('http://**/*',lambda r:r.abort());page.route('https://**/*',lambda r:r.abort())
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div>')
        page.evaluate('''async ({modules,controller,repository})=>{
          const imports=Object.fromEntries(Object.entries(modules).map(([k,v])=>[k,URL.createObjectURL(new Blob([v],{type:'text/javascript'}))]));
          const map=document.createElement('script');map.type='importmap';map.textContent=JSON.stringify({imports});document.head.append(map);
          const {createWorkflowController}=await import(controller);
          const {createMemoryEngagementDraftRepository}=await import(repository);
          const root=document.querySelector('#app'),tick=()=>new Promise(r=>setTimeout(r,0));
          const wait=async fn=>{for(let i=0;i<150;i++){if(fn())return;await tick();}throw Error('condition not reached')};
          window.run=async ({plan,scenario})=>{
            const kind=plan?'planning':'report-approval',name=plan?'goal':'summary',prefix=plan?'planning-cycle-':'report-approval-',action=plan?'plan':'report',scope=prefix+'c1';
            root.innerHTML=`<form data-workflow-form="${kind}"><input type="hidden" name="entityId" value="${plan?'c1':''}"><select ${plan?'data-plan-draft-choice':'data-report-draft-choice'}><option value="">Nuevo</option></select><input name="assessmentId" value="iri1"><input name="name" value="Ciclo inicial"><input name="title" value="Informe inicial"><input name="startDate" value="2026-12-01"><input name="endDate" value="2026-12-28"><input name="periodStart" value="2026-12-01"><input name="periodEnd" value="2026-12-28"><input name="weeklyFrequency" value="3"><input name="sessionDurationMinutes" value="60"><input name="modality" value="presencial"><textarea name="${name}">Inicial</textarea><input type="checkbox" name="reviewAccepted" checked><button type="button" data-workflow-action="save-${action}-draft">Guardar</button><button type="button" data-draft-conflict-copy data-workflow-action="copy-${action}-conflict" hidden>Copia</button><button type="button" data-workflow-action="${plan?'validate-plan':'approve-report'}">Confirmar</button><p data-workflow-status="${plan?'planning':'report'}"></p></form>`;
            const form=root.querySelector('form'),field=form.elements.namedItem(name),id=form.elements.namedItem('entityId'),save=form.querySelector(`[data-workflow-action="save-${action}-draft"]`),copy=form.querySelector('[data-draft-conflict-copy]'),confirm=form.querySelector(`[data-workflow-action="${plan?'validate-plan':'approve-report'}"]`);
            const real=createMemoryEngagementDraftRepository({ownerId:'actor'}),original={id:'c1',clientId:'client',name:'Ciclo inicial',title:'Informe inicial',assessmentId:'iri1',startDate:'2026-12-01',endDate:'2026-12-28',periodStart:'2026-12-01',periodEnd:'2026-12-28',weeklyFrequency:'3',sessionDurationMinutes:'60',modality:'presencial',[name]:'Versión recuperada',reviewAccepted:true};
            await real.save('client',scope,original);
            let lease='lease1',holdCopy=false,copyGate=null,remoteWrites=0;
            const repo={...real,saveObserved:async(...args)=>{if(holdCopy&&args[1]!==scope)await new Promise(r=>copyGate=r);return real.saveObserved(...args);}};
            let state={identity:{id:'actor',role:'coach'},activeArea:plan?'planificacion':'informes',selectedClientId:'client',collections:{clients:[{id:'client'}],trainingCycles:[],reports:[]}};
            const ctrl=createWorkflowController({root,store:{getState:()=>state},commandBus:{execute:async()=>{remoteWrites++;throw Error('unexpected remote write')}},draftRepository:repo,getSessionLease:()=>lease,isOnline:()=>true,catalog:{list:()=>[]}});
            const check=(ok,message)=>{if(!ok)throw Error(message)};
            const edit=value=>{field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));};
            try{
              ctrl.mount();await wait(()=>id.value==='c1'&&field.value==='Versión recuperada');
              check(copy.hidden,'copy shown without conflict');
              if(scenario==='normal'){
                edit('Primera edición');save.click();await wait(()=>!save.hasAttribute('aria-busy'));
                edit('Segunda edición');save.click();await wait(()=>!save.hasAttribute('aria-busy'));
                check((await real.load('client',scope)).value[name]==='Segunda edición'&&copy.hidden,'successive save failed');
              }else{
                await real.save('client',scope,{...original,[name]:'Otra versión'});edit('Mi edición');save.click();await wait(()=>!save.hasAttribute('aria-busy'));
                check(!copy.hidden&&field.value==='Mi edición'&&id.value==='c1','conflict did not expose recovery');
                check((await real.load('client',scope)).value[name]==='Otra versión','concurrent version overwritten');
                if(scenario==='submit-conflict'){
                  confirm.click();await wait(()=>!confirm.hasAttribute('aria-busy'));check(remoteWrites===0,'conflicting editor sent to server');
                }else{
                  if(scenario==='copy-context'||scenario==='copy-later-edit')holdCopy=true;
                  copy.click();
                  if(holdCopy){await wait(()=>copyGate);if(scenario==='copy-context')lease='lease2';else edit('Edición posterior');copyGate();}
                  await wait(()=>!copy.hasAttribute('aria-busy'));
                  const list=await real.list('client'),ordinary=list.filter(x=>!String(x.scope||'').startsWith('draft-recovery-')),snapshot=ordinary.find(x=>x.scope!==scope);
                  check(ordinary.length===2&&snapshot?.value[name]==='Mi edición','private copy not preserved');
                  check((await real.load('client',scope)).value[name]==='Otra versión','original changed by copy');
                  if(scenario==='copy-context'||scenario==='copy-later-edit')check(id.value==='c1'&&field.value===(scenario==='copy-later-edit'?'Edición posterior':'Mi edición'),'late copy changed active editor');
                  else{check(id.value===snapshot.value.id&&copy.hidden,'copy identity not selected');edit('Edición de copia');save.click();await wait(()=>!save.hasAttribute('aria-busy'));check((await real.load('client',snapshot.scope)).value[name]==='Edición de copia','copied draft not editable');}
                }
              }
              check(remoteWrites===0,'local operation used server');return {plan,scenario,ok:true};
            }catch(error){return {plan,scenario,ok:false,error:String(error.message),status:root.querySelector('[data-workflow-status]')?.textContent};}
            finally{ctrl.destroy();root.innerHTML='';}
          };
        }''',dict(modules=modules,controller=controller,repository=repository))
        for plan in [True,False]:
            for scenario in ['normal','copy-conflict','submit-conflict','copy-context','copy-later-edit']:
                result=page.evaluate('run',dict(plan=plan,scenario=scenario));results.append({'width':width,**result});print(width,result,flush=True)
        if errors:results.append({'width':width,'scenario':'page-errors','ok':False,'error':errors})
        page.close()
    browser.close()
(out/'results.json').write_text(json.dumps(results,indent=2))
print(json.dumps({'scenarios':len(results),'passed':sum(x['ok'] for x in results),'localModules':len(modules)}))
if not all(x['ok'] for x in results):sys.exit(1)
