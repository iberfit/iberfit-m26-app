# IBERFIT · Design Contract

Estado: canónico para decisiones visuales y de interacción. Los documentos RC58 aportan detalle de implementación y evidencia histórica; este archivo define el criterio permanente.

## Identidad

IBERFIT debe sentirse premium, profesional, humano, sobrio, elegante, deportivo y tecnológico.

Paleta de marca:
- verde oscuro / verde-negro profundo como base;
- dorado para marca, selección y señales de valor;
- crema / marfil cálido para texto y contraste;
- colores funcionales independientes para éxito, atención, riesgo e información.

Evitar:
- neón;
- negro puro como canvas principal;
- gradientes gratuitos;
- estética SaaS genérica;
- estética visual de “IA”;
- exceso de tarjetas;
- decoración sin función;
- saturación de isotipo;
- mezclar familias iconográficas;
- texto crema/dorado con contraste insuficiente.

Usar siempre el logo/isotipo real de IBERFIT. No inventar variantes de marca.

## Continuidad de marca · STUDIO 2027.2 y producto

El estándar editorial aprobado en marketing (NORTE, bosque profundo, dorado satinado, crema, naturalidad y precisión deportiva) guía la experiencia de extremo a extremo: adquisición, alta, bienvenida, entrenamiento, seguimiento e informes. La aplicación utiliza los recursos 2027 versionados y sus contratos de procedencia; no se deduce equivalencia binaria con los recursos de redes sin contrastar sus masters exactos. No recolorear, rotar, reinterpretar ni regenerar un isotipo aprobado. El lettering conserva su política de activación vigente, sin imponerlo donde se haya aprobado únicamente el isotipo.

- Traducir el carácter editorial en composición, jerarquía, tipografía, datos, materiales y ritmo; no insertar banners ni mensajes de venta en flujos operativos.
- Identidad consistente no significa copiar la estética de las redes: Cliente prioriza comprensión, Coach acción inmediata y Admin control. La portada de un informe admite un tratamiento editorial que no debe invadir la sesión activa.
- Fotografía y audiovisual: utilizar material real autorizado y de calidad, con naturalidad, luz cuidada y contexto deportivo; no incorporar nuevas imágenes artificiales como sustituto de la dirección fotográfica pendiente. Las capturas promocionales deben proceder de una versión real, con datos sintéticos claramente identificados, nunca de expedientes de clientes.
- Mantener evidencia y transparencia: el IRI inicial no se mezcla con evolución, el Coach conserva criterio profesional y la marca no convierte observaciones en promesas. No confundir una vista previa privada con un informe emitido ni una captura local con una aplicación publicada.
- La aceptación incluye integridad de activos, legibilidad, contraste, reflujo y composición A4, controles de impresión y privacidad. No activar perfiles, publicidad, correo, emisores PDF ni despliegues por un cambio de dirección visual local.

## Voz propia IBERFIT · lenguaje humano y preciso

La interfaz, los informes y las notificaciones hablan exclusivamente con voz **IBERFIT**: cercana, clara, sobria y profesional. No copiar el tono ni la terminología de otra marca. Mostrar criterio, cuidado y confianza sin jerga interna ni promesas no acreditadas.

- **Cliente:** hablar de «tu entrenamiento», «lo que hiciste», «tu esfuerzo», «cómo te sentiste» y «qué sigue». Evitar «RPC», «snapshot», «ACK» o «RPE» sin explicación. Si una escala técnica es útil, explicar su significado en el momento (p. ej. esfuerzo percibido, de 1 a 10).
- **Coach:** lenguaje operativo con conceptos profesionales cuando ayudan a decidir, siempre con contexto: series, carga, intensidad, progresiones, planificación, adherencia y motivo de los cambios. No ocultar prescripción, datos reales o incidencias.
- **Admin:** mensajes exactos de acceso, estado, impacto y recuperación. Diferenciar cuenta, cliente activo, evaluación IRI aislada y entrenamiento registrado; nunca sugerir permisos que el servidor no ha concedido.
- **Todas las áreas:** priorizar verbo + consecuencia («Guardar y salir», «Finalizar y guardar», «Revisar antes de publicar»); en un error explicar qué pasó, qué datos están conservados y cuál es el siguiente paso. Nunca decir «guardado», «sincronizado» o «completado» antes de confirmación real; distinguir siempre registro local, pendiente y confirmado.
- **Ayuda y tono:** frases breves, castellano natural, voz humana sin infantilizar, exagerar resultados ni culpar al usuario. Las instrucciones de molestia o dolor deben invitar a registrarlo sin hacer diagnóstico automático. El diagnóstico IRI inicial no es una gráfica de evolución.

