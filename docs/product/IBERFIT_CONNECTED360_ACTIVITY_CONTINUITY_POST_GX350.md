# Connected360 — historial deportivo automático (POST-GX350)
Estado: implementación parcial en PR #1477; no es una certificación física ni un anuncio de disponibilidad productiva.

## Objetivo de producto
Una autorización explícita y revocable por categoría; al abrir o retomar IBERFIT se importan automáticamente las actividades disponibles desde el móvil y sus fuentes autorizadas. Mostrar cada actividad, no únicamente un contador. Permitir al Coach consultar evidencia externa pertinente sin convertirla en ejecución de una prescripción ni adherencia confirmada. Evitar duplicar Connected360, las colecciones de entrenamiento, las tablas de consentimiento o los procesos de sincronización.

## Verificado en código (base b726e818)
- Android nativo y web: V46/V47, consentimiento remoto por generación, permisos del SO, sincronización foreground y resumen propietario con límites de 7 días/10 actividades. Hay controles de activación de servidor; no se presupone que estén habilitados.
- La lectura actual de sesiones usa Health Connect y agrega métricas de la misma fuente. Su identidad opaca ya soporta idempotencia por registro. No verifica el reloj físico y no deduplica automáticamente una actividad replicada por dos aplicaciones distintas.
- Apple dispone de infraestructura HealthKit y QA; la escritura productiva de sesiones externas iOS no está acreditada. Las fuentes OAuth directas no están certificadas.
- La aplicación web por sí sola no tiene acceso a HealthKit ni Health Connect; necesita un host nativo autorizado o conexión cloud certificada.

## Cambio incluido
Detalle de las actividades en la misma vista y lectura de Connected360 existente: disciplina, fecha, duración, distancia disponible, origen y límites explícitos. Sin peticiones ni tablas adicionales. Android prioriza la página más reciente y filtra entrenamientos incompletos/futuros antes del límite de lote. Se preservan los límites, permisos y protocolos de ingestión.

## Pendientes de implementación y aceptación obligatoria
1. Adquisición incremental paginada: carga inicial limitada a permisos efectivos (Android normalmente hasta 30 días previos a la autorización), cursor por propietario/fuente/grant, recuperación de páginas, acuse duradero antes de avanzar, actualizaciones y borrados de fuente. Presupuesto Free acotado, sin polling continuo ni subir GPS crudo. No presentar el límite de lote como historial completo. Ninguna ampliación de scope implícita.
2. Read model paginado sobre los datos existentes, histórico desde cualquier dispositivo con sesión válida, no solo el host nativo. Coach: proyección mínima por asignación y consentimiento específico para compartir datos de salud; Admin: estado operativo, no datos sensibles por defecto. RLS, revocación y borrado verificados antes de habilitar lectura.
3. Métricas adicionales por disciplina con permisos y contratos independientes cuando proceda: distancia, ritmo, potencia, cadencia, natación, intervalos y segmentos si la fuente realmente los entrega. Nada de inventar ejercicios, cargas, series, calorías o identidad de reloj. No duplicar una misma sesión al llegar por Health Connect/HealthKit/Strava; resolver reconciliación mediante identificador de fuente o enlace explícito, no borrar coincidencias aproximadas.
4. iOS: HKWorkout + consultas incrementales/ancladas, cambios y revocación, host firmado; background solo con entitlement y permisos aplicables. Android: lectura foreground primero; background posterior cuando soporte, permisos y presupuesto estén certificados. No prometer sincronización instantánea con aplicación cerrada.
5. Aceptación física: Android e iOS con actividad creada en reloj y sincronizada al teléfono; primer permiso, entrada, retorno, offline/online, 11+ registros, más de una página, correcciones/borrado, dos fuentes que replican una actividad, cambio de cuenta y revocación concurrente. Verificar historial Cliente/Coach, aislamiento y deduplicación, sin modificar IRI ni el historial de ejecuciones IBERFIT. No habilitar ni anunciar compatibilidad antes de esta evidencia.

Referencias oficiales:
- https://developer.android.com/health-and-fitness/health-connect/read-data
- https://developer.apple.com/documentation/healthkit/hkanchoredobjectquery
- https://developer.apple.com/documentation/healthkit/executing-observer-queries

## Ampliación de lote (siguiente commit)
El contrato de escritura productivo V46 admite 20 observaciones por lote (verificado mediante metadatos SQL, sin leer datos de salud). El canal nativo firmado y el transporte aceptan ese límite mediante petición explícita; el protocolo anterior y QA conservan diez. Se conserva la ventana de siete días, el límite de tamaño del mensaje, el presupuesto de lectura nativa y todas las comprobaciones de consentimiento. La consulta visible continúa mostrando un máximo de diez; esta ampliación no constituye adquisición histórica completa ni certificación física. Próximo paso: paginación con continuidad tras ACK y un read model de historial, sin duplicar tablas.

