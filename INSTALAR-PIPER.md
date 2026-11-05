# Voz natural con Piper (opcional, gratis)

1. En Kitsu: ⚙️ → Voz → Motor **Piper** → botón **Carpeta Piper** (se abre una carpeta).
2. Descarga Piper para Windows: https://github.com/rhasspy/piper/releases
   - Baja el .zip de Windows, extráelo y copia **piper.exe** (y sus DLL) a esa carpeta.
3. Descarga una voz en español de https://huggingface.co/rhasspy/piper-voices/tree/main/es
   - Necesitas los DOS archivos de la voz: `xxx.onnx` y `xxx.onnx.json`.
   - Ponlos en la subcarpeta **voices** (o junto a piper.exe).
4. En Kitsu pulsa **Elegir voz (.onnx)** y selecciónala (o se detecta sola).
Listo: Kitsu hablará con voz neuronal. Si algo falla, vuelve al motor **Windows**.