La aceptación de microcopy incluye teclado, lector de pantalla, móvil estrecho, estados vacíos, carga, éxito, error y recuperación. Cambiar copy nunca debe romper nombres accesibles, comandos, RLS ni semántica de formularios.

## SIGNATURE 360 · Calidez visual, redondez y excelencia

- Las grandes superficies de Cliente, Coach y Admin deben usar bosque oscuro cálido, oliva y capas profundas; **no** blanco puro o gris azulado de aspecto clínico. Marfil y arena son colores de lectura, no fondos dominantes.
- Reservar el dorado/champán para marca, acción o decisión importante; los estados de error, éxito o conflicto se comunican semánticamente y con texto. Nunca convertir todo en dorado.
- Priorizar curvas coherentes y tacto premium: en Cliente, radios generosos y composiciones fluidas; en Coach, curvas que no consuman el espacio de una sesión; en Admin, jerarquía operativa y densidad controlada. No aplicar el mismo componente a todos los roles.
- Reducir tarjetas anidadas y bordes repetidos. Una banda de datos relacionados es preferible a cinco cajas inconexas, siempre que lectura, navegación, contraste y foco permanezcan claros.
- Mostrar primero la siguiente acción **real**, luego el contexto. En estados vacíos comunicar voluntariedad y recuperación, sin culpa, métricas inventadas, automatismos falsos o presión comercial.
- Verificar cada cambio en capturas QA autenticadas del SHA exacto, escritorio/tablet/320/390 px, y con pruebas de tareas, foco, touch, safe areas, zoom, texto extenso, reduced motion y roles. Las composiciones imaginadas no certifican la aplicación.
- Mantener el CSS integrado en la hoja canónica de cada componente. Los tokens generados no se editan manualmente, se cambia la fuente de generación si corresponde. No añadir cascadas de overrides o efectos visuales gratuitos.

## Fuente de verdad visual

La referencia aprobada Cliente Hoy Dark Signature V2.3 de Stitch es el nivel mínimo de calidad para Cliente, Coach y Admin: composición, tipografía, profundidad, gráficos y adaptación por tarea/dispositivo. Los originales permanecen exclusivamente en `iberfit/Iberfit-platform` privado. Reutilizar comandos, permisos, calendario, datos y persistencia reales; nunca trasladar identidades o métricas DEMO. La adaptación inicial de Cliente en PR #1213 no certifica todavía paridad visual ni los otros roles.

- tokens semánticos: fuente canónica existente del sistema de diseño;
- CSS generado/derivado, no valores de marca duplicados manualmente;
- `docs/RC58_DESIGN_SYSTEM_SCOPE.md` y subfases RC58 documentan la implementación;
- `docs/DARK_IBERFIT_V2.md` documenta la capa dark autenticada actual.

Si existe conflicto, prevalece el estado real del código y los tokens canónicos, y se actualiza este contrato si la decisión duradera cambia.

## Jerarquía

Cada pantalla debe tener:
1. una intención principal clara;
2. una siguiente acción inequívoca;
3. información secundaria subordinada;
4. estados y feedback visibles;
5. densidad adecuada al rol.

No añadir paneles, badges, métricas o acciones sin propósito claro.

## Roles

### Cliente

- calmado;
- móvil primero;
- lectura rápida;
- menos densidad;
- foco en siguiente acción, progreso y motivación;
- lenguaje comprensible.

### Coach

