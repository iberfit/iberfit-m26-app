# M43 QA — Retención lógica verificable v7 · 07/12/2026

Solo QA `gjztkdwfmunnzhtvxrsu`. Consulta de `iberfit_environment()`: QA, realDataAllowed=false, productionBlocked=true. Corte inmutable 2026-12-07T19:00:00Z. Sin DML, DDL, borrado ni operaciones PROD.

- Ventana desde el corte v6 (2026-12-05T19:20:00Z). 25 sesiones completadas de marca exacta M43, 5 disponibles excluidas.
- Identidad y revisión canónicas concordantes en sesión y ejecución; una única ejecución canónica completada y una única ejecución legacy cerrada_confirmada con resumen no vacío, mismo ID y propietario; evento canónico EJECUCION_COMPLETAR/applied/completada del mismo propietario; sin citas, bloqueos activos ni eventos de propietario ajeno.
- El campo legacy remote_confirmed_at es nulo en estas 25 filas. No se inventa su valor; se exige el evento canónico de finalización, junto con ambos estados terminales, según la política v6. No se certifica mediante este registro la persistencia de nuevas sesiones.
- 25 huellas SHA256 nuevas, ninguna repetida respecto a v6; conserva las 1039 previas (1064 totales). Sin IDs ni datos individuales en el registro. Conteos de nuevas huellas por fixture: [25].
- Inventario de SQL agregado previo: dos grupos sintéticos, 383 y 844 sesiones, 364 y 675 huellas v6 coincidentes. Tras v7 se esperan 19 y 144 computables, respectivamente; comprobar en bootstrap autenticado real. Límite fijo 150 y reserva de tres intactos. No se equipara inventario SQL con certificación autenticada.

La activación del registro y tests en la rama candidata no autoriza fusión, migraciones ni publicación. Repetir gates del SHA exacto; no elevar cap ni borrar historial.
