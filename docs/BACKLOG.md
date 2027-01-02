## TOTAL PRODUCT EXCELLENCE 1000 · MASTER AUDIT — 31/12/2026
**WIP único: Foundation & Reliability 1000**, rama `review/total-product-excellence-1000-foundation` sobre `e58ac5f460edfcb0256afbc73489c8f9e04b1d95`. Decisión D-025; continuidad issue #1260. Este checkpoint integra el estado histórico, no reinicia ni invalida los macrobloques previos. La observación de CI y de LIVE no es una puntuación de producto.

### Matriz de aceptación — 25 dimensiones × 40 puntos
Ejes por dimensión: requisitos, implementación/pruebas, uso/medición real, sostenibilidad/regresión (10 puntos cada uno; ver D-025). **Todas las puntuaciones iniciales: NO EVALUADAS** hasta completar sus cuatro ejes. La columna es criterio de aceptación propuesto, no evidencia de cumplimiento. Cada criterio requiere evidencia del SHA candidato y evaluación comparativa cuando proceda. A = Foundation & Reliability; B = Signature Design & Ergonomics; C = Professional & Client Mastery; D = Performance & Business Intelligence; E = Ultimate Release Certification.

| ID | Dimensión | Bloque | Condición de aceptación verificable |
| --- | --- | --- | --- |
| 01 | Arquitectura y código | A | Inventario por flujos y dependencias; una autoridad por dato/acción; build, contratos, regresión e interfaces compatibles; sin duplicidades críticas ni ciclos ocultos. |
| 02 | Seguridad, privacidad y autorización | A | Casos positivos y negativos por rol/tenant/RLS/API/Storage; aislamiento de datos y revocación; auditoría de secretos, dependencias, abuso, errores y minimización de PII; cero brechas críticas conocidas. |
| 03 | Auth y ciclo de cuenta | A | Login, refresh, persistencia, revocación, expiración, dispositivos, recuperación, reentrada, pausa/baja/eliminación y concurrencia, con estados recuperables; sin loops, acceso residual ni falso éxito. |
| 04 | Fiabilidad, recuperación y continuidad | A | Fallos simulados, idempotencia, tolerancia a red/cache, M44 real restaurado, custodia externa privada verificable, RTO/RPO medidos, Hosted Auth/Vault/Edge y rollback aislados, sin afirmar cobertura no probada. |
| 05 | Rendimiento y fluidez | A | Baseline reproducible de inicio/login/navegación/guardado y datos con p50/p95, red lenta, CPU móvil real, presupuesto por superficie, solicitudes/bytes y regresión; no sacrificar capacidades. |
| 06 | Nativo, PWA y dispositivos | A | Instalación, actualización, foreground/background, permisos, offline, recuperación, compatibilidad móvil/reloj; prueba de firma/versiones y disposición de rollback; dispositivos físicos documentados. |
| 07 | Metodología y ciencia | C | Protocolo trazable, referencias, unidades, población/limitaciones, carga/recuperación y decisiones supervisadas; no inferencias deportivas o médicas sin evidencia suficiente. |
| 08 | Diagnóstico IRI | C | Primera evaluación íntegra, versiones, protocolo de campo, baremos y contraindicaciones, datos faltantes, informe reproducible, decisión y plan inicial; sin confundir con evolución. |
| 09 | Personalización | C | Ajustes por objetivo/experiencia/equipamiento/contexto/capacidad, alternativas y restricciones verificadas; explicar decisiones y registrar aprobación/resultado del Coach. |
| 10 | Planificación avanzada | C | Gestión de bloques, series, carga, descansos, circuitos/biseries/triseries/AMRAP/Tabata, progresiones y cambios seguros; editar/publicar/duplicar sin pérdida o efectos cruzados. |
| 11 | Sesión de entrenamiento | C | Inicio, ejecución, ajustes, registro, pausa/reanudación, temporizadores, feedback, finalización y sincronización; medir tiempo y errores por tarea Coach/cliente en campo y sin conexión. |
| 12 | Seguimiento, evolución y gráficas | C | Historial íntegro, unidad/fuente/fecha, comparación longitudinal, lectura de tendencias y decisiones accionables; distinguir IRI, datos ausentes y datos estimados. |
| 13 | Inteligencia deportiva | D | Evidencia/explicación, límites, confianza, acciones supervisadas, resultado y coste; no recomendaciones ni alertas duplicadas o automatizaciones opacas. |
| 14 | Wearables y Connected360 | C | Vinculación, consentimiento una vez y revocación, sincronización, fuente, deduplicación, datos tardíos, reloj/teléfono, pérdida de conexión, historial de actividades y biometría; prueba física por función admitida. |
| 15 | Experiencia Cliente | B | Tareas cotidianas, Hoy, sesión, agenda, seguimiento, progreso y contacto; comprobar comprensión, tiempo, fricción y recuperación con datos representativos. |
| 16 | Experiencia Coach | C | Medir preparación, búsqueda, próxima sesión, registro en directo, cambios y seguimiento; mínimo toque/tiempo sin degradar precisión, privacidad o potencia del diseño. |
| 17 | Experiencia Admin | B | Visibilidad de cuentas/servicio/alertas, gestión, filtros, acciones críticas con trazabilidad, estado coherente y recuperación; permisos reales y sin falsas alertas. |
| 18 | Diseño e identidad Norte | B | Auditoría visual por pantalla y rol; tipografía, composición, contraste, imágenes autorizadas, interacción, coherencia y calidad editorial; sin patrones genéricos ni exceso de tarjetas. |
| 19 | Onboarding y activación | B | Alta guiada, IRI inicial, autorización y conexión de dispositivos, ayudas contextuales; probar tasa/tiempo hasta primera tarea de valor y reanudación. |
| 20 | Adherencia longitudinal | D | Registro fiable de adherencia, contexto y razones; check-ins y señales accionables, notificación controlada, ausencia de spam y medición de retención sin métricas vacías. |
| 21 | Accesibilidad y responsive | B | Navegación teclado/touch, foco, lector, labels, contraste, zoom, scroll, modales, safe areas, ancho móvil/tablet/escritorio; auditoría automática y manual de tareas críticas. |
| 22 | Automatización sostenible | D | Acciones con autoridad e idempotencia, observabilidad, límites, recuperación, alertas útiles, coste, continuidad y autorización humana para impacto relevante; mantenimiento reproducible. |
| 23 | Negocio y rentabilidad | D | Datos reconciliados de ingresos, servicio, agenda, horas, costes, recurrencia y capacidad; medir productividad real del Coach unipersonal sin exigir más trabajo administrativo. |
| 24 | Escalabilidad y diferenciación | D | Aislamiento multi-Coach/tenant y carga representativa; rentabilidad por volumen; benchmark de tareas con productos comparables; sin riesgos por ampliar permisos o copias de competidores. |
| 25 | Certificación real y mantenimiento | E | Fuente exacta, QA positivo/negativo real por rol, regresión, dispositivos, visual, performance, seguridad, recovery, Canary, release/rollback y LIVE verificado; caducidad, revisiones y registro de excepciones. |

### Checkpoint 11 · autoridad de identidad actual, revocación y ensayo de reconciliación exacta
- Continuidad exacta `14d4e65343657ad33fed90ff444090c44ef0682b`, PR #1594 DRAFT. Checkpoint 10: 13 workflows ejecutables SUCCESS; Admin Interaction Matrix SKIPPED y Canary Policy DRAFT intencional. El nuevo ensayo PG17 ACL aislado y el rollback finalizaron correctamente.
- Auditoría LIVE solo lectura confirma tres discrepancias de código, no de permisos: `private.iberfit_client_id()` (PROD prioriza app_metadata del JWT; QA usa perfil actual), `private.is_assigned_coach(uuid)` (PROD admite asignaciones cacheadas en JWT; QA usa asignación activa), `public.iberfit_canary_enabled_v26(uuid)` (PROD comprueba enrolamiento sin alcance; QA verifica acceso actual). Los nueve miembros de la cadena conservan sus ACL exactas, owner postgres, STABLE y search_path vacío. Se confirma el historial QA off-ledger 20260827180851/20260827180940 y se reutiliza la migración canónica existente 20261005235000 para Canary, sin inventar otro guard. No replay de migraciones ajenas ni ledger marcado.
- En PROD 129 políticas distintas (53 relaciones, 6 políticas Storage) dependen de los tres puntos públicos implicados; QA 131. El problema es estructural ante un token antiguo; el recuento actual de claims no detectó discrepancias presentes, no mide tokens emitidos todavía válidos ni demuestra acceso indebido de un cliente real. No se realizaron lecturas de contenido ni se exportaron identificadores de usuarios. 
- Nuevo contrato de nueve definiciones SHA-256 (incluida cadena privada, fuentes exactas preservadas incluso CRLF), observación LIVE sin cuerpos y detección de estado legado/objetivo/deriva. Automatización Canary read-only amplía de cuatro a seis observaciones, distingue coincidencia del baseline legado de reconciliación completada; no aprueba una autorización funcional por igualdad de hashes.
- Ensayo PG17 aislado preparado en el workflow M44 existente: base nueva template0 sin red, guard de identidad y marcador, datos completamente sintéticos; recrea nueve funciones exactas PROD y 22 políticas reales de ocho relaciones (clientes, perfiles, documentos, sesiones, citas, notas privadas, eventos y dos políticas Storage de documentos). Verifica los 22 digests contra el inventario CP10 y luego dentro de PostgreSQL antes, después y tras rollback. Reproduce escenarios con claims antiguos en la variante PROD, aplica únicamente las dos definiciones QA y la migración Canary existente, comprueba Cliente A/B, Coach asignado/revocado, Admin, anon, service_role con/sin actor, publicación/privacidad, DML y reasignación denegada, retirada de perfil, y restaura definiciones/ACL exactas. Transacción ROLLBACK y comprobación de ausencia de fixture. No es copia íntegra del esquema ni prueba E2E de usuarios reales, no sustituye la certificación de las 129 políticas; no ha ejecutado DDL en PROD/QA. No presume compatibilidad de todos los consumidores service_role; requiere prueba de flujos reales antes de rollout. Política histórica de inserción de perfil por coach creador (aunque no asignado) permanece para revisión de onboarding, no se toca sin validar propósito.
- 82/82 pruebas locales de contratos y regresión dirigidas aprobadas (8 nuevas); ensayo PG17 exacto y CI del nuevo SHA pendientes. Ningún cambio de datos, esquema, permisos, despliegues ni promoción. Próxima condición de cierre: ensayo contra restauración aislada integral, consumidores actuales, reconciliación coordinada exacta con reversión y comprobación después de despliegue autorizado. Los 309 grants históricos de CP10 y recuperación/custodia continúan abiertos.

### Checkpoint 10 · perímetro de datos, Storage y retirada selectiva de privilegios históricos
- Continuidad exacta `8a6ffebc3f6f7eab317ba735d6f31019e9a96cad`, PR #1594 DRAFT. Checkpoint 09: 12 workflows ejecutables SUCCESS; Admin Interaction Matrix SKIPPED y Canary Policy DRAFT intencional. M26 CI y Continuous App Audit recuperados.
- Observación LIVE solo lectura PostgreSQL 17: 167/170 relaciones public/auth/storage (130/133 public, todas RLS; 10/10 Storage por entorno con RLS); 235/237 políticas (218/219 public, 17/18 Storage); cero vistas públicas actuales y cero tablas sin RLS con privilegios efectivos de los roles web. Cero TRUNCATE para roles web. 8 buckets por entorno, 7 privados; único público, multimedia de ejercicios. Dos políticas SELECT incondicionales authenticated (catálogo de transiciones y flags), inventariadas como excepciones no generalizables. No se observaron indicadores textuales de user_metadata/auth.role en políticas; no demuestra ausencia de dependencias transitivas. Diferencias QA/PROD: 3 relaciones nuevas, 3 modificadas; 4 políticas nuevas, 3 modificadas, 2 retiradas al comparar QA con PROD.
- Contrato granular LIVE de relaciones, políticas, roles y configuración de Storage: compromisos SHA-256 de expresiones, definiciones de vistas, ACL por columna y ACL de tabla incluyendo lo que debe conservarse si se retiran permisos antiguos; privilegios efectivos y explícitos por rol, RLS, invoker y privilegios de esquema. No se exporta cuerpo SQL de políticas, datos de clientes ni credenciales. Comparación separada PROD/QA, estricto contra omisión, sustitución, ACL modificada, cambios de RLS, funciones del checkpoint 09, roles, exposición pública y relajación de uploads.
- Brecha de least privilege: 52 tablas públicas en cada entorno conservan 51×3 concesiones directas anon y 52×3 authenticated de REFERENCES, TRIGGER y MAINTAIN (309 concesiones, 103 pares tabla/rol). Sin opciones de grant, sin grantor distinto del propietario ni REFERENCES directos de columna en el conjunto observado. No es prueba de explotabilidad por Data API; no se retiran automáticamente. Generador puro produce plan exacto y verificador de resultado conserva todos los demás grants (incluido service_role), ACL de columnas, RLS/políticas, roles, vistas y buckets. Rechaza herencia no resuelta, grant options y casos de columna; no modifica datos ni privilegios.
- Ensayo PG17 preparado dentro del workflow M44 sintético existente, base nueva con nombre y marcador específicos, contenedor sin red ni puertos, transacción ROLLBACK. Comprueba retirada RESTRICT de los tres permisos, DML autorizado, aislamiento de dos tenants con actores sintéticos Cliente/Coach/Admin, denegación anon y reasignación, trigger existente y FK. No replica políticas reales ni acredita despliegue; pendiente resultado remoto.
- Automatización LIVE preparada en workflow dedicado condicionado a ref Canary protegido y entorno m26-canary-readonly, sin ejecución desde PR ni secretos en pruebas. Únicamente endpoint Supabase `/database/query/read-only`, refs PROD/QA fijas, sin redirecciones ni fallback de escritura; compara RPC y datos, emite solo contadores y falla ante drift o evidencia no disponible. La llamada real desde este workflow no está certificada hasta la ejecución en Canary; activación periódica todavía no programada. Reconsulta RPC con nombres de catálogo cualificados: 153/153 PROD y 164/164 QA, sin cambios contra baseline anterior.
- 74/74 pruebas locales dirigidas (19 nuevas), incluidas 29 de ambos contratos y transporte, 35 de Auth/B36 y 10 del contrato de recuperación M44; pruebas de CLI y resultado esperado de revocación sintética exitosas; PG17 aislado remoto y regresión global pendientes. No se han modificado datos, esquema, ACL, Canary ni producción. La retirada real necesita ensayo contra restauración aislada y verificación de consumidores/rollback antes de cualquier cambio. Pendientes separación funcional real Cliente/Coach/Admin y recuperación/custodia anteriores.