- operativo;
- densidad media-alta;
- velocidad de sesión;
- comparaciones y contexto visibles;
- touch y teclado eficientes;
- edición rápida sin perder precisión.

### Admin

- densidad alta;
- control y trazabilidad;
- tablas/listas amplias cuando aporten valor;
- estados, permisos y consecuencias explícitos.

No diseñar los tres roles como la misma interfaz con permisos diferentes.

## Tipografía e iconos

- Inter Variable para interfaz operativa;
- Source Serif 4 sólo en usos editoriales selectivos donde aporte jerarquía premium;
- Lucide como familia base de iconos;
- importación selectiva;
- icon-only siempre con nombre accesible;
- no usar iconos ambiguos sin etiqueta o contexto.

## Componentes y estados

Los primitives reutilizables deben preservar comportamiento consistente.

Cuando aplique, contemplar:
- default;
- hover;
- focus-visible;
- pressed;
- selected;
- disabled;
- loading;
- success;
- warning;
- error;
- empty;
- retry;
- conflict;
- offline;
- syncing.

No construir controles visualmente interactivos que no funcionen.

## Formularios

Contrato crítico histórico:
- inputs y selects no pueden perder foco al soltar click/touch;
- dropdowns no pueden cerrarse por un ciclo pointer/mouse incorrecto;
- teclado debe funcionar de forma predecible;
- labels y errores deben asociarse semánticamente;
- modales, sheets y overlays no pueden secuestrar focus o bloquear la pantalla de forma invisible.

Todo cambio de formularios debe proteger este comportamiento con tests proporcionales.

## Sesión Cliente · objetivos humanos y primera acción visible (SIGNATURE R48)

- Para sesiones publicadas que el Cliente **puede realmente iniciar o recuperar**, mostrar título y CTA autorizado sin tres paneles de explicación repetida. Los estados en pausa o supervisados siguen comunicando claramente la limitación; el vacío conserva alternativas reales y mensajes de recuperación.
- La vista previa de ejercicios distingue **objetivos previstos** de resultados registrados: «Tiempo de trabajo», «Ritmo orientativo», «Esfuerzo orientativo» y unidades según el dato original. Por ejemplo, si la prescripción registra 35 min, 5:30 min/km y esfuerzo 6/10, se muestran esos valores; **no** crear distancia, calorías, carga ni inicio confirmado.
- Para natación, el ritmo por 100 m nunca se convierte en ritmo por km. Si no hay distancia prescrita, no mostrar «-- km» ni una distancia deducida. El Coach y Admin conservan la ficha técnica original con RPE, RIR y parámetros de prescripción.
- Los textos estáticos y valores dinámicos del Cliente deben conservar equivalentes en castellano, inglés, francés y portugués. No sustituir la terminología técnica profesional allí donde hace falta.
- Evitar introducir nuevos paneles, overlays, SVG decorativos o imágenes raster que reduzcan nitidez Retina. Conservar la línea editorial Stitch R46, los estilos de la app, el mismo compositor de permisos y la navegación inferior reservada.
- QA proporcional: renderizador y privacidad de roles, running/fuerza/natación, sesión en curso, condiciones paused/supervised/hidden, accesibilidad, foco, CTA en primer viewport cuando sea viable, 320/390/768/820/1440 px, sin scroll horizontal o CTA oculto.

## Sesión Cliente · acción primero, indicaciones accesibles (SIGNATURE R47)

La pantalla de sesiones Cliente conserva el renderizador y los permisos reales (sesiones guiadas, supervisadas y recuperables), pero **prioriza la única acción autorizada** delante de la vista previa opcional de ejercicios. Esto responde a la dirección editorial de Stitch R46 sin importar HTML/JS prototipo ni simular ACK.

