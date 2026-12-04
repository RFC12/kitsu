# Kitsu v4.23.0 — Modo Proyecto 🧑‍💻

Tu IA de programación y trabajo **100 % local** sobre Ollama: sin suscripción, sin cobro por token y sin nube.

## Cómo abrirlo en Windows
- Clic derecho en el zorro (o en el icono de la bandeja) → **🧑‍💻 Modo Proyecto**.
- O escribe en el chat de Kitsu: **«modo proyecto»**. Para llegar con la tarea escrita: `proyecto: arregla la prueba que falla`.

## Qué incluye
| Área | Detalle |
|---|---|
| Agente | Buscar texto y archivos, leer por fragmentos, editar (`str_replace`, `write_file`, `apply_patch`), ejecutar `npm test`, `pytest`, compilaciones… con su salida real. Informe final con diff, comandos, códigos de salida, modelo, tiempo y tok/s. **Detener** mata también el proceso activo. |
| Chat | Escritura, análisis de documentos (Word/Excel/PowerPoint/PDF/código/CSV) e imágenes, ideas, traducción, aprendizaje. Fuentes del proyecto citadas. Búsqueda web opcional. |
| Proyectos | Ilimitados. Carpeta, instrucciones, conocimiento sin tope de archivos, conversaciones y automatizaciones programadas. |
| Modelos | Instalados (nombre exacto, tamaño, contexto, herramientas/visión/razonamiento) y candidatos Qwen, DeepSeek, GLM y gpt-oss con su tamaño antes de descargar. Revisor opcional del diff, por turnos en equipos con poca memoria. Prueba de llamadas a herramientas por modelo. |
| Rendimiento | «Probar modelos en este PC»: hardware real (VRAM dedicada vs. compartida), misma tarea en copias idénticas, acierto + herramientas + tiempo + tok/s, recomendación guardada en `%APPDATA%\kitsu\kitsu-proyectos\banco-de-pruebas.json` y visible en **Modelos y rendimiento**. |
| Git/GitHub | Estado, issues, PR, ramas, commits, push y PR con tu sesión de `gh`. Instalación de Git/gh con un clic (winget). |
| Seguridad | Rutina en la carpeta sin preguntas; borrar, salir de la carpeta, instalar programas globales, push o publicar en GitHub **siempre piden confirmación**. Tokens y contraseñas se ocultan antes de llegar al modelo o al historial. |
| Recursos | Contexto según la memoria libre, hilos del optimizador de Kitsu, modelo cargado entre pasos, pausa en modo gaming y liberación de la GPU al cerrar. Nunca cambia a la nube. |

## Freebuff / Codebuff
Revisé [Freebuff](https://github.com/CodebuffAI/freebuff) (Apache-2.0). El SDK publicado (`@codebuff/sdk` 0.10.7) exige una clave de Codebuff y su servidor: sin credenciales falla con *"Codebuff API key not found"*. Su modo BYOK sin cuenta solo existe en el monorepo sin publicar (Bun, ~84 MB). Por eso el flujo equivalente (buscar → leer → editar por reemplazo exacto → ejecutar → devolver la salida real al modelo) está escrito directamente sobre Ollama en `src/features/project/`, sin dependencias nuevas.

## Pruebas
`npm test` ejecuta las pruebas del modo Proyecto contra un Ollama simulado (`test/mock-ollama.js`).

## v4.23.1
- Los créditos con nombre personal se quitaron de la app y del README.
- Las actualizaciones automáticas ahora se descargan de las Releases de este repositorio (`RFC12/kitsu`).

## v4.24.0
- **Instalador inteligente**: detecta una instalación previa y actualiza conservando tus datos; al terminar abre Kitsu.
- **🧰 Asistente de instalación y requisitos** (se abre solo tras instalar/actualizar, o desde el menú o escribiendo «asistente»): mide todos los discos y volúmenes, CPU, RAM, GPU (VRAM dedicada/compartida) y revisa Ollama, el modelo recomendado para tu PC, el disco de los modelos, Python + motor de transcripción/traductor, .NET Desktop Runtime (voz), Git, GitHub CLI, Node.js y Claude Code opcional. Instala lo que falte con un clic (winget / biblioteca de Ollama).
- **✨ Modo Auto**: enrutador inteligente que decide entre analizar documento, ver imagen, buscar en internet, responder o usar el agente en tu proyecto, y elige el mejor modelo instalado para cada tarea (muestra ruta, modelo y motivo). Lectura de PDF también sin Python (pdf-parse).
- **Releases automáticas**: GitHub Actions compila en Windows y publica el instalador, el portable y `latest.yml` al subir una etiqueta `vX.Y.Z`.

## v4.24.1
- Enlaces de descarga permanentes (`releases/latest/download/Kitsu-Instalador.exe`) y sumas SHA-256 en cada release.
- Sección «Descargar e instalar» en el README (instalar, actualizar, reinstalar desde cero y compilar desde el código).

## v4.24.2
- **Detección dinámica de componentes**: Kitsu relee el PATH de Windows y las carpetas de instalación conocidas, así que reconoce al momento Git, GitHub CLI, Node.js, Python, Claude Code u Ollama recién instalados, sin reiniciar. El asistente se revisa solo cada 5 segundos (y al volver a la ventana) y marca en verde lo que se acaba de instalar.

## v4.25.0
- **Enviar sin bloqueos**: ya no hace falta crear un proyecto; si no hay ninguno, Kitsu usa «Chat rápido» y responde al momento (estilo ChatGPT/Gemini/Claude). Bienvenida con sugerencias: analizar, diseñar, crear, investigar, ideas y programar.
- **🎨 Modo Diseño**: «diseña un logo / póster / tarjeta / página…» → Kitsu genera el diseño y lo muestra **en vivo** dentro del chat (vista escritorio/móvil, ampliar, copiar código, guardar HTML).
- **✍️ Modo Creativo**: cuentos, poemas, guiones, eslóganes e ideas con más imaginación (temperatura y estilo creativos).
- **🐙 Cuenta de GitHub**: conectar con un clic (GitHub CLI), ver tus repositorios, **clonar y abrir** como proyecto, y **subir un proyecto local a GitHub** como repo privado. Las credenciales nunca llegan al modelo.
- **Temas**: oscuro, **claro** y **negro**, con color de acento naranja, violeta, azul, verde, rosa o **blanco y negro**. Botón 🎨 Tema en la barra superior.

## v4.26.0
- **🦊 Lanzador**: al hacer clic derecho en el zorro se abre un panel visual en lugar del menú de Windows. Accesos rápidos en tarjetas, categorías (Organizar, Mantenimiento, Rendimiento, Navegadores, Voz, Zorrito, Actualizaciones) con interruptores y opciones, **búsqueda de cualquier función** (escribe y pulsa Enter), estado de la IA, el modelo y la RAM, y sigue tu tema y color. Se construye desde el mismo menú de Kitsu, así que siempre trae todas las opciones. El menú clásico sigue en el icono de la bandeja y en el botón «☰ Menú clásico».
