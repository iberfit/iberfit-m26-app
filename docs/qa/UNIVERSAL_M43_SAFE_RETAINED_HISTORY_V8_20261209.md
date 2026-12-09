# EX74 · M43 QA — Retención lógica verificable v8 · 09/12/2026

Base Canary 6f01f9442aca444895693967bad73b534562284b. Solo QA gjztkdwfmunnzhtvxrsu. El entorno consultado devuelve QA, realDataAllowed=false y productionBlocked=true. Corte fijo 2026-12-09T22:34:00Z; ventana desde el corte v7 2026-12-07T19:00:00Z.

- Fallo real run 48415699399, job 148703093324: M43_QA_SYNTHETIC_FIXTURE_BUDGET_EXHAUSTED antes de nuevas escrituras. El resto del workflow conserva su evidencia.
- 27 sesiones de marca exacta completadas, un grupo sintético, nueve ejecuciones de certificación. Identidad, titularidad y revisión canónica concordantes en sesión y ejecución; una ejecución canónica completada y una legacy cerrada_confirmada con resumen no vacío, mismo ID y propietario; evento canónico EJECUCION_COMPLETAR/applied/completada; sin citas, bloqueos activos, ocurrencias fechadas ni eventos de otro propietario. Las 27 tienen remote_confirmed_at nulo: no se altera ni se inventa ese dato.
- Origen verificado: runs 47898564268, 47914013788, 47927960014, 47932127492, 47937180401, 47951592216, 47955231352, 48405152305, 48411657214. En todos aprobaron M43 writer, navegador y gate final.
- 1064 huellas anteriores preservadas y 27 nuevas únicas: 1091. No se almacenan IDs individuales.
- Inventario SQL excluyendo sesiones canceladas: grupos 850 y 383, coincidencias v7 700 y 364. Computables estimadas 150 y 19; con v8, 123 y 19. El límite 150 y reserva de tres permanecen intactos. La estimación requiere confirmación mediante bootstrap autenticado.
- No se realizó DML, DDL, eliminación, ajuste de cuota, modificación de RLS ni acción PROD. El registro no sustituye las pruebas del nuevo SHA.

Certificación obligatoria del candidato, sin auto-merge ni promoción de producción. La acumulación recurrente de fixtures requiere un diseño separado de capacidad sostenible y auditoría, no un aumento del límite.
