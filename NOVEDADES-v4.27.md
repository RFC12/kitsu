# Kitsu v4.27.0 — Acceso a tu PC, imágenes y búsquedas con fuentes

## 🖥️ Kitsu ya puede ver y manejar tu PC
Pregunta con naturalidad: *«¿cuánto espacio me queda en mis discos?»*, *«¿qué hora es?»*, *«¿qué es lo que más ocupa en Descargas?»*, *«¿qué programas tengo instalados?»*, *«busca mis PDF de facturas»*.

Herramientas reales: información del sistema, discos, listar y buscar archivos, tamaño de carpetas, leer documentos (Word, Excel, PDF…), escribir, copiar, mover, enviar a la Papelera, abrir archivos o programas, programas instalados, procesos, cerrar programas y PowerShell.

**Seguridad:** leer es libre; cualquier cambio pide permiso; nunca borra unidades, tu carpeta de usuario ni carpetas del sistema; las carpetas sensibles (contraseñas, claves, cookies) piden permiso incluso para mirarlas.

## 👁 Imágenes y pantalla
- `view_image`: describe cualquier foto o captura del PC y transcribe su texto.
- `screenshot`: mira tu pantalla en el momento (Kitsu se oculta para no salir en la foto).
- En el chat, si el modelo elegido no ve imágenes, otro modelo local con visión la describe por él.
- Necesitas un modelo con visión: `qwen2.5vl:7b` (~6 GB) o `qwen2.5vl:3b` (~3 GB), desde *Modelos*.

## 🔎 Búsquedas precisas y sin inventar
- Consulta limpia (quita «busca en internet», «por favor»…), DuckDuckGo → Bing → Wikipedia.
- Abre 4 páginas en paralelo y responde **solo** con su contenido, con citas [1] [2] y las fuentes enlazadas.
- Temperatura baja y la fecha actual en el contexto; si no hay fuentes, lo dice.
- El chat normal también tiene reglas anti-invención: si algo depende de información actual, avisa y sugiere activar 🌐 Internet.