### Checkpoint 09 · autoridad RPC y cierre de la regresión B36
- Continuidad exacta `5133300f099a8e84cda17df0ec27e4861b831c1a`, PR #1594 DRAFT. Checkpoint 08: 10 workflows ejecutables SUCCESS, dos FAILURE (M26 CI y Continuous App Audit), Admin Interaction Matrix SKIPPED; Canary Policy DRAFT intencional. Las dos fallas comparten una sola regresión B36 del orden de cancelación de lecturas. Se restaura cancelación inmediata al cerrar sesión, cambiar cuenta o descartar sesión, sin eliminar ni saltar el control de autoridad compartida.
- Inventario LIVE de funciones public SECURITY DEFINER (solo pg_catalog): PROD 153, QA 164; 148 firmas compartidas, 38 definiciones divergentes (una también con diferencia de EXECUTE service_role); 5 exclusivas PROD, 16 exclusivas QA. Sin divergencia de EXECUTE anon/authenticated en firmas compartidas. PUBLIC EXECUTE efectivo por ACL explícita/por defecto: 0/0; search_path vacío 153/153 y 164/164; anon 3/3 (catálogos multimedia/ejercicios), authenticated 69/80. La capacidad de bypass RLS del propietario no se confunde con autorización funcional. No se extraen datos de usuarios, claves ni cuerpos de funciones al artefacto.
- Nuevo contrato con inventarios separados, SHA-256 de definición por firma sobrecargada, propietario, atributo bypass RLS, privilegios efectivos, ACL PUBLIC, schema USAGE y search_path; falla cerrado ante datos incompletos, duplicados, alteraciones del SQL recolector, concesiones nuevas, eliminación, sustitución, cambios de código o permisos. No modifica ni revoca automáticamente nada. Evidencia de observación, no allowlist de autorización de negocio certificada. Las pruebas se incorporan al glob de regresión Node existente.
- Revisión inicial de wrappers sin referencia textual a auth.uid(): bootstrap Admin/Cliente, comunicación, citas y occurrence detail delegan en funciones internas; revisar las cadenas completas y pruebas positivas/negativas por rol. `iberfit_canary_enabled_v26(uuid)` devuelve pertenencia activa a Canary; confirmar necesidad y aislamiento por consumidor antes de tocar permisos. Diferencias QA/PROD requieren clasificación deliberada, no sincronización ciega.
- Ejecutar de forma reproducible con conexión autorizada específica de cada entorno: `psql -X -qAt -v ON_ERROR_STOP=1 -f scripts/ops/foundation_rpc_authority_inventory.sql > observation.json`, preferir sesión/rol de auditoría solo lectura; `node scripts/ops/foundation_rpc_authority_inventory.mjs production observation.json` (o qa para su observación). No registrar credenciales, no subir observaciones sin revisar, no regenerar baseline para silenciar una divergencia.
- 45/45 pruebas locales del conjunto de autorización/privacidad/refresh/B36, incluidas 10 nuevas. El CI remoto completo y las pruebas funcionales de separación Cliente/Coach/Admin quedan pendientes; la observación no acredita rutas privadas ni operaciones indirectas. Sin cambios de datos/esquema ni despliegue en QA, PROD o Canary.

### Checkpoint 08 · continuidad activa entre pestañas y autoridad de ejecución
- Continuidad exacta `20d6620f099b323491726730ab8a9a9055fd3e73`, PR #1594 DRAFT. Checkpoint 07: 12 workflows ejecutables SUCCESS (incluyendo M26 CI, Client Interaction y M44 PG17), Admin Interaction Matrix SKIPPED por condiciones de ejecución; Canary Policy DRAFT intencional. SonarCloud Quality Gate PASS (2 issues, 0 hotspots). El ensayo Vault sintético correcto/incorrecto quedó demostrado, no el material real archivado.
- Nuevo control de continuidad de sesiones activas: observa únicamente cambios del vault compartido (no otros stores/keys), vuelve a leer la autoridad actual en vez de confiar en el payload de un evento tardío, distingue lectura inaccesible de sesión eliminada, y desmonta solo el workspace obsoleto sin borrar ni revocar la sesión nueva. Se cancelan hidratación, intentos Auth/MFA y refresh, se libera UI y se preserva persistencia de borradores mediante el mecanismo existente. Reintento/foreground y respuesta tardía de refresh vuelven a comprobar propietario.
- Rotación normal no equivale a cambio de cuenta: correlación no autorizante por sub/session_id del JWT, refresh mediante transporte autenticado con el token de renovación compartido más reciente, validación de identidad y continuidad de session_id en la respuesta del servidor; no se adopta el token de acceso de otra pestaña. Si aparece una rotación ulterior o la lectura no es verificable, no se sobrescribe el registro compartido. No hay exclusión mutua atómica entre procesos de navegador ni revocación instantánea de JWT alojados; confirmar browser E2E y escenarios suspendidos/retorno. Fallback sin almacenamiento compartido sigue disponible.
- Pruebas: 35/35 locales del conjunto Auth/privacidad/foreground/refresh, incluidas 9 nuevas sobre sesión reemplazada o retirada, rotación, respuesta tardía, lectura inaccesible, listener y desmontaje aislado. Ejecutan métodos reales y el bloque real de refresh de application.js. CI global/QA por roles pendientes; no se modificó PROD, QA ni Canary.
- Auditoría LIVE solo lectura pg_catalog: SECURITY DEFINER public PROD 153, QA 164; ejecutables anon 3/3 y authenticated 69/80 respectivamente; 0 funciones ejecutables sin parámetro search_path configurado en ambos; anon VOLATILE 0/0, authenticated VOLATILE 52/58. VOLATILE no prueba mutación ni vulnerabilidad. La revisión de autoridad individual de las RPC y su cobertura RLS sigue abierta (no revocar permisos sin pruebas funcionales).

### Checkpoint 07 · recuperación, continuidad de sesión y límites de privacidad
- Continuidad exacta `c88a0078a53243abf954657638d724cae8340005`, PR #1594 DRAFT sobre Canary protegido. CI de checkpoint 06: 10/11 workflows ejecutables en verde, WIP Report Quality corregido; Canary Policy DRAFT intencional. SonarCloud Quality Gate PASS (2 issues nuevos, 0 hotspots; no equivale a ausencia de deuda). M44 contract PASS, ensayo sintético de Vault FAILURE, producción SKIPPED. Log autenticado del job 164067481190 identifica `FIXTURE_SOURCE_DUMP`: corregido selector pg_dump a `--table=vault.secrets` (el patrón sin esquema depende de visibilidad en search_path). No se relaja ni amplía el alcance; remota PG17 pendiente.
- Persistencia Auth: fence de migración no secreto por origen, activado al utilizar el vault compartido o cerrar sesión, impide revivir una sesión histórica desde otra pestaña cuando la identidad compartida se retiró. Se verifica escritura/limpieza, se preservan migración histórica legítima y fallback sin localStorage, y un fallo de lectura transitorio no borra credenciales válidas. No certifica revocación inmediata de JWT, sincronización de pestañas vivas o carrera atómica entre procesos.
- Enlaces de recovery/invite: rechazo de duplicados de parámetros de autenticación, estados de error incompatibles, token type no bearer, expiries malformados/ambiguos y fragmentos sobredimensionados (invalid para retirar fragmento), ruta de limpieza no interpretable como otro origen. Conserva token temporal, invitación, expiración absoluta/relativa válida y exclusión del refresh token.
- Proyección Cliente: roles reconocidos exclusivamente por propiedades propias del vocabulario; identidad desconocida o rol heredado no puede alcanzar proyección privilegiada. Propietarios declarados por wrapper/body y aliases deben concordar; revisión de visibilidad y estados publicados sin permitir contradicciones. Mantiene clones de Coach/Admin autorizados, alias históricos y fallos cerrados. Defensa adicional, no sustituye RLS ni certifica autorización backend.
- Regresión local: 183/183 M44 contrato + 23/23 pipeline/guard/integración + 21/21 Auth/privacidad (incluye 11 pruebas nuevas), 227/227. No hay Docker/PG17 en este workspace; también faltan dependencias del suite global reconstruido, que debe ejecutarse en CI, incluido QA por roles y navegador. No se alteró producción, QA o Canary. Continuidad real, custodia independiente, Vault real, RTO/RPO y plataforma completa siguen no certificados.

### Checkpoint 06 · recuperación criptográfica de claves Vault y cronología de desastre
- CI inicial `93f303452a81aa050f7b5406ffb57afba525ea3c`: contrato M44 SUCCESS, PG17 nuevo ensayo Vault FAILURE, producción SKIPPED; contrato general de informes también falló por interpretar la ruta privada del ensayo como si perteneciera al paso de publicación. Reproducido localmente y corregido con comprobación exacta del único path cifrado del paso upload-artifact, sin debilitar el gate. El ensayo de claves captura ahora exclusivamente códigos de etapas fijos, sin errores SQL, rutas ni secretos. Revalidación PostgreSQL necesaria; no afirmar éxito del nuevo ensayo.
- Continuidad exacta del candidato `b86278c9af8204179b081b7b9b39e7b20b8f89b2`, PR #1594 DRAFT. Checkpoint 05: 11/11 workflows ejecutables SUCCESS; bloqueo de Canary Policy intencional. Confirmadas las dos sustituciones sintéticas de filas Auth/Storage con cardinalidad idéntica y el control Vault PG17. Sonar conservó una alerta de seguridad por PATH en el verificador Edge; ejecutable Git absoluto y entorno mínimo fijo, pendiente revalidación remota.
- Nuevo ensayo PG17 de Vault con raíz aleatoria, archivo de ciphertext de secretos sintéticos, segunda instancia con clave correcta y tercera con clave incorrecta. Se exige igualdad criptográfica del conjunto, decriptación autenticada de cada fila y rechazo específico del ciphertext con clave incorrecta; ninguna excepción genérica sirve de evidencia. Contenedores sin red/puertos, rootfs de solo lectura, tmpfs privado, sin logs persistentes de Docker, sin claves ni dump en args o variables heredadas, limpieza por nombre aleatorio exacto; ejecución real, opcional y no autorizante, solo con el archivo auténtico ya publicado desde la rama protegida. La equivalencia al Vault alojado sigue sin certificar.
- Observación temporal independiente de los pasos exitosos, orden, ventana de publicación del artefacto y consistencia de intentos. Replay histórico de metadatos GitHub del run real protegido `52907514982`: job 193 s, exportación 137 s, cifrado 1 s, restauración aislada y subpruebas 39 s, publicación 3 s; edad del snapshot DB al publicar entre 46 y 183 s. Son duraciones históricas del ensayo, NO RTO/RPO operativos ni snapshot atómico DB/Storage. No se genera una autorización nueva.
- Local: 182/182 contrato M44 + 18/18 integración/guard externo, 200/200 total, sin fallos; Bash y YAML válidos. CI PG17 y Sonar del nuevo HEAD pendientes. No se ha ejecutado nuevo backup real ni se han modificado producción, QA o Canary. Custodia externa persistente, restauración de claves reales y recuperación completa de plataforma siguen NO CERTIFICADAS.

### Checkpoint 05 · integridad de recuperación Auth, Storage, Vault y Edge
- Continuidad exacta del candidato `b4d46d3c43e1e65c915f19e73782fe23fec50a80`, PR #1594 DRAFT. Los cuatro workflows ejecutables que fallaban compartían un contrato de cuatro invocaciones PGPASSWORD frente a cinco; corregido, verificando explícitamente destino local de cada invocación y presencia de los cuatro resultados independientes (incluido el nuevo compromiso).
- Extiende la paridad criptográfica privada a las 10 relaciones Auth y 2 Storage ya incluidas en el censo, además del compromiso Vault preservado. Digest SHA-256 de filas normalizadas JSONB, agregación ordenada determinista por tabla, incluida tabla vacía; misma instantánea MVCC del pg_dump, recálculo aislado previo a purga Auth. Validación de conjunto exacto, correspondencia con censo, privacidad/independencia de archivos, ausencia de metadatos extra y salida redactada. No se guardan filas, tokens, hashes ni datos privados fuera del respaldo cifrado y espacio temporal protegido.
- Guard externo admite la extensión solo con compromiso Vault y archivo de plataforma previo; conserva compatibilidad con respaldos históricos sin otorgarles nueva prueba. Ejercicio PG17 sintético preparado con sustituciones de igual cardinalidad por separado en Auth y Storage.
- Sonar del checkpoint 04: dos anotaciones en verificador Edge: ordenación de campos y SHA-1. Sustituido por comparación explícita de claves propias y SHA-256 como barrera obligatoria; Git nativo calcula el identificador de blob histórico exclusivamente para contrastar procedencia después de SHA-256. Verificación del descriptor regular abierto y detección de cambios concurrentes. Conserva 39/39 archivos, 16 funciones, ausencia declarada de import map. Revalidación Sonar remota pendiente, sin excepciones ni supresiones.
- Local: 158/158 pruebas del contrato M44 completo reconstruido del SHA exacto con dependencias, 0 fallos; Bash, YAML y Python sintácticamente válidos. No hay PostgreSQL/Docker disponible localmente; pendiente CI PG17 sintético y regresión global. No se ejecutó backup nuevo ni se alteró QA/PROD/Canary. Custodia externa persistente, Vault decryptability, Auth/Edge alojados, recuperación integral y RTO/RPO siguen NO CERTIFICADOS. El coste real de la nueva agregación y la duración del backup requieren medición real autorizada.

### Checkpoint 04 · paridad criptográfica privada Vault
- Checkpoint 03 CI: 10/10 workflows ejecutables verdes; M44 52979502560 contrato y PG17 sintético SUCCESS, PROD SKIPPED; Canary Policy sigue bloqueada por draft. Sin cambios LIVE.
- M44 captura SHA-256 agregado de filas cifradas de `vault.secrets` (no vista descifrada), orden determinista y misma transacción MVCC que censo y pg_dump. Se conserva solo dentro del archivo cifrado; se recalcula independientemente antes del gate de restauración local. Se rechazan sustituciones con cardinalidad idéntica, datos extra, archivos no privados o no independientes y metadata incompatible con el censo. Guard de extracción admite archivos históricos sin esta extensión, sin atribuirles esa prueba.
- Local: 30/30 tests PASS (13 contratos y 17 guard de archivo), sintaxis Bash y YAML válidas. PG17 real sintético nuevo pendiente CI; no backup PROD nuevo ni verificación de decryptability, claves, Auth alojado, custodia externa, RTO/RPO o recuperación completa.

