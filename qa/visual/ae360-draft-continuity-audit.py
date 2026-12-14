"""Real workflow controller + native forms in isolated Chromium, synthetic storage.
Module specifiers are remapped to local blobs. No server, auth or network."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json, re, sys
root=Path.cwd().resolve()
out=Path(sys.argv[1] if len(sys.argv)>1 else '.tmp/ae360-draft-continuity')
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
    modules[key]=pattern.sub(replace,(Path(sys.argv[2]).read_text() if len(sys.argv)>2 and path.name=='workflow-controller.js' else path.read_text())).replace("import.meta.url",json.dumps("https://offline.invalid/"+path.relative_to(root).as_posix()))
    return key
controller=gather(root/'src/m26/app/workflow-controller.js')
results=[]
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in [390,1440]:
        page=browser.new_page(viewport={'width':width,'height':844},service_workers='block')
        page.route('http://**/*',lambda r:r.abort());page.route('https://**/*',lambda r:r.abort())
        errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
        page.set_content('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div>')
        page.evaluate('''async ({modules,controller})=>{
          const imports=Object.fromEntries(Object.entries(modules).map(([k,v])=>[k,URL.createObjectURL(new Blob([v],{type:'text/javascript'}))]));
          const map=document.createElement('script');map.type='importmap';map.textContent=JSON.stringify({imports});document.head.append(map);
          const {createWorkflowController}=await import(controller);
          const root=document.querySelector('#app'),tick=()=>new Promise(r=>setTimeout(r,0));
          const wait=async fn=>{for(let i=0;i<100;i++){if(fn())return;await tick();}throw Error('condition not reached')};
          window.run=async scenario=>{
            const plan=scenario.startsWith('plan'),name=plan?'name':'title',kind=plan?'planning':'report-approval';
            const scope=id=>(plan?'planning-cycle-':'report-approval-')+id;
            root.innerHTML=`<form data-workflow-form="${kind}"><input name="entityId" type="hidden"><input name="assessmentId" type="hidden"><select ${plan?'data-plan-draft-choice':'data-report-draft-choice'}><option value="">Nuevo</option></select><input name="${name}" value="Nuevo"><textarea name="summary"></textarea><p data-workflow-status="${plan?'planning':'report'}"></p></form>`;
            const form=root.querySelector('form'),field=form.elements.namedItem(name),id=form.elements.namedItem('entityId'),picker=form.querySelector('select');
            const record=n=>({ownerId:'actor',clientId:'client',scope:scope(n),value:{id:n,clientId:'client',[name]:'Guardado '+n,summary:'Resumen '+n},updatedAt:'2026-12-01'});
            const records=new Map([['a',record('a')],['b',record('b')]]);if(scenario.includes('auto'))records.delete('b');
            const loads=[],saves=[];let holdSave=false,saveGate=null,lease='lease1';
            let state={identity:{id:'actor',role:'coach'},activeArea:plan?'planificacion':'informes',selectedClientId:'client',collections:{clients:[{id:'client'}]}};
            const repo={list:async()=>[...records.values()],load:async(client,key)=>{
              const entry=[...records.values()].find(r=>r.scope===key);if(!entry)return undefined;
              return new Promise(resolve=>loads.push({id:entry.value.id,release:()=>resolve(structuredClone(entry))}));
            },save:async(client,key,value)=>{saves.push(structuredClone(value));if(holdSave)await new Promise(r=>saveGate=r);const record={ownerId:'actor',clientId:client,scope:key,value:structuredClone(value),updatedAt:'2026-12-02'};records.set(value.id,record);return structuredClone(record);}};
            repo.saveObserved=async(client,key,expected,value)=>{if(JSON.stringify(records.get(value.id))!==JSON.stringify(expected))throw Error('M26_DRAFT_LOCAL_CONFLICT');return repo.save(client,key,value);};
            const ctrl=createWorkflowController({root,store:{getState:()=>state},commandBus:{execute:()=>{throw Error('unexpected write')}},draftRepository:repo,getSessionLease:()=>lease,catalog:{list:()=>[]}});
            const edit=value=>{field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));};
            const choose=value=>{picker.value=value;picker.dispatchEvent(new Event('change',{bubbles:true}));};
            const check=(ok,message)=>{if(!ok)throw Error(message)};
            try{
              ctrl.mount();await wait(()=>picker.options.length>=2);
              if(scenario.includes('auto')){
                await wait(()=>loads.length===1);
                if(scenario==='report-auto-edit')edit('Edición nueva');
                if(scenario==='report-auto-actor')state={...state,identity:{id:'actor2',role:'coach'}};
                if(scenario==='report-auto-lease')lease='lease2';
                loads[0].release();await tick();await tick();
                if(scenario==='plan-auto-identity'){
                  check(field.value==='Guardado a'&&id.value==='a','restored plan identity not pinned');
                  edit('Ciclo revisado');await ctrl.flushLocalDrafts();check(saves.at(-1)?.id==='a','saved under another identity');
                }else check(field.value===(scenario==='report-auto-edit'?'Edición nueva':'Nuevo'),'stale auto-restore replaced current form');
              }else if(scenario==='report-premium-edit'){
                edit('Primera edición');holdSave=true;const pending={wait:null};root.dispatchEvent(new CustomEvent('m26:report-before-switch',{detail:pending}));await wait(()=>saveGate);
                edit('Segunda edición');holdSave=false;saveGate();await pending.wait;check(pending.isCurrent?.()===false,'late premium switch not fenced');
                await ctrl.flushLocalDrafts();check(saves.at(-1)?.title==='Segunda edición','late edit not preserved');
              }else if(scenario==='report-select-order'){
                choose('a');await wait(()=>loads.length===1);choose('b');await wait(()=>loads.length===2);
                loads[1].release();await tick();loads[0].release();await tick();await tick();check(field.value==='Guardado b'&&id.value==='b','older selection won');
              }else{
                choose('a');await wait(()=>loads.length===1);
                if(scenario.endsWith('-edit'))edit('Edición nueva');
                loads[0].release();await tick();await tick();
                if(scenario.endsWith('-edit'))check(field.value==='Edición nueva','late read replaced edit');
                else check(field.value==='Guardado a'&&id.value==='a','normal selection lost identity');
              }
              return {scenario,ok:true};
            }catch(error){return {scenario,ok:false,error:String(error.message)};}
            finally{ctrl.destroy();root.innerHTML='';}
          };
        }''',dict(modules=modules,controller=controller))
        for scenario in ['plan-auto-identity','report-auto-edit','report-auto-actor','report-auto-lease','report-select-order','plan-select-edit','report-select-edit','plan-select-normal','report-select-normal','report-premium-edit']:
            result=page.evaluate('run',scenario);results.append({'width':width,**result});print(width,result,flush=True)
        if errors:results.append({'width':width,'scenario':'page-errors','ok':False,'error':errors})
        page.close()
    browser.close()
(out/'results.json').write_text(json.dumps(results,indent=2))
print(json.dumps({'scenarios':len(results),'passed':sum(x['ok'] for x in results),'localModules':len(modules)}))
if not all(x['ok'] for x in results):sys.exit(1)
