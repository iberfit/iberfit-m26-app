-- All committed rows exist ONLY in a disposable clone of the synthetic fixture database.
ALTER TABLE public.training_session_occurrences_v1 ADD PRIMARY KEY(id);
DO $seed$
DECLARE c uuid; s uuid; o uuid; i integer;
 blocks jsonb:='[{"id":"b83","type":"exercise","exerciseId":"squat","sets":1,"measurementProfile":"strength","plannedWarmupMinutes":"5","prescriptionNotes":"Series de aproximación: 10 × barra vacía; 6 × 30 kg."}]';
 source jsonb; q jsonb;
BEGIN
 q:=private.iberfit_u32_build_execution_queue_v1(blocks);
 FOR i IN 1..3 LOOP
  c:=('10000000-0000-4000-8000-0000000000'||CASE WHEN i=3 THEN '84' ELSE '83' END)::uuid;
  s:=('20000000-0000-4000-8000-00000000008'||i::text)::uuid;
  o:=('30000000-0000-4000-8000-00000000008'||i::text)::uuid;
  source:=jsonb_build_object('id',s,'clientId',c,'revision',2,'status','disponible','visibleToClient',true,'deliveryOwnership','client_autonomous','clientVisibilityLevel','full','deliveryModality','guiada_en_app','blocks',blocks,'publishedSnapshot',blocks);
  INSERT INTO public.domain_entities_v26(entity_type,entity_id,client_id,status,revision,body) VALUES('session',s,c,'disponible',2,source);
  INSERT INTO public.sessions(id,client_id,title,execution_type,prescription,status,revision) VALUES(s,c,'synthetic','guiada_en_app',source,'publicado',2);
  INSERT INTO public.training_session_occurrences_v1(id,client_id,session_id,status,revision,prescription_revision,prescription_snapshot,local_date,time_zone) VALUES(o,c,s,'confirmada',1,2,jsonb_build_object('clientId',c,'sessionId',s,'queue',q,'blocks',blocks),(now() AT TIME ZONE 'America/Santiago')::date,'America/Santiago');
 END LOOP;
END;
$seed$;
