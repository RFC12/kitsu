# Kitsu 🦊 v2 — tu zorrito de escritorio con TU ChatGPT

Kitsu vive sobre tu barra de tareas, pasea y te acompaña. Al hacerle clic abre **tu ChatGPT de siempre**, con la sesión que inicias con tu cuenta de Google. Ahí están tus chats, tus GPTs y tu plan (gratis o Plus). **No usa API de pago ni claves.**

## Crear el .exe (una sola vez)

1. Instala **Node.js LTS** desde https://nodejs.org.
2. Descomprime esta carpeta y haz doble clic en **`CONSTRUIR-EXE.bat`**.
3. En la carpeta `dist` encontrarás dos archivos:
   - `Kitsu-Portable-2.0.0.exe`, que se abre sin instalar.
   - `Kitsu-Instalador-2.0.0.exe`, que instala Kitsu con acceso directo.

Si Windows muestra "Windows protegió su PC", pulsa **Más información → Ejecutar de todas formas**. Pasa porque el .exe no está firmado.

## Primer uso: entrar a ChatGPT

Google bloquea a propósito el botón “Continuar con Google” dentro de apps como Kitsu. Usa una de estas dos formas, que sí funcionan:

1. **Correo y contraseña** en la ventana de Kitsu (el que bloquea es Google, no ChatGPT). Si tu cuenta solo entra con Google, abre chatgpt.com en Brave una vez y ponle contraseña en Ajustes → Seguridad.
2. **Botón 🌐 “Abrir en mi navegador”** (en ⚙️, o escribe `navegador`): abre ChatGPT en tu Brave, donde tu sesión de Google ya funciona. Kitsu te acompaña al lado.

## Qué puede hacer

| | |
|---|---|
| **Clic en Kitsu** | Abre o cierra tu ChatGPT junto al zorro |
| **Arrastrarlo** | Lo mueves; al soltarlo cae a la barra de tareas |
| **Ratón encima** | Lo acaricias 💕 |
| **Clic derecho** | Menú: pasear, voz, ocultar, salir |
| **Mientras ChatGPT responde** | Kitsu se pone a pensar (•••) |
| **Al terminar la respuesta** | Te la lee en voz alta con la voz gratuita de Windows y te enseña un resumen en su burbuja |
| **Ctrl+Shift+K** | Mostrar u ocultar desde cualquier programa |
| **Ctrl+Shift+L** | Copias un texto en cualquier app y Kitsu lo pega en ChatGPT para que preguntes |

### Comandos gratis, sin IA (se escriben en la barra naranja)

- `busca recetas de arepas` → busca en Google
- `youtube música lofi` → busca en YouTube
- `mapa Barranquilla` → abre Google Maps
- `abre spotify`, `abre vscode`, `abre calculadora`, `abre github.com` → abre apps y webs
- `chat nuevo` → empieza un chat nuevo
- Cualquier otra cosa → se la pregunta a tu ChatGPT

## Extensión para Chrome y Edge

1. En Kitsu, ve a ⚙️ → **Abrir carpeta de la extensión**. Si no tienes el .exe, es la carpeta `extension` de este proyecto.
2. Abre `chrome://extensions` (o `edge://extensions`) y activa **Modo de desarrollador**.
3. Pulsa **Cargar descomprimida** y elige esa carpeta.

Para usarla, haz clic derecho en cualquier página. Encontrarás opciones para:

- explicar, traducir o preguntar sobre un texto seleccionado,
- buscar ese texto en Google,
- resumir la página entera,
- preguntar qué hay en un enlace.

El botón 🦊 de la barra del navegador ofrece las mismas acciones y un cuadro para escribir comandos. **Alt+K** envía el texto seleccionado (o la página entera) a Kitsu.

## Cosas a tener en cuenta

- Kitsu muestra la web oficial de ChatGPT y solo escribe en ella cuando tú se lo pides. Si OpenAI cambia su página, puede fallar la lectura en voz o el envío automático. Los selectores que habría que ajustar están al principio de `src/gpt-preload.js`.
- Los límites de mensajes son los de tu plan de ChatGPT.
- La extensión solo habla con Kitsu en tu propio PC (127.0.0.1); no envía nada a otros servidores.

## Estructura

```
src/main.js         zorro, ventana de ChatGPT, comandos, atajos, puente con la extensión
src/gpt-preload.js  observa la página de ChatGPT (pensando / respuesta) y escribe cuando se lo pides
src/dock.*          barra naranja, ajustes y voz
src/fox.*           el zorrito (dibujo y animaciones)
extension/          extensión para Chrome/Edge
```