## Consulta multidispositivo sin nueva API
Se reutiliza la misma consulta de resumen propietario V46 y su presentación en el navegador productivo del Cliente, bajo petición expresa en Dispositivos. No concede permisos nativos, no llama a la API de escritura ni añade consultas de login. En el host Android se conserva la lectura automática. Se invalidan respuestas anteriores y se retiran los datos visibles al desconectar/borrar la fuente, cerrar la sesión o desmontar el controlador. El histórico visible continúa limitado a diez registros de siete días hasta la certificación de la consulta paginada. Sin cambios SQL ni ampliación de acceso Coach/Admin.

## Adquisición paginada inicial y continuidad por ACK
La extensión compatible del canal V46 admite una ventana inicial de hasta 30 días (sin ampliar los permisos históricos del SO) y después ventanas recientes de siete días. Una página de hasta 20 observaciones por ciclo foreground, intervalo fijo y continuación oficial Health Connect. El token del SO permanece en memoria nativa; el navegador recibe únicamente un identificador aleatorio temporal. La continuidad queda acotada al propietario/grant/cursor de revocación y las categorías solicitadas; avanza después del ACK íntegro de escritura (o tras comprobación de consentimiento para una página vacía). Si la versión nativa no soporta la extensión conserva el comportamiento previo. Reinicio de proceso/documento, expiración o cambio de permisos obliga a reconciliar desde el inicio; las escrituras existentes son idempotentes por registro. No es todavía un cursor duradero ni un feed de cambios: quedan la recuperación tras cierre completo, las correcciones y borrados de origen, la consulta paginada de servidor y la certificación física. Referencia: https://developer.android.com/health-and-fitness/health-connect/read-data y https://developer.android.com/health-and-fitness/health-connect/sync-data.

## Recuperación eficiente sin consultas diarias repetidas
La primera página conserva las mediciones diarias autorizadas. Las continuaciones de ejercicio con ACK previo no vuelven a leer rangos diarios de frecuencia cardíaca, pasos, sueño ni FC de reposo; la FC de cada ejercicio sigue su permiso específico. Un sobre de continuación con métricas diarias repetidas se rechaza antes de escribir. Un replay de una página sin inserciones ni actualizaciones no rehace la hidratación completa; la vista de resumen conserva su lectura protegida. En páginas vacías con continuación el mensaje indica recuperación en curso, no datos guardados. Sin cambio de API, tabla, permiso o frecuencia periódica.

## Recuperación acelerada sin nuevo polling
El scheduler existente puede procesar hasta tres páginas consecutivas (hasta 60 actividades por ciclo), siempre de una en una y solo después de la respuesta válida de cada página. Antes de iniciar una continuación comprueba propietario, sesión activa, conectividad, visibilidad, mutación de privacidad y presupuesto de inicio de 45 segundos. Cada operación en curso conserva su timeout propio; no es un plazo total de 45 segundos. Si hay fallo o límite, queda pendiente el cursor confirmado y se reanuda en otro ciclo. No se añade ningún temporizador ni lectura en background; se mantiene la cadencia normal. La desconexión y el borrado invalidan también el scheduler foreground. Regresión con reloj sintético, cancelación, fallo y límite de páginas.

## Actividades en Hoy y Mi actividad
Se reutiliza el único resumen V46 propietario y su presentación existente. Hoy muestra hasta tres observaciones recientes y Actividad hasta diez, sin añadir otra lista en el dispositivo. Lectura no bloqueante al montar la ruta visible, coalescencia de solicitudes y reutilización temporal de hasta 15 segundos en memoria únicamente para reemplazos de la vista; tras ACK nativo, cambio de cuenta, desconexión, borrado, ocultación o pérdida de red se retira la respuesta anterior. No es una consulta de Coach ni un historial completo; no se modifica el IRI, las sesiones confirmadas o sus métricas de adherencia.

## Continuidad longitudinal de mediciones diarias
El proyector V47 ya no sobrescribe categorías medidas con una observación anterior o de igual timestamp contradictorio. Una observación anterior del mismo día únicamente puede completar categorías ausentes, sin actualizar la fecha de adquisición. Se mantienen los últimos siete registros históricos disponibles además de las mediciones recientes, sin incorporarlos a promedios actuales ni alterar IRI o adherencia. Actividad conserva ambos bloques también cuando no hay servicio de entrenamiento activo. El acceso profesional a actividades deportivas individuales sigue pendiente: el resumen V46 es propietario y no se reutilizará fuera de su autorización. No se han cambiado RPC, permisos, esquema ni datos productivos.

