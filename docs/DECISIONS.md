# IBERFIT · Decision Register

Registrar sólo decisiones duraderas.

## D-001 · Repositorio técnico canónico
`iberfit/iberfit-m26-app` es la fuente técnica canónica.

## D-002 · Producción protegida por defecto
`app.iberfit.cl` es producción real. Ningún cambio llega a LIVE sólo por existir en Canary.

## D-003 · Separación Cliente / Coach / Admin
Compartir Design System no implica compartir permisos. Backend/RLS siguen siendo autoridad.

## D-004 · Inteligencia asistiva
La Inteligencia IBERFIT puede preparar, resumir, priorizar y proponer. El Coach decide las intervenciones relevantes.

## D-005 · Fuente de verdad fuera del chat
Estado estable en `AGENTS.md` y `docs/`.

## D-006 · HQ integrado en la línea técnica
Desde 2026-09-13, HQ no debe permanecer aislado en una rama documental histórica. STATE/BACKLOG/operating/release/decisions deben acompañar Canary.

## D-007 · App, web y growth son carriles coordinados
No mezclar repositorios/deploys.

## D-008 · Hotfix LIVE y evolución separados
P0/P1 LIVE nace del source LIVE exacto. Product Evolution nace de Canary.

## D-009 · Promoción por lote verificable
No promover por inercia. Cada release tiene source SHA exacto, gates, preflight, rollback y verificación post-deploy.

## D-010 · Paralelizar análisis, serializar riesgo
Deploys PROD, auth/RLS/DB/DNS y merges de release se serializan.

## D-011 · Feedback en lenguaje natural
El propietario no necesita tickets técnicos; el agente convierte observaciones en trabajo verificable.

## D-012 · Bundle SQL histórico retirado
`33656032685` = SUPERSEDED. No ejecutar ni adaptar.

## D-013 · No redeployar componentes productivos por rutina
Sólo con diferencia real demostrada y rollback.

## D-014 · Producción productiva identificada por workflow
Checkpoint 2026-09-13: source SHA `6d06d033fe09b6802bef21e0f30374b48c78edda`, promotion run `34776097179` SUCCESS, proyecto Pages `iberfit-m26-production`.

## D-015 · Experiencia por dispositivo es semántica
desktop = analizar/construir; tablet = entrenar/operar; móvil = actuar/completar. Reducir columnas no constituye por sí solo adaptación.

## D-016 · Outcome loop como moat
Priorizar `señal -> decisión Coach -> intervención -> outcome -> aprendizaje` antes de features genéricas.

## D-017 · Persistencia operativa obligatoria
Ninguna implementación material o decisión duradera puede quedar sólo en el chat. Código, estado, decisiones y evidencia deben persistir en Git/PR y contratos canónicos. Un WIP interrumpido debe dejar HEAD exacto, nivel de verificación y siguiente acción.

## D-018 · IRI baseline y evolución separados
El IRI es baseline inicial. Seguimiento y reevaluación longitudinal no deben modelarse como nuevas instancias equivalentes del IRI inicial.

## D-019 · Fotogrametría como evidencia privada no diagnóstica
Originales y derivados se separan; originales se protegen de mutación indebida; landmarks requieren validación del Coach; las fotos se excluyen de reportes por defecto y la fotogrametría no emite diagnóstico automático.

## D-020 · Disciplina de coste
IBERFIT prioriza soluciones gratuitas suficientes. No introducir servicios de pago, upgrades o pruebas de pago sin decisión empresarial explícita.

## Decisiones pendientes

### P-D01 · Protección de Canary
`canary/rc74-4` sigue sin protección a 2026-09-13. Requiere política de PR/checks obligatorios.

### P-D02 · Visibilidad del repositorio
Resolver explícitamente; no cambiar automáticamente.

## D-021 · Solo IRI pertenece al lifecycle de la misma persona

`iri_only` es un estado comercial canónico; no un booleano paralelo ni otro dominio de identidad. La asignación de Coach y el acceso autorizado al IRI/fotos se conservan. Activar entrenamiento añade un evento lifecycle para el mismo client ID sin recrear el baseline inicial. Métricas/alertas/capacidad de entrenamiento excluyen `iri_only`. Ingresos necesitan evidencia comercial explícita.

## D-022 · Fidelidad de protocolo en terreno

Validez de ejecución, elegibilidad normativa y comparabilidad longitudinal son independientes. Una adaptación válida puede ser baseline individual sin nota. Colchoneta no se rotula como banco; sentadilla libre 60 s no hereda silla 30 s/1MSTS; empuje cronometrado no usa max reps sin tiempo; TRX documenta altura, pies/ángulo, rodillas y tiempo. Presets rellenan sólo preparación y requieren ajustar al material real. HRR1/2 de cinta submáxima 3 min son descriptivas: no se trasladan puntos de corte clínicos de esfuerzo máximo ni recuperación diferente.

Fuentes primarias revisadas: Cole et al., NEJM 1999, DOI 10.1056/NEJM199910283411804 (esfuerzo limitado por síntomas/recuperación definida); bent-knee push-up en mujeres universitarias, DOI 10.1207/s15327841mpee0804_2 (propiedades en población/protocolo específicos); estudio de escala de flexión estándar en mujeres 18–24, PMID 35992503; TRX cargas/posición, DOI 10.1371/journal.pone.0291608. No justifican un baremo universal para la sesión de terreno solicitada. Mantener baseline para rodillas/TRX/plancha/sentadilla libre/cinta hasta disponer de referencia aplicable, protocolo exacto y decisión profesional.

