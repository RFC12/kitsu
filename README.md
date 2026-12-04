<div align="center">

<img src="assets/readme/banner.svg" alt="Kitsu — tu zorrito de escritorio con IA 100 % local" width="100%">

<p>
  <a href="https://github.com/RFC12/kitsu/releases/latest/download/Kitsu-Instalador.exe"><img alt="Descargar" src="https://img.shields.io/github/v/release/RFC12/kitsu?label=descargar&style=for-the-badge&color=ff8a3d&labelColor=12151f&logo=windows&logoColor=white"></a>
  <img alt="Windows" src="https://img.shields.io/badge/Windows-10%20%7C%2011-4aa3ff?style=for-the-badge&labelColor=12151f">
  <img alt="IA local" src="https://img.shields.io/badge/IA-100%25%20local-3ccf91?style=for-the-badge&labelColor=12151f">
  <img alt="Ollama" src="https://img.shields.io/badge/Ollama-Qwen%20%C2%B7%20DeepSeek%20%C2%B7%20GLM-9b7bff?style=for-the-badge&labelColor=12151f">
</p>

*Un compañero de escritorio para Windows que organiza tus archivos, entiende lo que le pides,
programa contigo y vive feliz en una esquina de tu pantalla.*

<img src="assets/readme/divider.svg" alt="" width="100%">

</div>

## ⬇️ Descargar e instalar

| | Enlace | Para qué |
|---|---|---|
| 🦊 | **[Kitsu-Instalador.exe](https://github.com/RFC12/kitsu/releases/latest/download/Kitsu-Instalador.exe)** | Instala o actualiza Kitsu (acceso directo, inicio con Windows y actualizaciones automáticas) |
| 📦 | [Kitsu-Portable.exe](https://github.com/RFC12/kitsu/releases/latest/download/Kitsu-Portable.exe) | Se abre directo, sin instalar |
| 🗂️ | [Todas las versiones](https://github.com/RFC12/kitsu/releases) | Notas de cada versión y archivos anteriores |

1. Descarga y abre **Kitsu-Instalador.exe** (si Windows SmartScreen avisa, pulsa *Más información → Ejecutar de todas formas*; el instalador no está firmado).
2. Si Kitsu ya estaba instalado, el instalador lo **actualiza conservando tus datos**.
3. Al terminar se abre el **🧰 asistente**: revisa tus discos, RAM y GPU y te instala con un clic lo que falte (**Ollama**, el **modelo recomendado para tu PC**, motor de transcripción, Git…).
4. ¿Reinstalar desde cero? Vuelve a descargar el instalador de este mismo enlace: siempre apunta a la última versión.

<details><summary>Compilar desde el código</summary>

Requiere Node.js 22 y (para la voz) .NET 8 SDK. Doble clic en `CONSTRUIR-EXE.bat`, o:

```bat
npm install
dotnet publish native\kitsu-stt\kitsu-stt.csproj -c Release -o native\kitsu-stt\out
npx electron-builder --win portable nsis --x64
```
Las versiones nuevas se publican solas: GitHub Actions compila y sube el instalador a **Releases** (pestaña *Actions → Release de Kitsu → Run workflow*, o al subir una etiqueta `vX.Y.Z`). `npm test` ejecuta las pruebas.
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

## 🚀 Cómo compilar

> Kitsu se compila en tu propio PC. No se distribuye `.exe` por seguridad; tú generas el tuyo.

**Requisitos:**
- **Windows 10/11** (x64)
- **[Node.js](https://nodejs.org)** (LTS)
- **[.NET SDK 8+](https://dotnet.microsoft.com/download)** — opcional, solo para la voz por micrófono
- **[Ollama](https://ollama.com/download/windows)** con un modelo: `ollama pull qwen3:4b`

**Pasos:**
```bat
:: 1) Clona o descarga este repositorio
git clone https://github.com/RFC12/kitsu.git
cd kitsu

:: 2) Ejecuta el script de compilación (hace npm install, compila la voz y crea el .exe)
CONSTRUIR-EXE.bat
```
Al terminar, en la carpeta `dist/` tendrás:
- **Kitsu-Portable-x.y.z.exe** — se abre directo, sin instalar.
- **Kitsu-Instalador-x.y.z.exe** — instala con acceso directo.

Para **probar sin compilar** (modo desarrollo): `PROBAR-SIN-EXE.bat`.

---

## 🗂️ Estructura del proyecto

| Carpeta | Qué contiene |
|---|---|
| `src/` | Proceso principal de Electron, ventana del zorro, dock de chat, organizadores |
| `src/features/` | Módulos: `brain` (Ollama), `watcher` (archivos), `voice`, `system`, `memory`, `adblock`, `desktop/` (fences)… |
| `extension/` | Extensión de navegador (envía páginas a Kitsu + quita-muros anti-adblock) |
| `native/kitsu-stt/` | Ayudante de voz nativo en C#/.NET (reconocimiento WinRT) |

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
