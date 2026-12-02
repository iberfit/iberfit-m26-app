-- Real candidate draft RPC and evidence guards; synthetic Auth/persist adapter.
SELECT gx_test.assert((SELECT count(*) FROM public.session_executions)=0,'no training prerequisite');
SELECT gx_test.actor('10000000-0000-4000-8000-000000000002');
CREATE TABLE gx_test.reassessment_fixture AS SELECT '30000000-0000-4000-8000-000000000001'::uuid client_id,
 '90000000-0000-4000-8000-000000000001'::uuid report_id,
 '91000000-0000-4000-8000-000000000001'::uuid pub,
 '92000000-0000-4000-8000-000000000001'::uuid previous_id,
 '92000000-0000-4000-8000-000000000002'::uuid current_id,
 ((now() AT TIME ZONE 'America/Santiago')::date-20) first_day,
 ((now() AT TIME ZONE 'America/Santiago')::date-1) last_day;
INSERT INTO public.m26_client_measurements_v43
SELECT m.id,f.client_id,'gx_followup_v1',1,'manual',NULL,
 (m.day::timestamp+interval '12 hours') AT TIME ZONE 'America/Santiago',now(),m.value,'reps',
 '{"schemaVersion":1,"testId":"chair-stand-30s","field":"repetitions","side":"not-applicable","variant":"standard-arms-crossed","protocolVersion":"iri-protocols-2026.10-v3","configuration":"silla 45 cm","adaptationReason":"","setup":{"chairHeightCm":45}}'
 FROM gx_test.reassessment_fixture f CROSS JOIN LATERAL (VALUES(f.previous_id,f.first_day,12),(f.current_id,f.last_day,15)) m(id,day,value);
INSERT INTO private.iberfit_gx_publication_event_v1(client_id,publication_id,revision,operation_id,actor_id,status,previous_id,current_id,pair_hash,event_at)
SELECT client_id,pub,1,gen_random_uuid(),auth.uid(),'published',previous_id,current_id,
 sha256(convert_to(private.iberfit_gx_publication_normalize_v1(private.iberfit_gx_report_pair_core_v1(client_id,previous_id,current_id))::text,'UTF8')),now()
 FROM gx_test.reassessment_fixture;
ALTER TABLE gx_test.reassessment_fixture ADD COLUMN body jsonb;
UPDATE gx_test.reassessment_fixture SET body=jsonb_build_object(
 'id',report_id,'clientId',client_id,'assessmentId',NULL,'title','Reevaluación sintética',
 'periodStart',first_day,'periodEnd',last_day,'summary','Comparaciones revisadas','conclusions','Interpretación revisada',
 'recommendations','Siguiente paso acordado','reviewAccepted',true,'visibleToClient',false,
 'dataPolicy','canonical-only','reportModelVersion','iri2-premium-report-v1','reportType','reassessment',
 'sourceType','professional_followup','sourceId',NULL,'evidenceSignature','synthetic-signature',
 'activitySeries','[]'::jsonb,'evidence',jsonb_build_array(private.iberfit_gx_report_evidence_row_v1(
 jsonb_build_object('testId','chair-stand-30s','field','repetitions','side','not-applicable','periodStart',first_day,'periodEnd',last_day,'previous',12,'value',15,'unit','reps','publicationId',pub,'publicationRevision',1))))
 WHERE report_id='90000000-0000-4000-8000-000000000001'::uuid
 AND client_id='30000000-0000-4000-8000-000000000001'::uuid;
