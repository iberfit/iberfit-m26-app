// Reproducible read-only QA probe. Prints SQL; never connects or writes to a database.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const row={blockId:'b',exerciseId:'squat',number:1,reps:10,load:'20 kg'};
const row2={...row,number:2,reps:6,load:'30 kg'};
const pres={measurementProfile:'strength',plannedWarmupMinutes:'5',prescriptionNotes:'Series de aproximación: 10 × barra vacía; 6 × 30 kg.'};
const q=[{blockId:'b',exerciseId:'squat',prescription:pres}];
const queue=patch=>[{...q[0],prescription:{...pres,...patch}}];
export function preparationSqlFixtures(){
 const cases=[];
 const add=(name,stored,submitted,plan,expected,out)=>cases.push({name,stored,submitted,plan,expected,out});
 add('legacy_empty',undefined,undefined,undefined,true,undefined);
 add('first_write',undefined,[row],q,true,[row]);
 add('legacy_omission',[row],undefined,q,true,[row]);
 add('correction',[row],[{...row,reps:9},row2],q,true,[{...row,reps:9},row2]);
 add('explicit_empty',[row],[],q,false,undefined);
 add('missing_old',[row,row2],[row2],q,false,undefined);
 add('json_null',undefined,null,q,false,undefined);
 add('old_null',null,[row],q,false,undefined);
 add('duplicate',undefined,[row,row],q,false,undefined);
 add('foreign_block',undefined,[{...row,blockId:'foreign'}],q,false,undefined);
 add('unprescribed',undefined,[{...row,number:3}],q,false,undefined);
 add('string_reps',undefined,[{...row,reps:'10'}],q,false,undefined);
 add('fractional',undefined,[{...row,reps:1.2}],q,false,undefined);
 add('extra_key',undefined,[{...row,extra:1}],q,false,undefined);
 add('bad_load',undefined,[{...row,load:'20;kg'}],q,false,undefined);
 add('whitespace',undefined,[{...row,load:'20 kg\u00a0'}],q,false,undefined);
 add('utf16_limit',undefined,[{...row,load:'😀'.repeat(25)}],q,false,undefined);
 add('utf16_exact',undefined,[{...row,load:'😀'.repeat(24)}],q,true,[{...row,load:'😀'.repeat(24)}]);
 add('not_strength',undefined,[row],queue({measurementProfile:'endurance'}),false,undefined);
 add('ambiguous_note',undefined,[row],queue({prescriptionNotes:'Warm-up sets: 1 × 20 kg.\n'+pres.prescriptionNotes}),false,undefined);
 add('noncanonical_last',undefined,[row],queue({prescriptionNotes:pres.prescriptionNotes+'\nOther'}),false,undefined);
 add('invalid_note_reps',undefined,[row],queue({prescriptionNotes:'Series de aproximación: 101 × 20 kg.'}),false,undefined);
 add('zero_duration',undefined,[row],queue({plannedWarmupMinutes:0}),false,undefined);
 add('overflow_duration',undefined,[row],queue({plannedWarmupMinutes:'1e999999999999'}),false,undefined);
 add('decimal_duration',undefined,[row],queue({plannedWarmupMinutes:'2,5'}),true,[row]);
 add('duplicate_target',undefined,[row],[q[0],q[0]],false,undefined);
 add('absent_queue',undefined,[row],undefined,false,undefined);
 add('nonobject_row',undefined,[1],q,false,undefined);
 add('missing_row_key',undefined,[{blockId:'b',exerciseId:'squat',number:1,reps:10}],q,false,undefined);
 for(const label of ['Warm-up sets','Séries d’échauffement','Séries de aproximação'])add(label,undefined,[row2],queue({prescriptionNotes:label+': 10 × barra vacía; 6 × 30 kg.'}),true,[row2]);
 add('underflow_duration',undefined,[row],queue({plannedWarmupMinutes:'1e-1000'}),false,undefined);
 add('over_240',undefined,[row],queue({plannedWarmupMinutes:'241'}),false,undefined);
 add('bad_note_row',undefined,[row],queue({prescriptionNotes:'Series de aproximación: 10 × barra vacía; bad.'}),false,undefined);
 add('empty_note_row',undefined,[row],queue({prescriptionNotes:'Series de aproximación: .'}),false,undefined);
 add('substituted_target',undefined,[row],[{...q[0],substitutedFromExerciseId:'other'}],false,undefined);
 add('numeric_id',undefined,[{...row,blockId:'123'}],[{...q[0],blockId:123}],false,undefined);
 add('empty_new',undefined,[],q,true,[]);
 add('old_invalid',[{...row,reps:'10'}],[row],q,false,undefined);
 add('malformed_array',undefined,{},q,false,undefined);
 add('over_row_limit',undefined,Array.from({length:4001},()=>0),q,false,undefined);
 add('control_load',undefined,[{...row,load:'20\nkg'}],q,false,undefined);
 add('exact_duration',undefined,[row],queue({plannedWarmupMinutes:'240'}),true,[row]);
 return structuredClone(cases);
}
export function preparationSqlCore(){
 const sql=readFileSync(new URL('../docs/product/ex42/preparation-write-guard.sql',import.meta.url),'utf8');
 const start='-- EX42 CORE BEGIN\n',end='-- EX42 CORE END';
 if(sql.split(start).length!==2||sql.split(end).length!==2)throw Error('EX42_SQL_BOUNDARY');
 return sql.split(start)[1].split(end)[0];
}
export function preparationSqlCoreSha256(){return createHash('sha256').update(preparationSqlCore()).digest('hex');}
export function buildPreparationSqlProbe(){
 const core=preparationSqlCore(),cases=preparationSqlFixtures();
 const sqlj=x=>x===undefined?'NULL::jsonb':"'"+JSON.stringify(x).replaceAll("'","''")+"'::jsonb";
 const sqlesc=x=>"'"+x.replaceAll("'","''")+"'";
 const values=cases.map((x,i)=>`(${i+1},${sqlesc(x.name)},${sqlj(x.stored)},${sqlj(x.submitted)},${sqlj(x.plan)},${x.expected},${sqlj(x.out)})`).join(',\n');
 return `WITH fixtures(case_id,name,stored,submitted,trusted_queue,expected,expected_result) AS (VALUES ${values}), actual AS (WITH input AS (SELECT * FROM fixtures)\n${core}) SELECT encode(sha256(convert_to($core$${core}$core$,'UTF8')),'hex') AS core_sha256, count(*) AS cases,count(*) FILTER (WHERE a.accepted=f.expected AND a.preparation_results IS NOT DISTINCT FROM f.expected_result) AS passed, array_agg(f.name ORDER BY f.case_id) FILTER (WHERE a.accepted IS DISTINCT FROM f.expected OR a.preparation_results IS DISTINCT FROM f.expected_result) AS failed FROM actual a JOIN fixtures f USING(case_id)`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)process.stdout.write(buildPreparationSqlProbe()+';\n');
