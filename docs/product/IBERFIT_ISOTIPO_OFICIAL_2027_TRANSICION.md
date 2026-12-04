# Transición controlada del isotipo oficial 2027

Dirección aprobó el 04/12/2026 la referencia gráfica superior de emblema_dorado_de_brazo_y_hojas.png. Sustituye la dirección anterior para aplicaciones futuras. La imagen de referencia es una generación aprobada; el SVG es una reconstrucción de sus contornos, no un vector original recuperado. El lettering Huella óptica se conserva exactamente, las siete letras y sus posiciones. Anillo circular concéntrico, 9 contornos, sin rotación global; preservadas las salidas superior, inferior y lateral. Las variantes conservan los contratos viewBox 520x520 y 660x140. La revisión local de máscara tuvo coincidencia aproximada 94,6%, no identidad píxel a píxel.

**Borrador incompleto: no fusionar ni publicar.** Sustitución de los SVG compartidos en rama aislada. No se han cambiado los binarios activos ni la política de caché; no se declara paridad de identidad. No se cambia el release ni se desactiva ningún control histórico. Es imprescindible terminar la migración de los derivados, cotejar el máster con la referencia aprobada y validar la integración.

App: regenerar public/isotipo-iberfit.png y public/iberfit-email-isotipo.png, iconos PWA y Android/iOS/Wear OS; conservar metadatos históricos de imágenes de ejercicios y versiones; versionar brand-truth y contratos históricos sin falsificar origen ni hashes; revisar pantallas de login/roles, informes IRI y evolución, notificaciones, email y caché de service worker. Ejecutar CI, pruebas nativas y multidispositivo en Canary antes de producción.

No modificar fotografías históricas, PDFs ya emitidos ni copias de recuperación. No mutar datos, Supabase ni funciones del producto. La publicación final requiere QA real y rollback.
