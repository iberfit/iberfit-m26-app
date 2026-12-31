# M44 — Certificación independiente de recuperación y promoción segura

## Checkpoint 06 — ensayos de clave Vault y observación temporal

El ensayo nuevo restaura datos de Vault en una instancia PG17 independiente con la clave archivada, sin conexión a Supabase alojado, permisos de red o credenciales de proyecto. Antes de cualquier uso del respaldo real, el CI ejecuta tres contenedores con claves sintéticas para crear ciphertext, autenticar todos los secretos restaurados con la clave correcta y rechazar específicamente el mismo ciphertext con una incorrecta. La igualdad de los compromisos privados es obligatoria y Vault vacío no acredita capacidad. No se imprime clave, digest, valor de secreto, recuento, diagnóstico privado ni ruta. Entrada por stdin, logs de Docker deshabilitados, sistema de archivos de solo lectura, datos/clave temporales en tmpfs y eliminación del contenedor exacto. El ensayo real es opcional, posterior a publicar el artefacto cifrado, preserva el backup si falla y sólo se permite en ejecución protegida que ya restaura el archivo auténtico. No equivale a restauración alojada o certificación integral.

El verificador de evidencia GitHub comprueba la cronología de los pasos existentes sin cambiar la autoridad de la puerta de promoción. Ejecución histórica protegida `52907514982` (replay de metadatos autenticados al 31-12-2026 05:42:09 UTC): 193 s de job; exportación 137 s; cifrado 1 s; restauración y subpruebas 39 s; publicación 3 s; intervalo conservador de edad del snapshot DB al publicar 46–183 s. No mide recuperación del servicio utilizable, cambios perdidos, ausencia de divergencia entre DB y Storage, ni garantiza el próximo desastre. RTO/RPO deben ensayarse con pérdida simulada, restauración desde custodia independiente, cutover aislado, comprobaciones de cada servicio crítico y validación operativa.

La ejecución PG17 sintética de este nuevo candidato y la prueba real con clave archivada aún requieren evidencia remota; no se ha ejecutado backup PROD adicional. El campo de alcance nunca declara recuperación total.

## Checkpoint 05 — candidato Foundation (31-12-2026)

La comprobación de cardinalidad de 13 categorías sigue vigente. El nuevo compromiso privado de las 12 tablas seleccionadas Auth/Storage complementa el compromiso de Vault: se captura en la misma transacción exportada de solo lectura que el censo y el pg_dump; antes de purgar sesiones, se recalcula en el PG17 aislado y se contrastan los recuentos y SHA-256 de filas normalizadas JSONB. Los agregados y censos permanecen exclusivamente en el espacio temporal protegido y en el archivo cifrado. No equivalen a acceso funcional al servicio alojado, integridad byte a byte de tipos JSON originales, recuperación de claves ni restauración de todas las tablas internas de Auth.

La prueba PG17 sintética conserva counts mientras modifica separadamente una fila Auth y una Storage; ambas sustituciones deben fallar y, revertidas, la paridad debe volver a pasar. El guard admite el nuevo componente solo junto con el compromiso Vault y los requisitos de plataforma, sin descalificar formatos históricos autenticados. El informe distingue esta prueba de restauración completa. El caso histórico de ejecución real permanece inalterado. La nueva prueba requiere CI real PG17 y luego un respaldo autorizado en la rama Canary protegida; no se ha ejecutado producción.

## Estado comprobado (16-10-2026 UTC)

El respaldo cifrado M44 de producción fue exportado y restaurado de manera aislada en el run de GitHub Actions `38833678711`, SHA `e0a89cff70794dbd77624fceb42932fca521bb11`. Se verificaron 126 objetos de Storage y el archivo cifrado se transfirió a Drive privado. El SHA-256 del ZIP verificado fue `e60d46bc0973836449d3e3e6ee16be74a7923b18642fca27689414394fbc1f7a`. **No se guardan IDs privados de Drive, tokens o nombres de usuarios/clientes en el repositorio público.**

