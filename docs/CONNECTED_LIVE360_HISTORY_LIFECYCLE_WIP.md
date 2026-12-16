# Connected & Live 360 · LOCAL23 · ciclo de vida del historial

Estado: candidato local QA, no desplegable. Base 70754f59c19ce273a42e3255ee55991411a09915, acumulativo desde LOCAL22.

- El panel de entrenamiento libre acepta una inyección opcional `historySyncFactory`, vinculada al propietario exacto y al repositorio de recuperación desbloqueado. La aplicación real NO proporciona esa configuración; no se añade endpoint, consentimiento implícito, acceso al Coach ni tráfico remoto.
- `createFreeActivityHistoryLifecycle` adapta eventos `online`, `offline`, `visibilitychange`, `pagehide`, `pageshow`, entrada/salida de superficie y notificaciones de autorización al coordinador LOCAL22. La apertura del archivo y el archivado durable disparan la comprobación. No se instala polling. El regreso requiere superficie visible, conexión, archivo desbloqueado, propietario y permiso independiente válidos.
- El proveedor de autorización debe actualizar su snapshot antes de notificar; si falla la lectura, el permiso se considera ausente. Las notificaciones no son un consentimiento por sí solas. El desmontaje retira listeners, invalida el coordinador y cancela su transporte antes de destruir el repositorio de recuperación. Una transacción de servidor ya iniciada no puede deshacerse mediante un aborto del cliente.
- Estados de sincronización QA independientes del guardado local; ninguna respuesta perdida borra el archivo ni indica éxito. El reintento es una recuperación excepcional, no un requisito normal. El panel existente, sin inyección, conserva sus textos y comportamiento previos.

## Pruebas

10 pruebas Node nuevas con EventTarget: desbloqueo, archivado, reconexión, visibilidad y pagehide, cambio de ruta, revocación, bloqueo, aislamiento, desmontaje, fallo del proveedor. 1166 pruebas dirigidas acumuladas, 15 pruebas del servidor SQLite y 12 verificadores estáticos, cero fallos. El recorrido de navegador usa el panel real con almacenamiento y transporte sintéticos en cuatro resoluciones; verifica ausencia de sincronización antes del permiso, inicio automático tras autorización, reconciliación de dos actividades y pausa tras revocación, además del historial y cambio de cuenta. No certifica IndexedDB, WebCrypto en navegador, JWT, PostgreSQL/RLS, ni dispositivos físicos. Cifrado real y servidor SQLite se verifican por separado.

Próxima frontera: servidor PostgreSQL/RLS y autorización explícita independiente con transporte certificado; no activar `historySyncFactory` en application.js hasta cerrar esas garantías. Motor nativo autónomo, Keystore y sincronización de Health Connect en segundo plano siguen pendientes.
