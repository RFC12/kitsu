<div align="center">

<picture>
  <source media="(max-width: 700px)" srcset="assets/readme/banner-mobile.svg">
  <img src="assets/readme/banner.svg" alt="Kitsu — tu zorrito de escritorio con IA 100 % local" width="100%">
</picture>

<a href="https://github.com/RFC12/kitsu/releases/latest/download/Kitsu-Instalador.exe"><img src="assets/readme/btn-descargar.svg" alt="Descargar Kitsu para Windows" width="340"></a>

<a href="https://github.com/RFC12/kitsu/releases/latest"><img alt="Versión" src="https://img.shields.io/github/v/release/RFC12/kitsu?label=versi%C3%B3n&style=flat-square&color=ff8a3d&labelColor=12151f"></a>
<img alt="Windows 10/11" src="https://img.shields.io/badge/Windows-10%20%7C%2011-4aa3ff?style=flat-square&labelColor=12151f">
<img alt="IA 100% local" src="https://img.shields.io/badge/IA-100%25%20local-3ccf91?style=flat-square&labelColor=12151f">
<img alt="Ollama" src="https://img.shields.io/badge/Ollama-Qwen%20·%20DeepSeek%20·%20GLM-9b7bff?style=flat-square&labelColor=12151f">

*Organiza tus archivos, entiende lo que le pides, programa contigo y vive en una esquina de tu pantalla.*

<img src="assets/readme/divider.svg" alt="" width="100%">

</div>

## ⬇️ Descargar e instalar