El backup del workflow usa `pg_dump -Fc --no-owner --no-acl`, y `pg_restore --no-owner --no-acl`. Por ello, el restore correcto **no** acredita por sí mismo propiedad de objetos, GRANT/REVOKE, roles/globales, parámetros Auth alojados, correos/SMTP, claves JWT o un RTO medido. No asumir recuperación integral del proyecto.

## Puerta de copia externa: contrato técnico

`scripts/ops/m44_offsite_recovery_proof.mjs` implementa un verificador exclusivamente de lectura, diseñado para ejecutarse en un contexto servidor autorizado:

1. Comprueba por API de GitHub que el run corresponde al repositorio, workflow y rama exactos, está concluido correctamente y tiene menos de 48 horas.
2. Demuestra que el SHA de ese backup es ancestro del SHA exacto que se propone promocionar: nunca admitir un backup de un repositorio o rama divergente.
3. Comprueba conclusión exitosa de exportación, cifrado, descifrado/restauración aislada, subida cifrada y limpieza.
4. Consulta el digest SHA-256 del artefacto cifrado de Actions.
5. Consulta Drive mediante OAuth autorizado, requiere ZIP no compartido, un único permiso `owner` de la cuenta corporativa, archivo en la carpeta privada esperada y tamaño coherente.
6. **Descarga el ZIP de Drive en streaming** para recalcular SHA-256 y compararlo con el artefacto, sin revelar contenido ni escribir el ZIP en el repositorio.
7. Devuelve evidencia tipada y reconoce explícitamente `platformRecoveryVerified:false` cuando no existe ensayo completo de roles/Auth.

Los datos de GitHub o Drive nunca deben aceptarse de una variable booleana, un objeto autorreferido o un manifiesto editable. Un token inválido o incompleto bloquea; la evidencia no puede producirse desde el frontend.

**Importante:** en este checkpoint NO hay integración operativa de las credenciales privadas de Drive en el workflow protegido; la herramienta rechazó modificar ese límite. La implementación está aislada en PR y **no habilita por sí sola producción**. El gate gestionado existente permanece en funcionamiento y falla cerrado en Supabase Free. No fusionar declarando `PROD READY` sin comprobar efectivamente la llamada al servicio autorizado.

## Recuperación operativa aún no acreditada

- Capture el inventario de roles globales, membresías, propietarios, grants, default privileges, RLS, vistas y `SECURITY DEFINER` **dentro del material cifrado** (sin incluir contraseñas ni volcar datos en logs).
- Ensaye restauración de grants/propiedad con la imagen y componentes compatibles de Supabase, sin alterar PROD.
- Compare huellas de tablas, constraints, índices y políticas de origen y destino; confirme denominadores coherentes, tablas `auth` y metadatos Storage.
- Valide los objetos reales de Storage y la reconstrucción de los buckets/policies.
- Documente restauración de Auth gestionado, configuraciones de correo/dominios y claves operativas a través de un procedimiento de custodia independiente.
- Acredite conservación separada de la clave de cifrado, recuperación desde Drive y una segunda ubicación independiente según RPO/RTO definidos.
- Mantenga rollback de despliegue, tabla de migraciones y operaciones SQL trazables; no use un backup viejo como protección suficiente para escrituras posteriores.
- En cada despliegue o prueba de recuperación, verifique explícitamente el proyecto de destino para **no escribir en PROD** durante el ensayo.

## Evidencia de recuperación: dos niveles que no se deben confundir

**Nivel 1: archivo externo.** La copia puede certificarse como `offsiteBytesVerified=true` cuando el run correcto, las pruebas de descifrado y el ZIP privado descargado coinciden en hash. Esta evidencia sigue siendo útil aunque el proyecto no pueda restaurarse enteramente.

**Nivel 2: recuperación integral de la plataforma.** Solo podrá quedar en verde tras un ensayo adicional que demuestre roles/membresías, propietarios, privilegios/default ACL, políticas RLS, Auth y configuraciones operativas compatibles. Hasta entonces el código deja `platformRecoveryVerified=false` y **la ruta externa rechaza la autorización productiva con `M44_PROD_BACKUP_PLATFORM_RECOVERY_UNVERIFIED`**, aunque las verificaciones del Nivel 1 pasen. Ningún cambio de estado de un PR reemplaza un ensayo técnico.

