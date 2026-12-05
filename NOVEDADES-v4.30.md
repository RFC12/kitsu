# Kitsu v4.30.2 — Conectar con GitHub sin terminal

- «Conectar con GitHub» muestra el código de un solo uso dentro de Kitsu, ya copiado: pégalo en github.com/login/device, pulsa Continue y Authorize, y Kitsu lo detecta solo.
- Compatible con el formato nuevo y el antiguo de GitHub CLI. Cancelar cierra el proceso de verdad.

# Kitsu v4.30.1 — PDF grandes más rápido y Detener arreglado

- Lotes de hasta 32 bloques: ≈35 % más rápido (un libro de 255 páginas: de ~46 a ~30 min con qwen3-vl en una RTX 5060 Ti).
- Las ilustraciones de un libro ya no pasan por el modelo de visión (solo los PDF escaneados).
- **Entrega por partes**: el PDF traducido se guarda cada 15 páginas; puedes abrirlo mientras sigue.
- Una sola barra de progreso con el tiempo restante.
- **Detener**: corta el traductor al instante, nunca se queda bloqueado y guarda las páginas ya traducidas.

# Kitsu v4.30.0 — Gestor de almacenamiento, liberar memoria y OCR pulido

## 💾 Gestor de almacenamiento
- **Resumen**: tus unidades con espacio libre. «Analizar» recorre una unidad o carpeta en segundo plano (unos 100.000 archivos en ~12 s) y muestra qué carpetas ocupan más; haz clic para entrar.
- **Archivos pesados**: los 200 más grandes, con filtro por tamaño, «Mostrar» y «Papelera».
- **Basura**: temporales, cachés de shaders (DirectX, NVIDIA, AMD), navegadores, apps, cachés de programación, volcados, miniaturas, Windows Update y la Papelera (con confirmación). Lo que necesita administrador pide permiso a Windows.
- **Duplicados**: compara el contenido real (SHA-1), no solo el nombre. Propone conservar el más antiguo, nunca deja borrar todas las copias y envía a la Papelera.
- **Procesos**: los que más RAM usan, con «Cerrar» (los del sistema están protegidos).
- **Automático**: limpieza semanal de la basura segura y aviso cuando una unidad baja del 10 % libre.

## 🧹 VRAM y RAM
- «Liberar memoria»: descarga la IA de la GPU, detiene motores ociosos, vacía las cachés de Kitsu y recorta la RAM que los programas no usan (sin cerrarlos).
- Al salir de Kitsu se libera todo y **Ollama se cierra**; se abre solo con Kitsu. Desactivable en *Rendimiento y recursos*.

## 🌍 OCR
- Fotos: lectura con qwen3-vl (texto curvo, con perspectiva o poca luz) y posición afinada con el OCR de Windows.
- Capturas y documentos: OCR de Windows ampliando la imagen si la letra es pequeña, y uniendo los trozos de cada renglón.
- Borrado inteligente que conserva sombras y textura; traducción línea por línea con contexto; mismo tamaño, grosor, color y mayúsculas.

## 💬 Chat del zorro
- Cualquier acción sobre tu PC va al asistente con herramientas; las preguntas actuales se buscan en internet con fuentes.
- «libera la memoria», «cierra ollama», «qué ocupa más espacio», «busca duplicados», «limpia la basura».