SELECT gx_test.assert((SELECT count(*)=1 AND count(body)=1 FROM gx_test.reassessment_fixture),'exactly one reassessment fixture initialized');
GRANT SELECT ON gx_test.reassessment_fixture TO authenticated,anon;
SELECT gx_test.assert(private.iberfit_gx_reassessment_body_current_v1(client_id,body),'canonical row with live publication') FROM gx_test.reassessment_fixture;
SELECT gx_test.assert(NOT private.iberfit_gx_reassessment_body_current_v1('30000000-0000-4000-8000-000000000002',body),'foreign client evidence denied') FROM gx_test.reassessment_fixture;
SELECT gx_test.assert(NOT private.iberfit_gx_reassessment_body_current_v1(client_id,jsonb_set(body,'{evidence,0,text}','"forged"')),'forged value denied') FROM gx_test.reassessment_fixture;
SELECT gx_test.assert(NOT private.iberfit_gx_reassessment_body_current_v1(client_id,jsonb_set(body,'{evidence}',(body->'evidence')||(body->'evidence'))),'duplicate reference denied') FROM gx_test.reassessment_fixture;
SELECT gx_test.assert(NOT private.iberfit_gx_reassessment_body_current_v1(client_id,jsonb_set(body,'{periodStart}',to_jsonb(first_day-1))),'nonexact envelope denied') FROM gx_test.reassessment_fixture;
SELECT gx_test.assert(NOT private.iberfit_gx_reassessment_body_current_v1(client_id,jsonb_set(body,'{assessmentId}','"iri"')),'IRI link denied') FROM gx_test.reassessment_fixture;
SELECT gx_test.assert(NOT private.iberfit_gx_report_body_current_v1(client_id,jsonb_set(body,'{evidence,0,source}',to_jsonb(E' \tCONNECTED360:synthetic'::text))),'device read not publication') FROM gx_test.reassessment_fixture;
SELECT gx_test.assert(NOT has_function_privilege('authenticated','private.iberfit_gx_reassessment_body_current_v1(uuid,jsonb)','EXECUTE'),'no direct private validator');
SET ROLE anon;
SELECT gx_test.expect_error(format('SELECT public.iberfit_m44_create_report_draft_v1(%L,%L,%L)',client_id,report_id,body),'42501','anonymous blocked') FROM gx_test.reassessment_fixture;
RESET ROLE;
SELECT gx_test.actor('10000000-0000-4000-8000-000000000001');
SET ROLE authenticated;
SELECT gx_test.expect_error(format('SELECT public.iberfit_m44_create_report_draft_v1(%L,%L,%L)',client_id,report_id,body),'42501','client blocked') FROM gx_test.reassessment_fixture;
RESET ROLE;
SELECT gx_test.actor('10000000-0000-4000-8000-000000000002',false);
SET ROLE authenticated;
SELECT gx_test.expect_error(format('SELECT public.iberfit_m44_create_report_draft_v1(%L,%L,%L)',client_id,report_id,body),'42501','password-only Coach blocked') FROM gx_test.reassessment_fixture;
RESET ROLE;
SELECT gx_test.actor('10000000-0000-4000-8000-000000000002');
SET ROLE authenticated;
SELECT gx_test.expect_error(format('SELECT public.iberfit_m44_create_report_draft_impl_v1(%L,%L,%L)',client_id,report_id,body),'42501','private impl blocked') FROM gx_test.reassessment_fixture;
SELECT gx_test.expect_error(format('SELECT public.iberfit_m44_create_report_draft_v1(%L,%L,%L)',client_id,report_id,jsonb_set(body,'{evidence,0,text}','"forged"')),'42501','forged draft blocked') FROM gx_test.reassessment_fixture;
SELECT gx_test.expect_error(format('SELECT public.iberfit_m44_create_report_draft_v1(%L,%L,%L)','30000000-0000-4000-8000-000000000002',report_id,jsonb_set(body,'{clientId}','"30000000-0000-4000-8000-000000000002"')),'42501','unassigned client blocked') FROM gx_test.reassessment_fixture;
SELECT gx_test.assert(public.iberfit_m44_create_report_draft_v1(client_id,report_id,body)->>'kind'='created','assigned Coach creates private draft') FROM gx_test.reassessment_fixture;
SELECT gx_test.assert(public.iberfit_m44_create_report_draft_v1(client_id,report_id,body)->>'kind'='already-created','idempotent exact retry') FROM gx_test.reassessment_fixture;
RESET ROLE;
SELECT gx_test.assert((SELECT count(*) FROM public.domain_events_v26 WHERE command_type='INFORME_CREAR_BORRADOR_M44')=1,'single durable creation event');
SELECT gx_test.assert(r.content=d.body AND r.status='borrador' AND r.audience='coach' AND r.revision=1 AND r.content->'visibleToClient'='false'::jsonb,'canonical private draft projection') FROM public.reports r JOIN public.domain_entities_v26 d ON d.entity_id=r.id JOIN gx_test.reassessment_fixture f ON f.report_id=r.id;
SELECT gx_test.actor('10000000-0000-4000-8000-000000000001');
SET ROLE authenticated;
SELECT gx_test.assert(NOT EXISTS(SELECT 1 FROM public.reports WHERE report_type='reassessment'),'owner cannot read private draft');
RESET ROLE;
-- Synthetic state transition, NOT the hosted publication command.
UPDATE public.reports SET status='publicado',audience='cliente',revision=2,content=content||'{"status":"publicado","revision":2,"visibleToClient":true}'::jsonb WHERE report_type='reassessment';
UPDATE public.domain_entities_v26 SET status='publicado',revision=2,body=body||'{"status":"publicado","revision":2,"visibleToClient":true}'::jsonb WHERE body->>'reportType'='reassessment';
INSERT INTO public.iberfit_evolution_report_issuances_v1 SELECT '93000000-0000-4000-8000-000000000001',r.client_id,r.content FROM public.reports r JOIN gx_test.reassessment_fixture f ON f.report_id=r.id;
SET ROLE authenticated;
SELECT gx_test.assert((SELECT count(*) FROM public.reports WHERE report_type='reassessment')=1,'owner sees current published evidence');
RESET ROLE;
SELECT gx_test.actor('10000000-0000-4000-8000-000000000003');
SET ROLE authenticated;
SELECT gx_test.assert(NOT EXISTS(SELECT 1 FROM public.reports WHERE report_type='reassessment'),'foreign owner denied');
RESET ROLE;
INSERT INTO private.iberfit_gx_publication_event_v1(client_id,publication_id,revision,operation_id,actor_id,status,previous_id,current_id,pair_hash,event_at)
SELECT client_id,publication_id,2,gen_random_uuid(),actor_id,'withdrawn',previous_id,current_id,pair_hash,now() FROM private.iberfit_gx_publication_event_v1 WHERE revision=1;
SELECT gx_test.assert(NOT private.iberfit_gx_reassessment_body_current_v1(client_id,body),'withdrawn comparison denied') FROM gx_test.reassessment_fixture;
SELECT gx_test.expect_error(format('INSERT INTO public.iberfit_evolution_report_issuances_v1 VALUES (%L,%L,%L)',gen_random_uuid(),client_id,body),'40001','stale issuance denied') FROM gx_test.reassessment_fixture;
SELECT gx_test.actor('10000000-0000-4000-8000-000000000001');
SET ROLE authenticated;
SELECT gx_test.assert(NOT EXISTS(SELECT 1 FROM public.reports WHERE report_type='reassessment'),'withdrawal hides owner publication');
SELECT gx_test.expect_error('SELECT public.iberfit_m44_authorize_evolution_report_pdf_v1(''93000000-0000-4000-8000-000000000001'')','40001','existing PDF stale');
RESET ROLE;
UPDATE public.reports SET status='retirado',content=content||'{"status":"retirado"}'::jsonb WHERE report_type='reassessment';
SELECT gx_test.assert((SELECT count(*) FROM public.reports WHERE report_type='reassessment' AND status='retirado')=1,'retirement preserves history');
\echo GX_REASSESSMENT_SYNTHETIC_LIVE_EVIDENCE_LIFECYCLE_OK
