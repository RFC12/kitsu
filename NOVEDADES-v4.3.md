# Kitsu v4.3 — órdenes rápidas y fiables ⚡

## El problema que tenías
"Abre la calculadora", "Abre el Bloc de notas" o "busca una canción en YouTube" fallaban o iban lentas. Dos causas:
1. El analizador se atascaba con artículos ("la", "el") y frases compuestas, así que ni llegaba a funcionar.
2. Ollama recargaba el modelo en CADA orden, y qwen3:4b es un modelo "de razonamiento" (lento).

## Qué cambié
### Órdenes comunes SIN usar el modelo (instantáneas)
Ahora Kitsu entiende y ejecuta al momento, sin Ollama, cosas como:
- **Abrir apps** aunque lleven artículo: "abre **la** calculadora", "abre **el** bloc de notas", "abre chrome", "abre word", "¡abre Spotify!". Reconoce acentos y muchos sinónimos (navegador, notas, consola, ajustes…).
- **Calculadora instantánea**: "¿cuánto es 15 × 8?", "calcula 3*(4+2)", "100/4" → responde al instante.
- **YouTube**: "pon una canción de Juanes en YouTube", "abre el navegador y busca una canción en youtube".
- **Google y Maps**: "busca el clima en google", "mapa Barranquilla".

Como estas órdenes ya no pasan por el modelo, funcionan **al instante y siempre**, por flojo que vaya tu PC.

### Ollama más rápido (para lo de verdad libre)
- **keep_alive 30 min**: el modelo se queda cargado en memoria; ya no se recarga en cada orden (era la causa de "le cuesta hasta abrir el navegador").
- **Precalentado**: al activar el cerebro, el modelo se carga una vez y queda listo.
- **Ejemplos en el prompt**: ahora el modelo ve ejemplos de cómo responder, así que hasta un modelo pequeño acierta el JSON.
- Respuestas más cortas (num_predict), para que tarde menos.

## Consejo sobre el modelo
`qwen3:4b` es "de razonamiento": preciso pero lento en PC modestos. Para que vuele, prueba uno más ágil:
- `ollama pull llama3.2:3b` (rápido y ligero)
- `ollama pull qwen2.5:3b` (muy bueno siguiendo instrucciones)
Luego elígelo en ⚙️ → Cerebro → Cargar. Las órdenes comunes de arriba son instantáneas con cualquier modelo (o sin ninguno).
