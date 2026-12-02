# POST-GX350 — Registro único de cierre integral
Fuente: IBERFIT_PROMPT_MAESTRO_POST_GX350(1).md, 27/11/2026. Alcance literal recuperado. Los estados en las filas GX son los de partida del maestro, NO el estado de cierre actual. Este registro no sustituye el dossier GX334 ni es un certificado.

Baseline GX350: 81b0003c940c2c84d9ef00c3e9d19c7099a99799. PR única #1477. Último HEAD verificado antes de este cambio: a4cb45cf0d494a4a8aabcaf432b08f43415fcacc; 160 commits, 237 archivos, 14 workflows success, Canary Policy Gate failure y Admin Matrix skipped. No se interpreta el éxito de workflows protegidos como evidencia de que sus jobs autenticados realmente se ejecutaron.

## Cierre P0 y promoción — NO-GO hasta evidencia exacta
| Familia | Evidencia disponible | Falta para cierre |
|---|---|---|
| Connected360 V46–V60 | PG17 sintético original y corte QA V46/V47 aprobados en HEAD 160; nuevo ensayo completo de variante QA preparado | CI exacto, adaptación hospedada autorizada, prueba Auth/roles, dispositivos físicos Apple/Android, host release, permisos, historial/Coach/revocación, informes y cobertura |
| U72/U74 entrenamiento multifecha | arnés reforzado en PR | backend activo, dos fechas sin cita, ACK/pausa/reanuda/finaliza/lectura Coach/Admin, aislamiento, replanificación, pérdida de red |
| Altas/invitaciones/Solo IRI | base GX350 y checkpoints PR | alta por Coach/Admin, invitación/replay, recuperación, PWA, conversión misma identidad y entrega |
| Reevaluación oficial/Signature | candidatos de guardia SQL, vista previa y renderer | instalación aislada, publicación/retirada, PDF físico A4, descarga/permiso real, no mezclar IRI |
| Auth, roles, datos y privacidad | CI y catálogos; no aceptación exacta | sesión/refresh/WebAuthn real, matriz allow/deny, Storage, revocación, exportación/supresión selectiva autorizada |
| M43/M44 | restauración lógica Connected360 sintética; no M44 integral | presupuesto Free, recuperación Auth/Vault/Edge/Storage y bytes/custodia, RPO/RTO, backup fresco, rollback compatible |
| Producto y UX | cambios candidatos de evidencia, continuidad, informes y experiencia | matriz completa fila por fila; rutas reales, 7 familias, móvil/tablet/escritorio, accesibilidad, errores y recovery, rendimiento medido |
| Release | PR draft protegida | SHA exacto, CI completo sin skips de aceptación, Canary autenticado, rollback y promoción protegida, smoke LIVE |

No abrir proyectos de pago ni ampliar permisos, no generar datos de prueba en PROD, no ejecutar recetas históricas. Consolidar cambios relacionados antes de disparar CI; trabajar sobre diferencias reales; todo requisito no certificado permanece abierto o condicionado.