## Evolución y acceso independiente del servicio
La ruta Cliente Evolución utiliza el mismo resumen propietario V46 para mostrar el último registro disponible por deporte (hasta diez observaciones de siete días), sin inflar recuentos por observaciones solapadas, sumar tiempos/distancias ni calcular adherencia. Mi actividad conserva el acceso incluso sin servicio activo. Hoy y Evolución ocultan el bloque vacío; Mi actividad mantiene el estado y reintento explícitos. Se rechazan fechas civiles imposibles y horas fuera de rango. No es un historial completo ni una consulta profesional; se conservan los límites y permisos existentes.

## Siguiente contrato de historial y acceso profesional
Metadatos PROD verificados: `m26_wearable_exercise_evidence_v46` tiene RLS forzada, índice `(client_id, observed_started_at DESC)` y unicidad `(owner_user_id,client_id,provider,source_record_key)`. No hay política de SELECT autenticado en dicha tabla; no abrir REST directo. Reutilizar almacenamiento existente mediante lectura paginada con orden estable por fecha/ID y límite explícito, comprobación propietario y cursor, proyección mínima. Para Coach se requiere asignación activa y consentimiento específico comprobable; no interpretar el grant de ingestión como autorización de compartir. No crear nueva migración sin CLI y certificación de restauración; no se han aplicado cambios a PROD. Apple: ampliación QA local HKWorkout, no conexión productiva.

## Frecuencia cardíaca media por entrenamiento
Android V46 ya ingiere `avgBpm`/`heart_rate_avg` y requiere el scope `generalHeartRate` además de `exerciseSessions`. El resumen propietario actual solo devuelve el recuento de muestras: falta incorporar `avgBpm` a la lectura de servidor con su consentimiento vigente; no abrir tablas ni inferir medias. El presentador acepta opcionalmente esa media si es numérica, válida y respaldada por muestras. Apple QA permite una selección separada para FC media, ligada al permiso local de una lectura; usa exclusivamente estadísticas asociadas al HKWorkout, no consultas de pulso diario/reposo ni nuevas peticiones. No se envía a servidor. Ausencia de datos o autorización no se convierte en cero. Pendiente certificación Xcode, física y contrato de consulta productivo.

## Cierre funcional prioritario — criterio de aceptación del 29/11/2026
Resultado solicitado: una persona vincula su dispositivo una sola vez (consentimiento explícito), sale a correr sin abrir IBERFIT, vuelve a abrir IBERFIT y la actividad aparece automáticamente en Hoy/Mi actividad/Evolución sin importar un archivo ni pulsar sincronizar. El Coach asignado debe poder ver la actividad individual con permiso específico; las tendencias y los informes autorizados reutilizan la misma evidencia, sin duplicar sesiones ni alterar el IRI o la adherencia canónica. Conservar historial más allá de siete días.

- Android: host Release, Health Connect y sincronización foreground existentes. El ACK de persistencia debe invalidar el resumen aunque no haya vista montada o falle el refresco global; este candidato corrige ese caso. Certificar teléfono y actividad real, reapertura, reintento tras red interrumpida, duplicación cero, cambio de cuenta y revocación; la prueba de emulador no sustituye el dispositivo.
- Apple: el puente disponible sigue siendo DEBUG Canary con aprobación local de una lectura. V53–58 son candidatos, y el coordinador de ingestión no está montado como sincronización productiva. Falta host firmado productivo con entitlement HealthKit, autorización local y servidor independientes, asociación segura del consentimiento al titular y cancelación al cambiar sesión; conectar el coordinador con la apertura/foreground, recuperación incremental y lectura propietario. No usar el canal DEBUG como release ni presentar la PWA sola como acceso a HealthKit. Validar iPhone/Apple Watch físicos.
- Coach: semanal por fechas/deportes y longitudinal minimizado no equivalen a detalle individual. No ampliar el alcance de los consentimientos existentes. Falta contrato de detalle con autorización expresa y pruebas de aislamiento, revocación y persistencia, además de publicación y descarga protegidas de informes.
- Para cierre: un candidato protegido, Sonar gate aprobado (valor no redondeado), PG17 restaurado, pruebas QA autenticadas autorizadas M43, evidencia física, recuperación integral M44 y checklist GX01–48/Universal22/Elite9. No realizar DDL remoto, datos reales ni despliegue antes de estos controles. Registrar SHA y evidencia de aceptación, no solo CI sintética.