### Checkpoint 03 · cobertura real de fuentes Edge
- CI del checkpoint 02 `6b966f7491855044f12dc64931c5e09fedf3fcd0`: 10/10 workflows ejecutables SUCCESS; Canary Policy 52977931719 bloqueo DRAFT intencional. M44 52977931860: contrato y restore PG17 sintético SUCCESS (142/142 contrato), job PROD 164030292089 SKIPPED; no exportación real.
- F03 Edge: observación autenticada de sólo lectura de PROD 31/12/2026, dos listados de metadatos idénticos encerrando 16 lecturas de fuente. 16/16 funciones ACTIVE, 13/16 coincidían con el inventario histórico 19/11; divergencias: invitación Admin, emisión Evolution e IRI. Contrastados 39 archivos devueltos: 38 bytes exactos preexistentes en GitHub incluido contrato materializado `src/m26/workflows/report-trend-contract.js`; restante `deno.json` Catalog difiere sólo en salto de línea y queda archivado exacto, sin modificar fuente de despliegue. Se preserva el inventario histórico y el límite de onboarding retirado.
- Nuevo contrato versionado `scripts/ops/m44_edge_live_source_observation_v2.json` y verificador con hashes SHA-256 y Git blob, rutas permitidas, política no-deploy, entradas sin symlink y comparación de versión/estado/JWT/import map/hash de bundle, sin datos de credenciales. Verificados 39/39 archivos reportados; el proveedor no devolvió `deno.json` de auto-factory aunque metadata indica import map: 1 dependencia declarada no recuperada. NO afirmar 16 bundles reproducibles, secretos disponibles, ejecución runtime recuperada ni plataforma recuperada. Metadatos reales reejecutados contra nuevo inventario: 0 divergencias. 5/5 pruebas locales, incluidas alteraciones/omisiones/duplicados y drift; YAML válido. Nueva prueba integrada en contrato M44.
- Siguiente acción: CI exacto de este HEAD; conseguir evidencia autorizada de archivo omitido y reconstrucción aislada sin despliegue ni tokens PROD; F02 custodia privada sin configurar sigue abierta, Vault sólo archivo/roundtrip y no decryptability certificada. NO GO para afirmar recuperación integral.


### Checkpoint 02 · custodia, ejecución protegida y alcance real M44
- CI del checkpoint 01 (`520d8a10a1973d797f3858cc2e3dc02a9f8d731d`): seis workflows ejecutables SUCCESS (Fast Lane 52912569160, Data Safety 52912569239, PROD Backup Inventory 52912569242, M44 WIP Report Quality 52912569158, Continuous Audit 52912569222, M26 CI 52912569185). Canary Policy 52912569313 bloqueó deliberadamente el DRAFT; no desactivar ni marcar listo hasta estabilizar el macrobloque.
- F02 **protección en candidato, custodia real pendiente:** inventario Drive exige búsquedas completas, IDs únicos, paginación válida y revisión versionada de archivos; una vista incompleta, conflicto de nombre del mismo run, fecha futura, drift de revisión antes/después de descargar, drift antes o después de rotar, o estampado incorrecto bloquean el éxito. Releer todas las copias supervivientes, comprobar inventario entero antes de CADA envío recuperable a papelera y al finalizar. No activar la configuración de custodia, no cambiar retención ni efectuar operaciones reales Drive. Google Drive no ofrece una transacción atómica para esta secuencia; las comprobaciones detectan drift observado y no prometen exclusión total frente a otro actor. Contratos API: https://developers.google.com/workspace/drive/api/reference/rest/v3/files/list y https://developers.google.com/workspace/drive/api/reference/rest/v3/files . Si la API no proporciona metadatos íntegros, fallar cerrado.
- F03 **evidencia real parcial recuperada del log**, M44 52907514982, job 163797363405: DB/Storage restaurado, ACL/RLS/rollback verificado, ensayo de purga de sesiones preservando identidades/MFA, claves JWT sintéticas, GoTrue/SMTP aislado y replay de roles globales exitosos. Config Hosted Auth y clave raíz Vault se prepararon para archivo cifrado; no prueba de recuperación de plataforma alojada ni de decryptability de Vault en nuevo entorno. Custodia omitida por no configurada. Duración de job 193 s, exportación 137 s y paso combinado de restore/ensayos 39 s; son tiempos observados en runner, **no RTO ni RPO**. No prometer recuperación completa.
- Nuevo reporte canónico de alcance `scripts/ops/m44_recovery_scope_summary.mjs`: categorías verificadas, fallidas, omitidas, canceladas o no verificadas por subprueba, output JSON fijo y resumen de GitHub; nunca agrega un PASS de plataforma, no publica IDs privados/secretos. No altera política de promoción. El job real exige explícitamente ref Canary protegida y evento push o dispatch confirmado; múltiples rutas de disparo ajenas al contrato permanecen denegadas. PR ejecuta sólo contrato/sintético.
- Pruebas locales: 10 regresiones adversas fallaron contra el código original de custodia (7/17 PASS); nuevo código 17/17 PASS. Suite integrada independiente 79/79 PASS (0 omitidos), parse YAML PASS. Sólo fixtures sintéticos, sin Drive/Supabase/PROD.
- Siguiente acción: CI exacto de este candidato en la PR #1594, en especial M44 sintético; después revisar F02 con autorización segura de custodia privada independiente y recuperación de clave (no enviar secretos por chat, no rotar ni descargar contenido real). Continuar F03 con la prueba aislada del alcance Vault/Edge y matriz de roles, conservando `platformRecoveryVerified=false`. La rama default histórica es `prepublicacion/rc29`; un schedule nuevo no debe asumir que ejecuta el workflow exacto de Canary. La continuidad ante ausencia de cambios requiere diseñar frecuencia/RPO con custodia verificada, sin activar exportaciones periódicas todavía.

### Hallazgos iniciales y ejecución (Foundation)
- F01 **cerrado en código candidato, pendiente de CI/merge:** `scripts/data-safety/check_m44_offsite_recovery_readiness.mjs` antes admitía un job exitoso con la evidencia explícita de RLS/rollback ausente, no exitosa o ambigua. Reproducción: 7 nuevos casos fallaron contra base (31/38 PASS); verificador corregido exige exactamente una ocurrencia exitosa de cada paso obligatorio, incluyendo el paso M44 real. Cuatro suites relacionadas: 38/38 PASS, 0 omitidos. Reproducción con metadatos auténticos del run 52907514982, a 05:42:09 UTC (no afirmación de frescura presente): PASS, 0,32 h, artifact 18306252297, `platformRecoveryVerified=false`. No se ha mutado PROD/QA ni descargado el archivo privado.
- F02 **P1 abierto:** retención del artefacto cifrado de un día; job real de custodia Drive omitido. La prueba de exportación/restauración no equivale a copia externa independiente recuperable. Verificar configuración protegida con el propietario si es necesaria, prueba de readback, digest, permisos de propietario, retención y recuperación. No divulgar secretos, descargar datos personales ni habilitar borrado/rotación sin custodia verificada.
- F03 **P1 abierto:** Hosted Auth, Vault root key y Edge secrets/restauración de plataforma no certificados; validar alcance y ensayos aislados existentes antes de nuevas implementaciones. Ninguna autorización implícita de cambios backend o credenciales. Medir RTO/RPO observados con procedimiento practicable.
- F04 **P1/P2:** reconciliar las PR abiertas con el HEAD exacto. Inventario al 31/12: #1571 IRI campo, #1560 Wear OS, #1547 piloto deportivo, #1319 privacidad, #1203 Coach SLA, #1147/#1146/#1145/#1144 staging fechado, #1076/#1071 WebAuthn, #1063 calendario, #995/#983/#980/#970 M44, #955 gate Canary, #908 natación, #809 media. Clasificar vigente/absorbida/sustituida/no certificada mediante diff y evidencia; no cerrar, rebasar ni fusionar automáticamente. #1569 ya fusionada; continuar certificación de autoridad de equipo previa a ampliar accesos.
- F05 **pendiente:** mapear los tests y métricas ya existentes contra la matriz, recoger tareas y resultados con source SHA, evidencia y limitaciones; priorizar Auth/roles, integridad y rendimiento. Usar el registro histórico `docs/product/IBERFIT_PRODUCT_EXCELLENCE_2027_REGISTER.md`, contratos Professional/Client Mastery y Performance/Business Intelligence; no duplicar capacidades por ausencia de checklist.
- F06 **comparativo en marcha:** 12 de 100 referentes estudiados mediante fuentes públicas iniciales (no pruebas hands-on ni ranking). Criterios en auditoría competitiva existente; convertir en tareas medibles, no añadir funciones por imitación.

Siguiente acción exacta: conservar un único PR de este bloque; comprobar su CI y compatibilidad de todos los consumidores del guard M44; inventariar evidencias y riesgos de F02/F03, probar sólo en entorno aislado y elevar al propietario únicamente configuración/decisiones necesarias. Revalidar identidad de Canary/PROD antes de cualquier mutación; no promover el borrador. Posteriormente completar los cuatro macrobloques restantes según decisión D-025. No declarar 1000/1000 hasta cumplir criterios y evidencia sin brechas conocidas.

---

## PROFESSIONAL EXCELLENCE 360 · Master Audit (23/12/2026)
**WIP único: Professional Organization foundation, antes de incorporar entrenadores independientes.** Base observada `a4dabe580040fa5c5fe5420e72fad24fa6c7cc76`. No reinventar Admin/Equipo, disponibilidad, informes de negocio, planificación avanzada o atajos Coach existentes.
- P1 condición de escalado: certificar una autoridad coherente de equipo y cartera, vigencia temporal, asignación y transferencia, revocación inmediata, permisos por organización y rol, compatibilidad con el propietario con varios roles. Incluir dos Coaches no Admin y dos clientes sintéticos, un tercer acceso no asignado, invitación/alta, escritura y lectura, reasignación, fin, suspensión, recuperación, sesión antigua, API/RPC, RLS y Storage. No conceder acceso por reconciliación automática sin prueba de intención y autoridad; no modificar PROD desde el auditor.
- Instrumento reproducible: ejecutar `qa/sql/professional_team_readiness_readonly.sql` como lectura administrativa autorizada, por separado en QA/PROD. Entregar únicamente el objeto `evidence` a `node scripts/audit/professional-team-readiness.mjs` por stdin o JSON local. Salida 2 = observación válida **sin autorización de rollout**, salida 1 = evidencia inválida. Test: `node --test tests/m26_professional_team_readiness.test.mjs`. No publicar filas personales ni evidencia operativa sensible en este repositorio.
- Una vez cerrada la frontera: Coach Professional Excellence (medir tareas y reducir pasos, preparación, sesión, búsqueda y planificación), Performance Intelligence (una única evidencia canónica y decisión del profesional), Client Signature Experience (Hoy, progreso y percepción), Professional Organization (cobertura, delegación, supervisión y trazabilidad), Business Operating System (capacidad, recurrencia y rentabilidad; no ERP), International Excellence (benchmark y accesibilidad). Prioridades de producto sujetas a evidencias, carga real y riesgo; no desarrollar en paralelo al WIP de seguridad.

---

## 11/11/2026 · UNIVERSAL evidence reconciliation · WIP candidate (NO LIVE)
- Una sola fuente compartida para desduplicar ejecuciones por Cliente/ID/revisión con cuarentena de contradicciones al revision máximo, independientemente del orden. Progreso, evolución de ejercicios, Coach y recomendaciones no pueden consumir dos resultados discordantes.
- Cliente 360 Coach distingue entrenamientos confirmados (ejecuciones reales), pendientes de confirmación (ACK o contradicción), y ausencias explícitas (no inferidas de falta de sincronización), en una misma lectura.
- Alcance: JS, UI, tests con identidad sintética, documentación. **NO** modificar Supabase, RLS, U60, Auth, datos reales o PROD. Certificar gates exactos, QA de dos fechas sólo cuando los requisitos de U60 permitan pruebas aisladas.
- B #1321 y C #1323 ya fusionados; el presente bloque no reabre esos PR. #919/#1078, #1209, #1262, Android físico, M44 integral y activación U60 siguen abiertos hasta pruebas LIVE específicas.

## MACROBLOQUE C · Connected360 histórico fiable + interfaz native-first (WIP 11/11/2026)

**Fuente exacta:** Canary `2a41bc229007a78113eb3c408246445d4c40e783`, A+B promocionados y verificados LIVE en PROD con release #43022362179. **Este C NO está fusionado, desplegado ni aplicado en PROD.** La RPC productiva V47 ya devuelve solo los días de los últimos 30, pero existen 7 observaciones legítimas antiguas 06–12/10 que quedan excluidas el 11/11. QA aún no tiene tabla/RPC V47 y no acredita la prueba de migración real; producción sin SQL nuevo.

**Entrega coherente:** reemplazo reversible de la lectura owner-scoped para mostrar siete observaciones reales más recientes sin caducidad arbitraria, con índice existente por (owner, client, provider, date); UI historia sin caducidad con fecha explícita, sin confundirla con últimos siete días ni con decisiones de entrenamiento; pruebas de propiedad, ACK de fuente, antigüedad, futuras, separación de datos y rollback. Mantener importación nativa de 30 días y permisos de OS **intactos**; histórico conservado no concede nuevo acceso a Health Connect.

**Gates NO-GO:** paridad QA V47, M44 fresco restaurado, prueba real rol/owner y WebAuthn, SQL release protegido, Canary/PROD exact SHA y readback de Cliente real. No aplicar SQL directamente por conectores. No confundir PR #1255 (basada en un estado antiguo de 30 días) con un cambio todavía pendiente de esa misma ventana; mantener privacidad #1319 bloqueada e independiente.

---

## MACROBLOQUE B · Cliente · Progreso y retención con evidencia confirmada (WIP 11/11/2026)

**Base:** Canary integrado `0cf9a9e978e256642e5adbf6332160834d32a668`, PR A #1320 fusionada con checks de PR verdes. La promoción LIVE de A no debe declararse certificada hasta que los workflows exact-SHA de Canary y PROD concluyan; U60 authenticated PROD sigue cerrado. No mezclar con limpieza destructiva #1319.