## GX01–GX48 — criterios originales
| ID | Área y estado de partida (27/11) | Trabajo / aceptación |
|---|---|---|
| GX01 | M43 real: verificar alcance | Gate remoto actual verde, comprobar evidencia autenticada Coach–Cliente–Coach, ACK, fixtures legítimos 150/reserva 3, multifecha, no degradación. |
| GX02 | DR integral: pendiente | Restauración aislada Auth/Vault/Edge además de DB/Storage, custodia privada, RPO/RTO. |
| GX03 | RLS/grants: parcial | Catálogo GX certificado; matriz allow/deny real de roles, RPC definer, Storage, acceso cruzado/tenant y revocación. |
| GX04 | SHA exacto: GX350 cerrado | Mantener comprobación LIVE, manifiesto, gates y rollback para cada futuro candidato. |
| GX05 | Vista previa/PDF: publicado parcial | Cinco evolución + IRI, completar séptimo reevaluación; igualdad semántica, A4 físico, permiso/archivo/descarga real, históricos. |
| GX06 | EvidenceSignal: parcial | Contrato íntegro identidad/sujeto/fuente/ID/periodo/unidad/método/muestra/protocolo/calidad/confianza/límite/decisión/versión; grafo de evidencia reutilizado, no otro motor paralelo. |
| GX07 | Cockpit: publicado parcial | Seguridad e integridad antes de incidencias/adherencia/tendencias/plan, causa/acción/caducidad, medir 20–50 clientes y rapidez real. |
| GX08 | Cliente Ahora: publicado parcial | Una acción dominante, Mi Semana, progreso útil, guía sin dock, invitación/PWA, navegación fija, estados y aceptación real. |
| GX09 | Longitudinal: parcial | Capturar variante/equipo/base/lateralidad/protocolo real, fuerza/potencia/resistencia y otras capacidades, coherencia cliente/coach; máximos comparables. |
| GX10 | Adherencia: publicado parcial | Citas, autónomos, omitidos, ausencias Coach, no registrado, reprogramación, comparación real en tres roles. |
| GX11 | IRI a acción: parcial | Hallazgo→objetivo→criterio→plan→revisión profesional verificable, no solo selector baseline. |
| GX12 | Solo IRI: P0 parcial | Evaluado interno sin entrenamiento/cuenta/correo, entrega y conversión voluntaria misma identidad; aceptación autenticada. |
| GX13 | Reevaluación: P0 pendiente formato oficial | Registro y comparación profesional publicados; completar emisión oficial independiente con autorización/retirada y pruebas reales. |
| GX14 | Informes evidence-first: parcial | Siete tipos, personalización y evidencia insuficiente, no perder datos por 12 filas/500 caracteres; edición, aprobación, emisión y descarga. |
| GX15 | Copiloto determinista: parcial | DecisionBrief evidencia IDs/causa/incertidumbre/fecha/review/expiry, resultado y siguiente paso humano, no autoprescripción. |
| GX16 | Dolor/seguridad: parcial | Prioridad contextual, revisión humana y recuperación; no diagnóstico ni umbral clínico inventado. |
| GX17 | Reutilización: parcial | Copias, plantillas/bloques, superseries/AMRAP/Tabata/HIIT, versionado sin mutar original, test real. |
| GX18 | Recuperación: publicado parcial | Inicio, pausa/reanuda, offline/crash/background/refresh, doble toque, terminal y ACK idempotente, multi-dispositivo. |
| GX19 | Wearable provenance: parcial | Métrica, proveedor, origen, unidad, timestamp, método, estado, frescura y conflictos; revocación física. |
| GX20 | Consentimiento: parcial | Centro granular de finalidades/permisos/historial/revocación y sincronización, mínima exposición. |
| GX21 | Derechos: condicionado | Exportación/corrección/supresión selectiva servidor (#1319), autorización, legal, rollback y ledger; limpieza local no equivale. |
| GX22 | Multimedia: parcial | Assets aprobados, imagen/vídeo/ambos, poster, compresión, fallback/error, PiP si útil, accesibilidad y físico; assets en hilo separado. |
| GX23 | Admin Health Center: parcial | Incidencias, permisos/SLA, estado tecnológico/recursos, resolución real y trazabilidad. |
| GX24 | Telemetría privada: parcial | Redacción/retención y medición de tareas real sin PII ni servicio nuevo innecesario. |
| GX25 | Free: parcial | Wire-meter, facturación, egress, queries y presupuestos medidos, coordinar hilo Free; no inferir ahorro. |
| GX26 | Periodos: parcial | Ventanas equivalentes, muestra/unidades, comparabilidad real por variante, carga no equivale rendimiento, sin falsos ceros. |
| GX27 | Objetivos: publicado parcial | Estructura vigente; revisión de logro server-side, evidencia resultado, acuerdo Coach/Cliente y publicación válida. |
| GX28 | Agenda: parcial | Multifecha, solapamiento, reprogramación, CAS, retirada lógica e histórico, civil Chile. |
| GX29 | Sustituciones: parcial | Patrón/equipo/modalidad/restricciones, contexto real, preservar series, decisión Coach y pruebas táctiles. |
| GX30 | Historial en vivo: parcial | Exposición anterior comparable real, mínimo toque, carga por implemento y esfuerzo; medir. |
| GX31 | Accesibilidad: parcial | 43 rutas históricas + nuevas; teclado/touch/zoom/reduced motion/AA, 320/375/390/tablet/1440 y físico. |
| GX32 | PWA: parcial | Instalar por invitación, update, SW scope/headers, offline/recovery, safe areas, múltiples dispositivos físicos. |
| GX33 | DTO canónicos: parcial | Normalización en fronteras, alias, evitar doble verdad; revisar compatibilidad legacy. |
| GX34 | Gates: mejorado | Reducir duplicaciones solo demostrando cobertura equivalente, exact SHA, CI sin microenvíos, protecciones intactas. |
| GX35 | Índices/RLS: pendiente medida | EXPLAIN/latencia/costo selectivo, índices justificados y RLS segura; coordinar Free. |
| GX36 | Presupuesto media: parcial | Transferencia real, calidad/cobertura, carga diferida, egress y límites. |
| GX37 | Webhooks: condicionado | Evaluar entrega/retry/dedup y reemplazar polling redundante cuando proveedor permita, sin nueva dependencia injustificada. |
| GX38 | HealthKit/Health Connect: condicionado físico | Bridge nativo, permisos SO, consentimientos, foreground, revocación, multicuenta, reconexión; no afirmar conexión PWA. |
| GX39 | B2B: condicionado | Selección por demanda/acceso/consentimiento/economía, no integrar terceros ni gasto por moda. |
| GX40 | Comunicación: parcial | Contexto sesión/informe/check-in, permisos, entrega y recuperación real, no solo borrador; sin envío automático. |
| GX41 | Renovaciones/referidos: parcial | Fechas y retención prudente existentes; ciclo completo, atribución consentida, no spam ni cambios comerciales. |
| GX42 | Web→IRI→servicio: parcial | Conversión sin duplicar identidad, First28 y activación, coordinar marketing; no tocar precios/web sin necesidad. |
| GX43 | Audit trail: parcial | Actor/objeto/fecha/resultado/permiso/recuperación, visibilidad adecuada sin PII; auditoría real no solo triage. |
| GX44 | BI: parcial | Informe agregado existente; activación, retención/cohortes, denominadores, calidad de servicio y rentabilidad con datos legítimos. |
| GX45 | Captions/instrucciones: condicionado assets | Equivalencia texto/vídeo, revisión profesional de contenido, fallback accesible y publicación aprobada. |
| GX46 | Tu año en IBERFIT: publicado parcial | Calendario, narrativa y continuidad existentes; hitos/records históricos con cobertura, diseño editorial, prueba real. |
| GX47 | IA controlada: condicionado | Opcional privada, revisión humana, fallback, costo, privacidad, no API de pago ni publicación automática. |
| GX48 | Movimiento: condicionado | Protocolo, consentimiento y validación profesional; no puntuación clínica ni falsa precisión. |

## Signature Elite 1–9 — criterios originales
1. Fuerza: ejercicio y serie equivalentes, contexto observado de variante, equipamiento, carga externa/asistencia, por implemento, lateralidad, repeticiones, técnica, descanso y RPE/RIR; gráficos útiles Cliente y dossier Coach, máximos del periodo vs historial disponible vs récord acreditado. Nada de convertir lb/valor ambiguo en kg o prescripción en ejecución. No estimar 1RM o progreso automáticamente sin validez y revisión.
2. Resistencia: carrera/natación y ciclismo cuando medido; ritmo min/km o por 100 m, distancia, duración, velocidad, potencia, FC, cadencia, intervalos, piscina/protocolo/terreno/descanso; muestras equivalentes, no sumar sets y totales, no inferir condiciones reales desde prescripción. Añadir movilidad/isometría/otras capacidades relevantes según perfil. Training Zones prescritas (ritmo/FC/potencia), fuente y fecha; no inventar medición.
3. Esfuerzo: RPE/RIR a carga y reps equivalentes con protocolo explícito, cero RIR observado, tendencia y muestra; proyección apropiada Cliente y Coach, no solo anexo privado; no declarar mejora automática.
4. Objetivos: criterio, línea base, medida, unidad, dirección, meta, plazo, revisión, resultado y autorización; vínculo planificado vs ejecutado y medición revisada, no logro por texto libre o frecuencia no confirmada.
5. Bienestar: sueño, energía, estrés, fatiga, motivación, dolor, recuperación independientes con escala/muestra/fuente, percepción vs dispositivo, sin score opaco/clínico; gráficos y utilidad real, no penalizar falta de reloj.
6. Logros: hitos útiles no coercitivos, continuidad confirmada, máximos por periodo vs historial vs récord acreditado; no inventar rachas/penalizaciones ni cobertura total.
7. Personalización: hechos relevantes, cambios desde última revisión, objetivos, límites y próximos pasos profesionales revisables; no narrativa genérica ni inferencia clínica.
8. Diseño: siete documentos diferenciados por tipo/audiencia, A4 físico, sin overflow/huérfanos, fuentes corporativas, gráficos legibles, impresión y descarga; no duplicar renderers/editores, no publicar notas internas, preservación de evidencia y exactitud oficial.
9. IRI: rediseño integral independiente captura/protocolo/metodología/gráficos/documento/orientación; directos/derivados/discordancias, autoría, normativa vigente validada, sin juicio clínico. Reevaluación oficial separada. No modificar IRI inicial para meter evolución.

## UNIVERSAL 1–22 — criterios originales
1. Primer clic Cliente abre entrenamiento exacto, ACK antes de cronómetro, cierre único y lectura Coach, reloj opcional.
2. Mi Semana y fechas independientes: dos ocurrencias autónomas sin cita, snapshot original, permisos, reprogramar/retirar sin perder historial.
3. Gráficas por variable 7/28/90/365, valores directos/unidades y no falsos ceros ni protocolos incompatibles.
4. Comparación de periodos/objetivos con muestra, ventanas equivalentes y criterio.
5. Planificado frente a realizado en fuerza/carrera/natación/mixto, ejecución confirmada y fecha real.
6. Capacidades físicas/deportivas: diagnóstico independiente, seguimiento y reevaluación protocolizados.
7. Sueño/recuperación/bienestar: métrica y fuente independientes, no inferir falta de dispositivo.
8. Carrera/natación: ritmo, duración, distancia y cronómetro efectivo por disciplina.
9. Memoria de fuerza: series/kg por implemento/asistencia/RPE/RIR comparables, no autofill inseguro.
10. Bienestar simple <20 s objetivo, privacidad y reintento.
11. Coach Decision Brief explicable, humano, contexto/caducidad/límites.
12. Report Studio: siete formatos y aprobación oficial.
13. Cambios desde última revisión, dos mediciones compatibles, referencia y recomendación trazable.
14. Hitos útiles, no racha/récord inventado ni penalización.
15. Metas vinculadas al plan con definición/revisión/criterio/cambios autorizados.
16. Hábitos 1–3 voluntarios por ciclo, consentimiento, sin autoprescripción/penalización.
17. Alternativas equivalentes y restricciones, preservar series y progreso.
18. Coach preparado en 60 s como objetivo medido con histórico, móvil y volumen real.
19. Capture textual revisable; voz/OCR solo condicionado, borrador, no autopublicación.
20. Cockpit/alertas con causa, estado, prioridad, acción, no falsos positivos.
21. Connected360 físico real: HealthKit/Health Connect nativo, permiso SO, dueño/fuente, revocación, no PWA como bridge.
22. First28 y comunicaciones: seguimiento humano, recordatorio consentido, anti-spam, sin automatismo invasivo.

## Rutas y familias
43 rutas históricas (9 Cliente, 17 Coach, 17 Admin) más las rutas nuevas del router real; inventariar y comprobar sin inventar nombres. Siete familias: entrenamiento, IRI, Solo IRI, wearables, usuarios, incidencias e informes. Para cada requisito registrar código, test, SHA, entorno, resultado, bloqueo y siguiente acción. Evidencia desconocida no es aprobación. No ampliar alcance condicionado sin demanda, permiso, viabilidad y coste aprobados.

## Checkpoint de evidencia del 01/12/2026
HEAD `f6fba9ac0fede8dc9a95eee5ed9b3bbfaf087b66`: logs exactos del job PG17 142635588675 (run 46645518305) contienen los marcadores de restauración V46/V47 y V48–V60 en ambas variantes, preservación de ambos originales y aislamiento/revocación. Tres jobs PG17 exitosos. No certifica M44 de producción ni Auth hospedado. En ese HEAD, los workflows Authenticated Client Interaction, QA Real Write, Daily Use Visual y WebAuthn figuran exitosos, pero sus jobs autenticados/visuales reales están **skipped**. Los cuatro jobs locales M44 pasaron; las dos pruebas HTTP reales quedaron skipped. Android Native QA dos jobs success; Apple y emulador aún no confirmados en el momento de lectura. La PR continúa draft, Policy Gate bloquea. No convertir ese estado en GO.

Siguiente candidato preparado: hacer obligatorios los checks especializados locales al coincidir con los triggers reales de PG17, Android, Apple, emulador y M44; ampliar el trigger M44 a SQL de reevaluación/documentos y Edge emisor; añadir PDF de reevaluación sintético real de 12 comparaciones con extracción de texto/raster A4 y casos de denegación. Pendiente CI del candidato. No afirma publicación oficial, dispositivo físico, aceptación real ni M44 integral.

## Checkpoint 01/12 — commit 163
HEAD `119f52b3de8577cc62bdecbfd902e691b68b018d`: 14 workflows success, 7.787/7.788 tests pass, 0 fail, 1 skip; Apple, Android native/release y los 3 jobs PG17 certificados. Job 142641667983 confirma PDF reevaluación real (4 páginas A4, 12 filas, 10 negativas, extracción/raster verificados). QA/visual/WebAuthn vivos siguen omitidos por draft. Detectada protección incompleta de rollback de reevaluación ante documento canónico huérfano o writer todavía activo; candidato corrige ambos y añade ensayo PG17 con definiciones base exactas, medición/publicación sintéticas, install/rollback/reinstall de los dos SQL sin alterar su preflight, denegaciones, idempotencia, lectura y retiro. Identidad, servicio, bus y PDF impl son adaptadores sintéticos; no certifica recorrido hospedado. Pendiente CI exacto.

## Checkpoint 01/12 — commit 164
HEAD `54c8178e3132a82aa3bb4ee4da82121c1dcf2f38`: cuatro jobs PG17 exitosos; job 142649864023 registra GX_REASSESSMENT_SYNTHETIC_LIVE_EVIDENCE_LIFECYCLE_OK y GX_REASSESSMENT_EXACT_INSTALL_ROLLBACK_LIFECYCLE_PG17_OK. CI/audit/Fast Lane rojos por única regresión de contrato: el test anterior contaba 3 runners en lugar de 4. Suite completa audit: 7790 tests, 7788 pass, 1 fail, 1 skip. Corrección exige conjunto exacto de cuatro runners tanto en workflow como allowlist, sin reducir controles. Verificados en V8 con contenido real y mutaciones: runner ausente, duplicado, no autorizado en workflow y allowlist extra rechazados. CI del nuevo HEAD pendiente. No equivale a validación hospedada ni cierre integral M44.

## Checkpoint 01/12 — commit 166 y ensayo hospedado candidato
HEAD `32d5727101c3f19659b24b488b23db9dab207f83`: 7.791/7.792 pruebas audit aprobadas, ambas nuevas pruebas de ensamblaje ejecutadas; cuatro jobs PostgreSQL, Android native/startup, CI/Fast Lane verdes. Apple aún en curso al consultar. Gate draft sigue cerrado. Composición rollback-only de 18 fuentes con huellas exactas y 21 mutaciones negativas. Se detectó que la nueva creación V46 puede producir la variante LF ya observada, por lo que se exige equivalencia exclusivamente entre las dos huellas conocidas y validación de las cuatro funciones antes de V48. Se conecta el ensamblaje exacto a la suite PG17 existente en una copia desechable con catálogo QA vacío, denegación de marcador PROD y namespace sintético, comprobación previa y posterior de esquema/filas, rollback y ausencia de activación. La prueba es sintética; pendiente CI del nuevo SHA. No es instalador ni autorización de QA hospedada. No se han aplicado DDL ni modificado PROD.
