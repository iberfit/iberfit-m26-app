"""Real workflow controller + native forms in isolated Chromium, memory repository and simulated transport; includes exact-record CAS.
Module specifiers are remapped to local blobs. No server, auth or network."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import json, re, sys
root=Path.cwd().resolve()
out=Path(sys.argv[1] if len(sys.argv)>1 else '.tmp/ae360-plan-ack')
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
          window.run=async scenario=>{
            const markup=`<form data-workflow-form="planning"><input name="entityId" type="hidden" value="c1"><input name="name" value="Ciclo inicial" required><input name="startDate" value="2026-12-01"><input name="endDate" value="2026-12-28"><textarea name="goal">Fuerza inicial</textarea><input name="weeklyFrequency" value="3"><input name="sessionDurationMinutes" value="60"><input name="modality" value="presencial"><button type="button" data-workflow-action="validate-plan">Validar</button><p data-workflow-status="planning"></p></form>`;
            root.innerHTML=markup;
            const form=root.querySelector('form'),field=form.elements.namedItem('goal'),button=form.querySelector('button'),scope='planning-cycle-c1';
            let lease='lease1',ackGate=null,reopenGate=null,removeGate=null,loadGate=null,saveGate=null,writes=0,renders=0,removes=0,command=null;
            let state={identity:{id:'actor',role:'coach'},activeArea:'planificacion',selectedClientId:'client',collections:{clients:[{id:'client'}],trainingCycles:[]}};
            const initialDraft={id:'c1',clientId:'client',name:'Ciclo inicial',startDate:'2026-12-01',endDate:'2026-12-28',goal:'Fuerza inicial',weeklyFrequency:3,sessionDurationMinutes:60,modality:'presencial'};
            const already=scenario.startsWith('already-'),reopen=scenario.startsWith('reopen-');
            if(already||reopen)state.collections.trainingCycles=[{id:'c1',clientId:'client',revision:1,status:'validado',body:{...initialDraft,goal:reopen?'Anterior':initialDraft.goal}}];
            const real=createMemoryEngagementDraftRepository({ownerId:'actor'});
            const delayRemove=async()=>{removes++;if(scenario==='edit-during-remove')await new Promise(r=>removeGate=r);if(scenario==='cleanup-failure')throw Error('storage unavailable');};
            const repo={...real,load:async(...args)=>{if(scenario==='edit-during-load'&&!loadGate)await new Promise(r=>loadGate=r);return real.load(...args);},saveObserved:async(...args)=>{if(scenario==='edit-during-save'&&!saveGate)await new Promise(r=>saveGate=r);return real.saveObserved(...args);},remove:async(...args)=>{await delayRemove();return real.remove(...args);},removeIfEqual:async(...args)=>{await delayRemove();return real.removeIfEqual(...args);}};
            const ctrl=createWorkflowController({root,store:{getState:()=>state},commandBus:{execute:async c=>{writes++;command=c;if(c.type==='PLAN_REABRIR'){if(scenario==='reopen-context')await new Promise(r=>reopenGate=r);return {ok:true,response:{remoteRevision:2}};}await new Promise(r=>ackGate=r);state={...state,collections:{...state.collections,trainingCycles:[{id:'c1',clientId:'client',revision:scenario==='stale-readback'?0:reopen?3:1,status:'validado',body:scenario==='readback-mismatch'?{...c.payload.draft,goal:'Otro objetivo confirmado'}:scenario==='readback-owner'?{...c.payload.draft,clientId:'other'}:c.payload.draft}]}};return {ok:true,refreshOk:true};}},draftRepository:repo,getSessionLease:()=>lease,isOnline:()=>true,catalog:{list:()=>[]},onRender:()=>renders++,refreshState:async ()=>{if(scenario==='already-stale')state.collections.trainingCycles=[{id:'c1',clientId:'client',revision:2,status:'validado',body:{...initialDraft,goal:'Otro objetivo'}}];}});
            const edit=value=>{field.value=value;field.dispatchEvent(new Event('input',{bubbles:true}));};
            const check=(ok,message)=>{if(!ok)throw Error(message)};
            try{
              ctrl.mount();await tick();await tick();button.click();
              if(already){
                await wait(()=>!button.hasAttribute('aria-busy'));const saved=await real.load('client',scope);
                check(writes===0,'duplicate validation');
                if(scenario==='already-normal')check(!saved&&renders===1,'verified existing cycle not cleaned');
                else check(saved?.value.goal==='Fuerza inicial'&&renders===0&&removes===0,'stale cached confirmation removed draft');
              }else if(scenario==='reopen-context'){
                await wait(()=>reopenGate);lease='lease2';reopenGate();await tick();await tick();if(ackGate)ackGate();await wait(()=>!button.hasAttribute('aria-busy'));
                check(writes===1&&removes===0&&renders===0,'validation dispatched after reopening in stale context');
              }else if(['edit-during-save','edit-during-load'].includes(scenario)){
                await wait(()=>scenario==='edit-during-save'?saveGate:loadGate);edit('Cambio antes de enviar');(scenario==='edit-during-save'?saveGate:loadGate)();await tick();await tick();if(ackGate)ackGate();await wait(()=>!button.hasAttribute('aria-busy'));check(writes===0&&field.value==='Cambio antes de enviar','changed editor submitted after local IO');
              }else{
                await wait(()=>ackGate);
                if(scenario==='edit-before-ack'){edit('Edición posterior');await ctrl.flushLocalDrafts();}
                if(scenario==='other-tab-write'){
                  const record=await real.load('client',scope);await real.save('client',scope,{...record.value,goal:'Otra pestaña'});
                }
                if(scenario==='actor-after-dispatch')state={...state,identity:{id:'actor2',role:'coach'}};
                if(scenario==='lease-after-dispatch')lease='lease2';
                if(scenario==='replaced-editor')root.innerHTML=markup.replace('Fuerza inicial','Otro editor');
                ackGate();
                if(scenario==='edit-during-remove'){await wait(()=>removeGate);edit('Edición durante limpieza');removeGate();}
                await wait(()=>!button.hasAttribute('aria-busy'));
                const saved=await real.load('client',scope);
                check(writes===(reopen?2:1)&&command.payload.draft.goal==='Fuerza inicial','reviewed content changed');
                if(['normal','reopen-normal'].includes(scenario))check(!saved&&renders===1&&removes===1,'unchanged validated draft did not clean');
                if(scenario==='edit-before-ack')check(saved?.value.goal==='Edición posterior'&&field.value==='Edición posterior'&&renders===0,'newer edit deleted or reset');
                if(scenario==='edit-during-remove')check(saved?.value.goal==='Edición durante limpieza'&&field.value==='Edición durante limpieza'&&renders===0,'edit during cleanup not rescued');
                if(scenario==='other-tab-write')check(saved?.value.goal==='Otra pestaña'&&renders===0,'newer record deleted');
                if(['actor-after-dispatch','lease-after-dispatch','replaced-editor'].includes(scenario))check(saved?.value.goal==='Fuerza inicial'&&removes===0&&renders===0,'stale context cleaned');
                if(scenario==='cleanup-failure')check(saved?.value.goal==='Fuerza inicial'&&renders===0,'failed cleanup discarded editor');
                if(['readback-mismatch','stale-readback','readback-owner'].includes(scenario))check(saved?.value.goal==='Fuerza inicial'&&removes===0&&renders===0,'unverified remote material cleaned local draft');
              }
              return {scenario,ok:true};
            }catch(error){return {scenario,ok:false,error:String(error.message),writes,removes,renders,status:root.querySelector('[data-workflow-status]')?.textContent};}
            finally{ctrl.destroy();root.innerHTML='';}
          };
        }''',dict(modules=modules,controller=controller,repository=repository))
        for scenario in ['normal','edit-before-ack','edit-during-remove','other-tab-write','actor-after-dispatch','lease-after-dispatch','replaced-editor','edit-during-load','edit-during-save','cleanup-failure','readback-mismatch','stale-readback','readback-owner','already-normal','already-stale','reopen-normal','reopen-context']:
            result=page.evaluate('run',scenario);results.append({'width':width,**result});print(width,result,flush=True)
        if errors:results.append({'width':width,'scenario':'page-errors','ok':False,'error':errors})
        page.close()
    browser.close()
(out/'results.json').write_text(json.dumps(results,indent=2))
print(json.dumps({'scenarios':len(results),'passed':sum(x['ok'] for x in results),'localModules':len(modules)}))
if not all(x['ok'] for x in results):sys.exit(1)
