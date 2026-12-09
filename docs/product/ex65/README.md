# EX65 — Gates aislados de recuperación y continuidad multilingüe

Base EX64: `a364b0d70bfdc064fe892a8483c5be347995c492`, árbol `1a076794974061cabe1c525bb8e8bc586ec95103`. Se verificaron los dos ZIP anteriores y sus 146 hashes.

## Cambios
- 25 textos nuevos de recuperación profesional traducidos a inglés, francés y portugués; se conserva el español canónico y se reutiliza la traducción existente de «Sin fecha de revisión». Los mensajes combinados de recuperación se traducen individualmente, sin suprimir las advertencias ni incorporar datos privados. No se modifica la lógica de confirmación ni de conciliación.
- Workflow `product-excellence-recovery-isolated.yml`, preparado localmente: dos trabajos de CI separados para Chromium/IndexedDB nativo (harness EX64) y PostgreSQL aislado (harness EX65). Lectura del repositorio, sin secretos, credenciales remotas, instalación SQL en Supabase ni despliegue. Los errores de cada prueba bloquean su trabajo y se conserva la evidencia asociada al SHA.
- `qa/ex65/verify_sql_isolated.mjs` crea un PostgreSQL desechable en Docker, sin red ni puertos publicados, con un esquema sintético; ejecuta las definiciones históricas y candidatas exactas de EX60, pruebas de recibos, colisiones, fechas, evidencia, acceso simulado, dos conexiones y reversión, verificando huellas y ACL de las tres funciones. Los sustitutos de las dependencias NO reproducen la cadena desplegada completa, la autenticación ni las RLS reales.
- El candidato SQL EX60 no se ha alterado. No se cambia ninguna migración, esquema, permiso remoto ni dependencia de ejecución de la app. Playwright y la imagen PostgreSQL son dependencias exclusivas del trabajo de certificación.

## Evidencia y límites
- 5/5 nuevas pruebas estáticas y de traducción; regresión dirigida 1641/1641 en 192 archivos, cero fallos, cancelaciones u omisiones. PWA: 434 recursos.
- El PostgreSQL aislado no se ejecutó: Docker y PostgreSQL no están disponibles en este entorno. El navegador con origen permitido sigue bloqueado por la política constatada en EX64; no se certifica IndexedDB ni concurrencia real en este incremento. El workflow tampoco se ha ejecutado en GitHub. No presentar la preparación de un gate como certificación superada.
- Pendiente certificar ambos trabajos en runner autorizado, corregir sus posibles fallos y después ejecutar la cadena real QA autenticada, con RLS, concurrencia entre dispositivos y dispositivos físicos. Se mantienen los NO-GO de EX61. Sin mutaciones remotas.

## Siguiente frontera
No añadir más funcionalidad al seguimiento hasta ejecutar los gates reales. Integrar estos trabajos con la futura rama/PR único del macrobloque, sin promoción, sin instalación del SQL candidato y sin relajar el gate de activación. Si no existe un runner autorizado, registrar el bloqueo y conservar el candidato.