- 🦊 **[Kitsu-Instalador.exe](https://github.com/RFC12/kitsu/releases/latest/download/Kitsu-Instalador.exe)** — instala o actualiza (acceso directo, inicio con Windows y actualizaciones automáticas).
- 📦 **[Kitsu-Portable.exe](https://github.com/RFC12/kitsu/releases/latest/download/Kitsu-Portable.exe)** — se abre directo, sin instalar.
- 🗂️ **[Todas las versiones](https://github.com/RFC12/kitsu/releases)** — notas y archivos anteriores.

**Pasos**
1. Abre **Kitsu-Instalador.exe**. Si SmartScreen avisa: *Más información → Ejecutar de todas formas* (no está firmado).
2. Si ya tenías Kitsu, se **actualiza conservando tus datos**.
3. Al terminar se abre el **🧰 asistente**: revisa discos, RAM y GPU e instala con un clic lo que falte (**Ollama**, el **modelo para tu PC**, transcripción, Git…).
4. ¿Reinstalar desde cero? Usa el mismo enlace: siempre es la última versión.

<details>
<summary><b>Compilar desde el código</b></summary>

Requiere **Node.js 22**, **Windows 10/11 x64** y (solo para la voz) **.NET 8 SDK**.

```bat
git clone https://github.com/RFC12/kitsu.git
cd kitsu
CONSTRUIR-EXE.bat
```

O paso a paso:

```bat
npm install
npm test
npx electron-builder --win nsis
```

Para probar sin compilar: `PROBAR-SIN-EXE.bat`.
Las versiones se publican solas con GitHub Actions (*Actions → Release de Kitsu → Run workflow*).
</details>

## ✨ ¿Qué es Kitsu?

Kitsu es una mascota de escritorio (desktop pet) para **Windows**, hecha en **Electron**, que combina
ternura con utilidad real. Su "cerebro" es **Ollama corriendo en tu propio PC** (modelo `qwen3:4b` por
defecto), así que **todo es gratis, privado y sin claves de API** — nada se envía a servidores externos.

No es solo un adorno: Kitsu organiza descargas y documentos, abre apps y webs, controla música y energía,
quita muros "Ad-Blocker Detected", te escucha por voz y conversa contigo, todo desde una esquina de la pantalla.

---

## 🌟 Características

### 🧠 Cerebro local (Ollama)
- Chat e interpretación de órdenes con IA **100% local y privada** (modelo `qwen3:4b` por defecto).
- Memoria persistente: *"recuerda que…"*, *"¿qué recuerdas?"*, *"olvídate de…"*.
- **🪫 Ahorro de recursos**: libera el modelo de la GPU/RAM en cuanto responde, para no pisar tus juegos.

### 🧑‍💻 Modo Proyecto — tu IA de programación y trabajo, 100 % local
Ábrelo desde el menú del zorro (**🧑‍💻 Modo Proyecto**) o escribiendo en el chat **«modo proyecto»** (o `proyecto: <tarea>`).
- **✨ Modo Auto (enrutador inteligente)**: según lo que pidas, Kitsu decide solo si **analizar el documento** adjunto, **ver una imagen**, **buscar en internet**, **responder** o **trabajar en tu proyecto** con el agente, y **elige el mejor modelo instalado** para esa tarea (código, razonamiento, documentos, visión), teniendo en cuenta tu GPU y el banco de pruebas. Te muestra la ruta, el modelo y el motivo, y pide permiso ante cualquier acción riesgosa.
- **Agente de programación** sobre Ollama: busca en el código, lee por fragmentos, edita (`str_replace`, parches, archivos nuevos), ejecuta pruebas y compilaciones, y te enseña **el diff, el comando, su código de salida y el modelo que hizo el trabajo**. Botón **Detener** que corta también el proceso en marcha.
- **Chat de trabajo** en cada proyecto: escribir y editar textos, analizar documentos (Word, Excel, PowerPoint, PDF, código, CSV…) e imágenes (con un modelo con visión), lluvia de ideas, aprender paso a paso. Opción **🌐 Web** para buscar y citar fuentes.
- **Proyectos ilimitados** con su carpeta, instrucciones, conocimiento (sin tope de archivos) y conversaciones. **Automatizaciones** a la hora que elijas.
- **Modelos**: ve los instalados con su nombre exacto, tamaño y capacidades; compara candidatos de **Qwen, DeepSeek y GLM** (`qwen3:4b`, `qwen2.5-coder:7b`, `deepseek-r1:8b`, `gpt-oss:20b`, `qwen3-coder:30b`, `glm-4.7-flash`…) y descarga solo lo que pulses. Segundo modelo opcional como **revisor del diff** (por turnos si falta memoria). **Verificación de herramientas** de cada modelo.
- **Probar modelos en este PC**: CPU, RAM, GPU (VRAM dedicada vs. compartida) y disco; misma tarea en copias idénticas de un proyecto temporal; mide acierto, uso de herramientas, tiempo y tokens/s, y **recomienda el más rápido que lo resolvió**.
- **Git y GitHub** con tu sesión de `gh`: issues, PR, ramas, commits, push y pull requests. Rutina sin preguntas; **borrar, salir de la carpeta o publicar siempre pide confirmación**. Las credenciales nunca llegan al modelo.
- Opcional: abrir **Claude Code** en la carpeta con un modelo local (`Claude Code · gpt-oss:20b · local`). Kitsu funciona solo, sin Claude Code ni Freebuff.
- Ajusta contexto, hilos y permanencia en memoria a tu PC, **respeta el modo gaming** y **nunca cambia a un proveedor en la nube**.

### 🧰 Instalador inteligente y asistente de requisitos
- El instalador detecta si Kitsu ya está en tu equipo y **actualiza conservando tus datos**; al terminar abre Kitsu.
- El **asistente** mide **todos tus discos** (modelo, tipo NVMe/SSD/HDD, espacio libre por unidad), CPU, RAM y GPU (VRAM dedicada y compartida), y revisa **Ollama, el modelo recomendado para tu PC, Python + transcripción/traductor, .NET (voz), Git, GitHub CLI y Node.js**. Instala lo que falte con un clic y, si el disco de los modelos está lleno, propone moverlos al disco con más espacio.
- Ábrelo cuando quieras desde el menú (**🧰 Asistente de instalación y requisitos**) o escribiendo «asistente».

### 📂 Organizador de archivos (Descargas y Documentos)
- Ordena por **tipo y formato** en subcarpetas (`Documentos/PDF`, `Documentos/Excel`, `Imágenes/PNG`…).
- **Agrupa familias de nombres** repetidos (`Kitsu-v4.x`, `actualizacion-vNN…`, `copia (1)/(2)`) en una carpeta.
- **⭐ Recientes**: carpeta con accesos a lo último que usaste de verdad, lo más nuevo primero.
- Tres niveles: **Suave** (no mueve nada solo), **Medio** (ordena archivos) y **Agresivo** (ordena y agrupa).
- Duplicados idénticos → a la Papelera (recuperables). Todo con **Deshacer**.

### 🖥️ Organizador del escritorio (estilo Fences)
- Agrupa los iconos del escritorio en "fences" bonitos por categoría, con búsqueda y color propio.
- Clasificación automática de apps instaladas (Gaming, Desarrollo, Comunicación…).

### 🛡️ Ayuda anti-adblock
- Extensión propia (MV3) que quita los muros **"Ad-Blocker Detected"** y neutraliza los detectores
  más comunes (incluye el bloqueo de red de **Brave Shields**).
- Detecta tus navegadores (Chrome, Edge, Brave, Opera, Vivaldi) y carga la extensión.

### 🎙️ Modo Jarvis (asistente por voz, en español)
- Palabra clave + escucha continua + respuestas habladas. Pulsa **Ctrl+Espacio** para hablarle.
- Motor de voz **nativo** (`kitsu-stt`, C#/.NET) que usa el reconocedor moderno de Windows (OneCore/WinRT).
- Comandos: hora y fecha, clima, abrir apps y webs, buscar en Google/YouTube, **bloquear/suspender/apagar**,
  brillo, modo oscuro, Wi-Fi, batería y estado (CPU/RAM/disco), vaciar papelera, temporizadores, chistes, y más.

### 🎨 Y además
- Animación fluida adaptada a cualquier monitor (60/120/144 Hz), con baile al detectar música.
- Comprimidos con **contraseña**: si un `.rar`/`.zip`/`.7z` pide clave, Kitsu te muestra una barra para escribirla.
- Capturas, control de música, cierre de ventanas de navegador repetidas, y mucho más.

---

## 🗂️ Estructura del proyecto

- **`src/`** — proceso principal de Electron, ventana del zorro, chat y organizadores.
- **`src/features/`** — módulos: `brain` (Ollama), `project` (modo Proyecto), `watcher`, `voice`, `system`, `memory`, `adblock`, `desktop/`…
- **`extension/`** — extensión de navegador (envía páginas a Kitsu y quita muros anti-adblock).
- **`native/kitsu-stt/`** — ayudante de voz nativo en C#/.NET (WinRT).
- **`test/`** — pruebas (`npm test`).

---

## 🔒 Privacidad

Kitsu funciona **sin conexión** para lo esencial: la IA corre en tu máquina con Ollama, no hay cuentas ni
claves, y tus archivos y conversaciones **no salen de tu PC**. Las únicas conexiones son las que tú pidas
(buscar en la web, clima, etc.).

---

<div align="center">

<img src="assets/readme/divider.svg" alt="" width="100%">

**Hecho con 🧡** ⚜️

*Kitsu — pequeño zorro, gran ayudante.*

</div>