La ventana de prueba general del archivo es de hasta 48 horas, pero **el preflight de una migración productiva exige un backup externo de menos de 2 horas**. Además, hay que realizar y conservar una copia después de cualquier migración antes de considerar cerrada la ventana de reversión. Si la captura de Storage y PostgreSQL no ocurre en el mismo instante, documentar el punto de consistencia y los cambios concurrentes; no afirmar atomicidad distribuida.

### Particularidades Supabase

De acuerdo con [Supabase, Backup and Restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore), una migración de plataforma exige tratar **roles** de forma diferenciada, y la restauración de Vault hacia un nuevo proyecto debe considerar la clave raíz de cifrado. La [guía de backups](https://supabase.com/docs/guides/platform/backups) recuerda que los ficheros de Storage no forman parte del dump SQL y que las credenciales de roles personalizados deben restablecerse. No guardar claves raíz o contraseñas en texto plano ni en GitHub.

**Criterio de aceptación operativo:** recuperar el respaldo desde Drive y la clave desde custodia independiente en un sandbox; ensayar Auth y sesiones representativas sin datos sensibles en logs; contrastar permisos y RLS con el inventario de origen; comprobar referencia de Storage sin errores; generar informe de certificación de RPO/RTO, versión y SHA. No crear nuevos proyectos Supabase de pago para la prueba.

## Huella de recuperación PostgreSQL / Auth (control P0)

Se incorpora `scripts/ops/m44_platform_recovery_catalog.sql`: consulta **solo de lectura** válida en PostgreSQL 17 que devuelve un único objeto JSON con **doce SHA-256**, sin nombres de clientes, datos de tablas, secretos, funciones fuente ni relaciones de acceso en el resultado. Abarca roles y capacidades de superusuario, membresías, relaciones/propietarios/ACL/RLS, privilegios por defecto, funciones y su código resumido, políticas, triggers, constraints, índices, extensiones, configuración de buckets y migraciones.

`scripts/ops/m44_platform_recovery_compare.mjs` compara esos doce resúmenes entre el origen y **una restauración real aislada**. Rechaza diferencias, digest inválidos, categorías inventadas y el intento de usar la misma ruta como ambos extremos. El comparador emite solamente nombres de categorías distintas; jamás hashes ni datos privados. Su resultado en caso de igualdad es `catalogParity=true`, pero deliberadamente **`platformRecoveryVerified=false`**.

Para el ensayo aislado, capturar el JSON del origen y el destino en archivos temporales de permisos 0600, separados físicamente, mediante `psql -X -A -t -v ON_ERROR_STOP=1 -f scripts/ops/m44_platform_recovery_catalog.sql`. Compararlos con `node scripts/ops/m44_platform_recovery_compare.mjs ORIGEN.json RESTAURADO.json`. El origen solo admite lectura; no se debe enviar una consulta de esta clase contra un destino de producción como si fuera sandbox. Borrar ambos archivos privados tras el ensayo. No almacenar el contenido de catálogos ni contraseñas en el repositorio público.

**Observación del 16/10/2026 (solo lectura):** la consulta se ejecutó en Supabase PROD y QA y produjo diez huellas válidas por entorno (en la versión inicial de la consulta; la versión actual añade constraints e índices). Coincidieron `roles` y `extensions`; difirieron `policies`, `triggers`, `role_memberships`, `function_security`, `migration_history`, `relation_security`, `default_privileges` y `bucket_configuration`. Esto es compatible con el desfase de M44 y las diferencias reales entre entornos; **NO es un ensayo de restauración** y no debe interpretarse como fallo de un restore.

Las huellas son necesarias pero no suficientes: no comprueban contenido de filas ni usuarios, claves de cifrado Vault, configuración alojada Auth, proveedores SMTP, JWT, Edge Functions, RTO/RPO, archivos físicos de Storage ni la procedencia del sandbox. Estos aspectos siguen requiriendo evidencias diferenciadas. El `pg_restore --no-owner --no-acl` canónico puede restablecer tablas sin propietarios ni concesiones originales; por eso una restauración SQL correcta no equivale a conservar el modelo de acceso. La documentación oficial de Supabase describe exportación separada de roles y restauración de elementos gestionados: https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore.

## Promoción

M44 tiene 12 migraciones presentes en QA y ausentes de PROD en este checkpoint. El workflow `production-promote.yml` no ejecuta esas migraciones: exige el esquema **ya aplicado** antes del frontend. No ejecutar una promoción parcial ni omitir esos gates.

Antes de tocar PROD: copia reciente recuperable, validación de integridad por tablas, auditoría de migraciones, plan de reversión, ensayo de roles/permisos y aprobación técnica del estado exacto SHA. Después: validar el mismo SHA en Canary, permisos por rol, informe IRI inicial **separado** de evolución, PDFs, Storage, Edge, clientes reales y recuperación de errores.

**Política:** ningún permiso amplio, `service_role` en navegador ni exención incondicional del gate para salvar un error de despliegue. No son necesarias suscripciones de pago.


### Endurecimiento de lectura de los catálogos privados

Al comparar las doce huellas, `m44_platform_recovery_compare.mjs` abre cada evidencia mediante un único descriptor de archivo y rechaza enlaces simbólicos, archivos enlazados mediante hardlink, tamaños anómalos o cambios de metadatos observables durante la lectura. En sistemas POSIX exige que el archivo no conceda permisos a grupo ni a terceros (por ejemplo, `0600`). En Windows se conserva la validación de archivo regular y se requiere controlar el acceso mediante ACL del sistema, sin inferir seguridad a partir de bits POSIX. Los errores no imprimen las rutas, digest o contenidos.

Esto impide aceptar por accidente determinados archivos de evidencia no privados o sustituidos, pero **no demuestra la procedencia del snapshot**, no impide todas las alteraciones concurrentes ni acredita aislamiento del PostgreSQL de destino, autenticación alojada o recuperación integral. Los dos catálogos deben proceder de extracciones realmente independientes, custodiadas y verificadas. `platformRecoveryVerified=false` permanece obligatorio.

### Cobertura explícitamente incompleta de la versión 1 de doce huellas

El resumen de `relation_security` de la versión archivada incorpora `pg_class.relacl`, propietarios y RLS, pero **no incluye expresamente** las ACL de esquemas (`pg_namespace.nspacl`) ni las ACL por columna (`pg_attribute.attacl`). Dos catálogos con las mismas doce huellas podrían, por ello, tener diferencias de acceso efectivo. El comparador expone ahora `schemaAclVerified=false`, `columnAclVerified=false` y `effectivePrivilegesVerified=false`, incluso ante coincidencia total. Esto es un límite del contrato **v1** del backup, no un permiso para reinterpretar respaldos anteriores con otro algoritmo silenciosamente. Antes de certificar recuperación deberá acreditarse por separado que las ACL de esquema/columna y las operaciones reales de roles limitados coinciden, o introducir una evolución versionada y retrocompatible del catálogo.


### Verificación directa de bytes desde Drive (16/10/2026; generación más reciente de la carpeta)

Se inspeccionó mediante acceso autenticado de Drive la carpeta de copias generales cifradas: **cinco generaciones** accesibles. La generación más reciente que figuraba en esa carpeta se creó a las `2026-10-16T10:44:43.988Z` y corresponde al run de GitHub Actions [38888628869](https://github.com/iberfit/iberfit-m26-app/actions/runs/38888628869), sobre Canary. El fichero ZIP tiene **32.143.146 bytes**. El archivo, su carpeta contenedora y las carpetas ascendentes hasta Mi unidad figuraban como no compartidos, con un único permiso `owner` por cada elemento consultado.

Se descargó el ZIP **desde Drive**, no desde GitHub, se calculó su SHA-256 localmente y se contrastó contra el digest publicado por GitHub Actions para el artefacto original, sin exponer identificadores privados de Drive:
`3fd6a9aff8beda8342973da357824d04b3f6ef6508ba381d2495cea25a7d18bd`.

La inspección sin extraer contenidos confirmó un único miembro denominado `iberfit-prod-recovery.ibf`, de **32.133.172 bytes**, con cabecera exacta `IBFBAK01`. Se comprobó asimismo que los tres jobs del workflow de backup original figuraban con conclusión `success`. Tras el cotejo se eliminó el ZIP temporal del entorno local de verificación.

**Alcance:** `offsiteCiphertextBytesVerified=true` para esa generación y momento; el checksum acredita identidad de bytes con el artefacto original, no autenticidad AES-256-GCM sin la clave. **No se descifró** el contenido, ni se ejecutó `pg_restore`, ni se verificaron los roles y ACL operativos, Auth alojado, Vault, JWT, Storage restaurado en entorno independiente, inicio de sesión por perfil o RTO/RPO. Por tanto `latestGenerationIndependentDecryptionVerified=false`, `platformRecoveryVerified=false`, `rtoCertified=false`, `rpoCertified=false` y la promoción M44 permanece bloqueada. Los permisos visibles de Drive son una instantánea; no garantizan por sí solos la recuperación futura ni excluyen riesgos de cuenta o proveedor.


## Huellas complementarias ACL versión 1, sin reescribir el catálogo histórico

Se agrega un **archivo SQL separado** `scripts/ops/m44_access_acl_supplement_v1.sql` que devuelve solamente tres digest SHA-256 y su identificador de esquema `iberfit.m44.access-acl-supplement.v1`: `schema_acl` (propietario y `pg_namespace.nspacl`), `column_acl` (`pg_attribute.attacl` por relación/columna), y `database_acl` (permisos `pg_database.datacl`, propietario y restricciones de conexión sobre la base actual). Abarca esquemas no internos; no devuelve nombres de objetos, contraseñas, funciones, filas o claves en claro. Se mantiene **intacto** el SQL histórico de doce huellas.

El comparador anterior sigue aceptando **dos** archivos v1 con su misma salida. Opcionalmente acepta **cuatro** archivos privados en este orden: catálogo fuente v1, catálogo recuperado v1, suplemento ACL fuente, suplemento ACL recuperado. Exige rutas físicamente distintas, formatos estrictos, permisos locales privados y coincidencia de cada categoría; si falta solo uno de los suplementos, falla cerrado. La salida completa se reduce a `IBERFIT_PLATFORM_CATALOG_PARITY_ONLY:true:aclSupplementParity:true:hosted_auth_NOT_certified`; jamás devuelve digest ni nombre privado de objeto. Ejemplo conceptual (solo archivos de un par origen/restore con custodia y procedencia verificadas):

`node scripts/ops/m44_platform_recovery_compare.mjs origen-v1.json restaurado-v1.json origen-acl.json restaurado-acl.json`

El workflow aislado `.github/workflows/m44-access-acl-sidecar-synthetic.yml` comprueba en PostgreSQL 17, con `--network none` y sin puertos publicados, que introducir por separado `GRANT USAGE ON SCHEMA`, `GRANT SELECT(columna)` y `GRANT CONNECT ON DATABASE` produce divergencia **solo en su digest respectivo**. Es una comprobación sintética de cobertura, nunca una lectura ni escritura de PROD o QA.

**Interpretación rigurosa:** aun si los doce digest originales y los tres adicionales coinciden, `effectivePrivilegesVerified=false` y `platformRecoveryVerified=false`. No se asegura que la instantánea fuente corresponda al mismo momento MVCC del archivo cifrado ni que se hayan recuperado datos, identidades, Auth alojado, MFA, Vault, secretos, Storage físico, APIs o RTO/RPO. El suplemento se captura de forma autenticada y separada para evitar interpretar como certificado un hash sin procedencia; solo se podrá usar para evidencia real cuando se obtenga y se ate a un backup real con la misma instantánea. La igualdad de hashes es necesaria pero insuficiente.


### Paridad de permisos con nombre de base de recuperación diferente

El PostgreSQL recuperado suele crear una base con nombre propio (por ejemplo, `iberfit_recovery_test`) aunque la copia original proceda de `postgres`. La primera versión del suplemento incluía `pg_database.datname` dentro del material de `database_acl`, lo que causaba una **divergencia falsa inevitable** entre permisos idénticos cuando los nombres cambiaban. Se ha corregido el SQL suplementario todavía no integrado: restringe la consulta mediante `d.datname=current_database()`, pero **no incorpora `datname` a la huella**. Sí mantiene `datdba`, `datacl`, `datallowconn` y `datconnlimit`. El nombre se comprueba separadamente cuando una operación realmente exige identidad nominal; una comparación de permisos para recuperación no debe exigirla.

El ensayo PostgreSQL 17 ahora crea dos bases sintéticas con diferentes nombres, replica su estructura y exige **igualdad de las tres huellas** cuando coinciden las ACL, antes de introducir mutaciones independientes que deben volver a detectarse. Este ajuste conserva intactos los doce digest originales y el contenido/cifrado de los backups existentes. No añade pruebas de Auth ni RTO/RPO y no declara recuperación certificada.


## M44 · Plan de recuperación ES256 con reautenticación obligatoria (19/11/2026)

**Decisión aprobada:** conservar sin modificaciones las claves JWT existentes en PROD. No hay una clave privada ES256 administrada por Supabase exportable de forma fiable desde el plano de control. Una restauración catastrófica debe aceptar **nuevas claves de firma en un proyecto/plataforma recuperada** y exigir inicio de sesión de nuevo, sin prometer mantener sesiones ni refresh tokens antiguos. El backup original sigue custodiado cifrado.

**Peligro demostrado:** una nueva clave JWT rechaza tokens antiguos, pero no revoca necesariamente el token de refresco si se restauran las tablas de sesiones y tokens. El procedimiento real de un desastre debe invalidar tanto `auth.refresh_tokens` como `auth.sessions` **solo en la infraestructura de recuperación**, conservando usuarios, identidades y MFA. La invalidación se realiza antes de exponer el servicio recuperado al tráfico y sin asumir que las sesiones LIVE quedan afectadas. Dejar trazabilidad y garantizar reversión/custodia.

El script `scripts/ops/m44_disaster_reauth_isolated_drill.sh` es un **ensayo, NO un runbook ejecutable sobre producción**. Acepta exclusivamente el contexto de GitHub Actions del repositorio, PostgreSQL 17 `127.0.0.1:5432`, la base restaurada `iberfit_recovery_test` y la ruta temporal M44. Rechaza tokens/URLs productivas y una instancia no aislada. Crea una copia efímera con nombre fijo, contrasta conteos de `auth.users`, identidades, MFA, WebAuthn, sesiones y tokens, purga solo sesiones y refresh tokens de la copia en una transacción, confirma que los usuarios/MFA y el respaldo original siguen intactos, borra la copia y confirma su ausencia. Las salidas no contienen datos personales ni secretos. Si el ensayo falla, **la certificación de purga es NO-GO**, pero no invalida el backup original ya cifrado y restaurado.

El segundo script `scripts/ops/m44_disaster_jwt_reissue_drill.mjs` crea dos pares de claves ES256 **sintéticos solo en memoria**, confirma que los tokens firmados por la clave antigua se rechazan con la nueva y que los nuevos tokens se verifican. No verifica el funcionamiento real de Supabase Auth ni de sesiones, Edge o SMTP.

**Aún no se ha acreditado:** Hosted Auth funcional después de restauración, nuevas claves desplegadas en Auth/Edge, envío y recepción SMTP, recuperación de WebAuthn/MFA, recuperación del conjunto de secretos y variables de Edge, HTTPS/redirecciones, RPO/RTO, ni E2E de los tres roles. Seguir exigiendo `platformRecoveryVerified=false` y no abrir U60/U72 por una prueba sintética. No crear proyecto Supabase de pago para ensayos. Documentación: https://supabase.com/docs/guides/auth/signing-keys y https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore.


## M44 · ensayo operativo de Hosted Auth y SMTP contra recuperación real (19/11/2026)

Se añade ensayo no autorizante `m44_hosted_auth_runtime_restore_drill.sh` sobre la **copia real PostgreSQL 17 ya restaurada** dentro del job M44, con un segundo clon temporal y red Docker `--internal`, sin puertos publicados. La clave privada ES256 y la contraseña de prueba se generan únicamente en memoria/runner; nunca se cambia la firma JWT vigente de PROD. `supabase/gotrue:v2.197.0` (versión documentada en docker-compose oficial de Supabase) y `axllent/mailpit:v1.27.2` sirven la autenticación y SMTP de una **identidad sintética @example.invalid**, sin mensajes a destinatarios reales. El cliente interno prueba creación, confirmación por email, login, emisión/verificación JWT ES256, refresh, logout y revocación de refresh. Todo resultado es categoria fija: no se imprimen mensajes, tokens, claves, contraseñas, identidades o cuerpos HTTP.

El ensayo es FAIL-CLOSED. Si GoTrue no arranca, si no llegan correos a Mailpit, si no emite/verifica tokens ES256, si falla refresh/logout o si cambia el snapshot original, se marca `M44_REAL_ISOLATED_HOSTED_AUTH_SMTP_PROOF_NOT_CERTIFIED`; no invalida la copia cifrada de PROD. Se preserva `M44_FULL_PLATFORM_RECOVERY_NOT_CERTIFIED` hasta verificar la configuración exacta de Hosted Auth, hooks, MFA/WebAuthn, secretos y runtime Edge, almacenamiento, recuperación de credenciales, RPO/RTO y E2E de tres roles. No se habilita U60/U72 mediante esta prueba.

## 31/12/2026 · Foundation & Reliability 1000 — custodia fail-closed y evidencia de alcance

Evidencia del run real [52907514982](https://github.com/iberfit/iberfit-m26-app/actions/runs/52907514982), job 163797363405, fuente `e58ac5f460edfcb0256afbc73489c8f9e04b1d95`: exportación cifrada DB/Storage y restore aislado correctos; ensayo SQL de ACL/RLS/rollback, reautenticación por purga aislada de sesiones con identidades/MFA preservados, JWT sintético, GoTrue/SMTP aislado y replay de roles globales reportados exitosos en marcadores reales. Se prepararon configuración Hosted Auth y key raíz Vault para archivo cifrado, pero no se prueba funcionalidad gestionada, recuperación de Vault en nueva plataforma, Edge secrets/runtime ni RTO/RPO. El paso Drive fue omitido y no hay evidencia de custodia persistente de esa generación. El job duró 193 s, export 137 s, restore y subensayos 39 s; estas mediciones del runner no son recuperación extremo a extremo.

Candidato PR #1594: `m44_drive_recovery_custody.mjs` consume `incompleteSearch` y `version` de Drive; sólo inventarios completos con revisiones válidas, sin IDs duplicados ni tokens ambiguos, y copias revalidadas por lectura de bytes y revisión antes/después. Bloquea conflicto de nombre, backup futuro, stamp divergente y cambios detectados durante rotación. Antes de cada papelera verifica de nuevo inventario completo y destino privado; verifica que el inventario final sea exactamente el plan menos los descartes. No hay borrado permanente ni cambio a retención. No es una transacción Drive atómica: si ocurre drift tras un envío a papelera ya realizado, aborta sin más movimientos; ese envío es recuperable. Pruebas únicamente sintéticas; no se conecta a Drive ni se activa su custodia. Referencias API: https://developers.google.com/workspace/drive/api/reference/rest/v3/files/list y https://developers.google.com/workspace/drive/api/reference/rest/v3/files .

El job real M44 restringe explícitamente origen a `refs/heads/canary/rc74-4`, push o dispatch con confirmación. El reporte nuevo `m44_recovery_scope_summary.mjs` separa estados explícitos de cada subprueba, muestra si custodia está configurada y su resultado, marca siempre recuperación gestionada de Auth/Vault/Edge y RTO/RPO como no certificadas. Emite sólo categorías fijas a logs y resumen Actions, sin secretos ni datos personales. No autoriza migraciones o promociones adicionales. La CI de PR ejercita contrato y restore sintético; job de PROD permanece excluido de PR. Pendiente verificar alcance real tras integración protegida, no antes. La cadencia de backup persistente y custodia de clave se decidirán con evidencia; no activar rotación ni nuevos exports periódicos desde esta PR.

## 31/12/2026 · observación Edge LIVE v2, sin despliegue

- CI del checkpoint 02 `6b966f7491855044f12dc64931c5e09fedf3fcd0`: 10/10 workflows ejecutables SUCCESS; Canary Policy 52977931719 bloqueo DRAFT intencional. M44 52977931860: contrato y restore PG17 sintético SUCCESS (142/142 contrato), job PROD 164030292089 SKIPPED; no exportación real.
- F03 Edge: observación autenticada de sólo lectura de PROD 31/12/2026, dos listados de metadatos idénticos encerrando 16 lecturas de fuente. 16/16 funciones ACTIVE, 13/16 coincidían con el inventario histórico 19/11; divergencias: invitación Admin, emisión Evolution e IRI. Contrastados 39 archivos devueltos: 38 bytes exactos preexistentes en GitHub incluido contrato materializado `src/m26/workflows/report-trend-contract.js`; restante `deno.json` Catalog difiere sólo en salto de línea y queda archivado exacto, sin modificar fuente de despliegue. Se preserva el inventario histórico y el límite de onboarding retirado.
- Nuevo contrato versionado `scripts/ops/m44_edge_live_source_observation_v2.json` y verificador con hashes SHA-256 y Git blob, rutas permitidas, política no-deploy, entradas sin symlink y comparación de versión/estado/JWT/import map/hash de bundle, sin datos de credenciales. Verificados 39/39 archivos reportados; el proveedor no devolvió `deno.json` de auto-factory aunque metadata indica import map: 1 dependencia declarada no recuperada. NO afirmar 16 bundles reproducibles, secretos disponibles, ejecución runtime recuperada ni plataforma recuperada. Metadatos reales reejecutados contra nuevo inventario: 0 divergencias. 5/5 pruebas locales, incluidas alteraciones/omisiones/duplicados y drift; YAML válido. Nueva prueba integrada en contrato M44.
- Siguiente acción: CI exacto de este HEAD; conseguir evidencia autorizada de archivo omitido y reconstrucción aislada sin despliegue ni tokens PROD; F02 custodia privada sin configurar sigue abierta, Vault sólo archivo/roundtrip y no decryptability certificada. NO GO para afirmar recuperación integral.

API oficial de metadatos: https://supabase.com/docs/reference/api/v1-list-all-functions . La huella EZBR identifica el bundle observado, no una reconstrucción probada desde los archivos fuente. El catálogo v2 registra autorización de recuperación documental, nunca autorización de deploy.

### Checkpoint 04 · paridad criptográfica privada Vault
- Checkpoint 03 CI: 10/10 workflows ejecutables verdes; M44 52979502560 contrato y PG17 sintético SUCCESS, PROD SKIPPED; Canary Policy sigue bloqueada por draft. Sin cambios LIVE.
- M44 captura SHA-256 agregado de filas cifradas de `vault.secrets` (no vista descifrada), orden determinista y misma transacción MVCC que censo y pg_dump. Se conserva solo dentro del archivo cifrado; se recalcula independientemente antes del gate de restauración local. Se rechazan sustituciones con cardinalidad idéntica, datos extra, archivos no privados o no independientes y metadata incompatible con el censo. Guard de extracción admite archivos históricos sin esta extensión, sin atribuirles esa prueba.
- Local: 30/30 tests PASS (13 contratos y 17 guard de archivo), sintaxis Bash y YAML válidas. PG17 real sintético nuevo pendiente CI; no backup PROD nuevo ni verificación de decryptability, claves, Auth alojado, custodia externa, RTO/RPO o recuperación completa.