## D-023 · Macrobloques funcionales como entrega estándar (2026-10-11)

Para cualquier ámbito de IBERFIT, reducir esperas de GitHub agrupando una capacidad completa por rama y PR coherentes: UX, frontend, backend, esquema QA, privacidad, recuperación, rendimiento y regresiones relevantes. Preparar pruebas dirigidas antes de emitir múltiples revisiones y ejecutar CI completo sobre HEAD estabilizado, con auditoría proporcional, Canary SHA exacto, rollback y promoción separada a producción. Dividir solo por riesgo material, independencia real o dependencia externa (p. ej. hardware). Esta decisión sustituye la preferencia de microentregas fragmentadas sin reducir controles. Contrato en `AGENTS.md` y `docs/CHATGPT_WORKFLOW.md`.


## D-024 · Ultramacrobloques de preparación local y mínimo consumo (2026-11-03)

Profundiza D-023: para un objetivo vertical completo, reunir en una sola fase de análisis el alcance Cliente/Coach/Admin, contratos de datos, autorización, UX, pruebas de regresión, filtros de CI y economía de QA. Preparar el conjunto coherente antes del primer push, con un único HEAD estabilizado y un PR principal; reducir rondas GitHub, escrituras sintéticas y consultas Supabase QA duplicadas. Paralelizar investigación y pruebas independientes, **serializar Auth, RLS, migraciones y despliegues**.

No agrupar cambios sin dependencia funcional real, no transformar el monorepo entero en un único lote sin rollback y no sacrificar tests E2E, matriz 7/7 exact SHA, restore M44 ni QA móvil/tablet/desktop para ahorrar. No modificar PROD hasta certificación y release protegido. Ante una regresión importante, corregirla dentro del mismo PR coherente antes de fusionar; no introducir excepciones de tests ni silenciar errores inesperados.

El checkpoint maestro del WIP es GitHub issue #1260. Al cerrar cada bloque registrar qué está PREPARADO, PR, MERGED, CANARY LIVE y PROD LIVE; el trabajo en el chat no sustituye el estado del repositorio.

## D-025 · TOTAL PRODUCT EXCELLENCE 1000 — objetivo permanente (2026-12-31)

Se amplía el estándar TOTAL PRODUCT EXCELLENCE 360 sin sustituir sus cinco macrobloques ni los contratos ya establecidos: Foundation & Reliability; Signature Design & Ergonomics 360; Professional & Client Mastery; Performance & Business Intelligence; Ultimate Release Certification. La aspiración es liderazgo mundial en **cada dimensión relevante**, no una media que compense brechas ni una promesa de infalibilidad. El criterio es 25 dimensiones × 40 puntos = 1.000; la matriz operativa vive en `docs/BACKLOG.md`, la evidencia de despliegue en `docs/PRODUCTION_STATE.md`, el contraste externo en `docs/COMPETITIVE_PRODUCT_AUDIT_2026-07-18.md` y el checkpoint WIP en issue #1260. No abrir documentos de estado rivales.

Cada dimensión se audita con cuatro ejes (10 puntos cada uno): (1) requisitos y casos límite inventariados con trazabilidad; (2) implementación y prueba reproducible positiva/negativa; (3) resultado observable medido en contexto real del rol/dispositivo pertinente; (4) evidencia de regresión, recuperación, sostenibilidad y seguimiento. Cada eje exige criterios verificables fijados antes de evaluar, con evidencia fechada, source SHA, ambiente, alcance y limitaciones. Sin evidencia suficiente: NO EVALUADO, no cero y tampoco aprobado. No publicar una puntuación agregada hasta tener evaluaciones comparables de las 25 dimensiones; para cerrar un bloque todas sus condiciones de aceptación deberán cumplirse, incluidas condiciones críticas de seguridad/privacidad, datos, bloqueos y experiencia. Un gate verde no demuestra por sí solo excelencia funcional, científica o comercial. Una excepción de alcance permanece visible; no se convierte en 100%.

Comparar al menos 100 productos/referentes relevantes mediante evidencia pública atribuible y, cuando sea posible, tareas reales equivalentes y mediciones propias, diferenciando capacidades anunciadas, pruebas observadas y criterios de superioridad. No copiar interfaces ni perseguir funciones sin beneficio para el cliente/Coach. La meta de superar competidores exige evidencia específica y reproducible, no inventar rankings.

Mantener WIP único, evolución integral por macrobloque, cambios reversibles y protección de producción por SHA exacto. Reutilizar y reconciliar capacidades, pruebas, migraciones, PR y registros existentes antes de construir; no fusionar PR históricas por inercia. Priorizar fiabilidad, integridad, seguridad, productividad real, experiencia, rendimiento y rentabilidad. Mantener IRI inicial separado de evolución; Coach conserva autoridad profesional. Respetar identidad Norte, ergonomía según rol, inclusión y equipos reales disponibles. No activar backend, tocar datos reales, rotar credenciales ni declarar recuperación de plataforma sin certificación específica. Ningún software puede quedar exento indefinidamente de actualizaciones de seguridad, cambios de proveedores o mantenimiento; automatizar detección, prevención, evidencia y recuperación para minimizar intervención humana sin eliminar supervisión.
