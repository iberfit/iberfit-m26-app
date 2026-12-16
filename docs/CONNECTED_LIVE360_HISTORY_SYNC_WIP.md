# Connected & Live 360 · contrato de sincronización del historial (LOCAL20)

Base certificada: `70754f59c19ce273a42e3255ee55991411a09915`. Candidato local, NO-GO de despliegue. Los contratos aún no están montados en la UI ni en el transporte Supabase. No se cambia ningún esquema, política, función, feature flag o dato remoto.

## Alcance y separación

* Fuente: únicamente actividades libres finalizadas del archivo cifrado de LOCAL19. No se crean citas, ejecuciones prescritas, ocurrencias, resultados del IRI ni registros de wearables externos.
* Resumen de propietario v1: ID de actividad, cliente, deporte, inicio/fin, tiempo activo, distancia confirmada (null si no se midió), bandera GPS parcial, agregados de pulso con procedencia, agregados de fuerza con cargas conocidas. No envía ejercicios individuales, rutas, coordenadas, identificadores de sensores, muestras biométricas brutas ni credenciales. El detalle de series permanece local.
* El resumen conserva la unidad y el significado: la media de pulso es por muestra, no media ponderada por tiempo; volumen de fuerza exclusivamente registrado; no se infieren calorías, distancia ni carga ausente. La captura puede ser parcial.
* El digest se calcula sobre JSON de orden fijo con prefijo de dominio, proyecto, identidad de propietario y resumen. No usar el hash como prueba de autenticación o de origen físico. Una implementación de servidor deberá recomputarlo desde valores validados en el mismo formato y derivar el propietario del token verificado, nunca de una afirmación del cliente.

## Protocolo candidato

1. El transporte se crea para la cuenta autenticada y requiere autorización independiente `free-activity-owner-sync-v1` con revisión vigente. Se lee la historia cifrada; si cambia identidad/revisión o se retira el controlador, se rechaza la operación o el acuse.
2. Una página tiene máximo 10 registros, orden `endedAt DESC, activityId ASC`. Se usa cursor compuesto exacto; no se persiste un cursor confirmado tras error. El candidato vuelve a iniciar desde la cabecera cuando el consumidor inicia otro barrido, para no perder altas intercaladas. Actualmente la lectura local descifra el archivo completo antes de paginar: aún no se ha optimizado a grandes volúmenes.
3. `inspect({clientId, consentRevision, items:[{activityId,digest}]})` verifica presencia sin enviar resúmenes. Respuesta estricta `iberfit.free-activity.inspect-receipt.v1` con `ownerId`, `clientId`, `consentRevision` e items correlacionados por ID y digest solicitado; `present` significa mismo contenido, `missing` ausencia, `conflict` divergencia. Un conflicto detiene toda la página.
4. `commit` recibe solo faltantes con `{activityId,digest,summary}`. Respuesta `iberfit.free-activity.commit-receipt.v1` del mismo ámbito, con estado `stored` o `present`. Ante timeout/acuse perdido no se borra ni modifica el archivo; el siguiente intento inspecciona de nuevo. Timeout por operación 10 s por defecto. Un abort en cliente no garantiza reversión de una transacción ya iniciada. El servidor debe garantizar idempotencia concurrente y atomicidad.
5. El lector Coach es otro contrato: `coaching-free-activity-summary-v1`, destinatario explícito, asignación concreta, revisión de autorización y página de máximo 10. Solo devuelve ID de actividad, origen, deporte, fin, tiempo activo, distancia y estado parcial. No incluye pulso, series, volumen, rutas ni identidad del propietario. Validación estricta de la respuesta; no es autorización en servidor.

## Antes de escribir el backend

Revisar el catálogo real y los contratos de propietario/cliente/asignación y consentimiento existentes. No reutilizar el writer de entrenamientos prescritos. No exponer tablas directas por defecto. Diseñar almacenamiento separado, FK canónicas, unicidad de (propietario, cliente, actividad), índices por ámbito y cursor, restricciones de tamaños/tipos y protección de campos inmutables. Iniciar por entorno QA aislado; sin migración aplicada remotamente en esta etapa. Verificar que revocar acceso a Coach surte efecto en la próxima lectura, y definir por separado borrado y retención. Una revocación de subida no implica por sí sola borrar datos previamente almacenados.

Para cada RPC, validar JWT y ámbito real de cuenta/cliente, revisión y finalidad, y para Coach la asignación vigente y consentimiento efectivo. El servidor debe resolver concurrencia de inspección/commit, bloquear conflictos sin sobrescribir y emitir recibos solo de transacciones durables. Evitar biometría en logs y errores. RLS, ACL y acceso anónimo requieren pruebas reales; no confiar en las verificaciones de JS. Medir impacto en Supabase Free, paginación, tamaño y egress; sin polling por muestra.

## Puertas pendientes

* Implementación SQL/transportes y políticas, prueba con dos clientes y dos Coaches, revocación concurrente, sustitución de asignación, JWT inválido, no autorización anónima y replay cruzado entre entornos.
* Almacenamiento real IndexedDB, integración UI y sincronización automática con consentimientos efectivos, sin botón repetitivo; estado local/nube diferenciado. No presentar el historial como compartido hasta confirmar los recibos.
* Compilación nativa, continuidad con pantalla bloqueada y pruebas físicas; regresión integral, Canary y publicación controlada.

## Production Integration 14 — readback after commit

El recibo de commit por sí solo no confirma el avance de página. Después de validar el acuse, se solicita una inspección adicional, solo para los IDs que fueron enviados, con sus digests originales y revisión vigente. Todos deben devolver `present`; cualquier contradicción, pérdida de respuesta, cambio de autorización o registro ausente deja la página sin confirmar. El reintento empieza por inspección y no repite escrituras ya confirmadas por el servidor. Las páginas que ya estaban presentes no generan la llamada adicional. Esta decisión añade una lectura acotada por página con escritura, a cambio de evidencia independiente de persistencia. SQLite local y transporte simulado certificados, no Supabase real. No se elimina ningún archivo ni se amplían permisos.

### CPI59: local preparation deadline (QA candidate)
Archive reads and asynchronous digest preparation (web and native) use the existing cancellable deadline primitive, with a separate default 30-second local deadline per phase (configurable 1–60000 ms). Timeout or retirement releases the waiting synchronization without accepting late local results or sending them to transport. This does not cancel underlying IndexedDB/WebCrypto work that cannot be aborted, nor preempt synchronous JavaScript. Existing remote deadlines, exact receipt/readback, idempotence, consent, archive immutability and QA-only transport remain unchanged. No background retries or remote activation. Regression tests cover stalled local reads/digests, late results, retirement and configuration.