### Recorrido Apple Canary explícito
Panel candidato conecta permiso de servidor, aprobación local independiente, coordinador V54 y consulta propietaria V55. Solo se monta con arnés QA explícito y puente DEBUG exacto; no autoriza ni lee al abrir. Importación expresa con máximo tres páginas por ciclo, aislamiento de cuenta, cancelación y lectura persistida. No es host Release ni demuestra sincronización física. Certificar RPC con fixture autorizado y posteriormente host Release independiente, sin reutilizar aprobación DEBUG como permiso persistente.

### Recuperación de actividad tras ausencia prolongada
Ambos coordinadores reutilizan el intervalo de siete días solo cuando el inicio de la última captura completa confirmada tiene menos de seis días de antigüedad. Ausencias mayores, retroceso del reloj y continuaciones antiguas reinician la recuperación de 30 días, sin polling ni persistencia adicional de identificadores. Los ACK parciales no adelantan la cobertura; las importaciones siguen siendo idempotentes. Límite de recuperación: 30 días; no equivale a cobertura ilimitada ni a certificación física Apple.

### Restorability of the synthetic provider chain

The isolated PG17 provider job now creates a custom-format archive of the
historical V46/V47 fixture, restores it into a separate database, compares
schema digests (including grants/constraints) and known synthetic fixture
row digests, and rechecks the four hosted V46 function fingerprints. V48–V60
installers run only on that restored copy. A second dump/restore precedes
the existing role, consent, provider isolation, selective erasure and
disable/rollback tests. The original baseline must remain unchanged.
Archives remain ephemeral in the disposable runner and contain no real
personal data. This is a synthetic logical restore, not a hosted M44 backup,
full production restoration or certification of actual Auth/Vault/Storage.

The first restored baseline matched synthetic row digests but had four
CHECK-expression rendering changes caused by reparsing associative AND
groups. The comparison recognizes only the four exact observed line pairs
from run 46565128682. All other schema text, grants, constraints and data
remain subject to equality checks; a changed bound or grant is not
normalized. This does not authorize any schema change in hosted QA/PROD.

### Hosted V46 catalog checkpoint — 2026-12-01

HEAD 158: all 14 ordinary workflows passed after Android Maven retry; isolated PG17 restored both V46/V47 and V48–V60 and preserved original baseline. Real QA jobs and promotion remain gated. The read-only `qa/sql/connected360-release-chain/hosted_catalog_preflight.sql` was executed against both hosted projects. QA is `QA_BRIDGE_REQUIRED`; PROD is `V46_CATALOG_MATCH_ONLY`. Both V46 storage tables match columns, constraints and indexes, forced RLS and lack of direct anon/authenticated table grants. QA has two existing cleanup triggers and callable explicit QA grant-extension/import RPCs over that same storage; PROD has the separate four pinned V46 routines and V47 consent/daily tables. Do not replay CREATE TABLE or add duplicate cleanup triggers. A QA-specific compatibility cut must preserve the existing APIs, ensure one cleanup route per event and prove rollback and grant/revocation boundaries on restored catalog before applying DDL. This classification reads metadata only, never authorizes a release or establishes real data/restoration equivalence. No hosted DDL or flag changes.

### Synthetic QA compatibility cut rehearsal

The actual hosted QA function definitions and fingerprints were captured from catalog metadata only. The existing isolated PG17 runner now creates a synthetic observation on the existing V46 tables, rehearses a transactional route switch (no table recreation), temporarily revokes the two legacy QA writer grants including service_role, retains the definitions, and executes the exact V46/V47 historical DDL bodies excluding only their outer BEGIN/COMMIT. It checks storage OIDs/rows, closed release control, one cleanup route per event and denied old/new writers. The entire fixture and rehearsal are rolled back before the ordinary baseline/candidate restore chain. This is not the hosted bridge installer; a real cut still requires exact hosted ACL/trigger/role checks, M44 recovery and explicit QA release authorization. No real data or hosted DDL.

### Full synthetic QA compatibility variant — candidate, CI required

In the same disposable PostgreSQL 17 job, a second baseline is cloned from pristine local V46 staging. The already rehearsed bridge is committed only in that synthetic copy; bounded and seven-day V47 readers are installed, and exact baseline fingerprints rechecked. Both variants reuse the same V48–V60 install/rollback/lifecycle code and each has separate baseline and candidate logical restores. Restore digests now cover every ordinary synthetic table in public/private/auth/gx_test, not only the earlier fixed subset. A distinct legacy synthetic owner carries the pre-cut observation; its original V46 fields must remain byte-equivalent after installation, both restores and role/isolation/disable tests. Legacy writers must remain inaccessible to anon/authenticated/service_role, with one cleanup route per event, and both original baselines must stay unchanged. This is a synthetic CI candidate, not hosted QA installation or M44 production certification. CI results must be read for the exact HEAD.
