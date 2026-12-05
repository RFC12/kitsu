<p align="center"><picture><source media="(max-width: 700px)" srcset="https://raw.githubusercontent.com/RFC12/kitsu/main/assets/readme/banner-mobile.svg"><img src="https://raw.githubusercontent.com/RFC12/kitsu/main/assets/readme/banner.svg" alt="Kitsu" width="100%"></picture></p>

## ⬇️ Descargar

| | Archivo | Para qué |
|---|---|---|
| 🦊 | **Kitsu-Instalador.exe** | Instala o actualiza Kitsu: acceso directo, inicio con Windows y actualizaciones automáticas |
| 📦 | Kitsu-Portable.exe | Se abre directo, sin instalar |
| 🔐 | SHA256SUMS.txt | Huellas para comprobar que la descarga está íntegra |

> Enlace permanente a la última versión: `https://github.com/RFC12/kitsu/releases/latest/download/Kitsu-Instalador.exe`
> Los archivos con número de versión (`Kitsu-Instalador-X.Y.Z.exe`, `latest.yml`, `.blockmap`) los usa el actualizador automático.

## ✨ Novedades
- **🧠 Qwen4-35B-A3B integrado como modelo de programación**: MoE de 35B con solo 3B activos, en versión de 2 bits (26 GB, GPU + RAM). Kitsu lo usa solo para el agente, el código, los diseños y los objetivos del tipo «optimiza este juego hasta que funcione». qwen3-vl sigue siendo el modelo rápido para el chat y las imágenes.
- **📂 El agente entra en las carpetas de tu PC**: aunque estés en «Chat rápido», si pides «optimiza el port de X», «arregla mi app» o escribes una ruta como `F:\Juegos\…`, Kitsu busca la carpeta en tus bibliotecas de Steam, Epic y GOG, en tus unidades, en Documentos, Escritorio y Descargas, en tus proyectos y en **tus repositorios de GitHub ya vinculados** (los clona solo). Eliges con un clic y el agente empieza; lo destructivo, salir de la carpeta o publicar siempre te pide permiso.
- **🔄 Actualizador dentro de Kitsu**: ventana propia con porcentaje, MB descargados, velocidad, tiempo restante y novedades. Solo descarga las partes que cambiaron. Luego instala en silencio con una **barra de instalación inteligente** que sigue visible mientras Kitsu se reemplaza, se **reinicia solo** y te recibe con «¡Kitsu actualizado!». Revisa GitHub cada 30 minutos, y si estás jugando o el agente está trabajando, espera a que termines.
- **📚 Fuentes verificables**: para ciencia y salud consulta OpenAlex, Crossref, PubMed y arXiv (con DOI, año y número de citas), y para programación Stack Overflow (respuestas aceptadas). Las respuestas se argumentan: respuesta directa → evidencia con [n] → matices → conclusión. El agente tiene la herramienta `verified_search`.
- **🌍 Traducción completa**: además de párrafos, encabezados, pies, notas al pie, comentarios y notas del orador, ahora traduce **gráficos y SmartArt**, comentarios y **nombres de hojas de Excel** (actualizando las fórmulas que los usan) y el **texto dentro de las imágenes** de Word, PowerPoint y Excel. Formatos nuevos: **HTML, EPUB, ODT, ODS, ODP, CSV y JSON**; conserva etiquetas, estilos, enlaces, claves y marcadores como `{name}` o `%s`, y no toca el código de Markdown.
- **🦊 Zorro con física natural**: al arrastrarlo te sigue con suavidad y se inclina según la velocidad. Al soltarlo conserva el impulso, cae con rebote y se aplasta un poco al aterrizar. Al pasear frena antes de los bordes y al pararse se desliza en lugar de detenerse en seco.

