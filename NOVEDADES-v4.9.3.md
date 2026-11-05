# Kitsu v4.9.3 — baile fluido de verdad 🎶

Actualiza con **APLICAR-PARCHE.bat**.

## El arreglo
El baile todavía temblaba porque la intensidad (amplitud) se calculaba dentro de los fotogramas y se actualizaba muchas veces por segundo, lo que **reiniciaba la animación**.

Ahora el baile es de **tempo y amplitud FIJOS**: una animación suave y continua, sin ninguna variable ni actualización por JavaScript. **No se reinicia nunca**, con cualquier tipo de música.

- Perdí que el meneo crezca con el volumen (eso era justo lo que causaba el temblor), pero a cambio el movimiento es totalmente natural y estable.
- La detección sigue estable (no parpadea en pausas) y Kitsu baila en su sitio sin caminar a la vez.

Si todavía ves algún salto, dime exactamente cuándo (al empezar, al cambiar de canción, al caminar) y lo afino.
