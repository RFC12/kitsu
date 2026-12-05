# Kitsu v4.28.1 — Pegar (Ctrl+V) y arrastrar

- Ctrl+V pega capturas, imágenes copiadas del navegador y archivos copiados en el Explorador.
- Arrastra documentos e imágenes a cualquier parte de la ventana (también desde una web); cada adjunto muestra su miniatura.
- Las imágenes pegadas se guardan en `Imágenes\Kitsu\Pegadas`, y ahí aparecen también sus traducciones.

# Kitsu v4.28.0 — Agentes de programación, qwen3-vl afinado, traducción con diseño y modo objetivo

## 🧠 Un modelo para todo, sin bajones
- Modelo principal **qwen3-vl:8b-instruct**: chat, imágenes, documentos, traducción y herramientas.
- Contexto **único** calculado para tu GPU: Ollama ya no recarga el modelo al pasar del chat al agente o al traductor.
- Flash attention + caché KV q8, **una sola IA cargada**, `keep_alive` de 30 min y **precarga** al abrir Kitsu y al salir de un juego.
- La variante *thinking* (que razona siempre) solo se usa al activar **Razonar**.

## 🤖 Motores de agente
| Motor | Tipo | Ideal para |
|---|---|---|
| 🦊 Kitsu Agente | Integrado | Cualquier tarea, con permisos, diff y verificación |
| ⌬ OpenCode | Terminal | Estilo Claude Code (mejor con modelos grandes) |
| 🤝 Aider | Terminal | Editar varios archivos con Git; excelente con modelos de 7-8B |
| 🧩 Cline | VS Code | Agente dentro del editor |

- Instalación con un clic desde *Modelos → Agentes de programación* o el asistente de instalación.
- Sin supervisión, OpenCode trabaja libre en la carpeta, pero **nunca** borra, publica ni sale de ella.
- Si el motor externo falla sin cambiar nada, **Kitsu Agente termina la tarea**.

## 🌍 Traducción con el diseño original
- Adjunta un archivo y pide «tradúcelo al inglés / español / japonés…».
- Word, Excel, PowerPoint, PDF (también escaneados) e imágenes: se repinta el texto encima, con los mismos colores y posiciones.
- Si el OCR de Windows no tiene el idioma, qwen3-vl lee la imagen.
- Siempre crea un archivo nuevo (`nombre [EN].ext`); el original no se toca.

## 🛠️ Modo objetivo
- Optimizar el PC o los juegos, arreglar un juego que no abre, instalar runtimes (DirectX, Visual C++ 2015-2022, Java, .NET, XNA, Vulkan, PhysX) con `winget`.
- Diagnóstico → un cambio cada vez (con tu permiso) → medición → seguir hasta lograrlo, explicando cada paso.
