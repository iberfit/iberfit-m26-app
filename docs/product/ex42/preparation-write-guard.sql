-- EX42: staged, read-only PostgreSQL 17 validation query. NOT a migration.
-- $1 persisted field (SQL NULL = absent), $2 submitted field (SQL NULL = omitted),
-- $3 trusted frozen canonical queue (never use a queue supplied by the command).
-- Must be invoked within the existing authorized, revision-checked transaction.
-- Only use preparation_results if accepted; do not replace results or skippedSets.
WITH input(case_id, stored, submitted, trusted_queue) AS (
 SELECT 1, $1::jsonb, $2::jsonb, $3::jsonb
)
-- EX42 CORE BEGIN
, settings AS (
 SELECT ARRAY['Series de aproximación','Warm-up sets','Séries d’échauffement','Séries de aproximação'] AS labels,
 U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF' AS ws
), candidate AS (
 SELECT i.*, coalesce(i.submitted,i.stored,'[]'::jsonb) AS next_rows FROM input i
), collections AS (
 SELECT c.case_id, v.side, v.body,
 CASE WHEN jsonb_typeof(v.body)='array' THEN jsonb_array_length(v.body)<=4000 AND octet_length(v.body::text)<=262144 ELSE false END AS valid_shape
 FROM candidate c CROSS JOIN LATERAL (VALUES ('old',coalesce(c.stored,'[]'::jsonb)),('new',c.next_rows)) v(side,body)
), rows AS (
 SELECT c.case_id,c.side,r.value AS raw,CASE WHEN jsonb_typeof(r.value)='object' THEN r.value ELSE '{}'::jsonb END AS obj
 FROM collections c CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN c.valid_shape THEN c.body ELSE '[]'::jsonb END) r
), checked AS (
 SELECT r.*,obj->>'blockId' AS block_id,obj->>'exerciseId' AS exercise_id,obj->'number' AS number,
 coalesce(jsonb_typeof(raw)='object' AND obj ?& ARRAY['blockId','exerciseId','number','reps','load'] AND obj-ARRAY['blockId','exerciseId','number','reps','load']='{}'::jsonb
 AND jsonb_typeof(obj->'blockId')='string' AND jsonb_typeof(obj->'exerciseId')='string'
 AND (obj->>'blockId') COLLATE "C" ~ '^[A-Za-z0-9._:-]{1,200}$' AND (obj->>'exerciseId') COLLATE "C" ~ '^[A-Za-z0-9._:-]{1,200}$'
 AND CASE WHEN jsonb_typeof(obj->'number')='number' THEN (obj->>'number')::numeric BETWEEN 1 AND 4 AND trunc((obj->>'number')::numeric)=(obj->>'number')::numeric ELSE false END
 AND CASE WHEN jsonb_typeof(obj->'reps')='number' THEN (obj->>'reps')::numeric BETWEEN 1 AND 100 AND trunc((obj->>'reps')::numeric)=(obj->>'reps')::numeric ELSE false END
 AND jsonb_typeof(obj->'load')='string' AND char_length(obj->>'load')+char_length(regexp_replace(obj->>'load',U&'[^\+010000-\+10FFFF]','','g')) BETWEEN 1 AND 48
 AND obj->>'load'=btrim(obj->>'load',s.ws) AND obj->>'load' !~ U&'[\0001-\001F\007F\2028\2029<>;]',false) AS valid_row
 FROM rows r CROSS JOIN settings s
), plan AS (
 SELECT c.case_id,q.value AS item,q.value->>'blockId' AS block_id,q.value->>'exerciseId' AS exercise_id,
 q.value->'prescription' AS prescription,
 count(*) OVER(PARTITION BY c.case_id,q.value->>'blockId',q.value->>'exerciseId') AS target_count
 FROM candidate c CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(c.trusted_queue)='array' THEN CASE WHEN jsonb_array_length(c.trusted_queue)<=1000 AND octet_length(c.trusted_queue::text)<=524288 THEN c.trusted_queue ELSE '[]'::jsonb END ELSE '[]'::jsonb END) q
), notes AS (
 SELECT p.*,s.labels,s.ws,string_to_array(btrim(p.prescription->>'prescriptionNotes',s.ws),E'\n') AS lines,
 replace(btrim(p.prescription->>'plannedWarmupMinutes',s.ws),',','.') AS duration
 FROM plan p CROSS JOIN settings s
 WHERE p.target_count=1 AND jsonb_typeof(p.item->'blockId')='string' AND jsonb_typeof(p.item->'exerciseId')='string'
 AND jsonb_typeof(p.prescription)='object' AND p.item->>'substitutedFromExerciseId' IS NULL AND p.prescription->>'measurementProfile'='strength'
 AND jsonb_typeof(p.prescription->'prescriptionNotes')='string'
 AND char_length(p.prescription->>'prescriptionNotes')+char_length(regexp_replace(p.prescription->>'prescriptionNotes',U&'[^\+010000-\+10FFFF]','','g'))<=1000
 AND jsonb_typeof(p.prescription->'plannedWarmupMinutes') IN ('string','number')
), final_line AS (
 SELECT n.*,n.lines[cardinality(n.lines)] AS line
 FROM notes n WHERE CASE WHEN length(n.duration)<=24 AND n.duration ~ '^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?$' AND pg_input_is_valid(n.duration,'double precision') THEN n.duration::double precision>0 AND n.duration::double precision<=240 ELSE false END
 AND (SELECT count(*) FROM unnest(n.lines) ln WHERE EXISTS (SELECT 1 FROM unnest(n.labels) lb WHERE starts_with(btrim(ln,n.ws),lb||':')))=1
), prescribed AS (
 SELECT f.case_id,f.block_id,f.exercise_id,f.ws,string_to_array(substr(f.line,length(lb)+3,greatest(0,length(f.line)-length(lb)-3)),'; ') AS parts
 FROM final_line f CROSS JOIN LATERAL unnest(f.labels) lb
 WHERE starts_with(f.line,lb||': ') AND right(f.line,1)='.'
), allowed AS (
 SELECT p.case_id,p.block_id,p.exercise_id,cardinality(p.parts) AS row_count
 FROM prescribed p WHERE cardinality(p.parts) BETWEEN 1 AND 4 AND NOT EXISTS (
 SELECT 1 FROM unnest(p.parts) part CROSS JOIN LATERAL (SELECT regexp_match(part,'^([1-9][0-9]{0,2}) × (.+)$') AS m) t
 WHERE t.m IS NULL OR (t.m[1])::int>100 OR t.m[2]<>btrim(t.m[2],p.ws) OR char_length(t.m[2])+char_length(regexp_replace(t.m[2],U&'[^\+010000-\+10FFFF]','','g')) NOT BETWEEN 1 AND 48 OR t.m[2] ~ U&'[\0001-\001F\007F\2028\2029<>;]'
 )
), invalid AS (
 SELECT case_id FROM collections WHERE NOT valid_shape
 UNION SELECT r.case_id FROM checked r WHERE NOT r.valid_row OR NOT EXISTS (
 SELECT 1 FROM allowed a WHERE a.case_id=r.case_id AND a.block_id=r.block_id AND a.exercise_id=r.exercise_id AND CASE WHEN r.valid_row THEN (r.number::text)::numeric<=a.row_count ELSE false END
 )
 UNION SELECT case_id FROM checked GROUP BY case_id,side,block_id,exercise_id,number HAVING count(*)>1
 UNION SELECT r.case_id FROM checked r WHERE r.side='old' AND NOT EXISTS (
 SELECT 1 FROM checked n WHERE n.case_id=r.case_id AND n.side='new' AND n.block_id=r.block_id AND n.exercise_id=r.exercise_id AND n.number=r.number
 )
)
SELECT c.case_id,NOT EXISTS(SELECT 1 FROM invalid x WHERE x.case_id=c.case_id) AS accepted,
 CASE WHEN NOT EXISTS(SELECT 1 FROM invalid x WHERE x.case_id=c.case_id) AND (c.stored IS NOT NULL OR c.submitted IS NOT NULL) THEN c.next_rows END AS preparation_results
FROM candidate c
-- EX42 CORE END
