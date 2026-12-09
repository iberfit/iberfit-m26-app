# EX61 — Recuperación de operaciones pendientes y gates de activación

El formulario de alta/cierre puede recuperar la identidad exacta de una operación `pending` de su repositorio por usuario tras recrear el bus/controlador. Se reconstruye el comando normalizado y se compara su huella completa (tipo, entidad, cliente, revisión, indicadores y payload); para altas se sustituye el ID de entidad y su copia en el patch por el del registro existente. Se devuelve exclusivamente identidad, nunca el contenido almacenado. Si existe más de un candidato, uno no reintentable, distinto contenido, entidad/revisión incorrectas en cierre o un alta pendiente para ese cierre, no se adopta ninguna identidad. Se comprueba rol profesional y vigencia de la sesión antes/después de la lectura y el controlador comprueba actor y rol otra vez. Reutiliza la cola actual, sin segundo almacén, consultas remotas ni cambios de permisos. La recuperación está limitada al mismo repositorio y a registros que permanecen pendientes; no recupera un ACK ya eliminado, ni garantiza exclusión entre pestañas/dispositivos o que el registro esté presente después de una limpieza de almacenamiento. El repositorio está aislado por usuario, no por rol histórico; la autorización de escritura sigue correspondiendo al servidor. El usuario debe conservar/reintroducir los mismos datos; no se autocompleta un borrador privado. Un cambio de rol/sesión durante la lectura aborta; no se amplía la autorización del rol actual. El mecanismo de confirmación canónica existente se conserva.

## Activación backend — NO-GO

El bundle EX60 sigue intacto, sin migración instalada. No ejecutar directamente el JSON candidato. Matriz obligatoria de aceptación:

| Gate | Evidencia exigida | Estado |
|---|---|---|
| Fuente | Definiciones/ACL de las tres funciones coincidentes en QA y PROD, revisadas inmediatamente antes de activar | QA histórico consultado EX60; PROD pendiente |
| Compilación | PostgreSQL aislado, esquema y dependencias reales, aplicar candidato en transacción, verificar firmas, search_path, grants y reversión | Pendiente: no hay servidor PostgreSQL local disponible |
| Idempotencia | Alta y cierre válidos, respuesta perdida, replay legado sin evidencia, repetición con payload distinto; confirmar que no aumenta revisión al repetir | Pruebas locales de transporte modelado; SQL integral pendiente |
| Concurrencia | Dos conexiones mismo operationId, distintas entidades/actores, CAS de dos cierres distintos; sin recibo ajeno ni borrador residual | Pendiente |
| Autorización | Coach asignado/no asignado, Admin, Cliente, anon, assurance ausente, acceso revocado; lectura y escritura; RLS sin degradación | Pendiente |
| Datos | Evidencia ausente/espacios/Unicode, fechas inválidas/futuras, Santiago, registros previos, sin cambio retroactivo | Expresiones sintéticas EX59; función integral pendiente |
| Recuperación | Pérdida de red, recreación del bus con cola persistente, ACK y lectura discordante, limpieza de dispositivo, retorno desde background | Repositorio real por usuario sobre almacenamiento en memoria y transporte simulado; navegador/dispositivos pendientes |
| Entrega | Migración revisada y ordenada, reversión exacta, copia restaurable, certificación autenticada, CI y regresión completa, promoción controlada | Pendiente |

Una prueba sintética del cliente no sustituye una escritura real de PostgreSQL. Mantener todos los bloqueos anteriores, no publicar ni aplicar SQL hasta cerrar los gates. No confundir identidad de recibo con igualdad histórica del payload. No añadir un índice o cambiar RLS sin verificar el esquema y el impacto de concurrencia.