**Objetivo B:** el seguimiento y la retención deben distinguir cumplimiento de cita, entrenamiento autónomo, sesión sin ACK, recuperación pendiente y falta de información. El IRI inicial es punto de partida, no progreso. Esta primera integración del macrobloque evita contar en `confirmedAdherenceEvidence` ejecuciones pendientes, abiertas, rechazadas, pendientes de sincronización o con recibo tipado ausente; detecta contradicciones de igual ID/revisión sin depender del orden; y calcula el factor de adherencia sobre citas cumplidas, no sesiones autónomas. Tests de regresión Cliente + Coach con datos exclusivamente sintéticos. Siguientes: estabilidad de series temporales, estados vacíos, gráficas accionables, riesgo de retención sin patologizar, navegación native-first, matrices Playwright móvil/tablet/desktop, fuentes wearable y control de gasto Supabase Free.

---

## CONTRATO UX NATIVE-FIRST · PWA HOY, APP NATIVA MAÑANA (decisión de producto 11/11/2026)

**Directiva permanente del propietario:** IBERFIT es **una app**, no una web corporativa ni un dashboard responsivo. Su canal actual es web/PWA, pero debe **sentirse nativa en móvil desde hoy** y prepararse para desarrollo verdaderamente nativo Android/iOS posterior sin perder flujos, identidad ni fiabilidad. El trabajo visual con Stitch debe crear **pantallas y journeys de mobile app native-first**; luego adaptar conscientemente tablet y escritorio para las tareas propias de cada dispositivo. Mantener SIGNATURE MASTER VISUAL R49 y `DESIGN.md` como fuente de tokens y componentes reales; no construir una segunda UI ni dos arquitecturas.

**Contrato de experiencia perceptible:**
- App shell permanente y navegable, barra inferior accesible en Cliente y navegación de roles propia; safe areas/notch/teclado/gesture bar y hojas de acción integradas; no páginas web largas con menús de sitio.
- Primer toque inequívoco y feedback inmediato **sin falsear ACK de servidor**. Modal/sheet/back/scroll/foco/teclado táctil coherentes; hit targets, contraste y textos accesibles. Respetar `prefers-reduced-motion`; transiciones discretas a 60 fps cuando sea posible, sin sacrificar dispositivos modestos ni autonomía.
- El entreno activo conserva temporizador y datos al navegar, pausar/reanudar, background/foreground, red inestable y recuperación; distinguir cronómetro visual local de tiempo de sesión realmente confirmado; no prometer background execution que navegador/PWA no pueda garantizar.
- PWA instalada: iconos y splash/manifest coherentes, standalone display, actualizaciones sin romper entrenos, notificaciones/biometría/wearables solo cuando capacidades y consentimientos **reales** estén probados; documentar diferencias por iOS/Android/navegador sin simular paridad.
- Presentación por superficie: **móvil = actuar/entrenar**, **tablet = entrenar/operar**, **escritorio = planificar/analizar**. Mantener misma identidad y contratos de datos, no reducir simplemente tarjetas. Estados loading/empty/failed/offline/queued/confirmed claramente distintos; next action única donde corresponda.

**Puente nativo futuro:** separar lógica de negocio/contratos API, tokens de diseño, rutas/intenciones y máquinas de estado de componentes DOM concretos cuando convenga; especificar equivalentes Android/iOS para navegación, persistencia, sensores, notificaciones, accesibilidad y recuperación. No introducir frameworks nativos ni reescribir hoy sin beneficio/requisitos contrastados. Evaluar capacidades con pruebas en dispositivos físicos antes de certificarlas.

**Aceptación y métricas:** probar recorrido real Coach crea→publica→Cliente recibe→inicia→pausa/reanuda→guarda→finaliza→Coach readback; tap/scroll/back/keyboard/safe areas, 320/390/834/1024/1440, standalone vs navegador y background/foreground; distinguir respuesta táctil, primer contenido útil, latencia p95 real y confirmación remota. Playwright y pruebas de hardware donde aplique. Prioridad: fiabilidad de la app antes de pulido decorativo. Aplicar propuestas solo por el WIP #1320 si pertenecen al A funcional, luego B→C; cero euros, datos ficticios en Stitch, sin exportar IRI/PII.

---

## MACROBLOQUE A · U71 real QA aprobado, activación PROD aún cerrada · 11/11/2026

