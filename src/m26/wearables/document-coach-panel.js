// Candidate only: no automatic requests, no local authorization cache.
// Scope is verified against the confirmed report collection, never editor fields.
const providers=Object.freeze({apple_health:'Apple Salud',health_connect:'Health Connect'});
const decisions=Object.freeze({pending:'Solicitud pendiente de respuesta.',accepted:'Aceptación registrada. La publicación requiere comprobar su vigencia.',declined:'El Cliente no autorizó esta solicitud.',withdrawn:'El Cliente retiró esta autorización.'});
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
function exactValue(row,keys){
 const values=[row,row?.body].flatMap(part=>keys.map(key=>part?.[key]).filter(v=>v!==null&&v!==undefined&&v!==''));
 return values.length&&values.every(v=>v===values[0])?values[0]:null;
}
export function documentCoachReportScope(state,reportId,{actorId,lease}={}){
 const clientId=state?.selectedClientId;
 if(state?.activeArea!=='informes'||state?.hydration?.status!=='ready'||state?.identity?.role!=='coach'||state?.identity?.id!==actorId||!uuid(actorId)||!lease||!uuid(clientId)||!uuid(reportId)||!state.collections?.clients?.some(c=>c.id===clientId))return null;
 const rows=(state.collections?.reports||[]).filter(r=>r.id===reportId);
 if(rows.length!==1)return null;
 const row=rows[0],reportRevision=exactValue(row,['revision']),status=exactValue(row,['status','estado']);
 if(exactValue(row,['clientId','client_id'])!==clientId||!['borrador','aprobado'].includes(status)||exactValue(row,['reportType','report_type'])!=='weekly'||exactValue(row,['visibleToClient'])!==false||!Number.isSafeInteger(reportRevision)||reportRevision<1)return null;
 // These fields are not present in every canonical read model. If present,
 // reject contradictory values; server always checks both independently.
 for(const [keys,expected] of [[['audience'],'coach'],[['createdBy','created_by'],actorId]]){
  const present=[row,row.body].some(part=>keys.some(k=>part?.[k]!=null&&part[k]!==''));
  if(present&&exactValue(row,keys)!==expected)return null;
 }
 if(status==='aprobado'){
  const sources=[row.evidence,row.body?.evidence].filter(Array.isArray).map(items=>items.map(e=>e?.source).filter(v=>typeof v==='string'&&v.trim().toLowerCase().startsWith('connected360:')));
  if(!sources.length||sources.some(a=>a.length!==1||a[0]!==sources[0][0]))return null;
  const match=/^connected360:(?:apple_health|health_connect):([0-9a-f-]{36})$/u.exec(sources[0][0]);
  if(!match||!uuid(match[1]))return null;
  return Object.freeze({actorId,lease,role:'coach',clientId,reportId,reportRevision,status,requestId:match[1]});
 }
 return Object.freeze({actorId,lease,role:'coach',clientId,reportId,reportRevision});
}
// Display only the exact, approved canonical material, never a draft
// reconstructed from live wearable activity or editor fields.
export function documentCoachApprovedPreview(state,scope){
 if(scope?.status!=='aprobado'||!uuid(scope.requestId))return null;
 const rows=(state?.collections?.reports||[]).filter(row=>row.id===scope.reportId);
 if(rows.length!==1)return null;
 const row=rows[0],parts=[row,row.body,row.content].filter(x=>x&&typeof x==='object');
 const read=key=>{
  const values=parts.filter(part=>Object.hasOwn(part,key)).map(part=>part[key]);
  return values.length&&values.every(v=>JSON.stringify(v)===JSON.stringify(values[0]))?values[0]:null;
 };
 const text=(value,max)=>typeof value==='string'&&value.trim()&&value.length<=max;
 const preview={};
 for(const key of ['title','periodStart','periodEnd','summary','conclusions','recommendations']){
  const value=read(key);
  if(!text(value,key.startsWith('period')?10:10000))return null;
  preview[key]=value;
 }
 const civil=v=>/^\d{4}-\d{2}-\d{2}$/u.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
 if(!civil(preview.periodStart)||!civil(preview.periodEnd)||Date.parse(preview.periodEnd)-Date.parse(preview.periodStart)!==6*86400000)return null;
 const evidence=read('evidence'),series=read('activitySeries');
 if(!Array.isArray(evidence)||evidence.length<1||evidence.length>12||!Array.isArray(series)||series.length<2||series.length>13)return null;
 if(evidence.some(e=>!e||!text(e.label,120)||!text(e.text,500)||!text(e.source,120)||(e.quality!=null&&typeof e.quality!=='string')))return null;
 const external=evidence.filter(e=>e.source.trim().toLowerCase().startsWith('connected360:'));
 if(external.length!==1||!['apple_health','health_connect'].some(provider=>external[0].source==='connected360:'+provider+':'+scope.requestId))return null;
 if(series.some((v,n)=>!v||!civil(v.from)||!civil(v.to)||v.from<preview.periodStart||v.to>preview.periodEnd||v.from>v.to||!Number.isSafeInteger(v.count)||v.count<0||(n>0&&series[n-1].to>=v.from)))return null;
 return Object.freeze({...preview,evidence:Object.freeze(evidence.map(({label,text,source,quality})=>Object.freeze({label,text,source,quality:quality??''}))),activitySeries:Object.freeze(series.map(({from,to,count})=>Object.freeze({from,to,count})))});
}
export function sameDocumentCoachScope(a,b){return !!a&&!!b&&['actorId','lease','role','clientId','reportId','reportRevision','status','requestId'].every(k=>a[k]===b[k]);}
export function mountDocumentCoachPanel(host,{api,stillCurrent,isOnline=()=>true,scope,preview=null,onTransition}={}){
 if(!host?.ownerDocument||api?.available?.()!==true||typeof api.request!=='function'||typeof stillCurrent!=='function'||!stillCurrent())return null;
 const doc=host.ownerDocument,el=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
 const panel=el('details');panel.className='m26-publication-actions';panel.dataset.documentCoachPanel='true';
 const approved=scope?.status==='aprobado';
 const status=el('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const provider=el('select'),placeholder=el('option','Selecciona el origen');placeholder.value='';provider.append(placeholder);
 for(const [id,name] of Object.entries(providers)){const option=el('option',name);option.value=id;provider.append(option);}
 provider.value='';const providerLabel=el('label');providerLabel.append(el('span','Origen de la actividad'),provider);
 const check=el('input');check.type='checkbox';const label=el('label');label.className='m26-wearable-qa-consent';label.append(check,el('span','Confirmo que deseo solicitar este permiso para este informe.'));
 const submit=el('button','Solicitar autorización al Cliente');submit.type='button';submit.disabled=true;
 let disposed=false,busy=false,controller=null,accepted=false,reviewed=false;
 const transition=el('button',approved?'Publicar informe autorizado':'Aprobar informe con autorización');transition.type='button';transition.disabled=true;
 const transitionCheck=el('input');transitionCheck.type='checkbox';const transitionLabel=el('label');transitionLabel.append(transitionCheck,el('span',approved?'Confirmo la publicación del informe revisado.':'Confirmo la aprobación privada del informe revisado.'));
 transition.hidden=transitionLabel.hidden=!approved;
 const updateTransition=()=>{transition.disabled=busy||!transitionCheck.checked||(approved&&!reviewed)||(!approved&&!accepted)||typeof api.transition!=='function';transitionCheck.disabled=busy||(approved&&!reviewed);};
 const resetTransition=()=>{accepted=false;reviewed=false;transitionCheck.checked=false;transition.hidden=transitionLabel.hidden=!approved;updateTransition();};
 transitionCheck.addEventListener('change',updateTransition);
 const active=()=>!disposed&&panel.isConnected&&api.available()===true&&stillCurrent();
 const update=()=>{submit.disabled=busy||!check.checked||!Object.hasOwn(providers,provider.value);provider.disabled=busy;check.disabled=busy;updateTransition();};
 const reset=()=>{check.checked=false;update();};
 const retire=()=>{disposed=true;controller?.abort();panel.remove();};
 provider.addEventListener('change',()=>{reset();resetTransition();status.textContent='';});check.addEventListener('change',update);
 submit.addEventListener('click',async()=>{
  if(approved||!active()||busy||!check.checked||!Object.hasOwn(providers,provider.value))return;
  if(!isOnline()){status.textContent='Sin conexión. No se ha enviado ninguna solicitud.';reset();return;}
  resetTransition();busy=true;update();controller=new AbortController();const signal=controller.signal;
  const live=()=>!signal.aborted&&active();status.textContent='Comprobando el informe y los permisos…';
  try{
   const result=await api.request({provider:provider.value,confirmed:true,signal});
   if(live()){status.textContent=decisions[result?.decision]||'No se pudo confirmar el resultado. Revisa el estado antes de volver a solicitar.';accepted=result?.decision==='accepted';transition.hidden=transitionLabel.hidden=!accepted;}
  }catch{if(live())status.textContent='No se pudo confirmar el resultado. Un nuevo intento explícito consultará la solicitud existente o solicitará permiso para el contenido actualizado.';}
  finally{busy=false;controller=null;if(active())reset();else retire();}
 });
 transition.addEventListener('click',async()=>{
  if(!active()||busy||transition.disabled||!transitionCheck.checked||!isOnline())return;
  busy=true;update();controller=new AbortController();const signal=controller.signal;
  try{
   const result=await api.transition({action:approved?'publish':'approve',confirmed:true,previewConfirmed:approved&&reviewed,signal});
   if(!signal.aborted&&active()){
    status.textContent='Operación confirmada por el servidor. Actualizando el informe…';
    await onTransition?.(result);
   }
  }catch{if(!signal.aborted&&active())status.textContent='No se pudo confirmar el resultado. Actualiza el informe antes de repetir la operación.';}
  finally{busy=false;controller=null;if(active()){resetTransition();reset();}else retire();}
 });
 panel.append(el('summary','Autorización de actividad externa'));
 if(!approved)panel.append(el('p','Solicita permiso para incluir actividad de un dispositivo en este informe semanal. No modifica ni publica el documento.'),providerLabel,label,submit);
 if(approved){
  if(preview){
   const material=el('section');material.hidden=true;
   const review=el('button','Revisar informe aprobado');review.type='button';
   review.addEventListener('click',()=>{
    if(!active()||busy)return;
    material.hidden=false;reviewed=true;transitionCheck.checked=false;updateTransition();
   });
   material.append(el('h4',preview.title),el('p',preview.periodStart+' — '+preview.periodEnd));
   for(const [label,key] of [['Resumen','summary'],['Conclusiones','conclusions'],['Recomendaciones','recommendations']])material.append(el('h5',label),el('p',preview[key]));
   const evidence=el('ul');for(const row of preview.evidence){
    const item=el('li');item.append(el('strong',row.label),el('p',row.text),el('small',row.quality));evidence.append(item);
   }
   material.append(el('h5','Evidencias'),evidence);
   const series=el('ul');for(const row of preview.activitySeries)series.append(el('li',row.from+' — '+row.to+': '+row.count));
   material.append(el('h5','Sesiones IBERFIT confirmadas'),series);
   panel.append(review,material);
  }else panel.append(el('p','No se puede verificar el informe aprobado. Actualiza antes de publicar.'));
 }
 updateTransition();panel.append(transitionLabel,transition,status);host.append(panel);return Object.freeze({active,retire,panel});
}