## ✨ Novedades de la 4.31
- **📚 PDF y documentos largos, el doble de rápido**: en documentos largos la IA trabaja entera en la GPU (medido en una RTX 5060 Ti: 59 frente a 38 tokens/s). Un libro de 255 páginas pasa de ~55 a ~25 min, se entrega por partes y muestra una **tarjeta con el porcentaje** y el tiempo restante dentro del chat.
- **✍️ Compositor rediseñado**: más limpio. Adjuntar, los tres modos y un único botón «⚙ Opciones» (motor, modelo, revisor, razonar e internet) con resumen de lo elegido; Enviar es un botón redondo.
- **🗑 Papelera en el gestor de almacenamiento**: ves qué contiene y cuánto ocupa en cada disco, restauras o eliminas elemento por elemento y la vacías con confirmación.
- **🐙 Conectar con GitHub dentro de Kitsu**: sin terminal. Kitsu te muestra el **código de un solo uso** en grande, lo copia, abre `github.com/login/device` y detecta solo cuándo autorizas (después configura Git). El token lo guarda GitHub CLI de forma segura y nunca llega al modelo.
- **📚 Traducir libros y PDF grandes sin tanta espera**: lotes 2,5 veces más grandes (≈35 % más rápido) y las ilustraciones de un libro ya no pasan por el modelo de visión. Además **se entrega por partes**: el PDF se guarda cada 15 páginas para que empieces a leer mientras sigue, con una sola barra de progreso y el tiempo restante.
- **■ Detener arreglado**: corta de verdad la traducción (responde al instante), nunca se queda en «deteniendo…» y conserva las páginas ya traducidas.
- **💾 Gestor de almacenamiento**: qué carpetas y archivos consumen más gigas, con navegación por carpetas. Ranking de **archivos pesados**, limpieza de **basura segura** (temporales, cachés de shaders, navegadores, apps y programación, volcados, Windows Update) y **duplicados idénticos** comparados por contenido. También **procesos** que más RAM usan y modo **automático** (limpieza semanal y aviso de poco espacio).
- **🧹 Liberar VRAM y RAM** con un botón (en la tarjeta de GPU, el lanzador, el gestor o diciendo «libera la memoria»). **Al salir de Kitsu se libera todo y Ollama se cierra**; vuelve a arrancar cuando abres Kitsu.
- **🌍 OCR de fotos mucho más pulido**: en fotos lee con el modelo de visión y afina la posición con el OCR de Windows. Borra solo las letras conservando sombras y textura, traduce cada línea con contexto y respeta tamaño, grosor, color y mayúsculas.
- **💬 Chat del zorro más capaz**: entiende cualquier petición de acción sobre tu PC (instalar, crear, mover, comprimir, revisar…), busca en internet con fuentes y abre el gestor o libera memoria con tus palabras.
- **🌐 Idioma del asistente**: botón de idioma junto a «Tema» (por defecto el de tu Windows). Kitsu responde, razona y explica lo que hace en Español, English, Português, Français, Deutsch, Italiano, 日本語, 中文, 한국어 o Русский. Las fechas se escriben ya en tu idioma para que nunca salgan mal traducidas.
- **🎨 Personalizar Kitsu** (clic en el logo): tema (Sistema, Oscuro, Claro, Negro), color propio, fondo (Liso, Resplandor, Aurora, Cuadrícula), esquinas, tamaño y tipo de letra, densidad, mensajes minimalistas, ancho del chat, avatar, animaciones, cómo se ve el razonamiento (plegado, abierto u oculto) y **qué hace un clic en el zorro** (abrir el chat, abrir el lanzador o nada). También se aplica al lanzador.
- **🖥️ Tarjeta de GPU en vivo**: icono de tarjeta gráfica con el color del fabricante (NVIDIA, AMD, Intel), uso de la GPU, VRAM y RAM, y **en qué % de la GPU está la IA**.
- **💭 Razonamiento ordenado**: plegado por defecto; «Razonar» ya no se usa en las preguntas sobre tu PC, que van siempre con el modelo rápido.
- **📋 Pegar y arrastrar, como en el navegador**: **Ctrl+V** pega capturas, imágenes copiadas de una web y archivos copiados en el Explorador. Puedes **arrastrar documentos e imágenes a cualquier parte de la ventana**, también imágenes arrastradas desde el navegador. Cada adjunto muestra su miniatura.
- **🧠 qwen3-vl:8b como modelo principal, afinado para tu PC**: un solo modelo que ve imágenes, usa herramientas y responde al instante. Kitsu calcula un **contexto único** según tu GPU (sin recargas entre funciones), activa flash attention y caché KV en q8, deja **una sola IA cargada** y la **precarga** al abrir Kitsu y al salir de un juego. Usa la variante *instruct*, que responde directo, y la variante que razona solo con «Razonar».
- **🤖 Motores de agente intercambiables**: **Kitsu Agente, OpenCode, Aider y Cline (VS Code)**, todos gratis y con tus modelos de Ollama. Se instalan con un clic, se eligen en el modo 🤖 Agente o se abren en terminal / VS Code. Si un motor externo no lo logra, Kitsu Agente termina la tarea.
- **🌍 Traducir fotos y documentos conservando el diseño**: adjunta un Word, Excel, PowerPoint, PDF o imagen y pide «tradúcelo al inglés». Recibes el archivo nuevo con el mismo diseño; el original no se toca. Las imágenes en idiomas sin OCR de Windows (japonés, coreano, ruso…) se leen con el modelo de visión.
- **🛠️ Modo objetivo en tu PC**: «optimiza mi PC para juegos», «mi juego va lento», «instala DirectX y Visual C++». Diagnostica con datos reales, aplica un cambio cada vez (con permiso), mide el efecto y sigue hasta lograrlo. Instala runtimes con winget: DirectX, Visual C++, Java, .NET, XNA, Vulkan y PhysX.
- **🖥️ Acceso a tu PC**: pregúntale a Kitsu por tus **discos y espacio libre, la hora, RAM, CPU, GPU, batería, red, programas instalados, procesos o tus archivos**, y lo revisa con datos reales (nada de instrucciones genéricas). Busca archivos, mide qué ocupa más espacio, lee documentos, copia, mueve, abre o cierra programas. Leer es libre; **todo cambio pide tu permiso** y borrar manda a la Papelera. Funciona en el chat del zorro y en el modo Proyecto (también en modo «Chat»).
- **👁 Imágenes**: mira cualquier foto o captura de tu PC y **tu pantalla en vivo** («¿qué error me sale en pantalla?»). Si el modelo elegido no ve imágenes, Kitsu usa automáticamente uno con visión (recomendado: `qwen2.5vl:7b`, o `qwen2.5vl:3b` para PCs justos).
- **🔎 Búsquedas precisas y sin inventar**: busca en DuckDuckGo y Bing (con Wikipedia de respaldo), abre las mejores páginas y responde **solo con lo que dicen**, con **citas [1] [2]** y la lista de fuentes enlazadas. Si las fuentes no lo dicen, te lo dice.
- **🦊 Lanzador nuevo**: clic derecho en el zorro → panel visual con accesos rápidos, categorías con interruptores y **buscador de funciones**.
- **Enviar sin bloqueos** (estilo ChatGPT/Gemini/Claude), **🎨 diseños en vivo** dentro del chat, **✍️ modo creativo**, **🐙 cuenta de GitHub** (conectar, clonar, subir proyectos) y **temas claro / oscuro / negro** con color de acento.
- **✨ Modo Auto**: Kitsu decide si analizar tu documento, ver una imagen, buscar en internet, responder o trabajar en tu proyecto, y **elige el mejor modelo instalado** para cada tarea. Te muestra la ruta, el modelo y el motivo.
- **🧰 Instalador inteligente + asistente**: detecta si Kitsu ya está instalado y actualiza conservando tus datos; mide **todos tus discos** (NVMe/SSD/HDD y espacio por unidad), CPU, RAM y GPU, e instala con un clic lo que falte: **Ollama**, el **modelo recomendado para tu PC**, transcripción y traductor, .NET (voz), Git, GitHub CLI y Node.js.
- **🧑‍💻 Modo Proyecto**: agente de programación local (buscar, leer, editar, ejecutar pruebas) con diff, comando y código de salida; chat de trabajo con documentos e imágenes; proyectos ilimitados; modelos **Qwen · DeepSeek · GLM**; banco de pruebas en tu PC; Git y GitHub.
- Reparar PC, traductor de archivos y limpieza profunda (Tron).

## 🛠️ Primer uso
1. Abre **Kitsu-Instalador.exe** (si SmartScreen avisa: *Más información → Ejecutar de todas formas*).
2. Al terminar se abre el **asistente**: pulsa **Instalar todo lo que falta**.
3. Clic derecho en el zorro → **🧑‍💻 Modo Proyecto**, o escribe en el chat **«modo proyecto»**.

> 🔒 Todo funciona en tu PC con [Ollama](https://ollama.com): sin cuentas, sin claves y sin nube.