**Evidencia real en QA, SHA exacto `115cd58f8a9b8514882564a7b8e4e73af41c664b`:** [workflow U71 #42940200564](https://github.com/iberfit/iberfit-m26-app/actions/runs/42940200564), intento 1 READ-ONLY SUCCESS y reejecución explícita del job intento 2 SUCCESS. Flujo autenticado Coach→dos citas confirmadas→lote de dos fechas→Cliente A ve ambas→Client B no ve datos de A→inicio/guardado/finalización de la primera ejecución→rechazo del inicio anticipado de la segunda→Coach readback. Nueva selección determinista de prescripción desocupada: en QA había 17 candidatas sintéticas y 16 sin colisión; no eliminó historial anterior. Readback SQL adicional: 2 citas sintéticas, 1 prescripción, 2 ocurrencias distintas en días distintos, 1 ocurrencia completada, 1 futura confirmada, 1 ejecución vinculada con estado tipado `cerrada_confirmada` y `remote_confirmed_at` presente, aislamiento correcto. **NO** se han completado todavía las dos ejecuciones en sus respectivos días: esa prueba longitudinal sigue pendiente.

**Paridad real schema QA vs PROD (solo SELECT):** las 8 versiones U30–U60 están instaladas en ambos, RLS/denegación directa/granular, trigger receipt, bloqueo legacy y FK validada. Las dos RPC `iberfit_occurrence_api_u60_v1` y `iberfit_occurrence_detail_v1` son ejecutables por authenticated en QA, pero **no en PROD**; anon denegado en ambos. La PR A incluye gate específico de activación que comprueba los permisos autenticados sin interferir con el gate genérico de releases frontend. No ejecutar GRANT ni abrir permisos de PROD hasta completar circuito de activación/reversión y dispositivo.

**Próximos gates:** QA navegador real/Coach WebAuthn completo/Client touch 320–390/tablet, segundo día longitudinal y recuperación, migración/grant explícitamente protegidos con rollback, pruebas negativa IDOR, QA+PROD exact-SHA, smoke y rollback. Esta evidencia no autoriza afirmar U60 LIVE ni cierre del bloque A; PR #1320 sigue DRAFT.

---

## RADAR FREE AI DESIGN + QUALITY 360 · incorporación al roadmap (10/11/2026)

**Decisión:** integrar oportunidades gratuitas de IA visual, UX, programación y aseguramiento de calidad como instrumentos de la hoja de ruta A → B → C, **sin abrir WIP ni PR independientes**, sin sustituir SIGNATURE MASTER VISUAL R49 ni copiar interfaces de competidores. La auditoría de Perplexity Free aportó hipótesis de producto y benchmark pero **NO pudo leer el código**; contrastar cada hallazgo con GitHub/QA/LIVE antes de modificar. Esta sección registra investigación, no capacidades desplegadas ni permisos a terceros.

### Selección priorizada (en orden por efecto, sin adoptar herramientas redundantes)

1. **Google Stitch — PRINCIPAL, visual/producto** (https://stitch.withgoogle.com): usar el `DESIGN.md` existente de IBERFIT como contrato, screenshots **sintéticas** de Cliente/Coach/Admin y los flujos críticos reales para generar variantes de pantallas y prototipos clicables. Aprovechar su canvas/agente, import/export de `DESIGN.md`, prototipado de journeys y export a desarrollo. Proponer mejoras de jerarquía, CTA, densidad, foco, estados empty/loading/error/success/retry, legibilidad y tap targets; **no rediseño indiscriminado**. Aceptar solo variantes compatibles con paleta/signature, accesibilidad, navegación y funcionamiento real.
2. **Google Antigravity Free — PRIORIDAD, revisor/codificador secundario** (https://antigravity.google/pricing): sustituye a Jules, cuyo cierre fue anunciado oficialmente (solo lectura tras 11/11/2026 y fin 31/12/2026). Antigravity Individual tiene coste $0 con límites de uso semanales, en **aplicación/IDE/CLI local**; los *Remote Agents* totalmente gestionados están reservados a Google AI Pro/Ultra, NO forman parte del plan Free. Trabajar con clon local del repositorio, modo de plan y/o worktree aislado; revisar resultados sin dar acceso DB/PROD, ni push/merge automatizados. Los patches solo entran al WIP #1320 tras revisión, prueba y aprobación.

3. **Chromatic o equivalente OSS — CONTROL VISUAL** (https://www.chromatic.com/pricing): plan gratuito 5.000 snapshots facturables (cifra revisable). Primero comprobar Playwright/screenshots ya disponibles; si no existe cobertura suficiente, proponer baseline visual sintético en estados críticos de Cliente/Coach/Admin para PC 1440, tablet 834/1024 y móvil 390/320, con diffs de regresión y aceptación manual. No cargar capturas con datos reales/IRI.
4. **Figma Make Starter + Visily Starter — LABORATORIO OPCIONAL** (https://www.figma.com/pricing/ ; https://www.visily.ai/pricing/): prototipos o revisión comparativa si Stitch no resuelve un flujo. Figma Starter 500 créditos IA/mes y 150/día, Visily Starter 300 créditos IA/mes, con limitaciones. **No introducir nueva fuente de verdad** del sistema visual; comparar 1–2 journeys concretos y descartar si no generan beneficio.
5. **v0, Lovable y Bolt.new — PROTOTIPOS AISLADOS, NO REPLATFORM** (https://v0.app/pricing ; https://lovable.dev/pricing ; https://bolt.new/pricing): respectivamente plan Free con 7 mensajes/día, Lovable con 5 créditos de construcción/día hasta 30/mes, Bolt con 300k tokens/día y 1M/mes (límites vigentes al consultar, sujetos a cambios). Usar exclusivamente para explorar un patrón UI difícil o una interacción, con datos ficticios y **sin clonar backend ni conectar producción**. No elegir los tres por defecto; un experimento por hipótesis.
6. **Penpot Professional Free — DISEÑO EDITABLE Y OPEN SOURCE** (https://penpot.app/pricing): alternativa sin coste para mantener bibliotecas/componentes cuando la exportación de Stitch lo requiera; no reemplazar el contrato actual solo por incorporar otra herramienta.
7. **Perplexity Free — RESEARCH/COMPETIDORES, NO AUDITORÍA DE CÓDIGO** (https://www.perplexity.ai): benchmark Everfit/Trainerize/TrainHeroic, mejoras de adopción y referencias con fuentes primarias; su primera auditoría declaró falta de acceso a archivos/PR, por lo que no elevar hipótesis a hechos.
8. **GitHub Copilot Free — OPCIONAL código local** (https://github.com/features/copilot/plans): límite gratuito y soporte parcial de agente/CLI; solo si Antigravity y agente actual no cubren tarea; evitar orquestación paralela, PR extra o sobrecarga.

**Exclusión explícita:** no desplegar Microsoft Clarity/session recording sobre IBERFIT con datos clínicos/de salud: sus términos excluyen usos con materiales sensibles relacionados con atención sanitaria; no grabar pantallas IRI, formularios ni contenido de clientes. En observabilidad preferir eventos agregados, opt-in, sin PII, auditados contra privacidad/consentimiento.

### Colaboración en marcha Stitch ↔ Antigravity ↔ GitHub ↔ ChatGPT

**Arquitectura realista del plan gratis:** (a) Stitch diseña en su canvas a partir del `DESIGN.md` vigente y mockups sintéticos; (b) Antigravity **local**, con el repositorio en carpeta Git, puede importar directamente desde Stitch a través de la exportación nativa o el MCP de Stitch, conforme al codelab oficial https://codelabs.developers.google.com/design-to-code-with-antigravity-stitch; (c) GitHub issue #1260, PR #1320 y sus SHA son la fuente compartida que ChatGPT puede releer; (d) Playwright/CI evidencia calidad; (e) el propietario acepta la promoción protegida solo tras todos los gates. **No existe una conversación continua compartida y automática entre las IAs:** el relevo es por GitHub, artefactos y revisiones; Antigravity Free no sigue ejecutándose en cloud con el PC apagado.

**Inicialización que requiere acción del titular:** instalar Antigravity en el PC Windows; abrir un clon local de `iberfit/iberfit-m26-app`, seleccionando como referencia exacta el WIP #1320 y `AGENTS.md`; conectar la cuenta Stitch con el MCP desde el gestor de MCP de Antigravity si hay claves/permisos disponibles. El codelab oficial indica que para su flujo completo puede requerirse un proyecto Google Cloud con facturación habilitada: **no activar facturación solo para probarlo**; usar export manual `DESIGN.md` + diseños si la conexión MCP no es 100 % sin costes. Configurar permisos mínimos, confirmación de comandos, y deshabilitar modificaciones remotas automáticas.

**Protocolo de trabajo:** Antigravity y Stitch investigan/prototipan en paralelo read-only/aislados; no empujan cambios a Canary/PROD ni crean PR independientes. Se documenta cada propuesta con entrada (pantalla, SHA), diferencia, comprobaciones, riesgos de datos, evidencia visual y archivos afectados. Solo el responsable del WIP integra propuestas compatibles en #1320; revalida CI/E2E de SHA final y aceptación LIVE. No enviar secretos, fotografías, datos IRI o historiales sanitarios a proveedores terceros.

### Integración operativa con macrobloques

- **A / #1320 (ahora):** revisión **read-only en paralelo** de 3 flujos de mayor impacto: Coach crea/planifica/publica; Cliente inicia/ejecuta/finaliza; Coach revisa resultados. Stitch propone mejoras UX/visual preservando R49; Antigravity local investiga causas concretas y entrega diff/test candidato **sin integración automática**. No bloquear el cierre funcional con una exploración decorativa. Cualquier mejora incorporada a A debe afectar el flujo ya incluido, medirse y pasar los gates del SHA.
- **B (tras A certificado):** onboarding/primer día Cliente, Progreso/Informes y navegación hacia siguiente acción con diseño coherente; prototipos Stitch/Figma/Visily solo después de comprobar lo ya implementado.
- **C (tras B certificado):** Connected360 con consentimientos, fuente/frescura y estados sin datos; priorizar legibilidad, trazabilidad y pruebas físicas, no simulaciones visuales que inventen salud.
- **Continuo read-only:** radar Perplexity + fuentes oficiales y una revisión de regresiones visuales Playwright/Chromatic solo si muestra valor incremental respecto de pruebas actuales. NO nuevos workers redundantes ni ejecución GitHub/CI por cada boceto.

**Definition of Done de cada mejora adoptada:** antes/después de pantalla real en entorno sintético; tiempo hasta acción útil y navegación p95 medidos, sin extrapolar un test aislado a PROD; flujo E2E con ACK y readback; accesibilidad (contraste/foco/touch); 320/390/834/1024/1440; compatibilidad R49; coste extra Supabase Free ≈ 0 salvo evidencia; sin información personal compartida a proveedores; revisión de seguridad, mismas garantías CI/QA/Canary/rollback/PROD. **Prioridad absoluta a funcionalidad básica estable sobre estética adicional.**

---

## MACROBLOQUE A · Coach · Integridad de señales verificadas (11/11/2026, WIP)

**Base exacta:** Canary/PROD `d8f82511b455d1e07beb45fdf3bd63f38b5135df`. La eliminación definitiva de dos fichas de prueba se aparca como P0 bloqueado externamente, con acceso revocado, copia M44 restaurada y tercero protegido. No mezclar limpieza destructiva con evolución funcional. PR #1319 continúa DRAFT, no desplegada.

**Nuevo objetivo operativo A en una única rama:** endurecer el Decision Brief Coach para no convertir adherencia, RPE, contadores o fuentes wearable incompletas en evidencias confirmadas; no sobreelevar la confianza por una etiqueta cualitativa. Invalidar puntajes de bienestar fuera de rango y evitar que series expresamente omitidas o cargas contradictorias inflen el volumen semanal. Pruebas sintéticas de roles/proveniencia, sin cambiar el servidor, Auth, RLS, Storage ni habilitar U60 QA-only en PROD. Los valores desconocidos deben ser ausencia explícita, nunca cero.

**Alcance de cierre pendiente del Macrobloque A completo:** prueba real Coach → sesión/agenda multifecha → publicación confirmada → Cliente inicia y ejecuta dos ocurrencias separadas → Coach ve los resultados, WebAuthn y responsive/QA/RLS. U30-U60 sigue sin EXECUTE en PROD; no declarar la capacidad productiva hasta habilitación segura, migración staged revisada y promoción con rollback. A → B → C se mantiene según contrato, sin varios WIP simultáneos.

---

## MACROBLOQUE A · Coach & Entrenamiento Excellence · WIP único (10/11/2026)

**Decisión aprobada:** ejecutar A → B (Cliente Progress & Retention) → C (Connected360 real), secuencialmente y sin tres PR en paralelo. A concentra planificación por fecha, ejecución ultrarrápida, memoria/alternativas, Coach Decision Brief, rendimiento y QA por rol/dispositivo; una única PR principal y una sola promoción protegida cuando todo el bloque sea apto.

**Base verificable:** Canary/PROD `a95a45a90bd17a3e8ae58e3e7dc86296ffbf5f11`, EXCELLENCE 360 certificada. Candidatos nuevos no publicados hasta QA y release. Este documento no habilita RPC ni cambios SQL.

**Hallazgos de entrada (Supabase QA/PROD, SELECT read-only):** `training_session_occurrences_v1` existe en ambos entornos con RLS. En QA, `iberfit_occurrence_api_u60_v1` y `iberfit_occurrence_detail_v1` tienen EXECUTE para `authenticated`; en PROD **NO**, por protección expresa. `iberfit_occurrence_api_v1` permanece revocada en ambos. La UI existente `occurrence-qa-ui.js` se monta solo en QA; no promocionar fechas solo por tener tablas o un calendario. Validar RLS, aislamiento, dos ejecuciones fechadas, recuperación cifrada, Auth, contratos U30-U60, backout y nuevo M44 antes de cualquier habilitación productiva.

**Programación multifecha más rápida y segura (Coach):** selección manual de citas confirmadas existentes por mismo cliente, misma prescripción, hora exacta Chile y duración; rellena fechas en formulario sin crear citas ni escribir datos. Los duplicados del mismo día o DST ambiguo se dejan para revisión manual. Tras previsualizar, conservar formulario/selección y exigir coincidencia literal del texto + sesión + rol/cliente en publicación: editar después de verificar invalida la confirmación. Nunca se promueve automáticamente a PROD; U60 mantiene política QA-only.

**Copiar objetivo como borrador (Coach):** acceso táctil expreso en cada serie U60 para rellenar solo repeticiones y carga numérica inequívocas en campos vacíos. No toca el RPE/RIR observado, no sobrescribe correcciones hechas, no registra series, no envía comandos y no re-renderiza el input. Pruebas con formatos ambiguos y ausencia de ejecución. Permanece QA-only hasta promover A con control de servidor.

**Coach sesión ultrarrápida:** el reproductor U60 ofrece RPE observado con selección táctil accesible (6–10) y entrada numérica de 1–10 sin escritura hasta confirmar serie; validación de rangos y errores recuperables. La proyección y el preview usan generación/rol para rechazar respuestas tardías entre cambios de área, sin borrar datos cifrados.

**Seguridad adicional U60 en A:** calendario, preview y workout ligados a rol + cliente visible; al cambiar de Coach a Cliente (o entre clientes) se invalida solo la proyección en memoria sin borrar recovery cifrado, y las respuestas tardías no cruzan roles. El temporizador no consulta DOM fuera del entrenamiento. Pruebas de regresión para cambios de rol y cliente. QA-only vigente; NO habilitación PROD.

**Segundo avance en la misma rama:** la preparación profesional muestra también el resumen contextual planificado/registrado de una ejecución completada y confirmada, exclusivamente cuando existe snapshot original íntegro. Distingue series registradas, omitidas y sin registro; rechaza resultados duplicados, contradictorios o sin fuente. Sin comandos ni nuevas tablas; QA de aislamiento requerida.\n\n**Primer endurecimiento de A en la misma rama:** seleccionar el IRI inicial confirmado por clasificación explícita en el contexto de preparación Coach (nunca tomar un seguimiento nuevo como baseline), seleccionar cita/sesión/ejecución con recorrido estable sin ordenar históricos y seleccionar la duración de perfil válida más reciente con una sola pasada. Regresiones de empate, dueño, datos inválidos, follow-up y ausencia de baseline. **Estado: trabajo en rama; no LIVE hasta gates.**

**Aceptación restante del macrobloque:** Coach puede programar una prescripción en varias fechas y Cliente completar dos ejecuciones independientes; primer clic/ACK, pausa/reanuda/series/descanso/cierre/reconciliación multi-device y RLS negativa; ajustes/alternativas con supervisión humana y sin auto-publicación; vista Coach con decisión y origen verificable; experiencia táctil y p95 de navegación real <5s; 320/390/tablet/desktop, egress medido; 7 gates exact-SHA, restore M44 y release con rollback. No bajar garantías ni confundir QA con producción.

---
## P1 · CALIDAD DEMOSTRABLE / EXECUTIVE SERVICE 360 (09/11/2026)

**Interpretación de consultoría:** 6/10 es una evaluación provisional subjetiva; no es una encuesta a clientes ni una comparación E2E controlada. No vender 8,5–9/10 como nota alcanzada. Fuente de verdad de capacidades: inventario de 608 entradas (415 C, 151 B, 31 Q, 4 P y 7 X); sólo certificado LIVE equivale a producto disponible.

**Nueva orden de prioridad:** (1) flujos Cliente→Coach auténticos, (2) respuesta táctil de Coach y errores/recovery, (3) usabilidad real Cliente/Coach/Admin móvil/tablet/escritorio, (4) seguridad y resiliencia continuas, (5) operaciones de concierge que ahorran tiempo, (6) nuevos proveedores según integración verificada. No sumar funciones sólo para elevar la valoración.

**Métrica autenticada puntual de referencia** (Coach WebAuthn QA, run #42732459710): escritorio Clientes `3.230 ms` hasta pintado del navegador (`5.341 ms` incluye harness/aseveraciones), escritorio IRI `2.428 ms` (harness `5.655 ms`); móvil Planificación `2.652 ms` (harness `5.050 ms`). Medir pintado real y duración total por separado. Aceptación de experiencia: p95 de navegación real <5 s en dispositivo representativo; sin elevación de timeout ni pérdida de evidencia. La ejecución de test aislada no demuestra p95 de producción.

**Journey esencial:** invitación → primer login → IRI opcional e independiente → sesión creada y publicada con ACK → Cliente inicia/pausa/reanuda/termina → histórico confirmado → Coach revisa → informe periódico. Criterios de aceptación: autorización de backend, real devices, 320–4K, teclado/touch, offline/retry/conflict, no falsos éxitos, PWA y egress.

**Servicio ejecutivo sin vídeo**: dar salida rápida a solicitudes de hotel, cambio de horario y recuperación por mensajes privados; formularios editables, sin reservas ni cambios de carga automáticos, sin inferencias clínicas. No confundir estas solicitudes con calendario externo sincronizado o plan hotel publicado. Revisión de técnica por vídeo y notas de voz/subidas personales aplazadas expresamente por decisión de producto.

**Siguientes fronteras de integridad:** informes ejecutivos compartibles sólo con aprobación/permisos, trazabilidad y fuentes confirmadas; Google/Outlook con OAuth mínimo y zonas horarias; HealthKit/Health Connect BLE con dispositivo real, revocación y validación física; programa comercial/membresías/pagos cuando se definan proveedor, moneda, facturación legal, webhook autenticado, idempotencia y conciliación. Evitar gastos incompatibles con Supabase Free.

**Sin publicación automática**: terminar CI, gates exact SHA, Canary y promoción frontendOnly protegida antes de afirmar LIVE. Producción tiene usuarios reales.

---
## IBERFIT PRIVATE COACH / CONCIERGE 360 · continuación postrelease 09/11/2026

Base de referencia: Canary/PROD SIGNATURE EXCELLENCE 360 SHA
17da1af5925ecf9d0f899f8949a409624efddefb. Estado de este bloque:
**candidato frontend y pruebas en rama de producto; NO fusionado, NO Canary,
NO PROD hasta gates exactos y promoción protegida**.

Entrega vertical sin SQL/Edge/Auth/Storage: aprovechar la mensajería privada
existente para borradores Cliente de agenda, viajes, técnica y hábitos; incorporar
propuestas profesionales basadas en señales recientes ya autorizadas en la
preparación de sesiones Coach, sin autoprescribir ni prometer servicio VIP.
Reutilizar IRI baseline, histórico, wearables, medios y agendas actuales.

Certificación: nuevas pruebas unitarias de rol, no-autosend, borradores y
frescura/ausencia/conflicto de evidencia; CI, Sonar, WebAuthn Coach/Admin, Device
320/390/1024/1440/3840, QA auténtica, seguridad, egress, Canary exacto, M44
reciente, release frontendOnly y smoke LIVE con rollback.

Pendientes por dependencias y riesgos, no anunciar activos:
1. Sincronización Google/Outlook de disponibilidad con OAuth y consentimiento;
2. Oura API y Apple Health nativo con revocación y pruebas físicas;
3. Vídeo bidireccional/voz con Storage privado, autorización, retención y cuotas;
4. Biblioteca audiovisual premium con derechos, cobertura y QA de técnica;
5. Rutas nutricionales con revisión profesional y límites de alcance;
6. Proyecciones IRI fundamentadas longitudinalmente, no predicciones ficticias.

No duplicar motores ni mover datos personales. Continúan como P1 separados
el rendimiento Coach <5 s y control de Supabase Free. El siguiente cambio de
backend requiere su propio circuito de migración/autorización/rollback.

---

## UNIVERSAL 360 · Unificación de todas las U + 22 capacidades · 06/11/2026

**Decisión operativa expresa:** ninguna U adicional numerada ni PR de microcorrección. El trabajo funcional pendiente debe permanecer en la misma rama/PR UNIVERSAL, y las U fusionadas constituyen la base real. Estado por funcionalidad = código existente / QA probado / Canary LIVE / PROD LIVE / prueba en hardware; una casilla de código NO significa producto certificado.

| # | Capacidad y reutilización (NO duplicar) | Evidencia obligatoria de cierre |
|---|---|---|
| 01 | Inicio Cliente: RC39, sesiones, cronómetro | Primer clic→ACK, pausa/reanuda→finish→readback |
| 02 | Mi Semana: calendario U30–U60 | Una prescripción, 2 fechas, 2 ejecuciones independientes y RLS |
| 03 | Gráficas por variable: longitudinal existente | 7/28/90/365 con fuente, unidad y valores ausentes |
| 04 | Comparar periodos y objetivos: agregación existente | Ventanas comparables, diferencia y límites |
| 05 | Plan vs realizado: motor de ejecución existente | Running/fuerza/natación/mixta, solo registros confirmados |
| 06 | Capacidades deportivas por dominio | Ningún score opaco; protocolos comparables y IRI separado |
| 07 | Recuperación/sueño/bienestar: Connected360 | Fuente, frescura, consentimiento y ausente ≠ cero |
| 08 | Running/natación: perfiles de medida | Distancia, ritmo y duración reales sin inventar dispositivo |
| 09 | Fuerza por ejercicio: memoria rendimiento | Series, variantes, mancuernas y unidades correctas |
| 10 | Check-in rápido: engagement | Menos de 20s móvil, recovery offline, datos privados |
| 11 | Coach Decision Brief: next-session-prep | Evidencia, intervención humana y override trazable |
| 12 | Report Studio: report-workflow, sport-evidence | 7 tipos declarados; reevaluación bloqueada sin protocolo longitudinal real |
| 13 | Cambios desde última revisión: informes | Contexto, dato fechado y siguiente decisión Coach |
| 14 | Hitos útiles: challenge-metrics | Voluntarios, basados en pruebas, sin rachas coercitivas |
| 15 | Objetivos ligados al plan: periodización | Revisión del Coach y trazabilidad de cambios |
| 16 | Hábitos 1–3 por ciclo: comandos | Opt-in, fecha y privacidad, sin autoprescripción |
| 17 | Alternativas de ejercicio: builder | Equivalencia técnica aprobada, no perder series |
| 18 | Preparación Coach en 60 s | Navegación rápida tras 2º WebAuthn con historial completo |
| 19 | Coach Capture: borradores y plantillas | Notas/voz opcionales→borrador, nunca publicación automática |
| 20 | Centro operativo Coach: cockpit/alertas | Motivo/estado/siguiente acción, sin falsos positivos por errores |
| 21 | Connected360 real: Android/HealthKit/V47 | Permisos granulares, fuente física, revocación, sin duplicados |
| 22 | First 28 y comunicaciones: onboarding existente | Activación y recordatorios consentidos, no mensajes coercitivos |

**Reconciliación de PR anteriores:** #1144/#1145/#1146/#1147 representan U30–U60 cuya gran mayoría ya está en Canary; NO volver a fusionar SQL antiguo U33 `20261025222500` frente a vigente `20261025223000`. #1063/#1071/#1076/#1203 han sido total o parcialmente superadas; revisar invariantes antes de incorporar cambios. #908 (natación) y #809 (medios ejercicio) tienen código presente. #1255 tiene migración V47 acotada e incorporada como staged, sin grant nuevo, no desplegada. #955 y #970/#980/#983/#995 M44 necesitan revisión diferencial y recuperación aislada; no declarar restauración certificada por existencia de scripts.

**Salida UNIVERSAL:** ningún cambio SQL productivo hasta 8 migraciones conciliadas, M44 offsite restore, QA/RLS/IDOR/roles y rollback. El WebAuthn del Coach no puede bloquear 12 s; no subir timeout. Hardware Health Connect/HealthKit/Garmin no se acredita sin prueba física/consentimiento o acceso proveedor. Medir Supabase Free por egress facturado, no requests ni bytes JS. Una única PR integradora; una promoción PROD con smoke LIVE, SHA exacto y reversión.

---

## WIP único · Connected360 C39 · Integridad del día civil, fuentes desconocidas y recuperación sin bloqueo · 28-10-2026

- **Producción certificada:** SIGNATURE B38 + Connected360 C38 SHA `f88bd4aff5a71d40a59d23a5c5afa6bc1654fec9`, [promoción oficial #40626067758](https://github.com/iberfit/iberfit-m26-app/actions/runs/40626067758) SUCCESS intento 1. Supabase PROD/QA aislados; sin migración ni despliegue backend.
- **C39 en desarrollo — NO fusionado ni publicado:** historial de Health Connect muestra los últimos siete **días civiles del dispositivo** (no las fechas UTC, que cambian de día a las 21:00 en Chile); normalización rechaza fechas imposibles y revalida filas con forma de snapshot en lugar de confiar en ellas; fuentes nuevas o malformadas aparecen como no disponibles sin bloquear la vista ni insinuar vínculo/permiso certificado.
- **Integridad y límites:** no borrar filas almacenadas, no inferir propiedad del reloj, no modificar consentimiento, autorización, RLS, Auth ni sesiones. QA con prueba explícita `America/Santiago`, fechas inválidas, entradas adversarias y recuperación del Cliente.
- **Salida:** Fast Lane + auditoría integral + CI + Device Experience, merge solo con gates verdes; Canary exacto; PROD exclusivamente por workflow con M44/rollback y SHA live confirmado.

---

## Connected360 C38 · Autorización Android verificada · WIP 27-10-2026

- **Producción verificada:** B36+B37 `b3d7a733ddde8cc192af0143c126f2b64f6524d6`, promoción oficial [#40618977447](https://github.com/iberfit/iberfit-m26-app/actions/runs/40618977447) SUCCESS intento 2, backup M44 nuevo, frontend-only.
- **Canary concurrente:** incluye SIGNATURE B38 de inicio universal de sesiones [#1172](https://github.com/iberfit/iberfit-m26-app/pull/1172) sobre SHA `1238226014052fc2966767beb33d1307174f2ab3`. Connected360 C38 preserva exactamente esos cambios y no sustituye su circuito de certificación.
- **C38 candidato, NO desplegado:** Health Connect ya dispone de invitación granular y autosync al abrir. Corregir que un `health.permissions` solicitado pero no confirmado ocultase la invitación. Solo declarar la elección completada cuando el regreso de Android produce una lectura autorizada o un resultado de permiso confirmado sin observaciones; recuperar tras rechazo, WebView y cambio de cuenta.
- **Seguridad:** no autorizar desde la reanudación, no persistir datos clínicos en eventos DOM, no solicitar permisos background, no interferir con autenticación, sesiones ni IRI. Solo frontend/test/documentación.
- **Salida:** PR, Fast Lane, CI, auditoría, Device Gate, WebAuthn, Canary exacto y promoción si y solo si se completan todas las certificaciones; no confundir código preparado con release productiva.

---

## WIP único · SIGNATURE B37 · Navegación táctil sin bloqueo del clic · 27-10-2026

- **Canary B36 realmente servido:** `6384db077a2d3082e72839d4e7cd3bc74990640b` en `m26-canary.iberfit.cl` con Supabase QA; **PROD permanece B35** `3e019c7affe4fb2795edbfa1a562a90c0bc06fd1`.
- **Incidencia P1 [#1170](https://github.com/iberfit/iberfit-m26-app/issues/1170):** Device Gate B36 #40611327053 falló por timeout de `locator.click` durante navegación Cliente a Planificación en móvil y luego tablet apaisada; todos los demás gates, incluidos WebAuthn y QA real write, PASS. No atribuir causalidad definitiva sin perfilado.
- **B37 en desarrollo, NO en Canary ni PROD:** desacopla el cambio de ruta del evento touch que origina el clic; invalida la navegación diferida si cambia la sesión, la ruta o se desmonta el controlador. Mantiene controles de autorización, rutas, foco, UI y la prueba Playwright real de 5 s. Añade diagnósticos sin registrar datos sensibles.
- **Salida:** Fast Lane, CI, Device Experience Gate auténtico en móvil/tablet, Canvas/Canary exactos, los siete gates fuente y promoción frontend-only protegida con M44 y rollback. El P1 permanece bloqueante hasta certificación.

---

## WIP único · SIGNATURE B36 · Cancelación de lecturas obsoletas y CPU de históricos · 27-10-2026

- **Base verificada PROD/Canary:** B35 exacto `3e019c7affe4fb2795edbfa1a562a90c0bc06fd1`; no reimplementar B35.
- **WIP (NO desplegado):** AbortSignal ligado al job de hidratación sin modificar lease de identidad, cancelación de lecturas bootstrap/QA U39 al caducar o cerrar autenticación y reducción de `Date.parse` redundante al validar/ordenar eventos.
- **Alcance:** frontend, tests, seguimiento. Ningún SQL/RLS/Edge/Hosted Auth. Esto NO arregla #1075 (SQL 57014) ni acredita mejora de latencia medida.
- **Antes del cierre:** tests de carreras y abort, WebAuthn Coach/Admin real, CI/Device/Canary SHA exacto, M44 y promoción PROD protegida con rollback. No ocultar historial ni relajar assurance/ACL/timeouts. Connected360 sigue inmediatamente después.

---

## WIP único · SIGNATURE B35 · Hidratación segura de Coach con historial amplio · 27-10-2026

- **Base PROD/Canary:** B34 `fee17f54f99d4824e11ccc7cde77c68010bfa0ba`, release #40592517376 SUCCESS.
- **Entrega B35 en curso:** al agotar el plazo o fallar el setup autenticado se retira la lease de hidratación del mismo usuario sin borrar credenciales válidas; promesas tardías no pueden rehidratar el estado ni reinstalar el shell sobre una pantalla de recuperación. La carga por páginas de historial completo conserva CAS, validaciones de autoría y snapshot, y cambia solo la detección local de duplicados/orden a O(n).
- **NO confundir con solución SQL:** investigar por separado #1075 (timeouts 57014/latencia), no añadir concurrencia ni reintentos privilegiados sin evidencia; no reducir el historial, cambiar scopes, ni alterar el plazo POST_MFA_SETUP_TIMEOUT_MS.
- **Validación requerida:** test de carrera con transporte diferido y timeout, páginas máximas y duplicados adversariales, CI/Canary protegido SHA exacto, WebAuthn Coach/Admin, pruebas Cliente/móvil/tablet, M44 restauración y promoción frontend-only con rollback.

---

## WIP único · SIGNATURE B34 · Continuidad de sesiones y Coach task-first · 27-10-2026

- Base LIVE/Canary certificada B33 `72de7224808ed5856b477515b9fb2fab091c6114`; promoción #40579925000 `SUCCESS`.
- **Objetivo B34 (NO publicado):** impedir navegación tardía tras timeout de recuperación local y tras cambio de identidad/rol; evitar escaneo duplicado de snapshots ya purgados por `list()`; presentar dos sesiones Coach completas y cuatro siguientes bajo `details` nativos con todas sus acciones y el archivo histórico íntegro.
- **Límites:** frontend + pruebas + documentación; no tocar RLS, SQL, Edge, Hosted Auth, motores de ejecución ni políticas de publicación. Recuperación cancelada debe ser fail-soft, sin elevar timeouts por conveniencia.
- **Aceptación pendiente:** preflight dirigido, CI y matrices PR, Canary exacto y 13 gates de integración, WebAuthn real, QA Cliente ejecutable, producción protegida y smoke autenticado.

---
## SIGNATURE B32 · Flow-first Cliente/Coach/Admin · WIP 27-10-2026

- Fuente LIVE/Canary exacta `405b8668226410398859faa1c5b289951848d0aa` y promoción protegida #40512134436 `SUCCESS`.
- Una única rama `feat/signature-b32-flow-first-20261027`: Cliente planificación con siguiente acción solo por permisos/ejecución real, sesiones extensas mediante `details` nativos accesibles y sin eliminar cards; Cliente Agenda próxima cita únicamente futura y confirmada; agenda indexada en una pasada; Admin lista operativa prioritaria y resto íntegro accesible; composición editorial mobile-first y tests.
- No se duplican `experienceNextAction` ni motores de decisión, no se cambia ejecución/autorización, no se suprimen funciones útiles; las sesiones nunca se inician por parecer disponibles. Si servicio está pausado, ninguna CTA de inicio nueva. IRI inicial permanece separado de evolución.
- **Pendiente** hasta que suceda: tests dirigidos + CI PR completa, Canary exacto multidispositivo, validación de UX/foco/touch/teclado, release PROD protegida y smoke. No declarar B32 integrada por existir una rama o commit.
- P0 #1075 y U30–U33 permanecen carriles separados por seguridad y riesgo de DDL.

# IBERFIT · Backlog Vivo

## SIGNATURE B2 · Cliente insignia + continuidad y bloqueo de citas históricas · 2026-10-24
- **LIVE base certificado:** `e1df8837a43100452bffa397a63cb7b6aafb3488` (release [#40045429724](https://github.com/iberfit/iberfit-m26-app/actions/runs/40045429724), Cloudflare `80294470-7a18-4d49-a746-bf9278fa3666`); conserva U53-U59R y B3.1 Coach.
- **UN SOLO WIP / PR #1122** consolida PR #1123 sin perder sus commits: interfaz Cliente Hoy→Planificación→Sesiones→ejercicio/descanso/feedback→Progreso; catálogo de sesiones con estados RC39 reales, CTAs contextuales sin duplicidad, jerarquía premium y foco/touch móvil sin overlays ni CSS adicional.
- **Integridad P0:** citas confirmadas históricas no inician entrenamientos desde Hoy ni tarjetas de agenda; proyecciones legacy asociadas a citas no se presentan como sesiones autónomas. Se respeta comprobación real de autorización, estado de servicio y permiso de ejecución; Cliente Plan no confunde modalidad con sesión iniciable. Se conserva Diagnóstico IRI inicial independiente del progreso longitudinal.
- **Regresión:** 8 tests visuales/privacidad B2 + 13 tests funcionales B2 y fixtures históricas actualizadas. Comprobar toda la suite, QA autenticada, Device, WebAuthn, CI, auditoría, Canary Exact (7 gates postmerge) y una sola promoción PROD de frontend con M44 fresco y rollback; **aún NO publicado**.
- **Alcance:** frontend, tests, documentación y comentario de trigger de respaldo M44; ninguna migración, función Edge, Auth, RLS o modificación de datos PROD.

## SIGNATURE B3.1 · Coach macrobloque · 2026-10-23
- **LIVE y Canary:** SHA `e1df8837a43100452bffa397a63cb7b6aafb3488`, release #40045429724 SUCCESS; incluye B3.1, U53 y mejoras anteriores.
- **WIP único:** PR #1121 ampliado con prioridad Coach Hoy, archivo nativo de agenda y cartera prioritaria, Agenda completa agrupada y recuperación contextual de sesión bloqueada.
- **Completado:** 7 gates, Canary Exact Deploy y Production Promotion #40045429724 con M44 y rollback conservados.
- **Límites:** frontend Coach; ninguna mutación de Auth, RLS, IRI, backend ni datos.


## SIGNATURE 360 · checkpoint de Canary · 17-10-2026

- [x] PR #1019 fusionado y certificado: merge SHA `a497383896043b86548f7fa5781263e2cc71e3d3`, 12/12 workflows postmerge SUCCESS, [Canary Exact Deploy #39078154724](https://github.com/iberfit/iberfit-m26-app/actions/runs/39078154724), Cloudflare `bd38c4e3-080c-43f9-a38f-0ad3f9eab8b9`, rollback anterior identificado.
- [ ] SIGNATURE 360 de 43 rutas aún WIP. QA de sesiones Cliente sintética y read-only, no prueba de escritura remota sobre sesiones reales ni aceptación integral PROD.
- [ ] **WIP=1 del rediseño:** ergonomía Coach en sesión táctil: navegación de series, pausa y ajuste sin desbordamiento a 320 px, con Playwright y gates de dispositivo sobre SHA final.
- [ ] Promoción PROD independiente bloqueada hasta cerrar Auth P0 #1017, estabilidad bajo concurrencia y garantías de recuperación y custodia offsite. No modificar PR #1006 QA-only desde este bloque.

Las entradas con fechas previas se mantienen como historial; no representan el WIP actual de SIGNATURE 360.


## Checkpoint operativo vigente · 11 de octubre de 2026

- [x] PR #869 fusionado, SHA `053fc83df22062c636149a92a9f6386200928fea`, **12/12 postmerge SUCCESS**, Canary Exact Deploy 38152029358 aprobado, deployment `12ed932d-e2c1-4b0d-b43d-474b6fe240c6` y rollback `060289ae-649b-456c-8712-def4a4c96fa4`. Protege hidratación A→B, login misma persona y rotación JWT. No atribuirle solución comprobada al histórico timeout #821, aún abierto.
- [x] Nueva política D-023: macrobloques verticales por rama/PR funcional, CI consolidada por HEAD estable, seguridad y PROD independientes.
- [ ] **WIP=1:** Connected 360 V45 PR #870 `feat/connected360-v45-integrated-macro-20261011`, base `053fc83d…`. Escritor V45 explícito + espejo V44 transaccional e idempotente implementado/aplicado **sólo QA**, validación con cuentas sintéticas y PR CI 7/7 verdes sobre `ee73de9289a26c6c1ada124a867e2e7d5bb98140`. **Siguiente hito:** integrar esta fase limitada en Canary QA (no PROD), obtener APK Android DEBUG por SHA exacto y pasar a E2E físico/flujo automático con consentimiento. Android/iOS automático y pruebas físicas continúan pendientes; no cambiar `productionAllowed=false`.
- [ ] Validar regresión intensiva del timeout assurance #821 y eventual promoción Auth a PROD mediante pipeline de promoción separado; no usar usuario cliente real para QA.

## P1 Auth / Connected 360 · checkpoint 2026-10-11

- [x] PR #867: **12/12 checks posteriores SUCCESS**, Canary SHA exacto `f931ed39f176a7d43eff2802f5d7913ab5d07e50`, deployment `ce37fbf1-c701-4ec7-8c36-21ecf89e8577` y rollback preservado `987afaea-0515-4849-afe8-ffd4a43f2afb`. No equivale a promoción de producción.
- [ ] Issue #821: reproducir ausencia de assurance en Firefox y tablet landscape con CPU x6; diagnóstico por fase de clic/bootstrap/token/RPC, sin secretos y sin subir timeout. La instrumentación de prueba está en rama de trabajo, no validada ni fusionada todavía.
- [ ] Connected 360 V45: tabla QA vacía, RLS ON/FORCE y trigger de bloqueo; desarrollar el writer transaccional y probar revocación/idempotencia/consentimiento en QA, antes de cualquier escritura sanitaria o migración PROD. E2E físico Android/Health Connect y iOS/HealthKit todavía requerido.


## WIP principal vigente · Connected 360 — seguridad e integración nativa · 2026-10-11

- [x] PR #859 cerrado: aislamiento de sincronización ante cambio Cliente/logout y cancelación de lecturas; Canary Exact Deploy `38113954119` SUCCESS, merge SHA `b2371fd7c9857b4d035ae2bdeaeb75fcd5d69dd0`.
- [x] PR #861 fusionado, SHA Canary `bffa8ec1a54245141338d0b7282033ffedee49f8`, Exact Deploy `38114835821` SUCCESS y APK DEBUG SHA exacto `38114835828` SUCCESS; falta E2E en Android físico.
- [x] PR #863 completado en Canary SHA `f0063d76a770ff92b2fe489bd847e0ca1749f155`, Exact Deploy `38117437616` SUCCESS, Android QA push `38117437627` SUCCESS, sin cambios PROD.
- [x] PR #864 integrado y certificado: SHA Canary `3c50b9cad1345bba097a7fb86876dafa1b47387e`, Exact Deploy `38142899178` SUCCESS, Android QA `38142899147` SUCCESS, Device/CI/Auth/remote checks SUCCESS. Segunda validación de grant tras preflight V45 y aislamiento tras refresh de token.
- [ ] Concluir integración nativa real Android Health Connect y flujo Cliente `Vincular dispositivo`, sin importaciones manuales como experiencia principal; autorización explícita por métricas, estado y revocación/reconexión.
- [ ] Completar iOS HealthKit con app firmada, E2E físico y protección ante cambios de identidad, permisos y background.
- [ ] Certificar writer backend V45 en QA con fencing transaccional de revocación, autorizaciones, procedencia real, idempotencia, RLS y pruebas negativas; NO abrirlo antes ni migrar V45 a PROD.
- [ ] Certificar PROD: gates, rollback, sesión Cliente real `juancarlosjimenez54` en `app.iberfit.cl` sólo tras QA física y backend seguro. Sueño debe mostrarse como horas y minutos.
- Trabajo de imágenes/PR #809 queda en carril concurrente y no debe alterarse. Checkpoint de integración y límites: `docs/PRODUCTION_STATE.md`.


## P1 Auth QA · incidente #821 · 2026-10-11

- [x] Paridad código/runtime del broker QA #831: desplegada v13 ACTIVE (solo Supabase QA), cinco códigos de error de lectura 502 en vez de falsear rol 409, OIDC/WebAuthn intactos; digest `b27512055e3a3a33e0d63e0862444f53904b610d1f31d2f398fe33edcbfc9417`. Coach WebAuthn QA run #38142899129 reintentado tras deploy: SUCCESS.
- [x] Admin WebAuthn QA #38142899200 tras broker v13, segundo intento: SUCCESS (contrato, E2E real QA y gate). Issue #821 sigue OPEN por causa de timeouts no determinada.
- [ ] Reproducir y corregir causalmente timeouts de assurance/pre-red en tablet horizontal CPU x6 y Firefox, token 200 sin llamada assurance, refresh/logout/offline/background, instrumentación sensible safe, E2E read-only. No reducir matriz, ocultar 401 o incrementar timeout por conveniencia.
- **Evidencia:** Supabase QA 24h: perfil 223 × 200 y 1 × 401 el 10/10 a las 14:39:44Z; token y assurance 200 en solicitudes que sí alcanzaron el servidor. Sin inferir causa de solicitudes ausentes.
- **Límites:** no tocar PROD ni usuarios reales; broker QA sintético de certificación, no activar ingest wearable. Issue #821 documentado.

## Archivo histórico · Prescripción inteligente y métricas por ejercicio · PR #803
- **Actualización:** #803 MERGED Canary (SHA `43c5352ff9e48dcd7b1cf7451c4e3dd2938ca6ce`). Los siguientes checks reflejan el estado del 08/10 y **no** deben tratarse como tareas aún abiertas sin revalidación en GitHub/QA/LIVE.

- [x] Motor de siete perfiles `strength/isometric/endurance/intervals/carry/mobility/power`, UX contextual para Coach/Cliente y selector Admin implementados en PR #803.
- [x] Planificación, registro de resultados, correcciones, circuitos, copia de sesiones y plantillas tienen cobertura automatizada específica; no inferir con ello que la interacción productiva ya está certificada.
- [x] Backend PROD y QA ya cuentan con las tablas y RPC versionadas (PROD: 26 perfiles; QA: 25 por diferencia de catálogo). RLS activo, grants mínimos y paridad de función verificados. No ejecutar migraciones dos veces.
- [ ] Reconciliar los commits concurrentes de Canary, mantener los lotes de imágenes aprobadas, cerrar `Session QA isolated/browser-live-workout` y ejecutar controles sobre el SHA final.
- [ ] Completar documentación de trazabilidad, pasar PR #803 a ready y fusionar respetando ruleset.
- [ ] Certificar Canary exacto y smoke autenticado Coach/Cliente/Admin en móvil, tablet y desktop.
- [ ] Promover a LIVE mediante workflow autorizado y confirmar SHA, deployment, login y caso real Carrera suave, sin confundir backend desplegado con interfaz LIVE.
- [ ] Siguiente macro-WIP: catálogo de carrera y ciclismo por modalidades, con deduplicación, variantes y gestión Admin.


Checkpoint: 2026-10-08. Estado verificable: GitHub Actions/Cloudflare y `docs/PRODUCTION_STATE.md`.

## MACRO-WIP ACTIVO · Coach Operativo 360 — Planificación fiable hasta LIVE

- **Producción y Canary:** PR #799 integrado en source `f25201d5847b2aa66e9d6ae04736b73f4f400764`; Canary post-merge 13/13 SUCCESS y Production Promotion `37774677595` SUCCESS. Deployment exacto `7adc9f72-87d9-4746-9531-f200efaa2b85`, rollback `6a6eabef-c3fc-41ca-b4c0-846eea6d8c22`.
- **#795–#799 cerrados en LIVE:** continuidad, contexto de sesión, preparación independiente, feedback fiel y comparación planificado/registrado con evidencia real por serie.
- **PR #800 abierto, fuera de LIVE:** selección de ciclo por vigencia civil en Santiago (sin tomar el primer registro), aislamiento Cliente, recuperación del perfil vigente con duración confirmada, rechazo de campos agrupados no permitidos y vista de planificación consistente. La edición histórica no se elimina.
- **Cierre obligatorio:** suite Node/regresión, integración visual y autenticada, controles protegidos, merge Canary, Canary Exact Deploy, 100% post-merge GREEN, Production Promotion exacta, identidad runtime LIVE, rollback preservado y documentación actualizada. No cerrar el bloque en Canary.

## Referencia histórica · Estado anterior a PR #799

- **LIVE y Canary actuales:** `ade3de994e2e32f086bdc163d204599fb0a0a39b` (PR #798), Canary Exact Deploy, 12/12 workflows post-merge y Production Promotion `37770746465` SUCCESS (31/31), deployment `6a6eabef-c3fc-41ca-b4c0-846eea6d8c22`, rollback `0e540a4e-b16a-4980-b17c-b6a862f5d878`.
- **Completado:** #795 continuidad, #796 cita/sesión exacta, #797 copia independiente, #798 cierre con feedback fiel y prescripción opcional sin inventar valores. Todos publicados.
- **Siguiente tramo PR #799 (DRAFT):** evidencia planificado/registrado por ocurrencia, snapshot histórico, omisiones confirmadas, sustituciones y series añadidas; vista de Coach desplegable y responsive. Cambios solo read-only UI, pruebas y traducciones. Integración/publicación pendiente de gates completos.

- LIVE y Canary certificados: `56c485fcfa5c3f331161748111df94f4a74d4cc1`, PR #797. Canary Exact Deploy `37727148903`, 12/12 workflows post-merge y Production Promotion `37728220397`: SUCCESS.
- Deployment productivo exacto `0e540a4e-b16a-4980-b17c-b6a862f5d878`; rollback previsto `9bac834a-f0b2-4796-9237-1fa2a62c4c68`.
- Coach: PR #795 continuidad de borradores/ejecución, #796 contexto exacto de cita y #797 copia segura de sesión preparada: todo publicado.
- Bloque de cierre de feedback #798 cerrado en producción. El desarrollo activo es la comparación read-only #799; no alterar ni automatizar decisiones ya registradas.
- Cierre requerido para #799: pruebas unitarias, navegador multidispositivo, revisión de regresiones, integración protegida, Canary exacto y promoción certificada a LIVE.


- Source **PROD y Canary** `d2ab5a4f405ce6e6ace128c593bd37973b9b53b8`, PR #796 fusionado y certificado. Canary Exact Deploy `37724506133` SUCCESS, Device Gate intento 2 `37724506170` SUCCESS, promoción PROD `37726210527` SUCCESS (deployment `9bac834a-f0b2-4796-9237-1fa2a62c4c68`; rollback `8e1c0c01-4a6f-4cf4-9947-23f5520721aa`).
- Recorrido: ficha → planificación → preparación → ejecución → cierre → seguimiento → siguiente sesión, consolidando módulos existentes.
- Tramo certificado en LIVE: sesión exacta de cita/última ejecución, contexto de agenda en curso, estados canónicos y feedback por fecha efectiva de cierre. 13/13 workflows post-merge GREEN; rollback reservado, no ejecutado.
- PR #797 terminó certificado en LIVE: sesión contextual copiada de manera independiente; publicación y visibilidad verificadas antes de iniciar, con pruebas touch/teclado y suites completas.
- Después consolidar ergonomía de planificación, sesión real, cierre y continuidad; el macro-WIP no queda terminado por publicar estos dos tramos.
- Referencia de interacción: `DESIGN.md` y componentes actuales; preservar tokens, jerarquía y controles nativos. Guía Refero de formularios/focus/touch: acción explícita, contexto estable, sin nuevo panel ni métricas duplicadas.
- Sin cambios en Supabase, roles, RLS, Command Bus ni Media Factory.

## WIP CERRADO · Coach Operativo 360 — Continuidad de planificación y sesión

- PR #795, base `bb9f2f56810e83a908257651aa19b5f69f4efe1a` (source de Canary/PROD certificado mediante promotion `37718656193`).
- Alcance deliberado: reforzar una sola operación Coach existente, no duplicar fichas, editor de planificación, ejecución, cierre, seguimiento ni controles Admin.
- Corrección publicada: al cambiar entre clientes/planes/ejecuciones durante el debounce, conservar y confirmar cada borrador con su propietario real; no sustituir el contexto pendiente por el nuevo.
- Inicio de sesión: impedir carreras entre acceso automático desde shell y CTA explícito; bloquear salida duplicada o simultánea a una mutación.
- Tests: cambio rápido entre dos borradores, flush forzado, checkpoints de series entre dos clientes, inicios concurrentes y salida de sesión bajo carga.
- Cerrado en PROD mediante promoción `37722367430` SUCCESS, source `366feb554c7922e06e4e124094e4bae043ae1efe`; identidad/runtime LIVE, Chromium, auditoría read-only y rollback certificados por el workflow.

## WIP CERRADO · Entrenamiento Operativo 360 · núcleo canónico

- [x] PR #726 mergeado en Canary; SHA certificado `1391805fd36fd40e1624e9f06ea378ec37719eb1`.
- [x] Canary post-merge certificado con CI, Data Safety, Continuous Audit, QA Real Write, Session QA, Client Interaction, Device Experience, WebAuthn y Canary Exact Deploy.
- [x] PROD promovido mediante Production Promotion `37307405924`: SUCCESS, rollback no requerido.
- [x] Una sola frontera moderna de mutación de entrenamiento mediante Command Bus.
- [x] Servicio activo requerido para crear/reactivar trabajo; progreso de ejecución ya iniciada no queda atrapado.
- [x] Journals canónicos read-only para authenticated y RLS preservado.
- [x] Prescripción ≠ observación; objetivo planificado no inventa RPE/RIR.
- [x] Ruleset `Protect Canary` activo con required checks estrictos `validate` + `canary-policy-gate`.

## WIP CERRADO · Experiencia Guiada 360 · PR #727

- [x] Coach Live autocompleta solo lo seguro, preserva trabajo humano y lleva al dato humano pendiente.
- [x] Planificación reutiliza memoria confirmada de ejercicio como borrador revisable; RPE/RIR observados no se inventan.
- [x] Admin alta/edición usa campos contextuales, borrador y foco al primer dato necesario.
- [x] Onboarding/continuidad evita pedir de nuevo lo conocido y oculta lo que no aplica.
- [x] Merge SHA `bb41367341604babf018e1ea4774c368673e1189`; promoción PROD #314 SUCCESS.

## WIP CERRADO · UX/Autocompletado Global 360 · PR #728

- [x] Dato confirmado → puede proponerse; desconocido → permanece vacío; edición humana → prevalece.
- [x] Planificación usa ciclo → IRI → perfil confirmado sin defaults profesionales inventados.
- [x] Agenda reutiliza modalidad/duración/dirección confirmadas y deja de autocompletar tras edición manual.
- [x] Admin/Onboarding/Engagement/Comunicación/Biblioteca/Informes comparten progreso guiado idempotente.
- [x] Merge SHA `56421d74fa52b08a949c34ef6c016162882d217b`; Canary Exact Deploy y gates UX post-merge SUCCESS.
- [x] Production Promotion #315, run `37332004338`: SUCCESS; rollback no requerido.

## WIP INTEGRADO · Interaction Reliability 360 · PR #729

- [x] Hardening global de autofill/focus/caret/select para formularios autenticados, sin degradar el contrato Auth específico.
- [x] Scroll seguro de controles enfocados frente a topbar, teclado virtual, navegación inferior y safe areas.
- [x] Overlays/modales con overscroll contenido, touch momentum y scroll estable.
- [x] PWA instalada: tablet landscape añadida a la matriz N-1 → N.
- [x] Device Policy reconciliada con Admin/Coach autenticado + WebAuthn recurrente en Canary.
- [x] Admin Matrix Chromium/WebKit/Firefox + desktop/tablet portrait/tablet landscape/mobile GREEN.
- [x] Pre-merge: CI, Fast Lane, Continuous Audit, Device Experience, Client Interaction, evidencia visual y WebAuthn GREEN.
- [x] Merge exacto PR #729 → `744fe36112ff1c61e3b61772f3c74943edee08f2`; `canary/rc74-4` verificado en ese SHA.
- [x] Canary Exact Deploy #172 (`37341609208`) SUCCESS sobre `744fe361...`; gates post-merge de interacción y autenticación GREEN.

## WIP CERRADO · Personas + IRI real en terreno + Solo IRI

PR #678 cerrado sobre source funcional `44f95a7905df63d5b7b69f798080e20790340abe`.

- [x] Lifecycle canónico `iri_only`, alta sin frecuencia de entrenamiento, Coach y acceso conservados.
- [x] Personas/filtro/conversión; Solo IRI excluido de cartera, capacidad, renovaciones y alertas de entrenamiento.
- [x] Protocolos reales de terreno + presets + validez separada de normas/comparabilidad + informe baseline independiente.
- [x] QA transaccional sin residuos: alta/replay, consentimiento físico, `IRI_COMPLETAR` por RPC público, persistencia typed/domain, conversión conservando la misma persona y el mismo IRI inicial.
- [x] Suite oficial offline: 3.098 PASS, 1 SKIP, 0 FAIL en el checkpoint funcional; regresiones adicionales y workflows posteriores verdes.
- [x] 12 specs nuevas locales Chromium 141 y matrices posteriores desktop/tablet/móvil.
- [x] Validación final del comando cinta 3 min y variables FC YMCA/adaptado corregidas.
- [x] Head PR final: 10/10 workflows SUCCESS.
- [x] Merge SHA: 14/14 workflows de integración SUCCESS.
- [x] Canary Exact Deploy `37071775508`: SUCCESS.
- [x] Migración PROD `client_lifecycle_iri_only_v1` aplicada y postcheck de constraint/default/ACL correcto; 0 fixtures `iri_only` residuales.
- [x] Promoción PROD `37073343426`: SUCCESS; deployment exacto `116ab848-6b64-4edc-b57c-7e853965a85d`.
- [x] LIVE: source `44f95a7905df63d5b7b69f798080e20790340abe`, runtime PROD, Auth assets, Chromium interactivo y auditoría read-only certificados.
- [ ] Métricas comerciales separadas de IRI realizados, conversiones e ingresos: mantener como trabajo posterior; no inferir ingreso por lifecycle ni por completar evaluación.

Criterio de cierre: el write path completo se certificó con datos sintéticos y ROLLBACK en QA; PROD se validó sin crear datos de salud ficticios. IRI inicial permanece separado de seguimiento/evolución.

### Evidencia PubMed revisada durante #672 · pendiente de decisión de producto

No convertir estos candidatos en requisitos ni baremos sin decisión explícita y protocolo/versionado exactos.

- **Capacidad de esfuerzo**
  - 1MSTS: revisión sistemática de propiedades clinimétricas, PMID `30489442`; referencias chilenas 18–80 años, PMID `39879255`.
  - YMCA 3-Min Step: mantener como protocolo distinto cuando se ejecute exactamente; revisión de tests de campo en adultos PMID `34442050`; estudio de validez en adultos jóvenes PMID `32328445`.
  - 6-Minute Walk Test: candidato opcional cuando exista espacio; validez de campo en adultos PMID `29851229` / `40148739`; referencias chilenas 20–80 años PMID `21249280`.
  - Chester Step Test: candidato de seguimiento aeróbico; revisión de step tests PMID `26670455`, pero la estimación de VO2 requiere cautela y práctica/familiarización.
- **Movilidad**
  - Weight-Bearing Lunge: mantener; revisión sistemática de fiabilidad/MDC PMID `25704110`.
  - Back-Saver / sit-and-reach: revisar sustitución; la revisión de validez en adultos PMID `34442050` no lo respalda como medida válida conjunta de isquios + región lumbar.
  - Active Knee Extension o Straight-Leg Raise: candidatos para isquios; excelente fiabilidad en adultos con déficit de flexibilidad, PMID `25364856`.
  - Thomas modificado: mantener sólo con control pélvico estandarizado; sin ese control presenta mala validez, PMID `27602291`.
  - Rotación de cadera: considerar medición cuantitativa estandarizada en lugar de observación cualitativa; la posición no debe intercambiarse entre seguimientos (PMID `29364046`).
- **Fuerza / función**
  - 30-s Chair Stand: mantener; referencias chilenas 18–80 años PMID `40526861`.
  - Handgrip: candidato opcional si se dispone de dinamómetro; revisión de propiedades de medida PMID `31730754`.
  - Biering–Sørensen: mantener opcional con equipo compatible; meta-análisis de fiabilidad PMID `32365490`.
  - Prone bridge/plancha: útil como resistencia del tronco, no como diagnóstico de «estabilidad»; PMID `29861239` / `28544083`.
- **Balance / control neuromuscular**
  - SEBT/Y-Balance: candidato opcional si aporta una decisión real; revisión de fiabilidad PMID `31598406` y meta-análisis PMID `34631241`.
  - No usar FMS como predictor individual de lesión: revisión/meta-análisis PMID `26502447`.

Estado: **evidencia recopilada, sin incorporación de nuevos tests al producto**. Primero decidir qué dominios justifican el tiempo de evaluación y qué resultado cambia realmente una decisión del Coach.

## P0 · guardrails permanentes

- [ ] Mantener P0=0 en auth, WebAuthn, roles, RLS, cross-tenant, integridad y disponibilidad.
- [ ] Nunca hacer pruebas destructivas con usuarios/datos reales.
- [ ] Ante P0 LIVE: hotfix mínimo desde identidad LIVE exacta.
- [x] P0 focus/input/select corregido y protegido por matrices autenticadas, Admin y Device.
- [x] Reentrada background/online refresca sesión sin rehidratar ni perder foco.
- [x] Refresh token revocado termina sesión sin bucles de reintento; red/timeout permanece recuperable.

## P1 · release / Auth

- [x] Recuperar proyecto Cloudflare productivo exacto y rollback.
- [x] Mantener promoción por SHA exacto y fail-closed.
- [x] Corregir `site_url` PROD a `https://app.iberfit.cl/`.
- [x] Cerrar signup público y elevar mínimo de contraseña a 8.
- [x] Añadir contrato de Auth Hosted readiness.
- [x] Evitar interferencia/cancelación entre suites QA autenticadas compartidas.
- [x] SMTP transaccional Resend operativo con SPF/DKIM/DMARC.
- [x] 13 plantillas Hosted Auth sincronizadas y verificadas.
- [x] OTP email real + recovery real certificados.
- [x] Reauthentication de cambio de contraseña activa.
- [x] Logout normal local por dispositivo; revocación global explícita y confirmada.
- [x] WebAuthn QA alineado con PROD y recertificado.
- [x] OTP resend conserva la pantalla; expiry/replay/rate-limit/mala conexión diferenciados y protegidos.
- [x] Edge de invitación QA/PROD convergida a una fuente canónica sensible al proyecto.
- [x] QA invite Edge valida bearer internamente y rechaza Coach / token inválido en red.
- [x] Admin puede reintentar invitaciones fallidas sin recrear cliente ni duplicar identidad.
- [ ] Certificar E2E positivo real de invitación/reenvío con una cuenta Admin QA autenticada y assurance privilegiada.
- [ ] Recertificar el lote Auth completo inmediatamente antes de próxima promoción PROD.

## P1 · gobernanza

- [x] `canary/rc74-4` protegido mediante ruleset `Protect Canary`, enforcement activo y required checks estrictos.
- [x] Mantener documentación STATE/BACKLOG alineada con SHA real.
- [ ] Retirar/rehacer PRs abiertos obsoletos con base antigua antes de reutilizarlos.

## P1 · experiencia por dispositivo / rol

- [x] Cliente QA real desktop/tablet/móvil.
- [x] Coach autenticado + WebAuthn representativo en Device Gate.
- [x] Admin sintético y PWA/update matrix certificados.
- [x] Focus/input/select P0 corregido en flujos previamente certificados.
- [ ] **En curso en Interaction Reliability 360:** hardening global de focus/autofill/password/select y recertificación por navegador/dispositivo.
- [x] Acciones Coach de un paso portadas sobre Canary certificado.
- [x] Admin autenticado QA real recurrente + WebAuthn en desktop, tablet portrait, tablet landscape y móvil mediante workflow dedicado de Canary.
- [ ] **En curso:** modal/scroll largo/teclado virtual/focus y surfaces con scroll propio; Admin real recurrente ya está GREEN.
- [ ] Recertificar alta/edición/baja controlada de Cliente y Coach con identidad Admin QA real y sin freezes.

## P1 · producto / entrenamiento

- [ ] **Preparar próxima sesión**: IRI inicial separado de evolución + plan + última carga + feedback + dolor/recuperación + adherencia + pendientes; Coach confirma.
- [ ] **Action Outcome Tracking**: señal, decisión Coach, intervención y outcome.
- [ ] **Seguimiento longitudinal**: progreso y reevaluaciones sin mezclar con el Diagnóstico IRI inicial.
- [ ] Sesión Coach ultrarrápida: ejercicios, variantes, series, repeticiones, carga, descanso, alternativas, biseries/triseries/circuitos/AMRAP/Tabata y feedback.
- [ ] **Reactivación asistida** ante caída de adherencia.
- [ ] **Hoy contextual** con una próxima acción útil para Cliente.
- [ ] Integrar/rehacer sobre Canary actual la mejora de ventanas 4/8/12/Todo de evolución por ejercicio; PR #444 está obsoleto y no es mergeable.

## P1 · seguridad / backend

- [x] Revisados los 2 SECURITY DEFINER ejecutables por anon: catálogo/media públicos, lectura acotada y deliberada.
- [x] Revisados RPC Admin críticos: privileged assurance + rol + organización + scope antes de mutar.
- [x] SECURITY DEFINER auditados por intención en QA/PROD; PR #730 promovido. Migración PROD `20261005173632_security_backend_acl_hardening_v1`; authenticated SECURITY DEFINER 55→52, RPC canónicas intactas.
- [x] RLS auditado: 0 tablas públicas sin RLS; tablas con RLS y 0 policies tienen 0 grants para `anon/authenticated`, por diseño fuera de Data API.
- [x] FKs sin índice evaluadas contra cardinalidad, consultas reales e `EXPLAIN`; no se justifica añadir índices hoy. Reevaluar por crecimiento + hot path + plan/coste real.
- [x] Promotion #316 (`37349796344`) SUCCESS: LIVE `70dfbdc5...`, deployment `75ab5fa1-eb8a-4069-ab65-ddbc3649285b`, rollback `14486b12-8e68-47de-8212-921573328ff4`.
- [ ] Leaked password protection: evaluada por el workflow productivo; sigue no disponible en el plan actual. No forzar upgrade sin decisión de coste/operación.

## P1 · negocio / escalabilidad

- [ ] Funnel lead -> conversación -> IRI -> cliente -> plan -> primera sesión -> 30/90/180.
- [ ] Instrumentar reactivación, referral y revenue.
- [ ] Medir minutos Coach/cliente/semana.
- [ ] Medir clientes activos/Coach, ocupación, capacidad y margen/hora por modalidad.
- [ ] Cohortes de adherencia/retención y outcome de intervenciones.

## P2 · UX / visual / rendimiento

- [ ] Unificar “requiere atención / siguiente acción” entre Cliente, Coach y Admin.
- [ ] Progreso longitudinal con más jerarquía que tarjetas aisladas.
- [ ] Menos contenedores; más espacio y tipografía sin perder densidad útil.
- [ ] Empty states siempre accionables.
- [ ] Gráficas responsive semánticas: móvil resume, desktop explora.
- [ ] Core Web Vitals / presupuesto por dispositivo.
- [ ] Auditoría manual de contraste, focus, teclado, lector y touch targets.
- [ ] Medir arranque, auth bootstrap y navegación.
- [ ] Mantener observabilidad sin exposición de datos.

## Siguientes 5 acciones

1. Revisión funcional completa del IRI cerrado: opciones, protocolos, estados, persistencia, roles, informes, conversión y límites; validar producto antes de abrir otro gran WIP.
2. Corregir sistémicamente la regresión visual de inputs focus/autofill/password y certificar login + formularios críticos en desktop/tablet/móvil.
3. Admin QA real autenticado desktop/tablet/móvil + E2E positivo de invitación/reenvío y alta/edición/baja controlada sin freezes.
4. Motor Coach: preparar próxima sesión + ejecución ultrarrápida + Action Outcome Tracking + seguimiento longitudinal separado del IRI inicial.
5. Cerrar seguridad/backend restante por intención y EXPLAIN, y después continuar negocio/retención/cliente contextual.

No abrir el siguiente gran WIP de producto hasta completar la revisión funcional del IRI y el fix visual inmediato solicitado.