- El CTA **Preparar entrenamiento** o **Continuar entrenamiento** sólo existe cuando el servidor y la proyección habilitan esa operación; su evento original `start-published-session`, ID de sesión y flujo remoto no cambian.
- El CTA aparece dentro de la tarjeta de sesión, en flujo normal **antes del desplegable** de ejercicios, no flotante; no tapa scroll, navegación fija, controles de sesión o recuperación. Mínimo táctil 52–56 px y foco visible.
- Mantener `<details>` y la prescripción completa accesible para sesiones guiadas autorizadas; no revelar ejercicios en presencial, sesiones retiradas, proyecciones contradichas o sin permisos. Coach/Admin conservan su densidad técnica y acciones.
- No mostrar al Cliente un distintivo «Contenido completo» redundante cuando el propio contenido está disponible; mantener estado de resumen limitado cuando corresponda.
- Validar Cliente móvil 320/390 px, tablet 768/820 px y escritorio 1440 px con renderizador auténtico, hit-testing, navegación inferior y foco; además de tests de autorización, privacidad, CSS y recuperación.
- No afirmar que la composición Stitch está completamente integrada ni que el fallo de inicio remoto (#919) está resuelto por cambiar el orden visual.

## Barra inferior Cliente · contrato estructural (SIGNATURE R46)

En móvil y tablet compacta, la barra de navegación Cliente **permanece visualmente fija en el borde inferior**, pero **no se superpone al contenido**. La implementación real utiliza espacio reservado en el layout y un scrollport independiente para la ruta:

- La barra vive como hermana del contenido desplazable en `.m26-client-route-shell`, no como un overlay `position:fixed` que tape tarjetas, controles o textos.
- `.m26-shell[data-m26-role="client"]`, `.m26-workspace` y `.m26-main` delimitan el alto visible; el contenido hijo tiene `min-height:0` y `overflow-y:auto`; el dock mantiene su posición sin desplazar el documento.
- Último botón, último mensaje y recuperación/reintento alcanzables por scroll y foco de teclado **por encima del dock**. Se reserva su altura física y `env(safe-area-inset-bottom)`; no basta con añadir un `padding-bottom` visual sobre contenido oculto.
- Comprobar cambios de ruta, textos ampliados, altura reducida, teclado, orientación, 320/360/390/430 CSS px, DPR2/3, zoom y PWA; el menú «Más» debe conservar foco, acceso y cierre recuperable.
- La referencia Stitch R45 es visual; R46 corrige la estructura del prototipo. **No importar directamente el `position:fixed` de un HTML de Stitch** a la aplicación. En la aplicación usar la estructura canónica en `src/m26/ui/client-bottom-nav.css`; mantener eventos, permisos y renderizado existentes.
- `qa/device-experience/signature-route-shell.spec.mjs` protege el espacio reservado, el scroll de toda ruta Cliente y la accesibilidad del último botón. Es QA con identidad sintética, **no** certificación de autenticación ni de ejecución real.

## Responsive y dispositivos

- desktop = analizar y construir;
- tablet = entrenar y operar;
- móvil = actuar y completar.

Revisar siempre:
- touch targets;
- teclado;
- scroll;
- safe areas;
- overlays;
- modales;
- selects;
- tablas/listas;
- navegación inferior;
- orientación y altura reducida;
- PWA/standalone cuando corresponda.

## Accesibilidad

Baseline: WCAG 2.2 AA.

Además:
- focus visible;
- orden de foco coherente;
- contraste semántico;
- no depender sólo del color;
- target táctil recomendado de 44x44 CSS px para acciones principales;
- reduced motion;
- errores vinculados a sus campos;
- nombres accesibles en controles icon-only.

## Motion

Movimiento sólo cuando mejora comprensión, continuidad o feedback.

Evitar animación ornamental. Respetar `prefers-reduced-motion` y tokens de duración/easing.

## Datos y gráficas

Las gráficas deben:
- responder una pregunta concreta;
- indicar periodo, unidad y procedencia;
- permitir comparación;
- manejar `Sin dato` de forma explícita;
- mantener paleta accesible;
- evitar “dashboard por decoración”.

## Performance visual

El diseño no puede degradar rendimiento.

Evitar:
- fuentes duplicadas;
- icon packs completos;
- JS para efectos puramente visuales;
- layout shift;
- imágenes sobredimensionadas;
- componentes pesados sin beneficio proporcional.

## Definition of Done visual

Una pantalla no está terminada hasta validar:
- jerarquía;
- estados;
- responsive;
- mouse/touch/teclado;
- accesibilidad;
- ausencia de regresiones funcionales;
- coherencia con Cliente/Coach/Admin;
- funcionamiento real en el entorno objetivo.

Ver `docs/DEFINITION_OF_DONE.md`.

## SIGNATURE B2 · Cliente, viaje de principio a fin
Al refinar Hoy, Sesiones, ejecución y evolución, los nuevos recursos deben estar
apoyados en datos existentes (no scores sintéticos), una acción primaria por región,
progresión por estado verdadero y comunicación de recuperación cuando el inicio no
está habilitado. Separar el tono inmersivo de ejercicio, el editorial de bienvenida,
la banda de estado de sesiones y la lectura longitudinal del seguimiento.
No aplicar un fondo universal nuevo al resto de los roles; no crear hojas CSS
premium-v4, ni añadir `!important` como estrategia de convergencia.
Los estados `ready/published/paused` de sesiones son de presentación y nunca
autorizan por sí mismos `start-published-session`.


## SIGNATURE U50 · Dirección visual aprobada (29-10-2026)

- El isotipo **oficial** IBERFIT es el único arte ambiental en las superficies autenticadas: baja opacidad, sin recolor, sin montañas, paisajes, bosques ni retratos decorativos.
- Fotos de usuarios: mostrar exclusivamente las imágenes subidas con el controlador privado M42; inicial cuando no haya imagen autorizada. No inventar perfiles ni reemplazar avatares.
- Canvas verde profundo y superficies crema/warm gray selectivas, texto de alto contraste, dorado reservado a jerarquía y marca. Estética editorial deportiva, no SaaS ni landing fotográfica.
- Cliente: Entreno, Evolución y Bienestar como accesos a rutas reales, sin simular sesión lista ni métricas. Preservar IRI de inicio separado del seguimiento longitudinal.
- Coach: prioridad real de sesión/ejecución, decisión rápida y datos de carga; Admin: operación, trazabilidad, tablas legibles. Cada rol conserva densidad propia.
- Microinteracciones discretas, 44px+ touch, foco visible, soporte reduced motion y forced colors. No introducir imágenes externas ni efectos que eleven el coste de render.

## SIGNATURE U51 · Composición real de producto (29-10-2026)

- El estándar de referencia visual se valida **sobre el mismo DOM, estado y datos de IBERFIT**. Las imágenes conceptuales no son evidencia de implementación.
- Cliente Hoy: la acción principal y las rutas Entreno / Evolución / Bienestar forman una sola composición compacta. Las métricas o sesiones se muestran sólo con registros confirmados. El método sigue disponible mediante un disclosure accesible; la prioridad visual es la acción real.
- Coach: preservar la guía funcional de puesta en marcha, reducir ruido y destacar cliente, próxima decisión, agenda y carga. Admin: compactar directorio sin esconder controles de permisos y mostrar únicamente barras de capacidad respaldadas por carga registrada.
- Se reutilizan el isotipo oficial y el controlador de avatares privados M42. No se añaden assets ficticios, imágenes ambientales de personas ni paisajes.
- 320px/móvil/tablet/escritorio, foco, touch, safe areas, accesibilidad, WebAuthn, PWA y tests de sesiones determinan la certificación.

## U55 · Piloto Depth Athletic, sistema de producto (30-10-2026)

- Profundidad no equivale a añadir sombras indiscriminadamente: se consigue mediante jerarquía de plano, contraste editorial y una sola dirección de luz suave, reservada a superficies principales; bordes y sombras están subordinados a la legibilidad.
- Cliente: mayor espacio para próxima acción y datos auténticos, minimizando bienestar duplicado y tarjetas de explicación.
- Coach: área de prioridad con decisiones visibles y resumen de cartera en franja estrecha, sin retirar el recorrido de activación ni acciones de sesión.
- Admin: estadísticas verificadas y directorio centrado en jerarquía de identidades/roles, sin sacrificar los campos de auditoría.
- Móvil 320–390px, tablet y escritorio; SVG vectorial y captura dPR 2/3 cuando haya evidencia; foco contrastado, forced-colors y reduced-motion.
- La referencia visual aprobada es una exigencia de calidad de producto, no garantía de que el piloto esté terminado; no extender a todas las rutas sin aprobación real del usuario.

## U56 · Acabado editorial de alta densidad, sin falsificar datos

- Cliente/Coach/Admin comparten materiales de marca, **no el mismo layout**: primer impacto emocional y próxima acción real en Cliente; decisión y agenda inmediata en Coach; densidad y trazabilidad en Admin.
- Acabado nítido mediante vector SVG, números tabulares, tipografía editorial controlada y capas mate; una sola iluminación suave por portada. No utilizar ilustraciones humanas, imágenes externas ni métricas de muestra.
- Entrada breve solo para títulos principales y solo si no está activado movimiento reducido; sin loops, parallax, componentes que dependan de animación, ni bloqueos de controles.
- El gráfico fuerza enseña exclusivamente serie confirmada y comparable, retícula 0–100%, marcador final real y unidades kg·rep. La maqueta conceptual **no** es un origen de datos ni una captura autenticada.
- Mantener el piloto como WIP del PR #1200. Exigir evidencia 320/390 px dPR2/3, tablet, escritorio, y QA real antes de merge / Canary / PROD.

## Regla permanente · PRODUCT-FIRST · Stitch como director de producto y diseño (31-10-2026)

**Decisión expresa de producto aprobada:** no continuaremos añadiendo cosmética sobre pantallas antiguas como estrategia de transformación visual. El proceso obligatorio es **Stitch define experiencia y sistema visual premium → IBERFIT integra datos, reglas y acciones reales → QA homologa fidelidad y funcionalidad → Canary → producción certificada**.

- Diseño **antes** de implementación: arquitectura de información, decisiones, journeys Cliente/Coach/Admin, pantallas completas y estados, navegación, microinteracciones, responsive, materiales tipográficos/gráficos y sistema de componentes. No 43 ilustraciones sueltas.
- Stitch usa el proyecto existente `1399435845853535416`. La única referencia formalmente aprobada hoy es Cliente Hoy V2.3 390px. La extensión a otros flujos/roles requiere evidencia de nuevas pantallas y aprobación, no inferencia.
- Contrato privado y fuentes: `iberfit/Iberfit-platform/design-stitch/IBERFIT_STITCH_PRODUCT_FIRST_MASTER_2026-10-31.md`. No copiar las exportaciones privadas ni demos al repositorio público.
- La fuente de verdad de permisos, sesiones, clientes, datos, RLS, Auth, ACK, errores/reintentos y persistencia **siempre** es la aplicación real, no un prototipo de Stitch. Si propone nuevas funciones, se revisa su impacto antes de incorporarlas.
- Handoff por ruta/estado: referencia aprobada, datos autorizados, acción canónica, componente, estados, responsive, accesibilidad, error, recuperación y prueba. Transformación visual a nivel de arquitectura, no cascadas de CSS.
- Prioridad de diseño: **viaje Cliente completo → flujo operativo Coach completo → control y auditoría Admin**; extender sistemáticamente a las 43 rutas con densidad distinta por rol.
- No declarar paridad por CI ni capturas sintéticas; contrastar capturas autenticadas y tareas reales en móvil/tablet/desktop. Mantener la PR SIGNATURE visual en Draft hasta completar la fase de diseño y los gates, no publicar una versión inferior al original Stitch.
- Las referencias Stitch **no sustituyen** exigencias del contrato de seguridad, estabilidad, integridad, accesibilidad WCAG 2.2 AA ni rendimiento. Implementar sólo con rollouts reversibles y conservar la funcionalidad.

## SIGNATURE U83 · Resolución y nitidez Retina exigibles

**La calidad visual no es sólo composición; la nitidez física es criterio de aceptación.** Las referencias de Stitch se evalúan en su resolución original sin inferir que un PNG de demostración certifica la aplicación.

- Separar geometría en CSS px y píxeles físicos. Referencia Cliente móvil 390×844 CSS px a dPR 3 = **1170×2532 píxeles físicos** para captura de viewport, sin escalar después el fichero.
- Tipografía real, isotipo oficial e iconos preferentemente vectoriales (SVG); gráficos nítidos con SVG o Canvas escalado correctamente al devicePixelRatio; líneas finas alineadas para evitar borrosidad.
- Imágenes raster visibles: dimensiones intrínsecas/source-set apropiadas para su tamaño efectivo a dPR 2/3, sin ampliar recursos de baja resolución ni añadir peso innecesario. Fotos privadas del usuario permanecen privadas y nunca se sustituyen por imágenes inventadas.
- **Dos niveles de evidencia:** JPEG ligero CSS 1× para las 43 rutas sintéticas y cobertura operativa; **PNG sin pérdida a escala de dispositivo** para referencias artísticas aprobadas, capturando zona superior y scrollport cuando aplique. El JPEG QA con calidad 68/100 no puede utilizarse como patrón de nitidez HD.
- La prueba U83 de Client Hoy 390px dPR3 verifica anchura/altura físicas exactas y deja evidencia protegida en el artefacto existente; **no** equivale a homologación con Stitch, a una prueba autenticada ni a un certificado de legibilidad óptica de todos los assets.
- Homologación final por rol/estado/dispositivo: comparación original Stitch ↔ captura auténtica del mismo estado/datos; geometría, tipografía, densidad, gráficos, navegación, foco y suavidad visual. No forzar todas las 43 rutas a 3× en CI ni inflar Supabase, bundles o QA por una métrica decorativa.

## SIGNATURE U92 · Criterio experto, interacción Stitch y los tres dispositivos · 01/11/2026

- **Stitch es una fuente de diseño de producto e interacción**, no sólo una referencia estética: estudiar y adoptar los viajes, controles, decisiones, navegación, transiciones, estados y densidad que mejoren IBERFIT. La autoridad final es el criterio experto de IBERFIT, con verificaciones de comportamiento real, privacidad y seguridad. No copiar prototipos ni alterar motores de autenticación, autorización, escritura, sesión, ACK o recuperación sin implementar y probar la semántica real.
- **Cliente = aplicación personal de entrenamiento, evolución y bienestar**, donde pueda entender «cómo estoy», «qué ha cambiado», «qué hago ahora» y «qué consulto con mi Coach». Entreno / Evolución / Bienestar son destinos reales, con datos de origen reconocido, periodos, unidades y ausencia explícita de medición. Datos de actividad, autocuestionarios y wearables no son diagnósticos médicos; evitar puntuaciones globales inventadas, etiquetas clínicas y garantías sanitarias. Diagnóstico IRI inicial sigue separado de evolución longitudinal.
- **Coach = tiempo y precisión operativa**. Buscar y seleccionar cliente antes de grandes colas informativas en móvil/tablet, sin perder filtros, seguimiento, notas, sesiones, planificación, publicación ni corrección. La tablet es dispositivo de trabajo prioritario en entrenamiento.
- **Admin = control con trazabilidad**. Móvil para priorizar y resolver, tablet para revisar/editar con seguridad y escritorio para comparar y administrar listas/tablas densas.
- **Tres familias obligatorias por cada ruta/estado:** móvil 320/360/390/430, tablet 768/820/1024 y ordenador 1280/1440/1920 CSS px. Diferenciar disposición y comportamiento (no sólo escalar), probar touch, teclado, scroll, orientación, safe areas, zoom, WCAG 2.2 AA, DPR2/3, imágenes autorizadas y original isotipo. Probar carga, vacío, permisos, offline, error, conflicto, caducidad y recuperación según operación.
- **Herencia para funcionalidades futuras:** primero emplear primitives y tokens semánticos de la app autenticada por rol, preservando las acciones reales. Las experiencias nuevas o cambios de interacción mayores regresan al Stitch existente, se evalúan con matriz de acciones/estados y se integran vía pruebas y despliegue reversible. No introducir CSS paralelo ni HTML DEMO como atajo.
- Referencia privada versionada: `iberfit/Iberfit-platform`, contrato R40 del 01/11/2026. La aprobación artística completa de las 43 rutas sigue pendiente; documentación y tests sintéticos no sustituyen QA auténtica de la app.


## IBERFIT SIGNATURE 360 · aprobación del 12/11/2026

Dirección de producto y estética **aprobada** para Admin, Coach y Cliente. Las referencias
de escritorio proporcionadas en la conversación son el estándar de calidad. No son código
LIVE ni evidencia de sesiones, clientes, fotografías o métricas reales. Usar siempre los
componentes, isotipo oficial de public/isotipo-iberfit.png, tokens y datos auténticos.

Admin: jerarquía de mando, operaciones, CRM, usuarios, IRI inicial, biblioteca, media,
comunicación, auditoría y formularios. Coach: Hoy, agenda, cartera, expedientes, planificación,
constructor, ejecución, evidencia y mensajes. Cliente: acciones autorizadas y sencillas,
entrenamiento real, feedback, progreso y seguimiento separado de IRI inicial.

La visualización debe funcionar por tarea en escritorio, portátil, tablet vertical/horizontal,
320/390/430 px y PWA. La certificación exige flujos reales, accesibilidad, touch, foco,
scroll, formularios, offline/retry, safe areas y pruebas de regresión. Ningún estilo nuevo
modifica control de acceso, WebAuthn, RLS, comandos, datos o recibos de confirmación.
Las imágenes aprobadas no autorizan inventar isotipos ni avatares. La supresión de personas
de PR #1319 permanece fuera de alcance.

La implementación incremental de esta decisión comienza en la hoja canónica existente
src/m26/design/iberfit-premium-v3.css. No confundir el contrato documentado ni un commit
con la entrega final completa; producción requiere gates, respaldo M44 fresco, restauración,
Canary exacto, promoción protegida y readback real de los tres roles.


## SIGNATURE 360 · acabado definitivo aprobado: dorado más discreto

El propietario aprueba el estándar de las capturas «Analítica Admin» y «Coach
Clientes/Planificación/Constructor/Hoy», con la única corrección de disminuir el
brillo y la saturación visual del dorado. **No bajar el nivel**, ni sustituir el
isotipo, las superficies auténticas o el contenido real de cada pantalla.

Esta decisión se consolida para los tres roles en el único CSS de acabado
\`src/m26/design/iberfit-premium-v3.css\` (SIGNATURE 360 QUIET GOLD).
Principios: profundidad verde esmeralda con contraste WCAG, tipografía
editorial selectiva, fondos e isotipo oficial conservados sin recreación, borde
dorado tenue, botones de decisión inequívocos, cero halo dorado neón.
Los estados de error/conexión/confirmación siguen informados por la verdad de
backend; una referencia visual no autoriza datos, clientes ni sesiones ficticias.

Esto es un contrato de calidad visual; **no equivalencia automática con
capturas ni certificación productiva**. Debe acreditarse E2E y comparación
por rol y viewport en SHA congelado, seguidos de M44 restore/rollback,
Canary exacto y un único corte protegido a PROD.

## SIGNATURE CRAFT · jerarquía editorial compartida

Los rótulos de sección, cabeceras de grupos de navegación, etiquetas de indicadores,
rol de identidad y fechas de ventana longitudinal usan el mínimo de 12 CSS px del
sistema tipográfico existente. La información principal conserva mayor jerarquía y
los campos táctiles mantienen su mínimo de 16 px y la geometría específica de sesión.
Los rótulos largos refluyen dentro del ancho disponible: no forzar una línea ni reducir
la letra para encajarlos. Las cabeceras no visibles del rail compacto conservan su
comportamiento responsivo. Esta regla no sustituye el contraste WCAG ni la aceptación
real por dispositivo; comprobar el resultado computado y las secciones desplegadas.
