import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const patch=JSON.parse(readFileSync(new URL('./execution_visibility_patch.json',import.meta.url),'utf8'));
const syntheticPredicate=predicate=>predicate.replace('(v_keep_completed_executions)',"('{}'::uuid[])").replace('public.domain_entities_v26 source_session','fake_sessions source_session');
export function renderExecutionVisibilityProbe(){
 const p=syntheticPredicate(patch.old),n=syntheticPredicate(patch.next);
 const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
 const cases=[
  {label:'valid',expected:true},{label:'null body',ebody:null,expected:false},
  {label:'array body',ebody:[],expected:false},{label:'scalar body',ebody:'x',expected:false},
  {label:'foreign execution',epatch:{clientId:b},expected:false},{label:'wrong id',epatch:{id:b},expected:false},
  {label:'wrong revision',epatch:{revision:2},expected:false},{label:'draft',estatus:'draft',expected:false},
  {label:'bad session id',epatch:{sessionId:'not-uuid'},expected:false},{label:'missing source',missing:true,expected:false},
  {label:'foreign source',sowner:b,expected:false},{label:'draft source',sstatus:'draft',expected:false},
  {label:'source canceled',sstatus:'cancelled',expected:true},{label:'source body null',sbody:null,sstatus:'completed',expected:true},
  {label:'source array',sbody:[],sstatus:'completed',expected:true},{label:'source scalar',sbody:'x',sstatus:'completed',expected:true},
  {label:'revision string',epatch:{revision:'1'},expected:true},{label:'nested status',estatus:null,epatch:{status:{a:1}},expected:false},
  {label:'nested id',epatch:{id:{a:1}},expected:false},{label:'null visibility',epatch:{visibleToClient:null},expected:true}
 ];
 for(const k of ['visibleToClient','visible_to_client','clientVisible','client_visible']){
  for(const [v,expected] of [[false,false],['0',false],['NO',false],[true,true],[{},true]]){
   cases.push({label:'execution '+k+' '+JSON.stringify(v),epatch:{[k]:v},expected});
   cases.push({label:'source '+k+' '+JSON.stringify(v),spatch:{[k]:v},expected});
  }
 }
 for(const k of ['clientVisibilityLevel','client_visibility_level','visibilityLevel','visibility_level']){
  for(const v of ['hidden',' Private ','summary_only']){
   cases.push({label:'execution '+k+' '+v,epatch:{[k]:v},expected:v==='summary_only'});
   cases.push({label:'source '+k+' '+v,spatch:{[k]:v},expected:v==='summary_only'});
  }
 }
 const uuid=(i,part)=>`00000000-0000-4000-${part}-${String(i+10).padStart(12,'0')}`;
 const quote=s=>"'"+s.replace(/'/g,"''")+"'";
 const json=x=>quote(JSON.stringify(x))+'::jsonb';
 const nullable=x=>x===null?'null::text':quote(x);
 const e=[],ss=[];
 for(const [i,c] of cases.entries()){
  const eid=uuid(i,'8000'),sid=uuid(i,'8001');
  const eb=Object.hasOwn(c,'ebody')?c.ebody:{id:eid,clientId:a,revision:1,sessionId:sid,status:'completed',...(c.epatch||{})};
  const sb=Object.hasOwn(c,'sbody')?c.sbody:{status:'completed',...(c.spatch||{})};
  e.push(`(${i},${quote(c.label)},${c.expected},'${eid}'::uuid,'${a}'::uuid,1,${nullable(Object.hasOwn(c,'estatus')?c.estatus:'completed')},${json(eb)})`);
  if(!c.missing)ss.push(`('${sid}'::uuid,'${c.sowner||a}'::uuid,'session',${nullable(Object.hasOwn(c,'sstatus')?c.sstatus:'completed')},${json(sb)})`);
 }
 return `with e(case_id,label,expected,entity_id,client_id,revision,status,body) as (values ${e.join(',\n')}),fake_sessions(entity_id,client_id,entity_type,status,body) as (values ${ss.join(',\n')}), results as (select e.label,e.expected,(${p}) is true as old,(${n}) is true as candidate from e) select count(*) cases,count(*) filter(where old is distinct from candidate) mismatches,count(*) filter(where old is distinct from expected or candidate is distinct from expected) unexpected, array_agg(label) filter(where old is distinct from candidate or old is distinct from expected or candidate is distinct from expected) failures from results;`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(renderExecutionVisibilityProbe()+'\n');
