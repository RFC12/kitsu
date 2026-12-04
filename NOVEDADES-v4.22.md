# Kitsu v4.22.0 — Reparar PC, Traductor y Limpieza profunda

Tres apartados nuevos en el menú del zorro (clic derecho).

## 🛠️ Reparar PC
17 arreglos automáticos. Elige el problema y Kitsu lo repara, mostrando paso a paso lo que hizo.

- La captura de pantalla no funciona · El equipo se traba · Barra de tareas / Inicio bloqueados
- Word, Excel o PowerPoint no abren · Reparación rápida de Office
- Sin sonido / micrófono · Internet · Restablecer red a fondo · Impresora atascada
- Iconos dañados · Microsoft Store · Windows Update · Archivos de Windows dañados (SFC + DISM)
- Hora mal · Bluetooth · Cámara · **Aparecen ventanas negras (CMD) solas**

**Revisar mi PC** hace un diagnóstico de solo lectura y te propone qué reparar.
Los arreglos marcados `admin` piden permiso de administrador. Los que cierran programas avisan antes.

También por chat: "la captura de pantalla no sirve", "word no abre", "se traba el equipo".

## 🌐 Traductor
Traduce **sin alterar el original**: recibes el mismo archivo, con el mismo formato, en otro idioma.

| Tipo | Cómo se traduce |
|---|---|
| Word, Excel, PowerPoint | Se cambia solo el texto dentro del archivo. Imágenes, estilos, tablas y fórmulas quedan intactos. |
| PDF | El texto se sustituye en su mismo sitio, tamaño y color. Los PDF escaneados pasan por OCR. |
| PNG, JPG, capturas | OCR de Windows + se repinta el texto traducido encima, con el color y fondo originales. |
| TXT, MD, SRT, VTT | Línea a línea, respetando tiempos y marcas. |

- Arrastra archivos, **captura la pantalla y tradúcela**, o traduce la imagen que copiaste (Win+Shift+S).
- Todo ocurre en tu PC (Ollama + OCR de Windows): sin límites, sin subir nada a Internet.
- El archivo nuevo se guarda junto al original con el sufijo del idioma, p. ej. `Informe [EN].docx`.

Límites conocidos: los formatos antiguos `.doc/.xls/.ppt` hay que guardarlos como `.docx/.xlsx/.pptx`;
el OCR lee los idiomas que Windows tenga instalados; en imágenes con fondos muy complejos el parche
de fondo puede notarse.

## 🛡️ Limpieza profunda (Tron)
Integra [Tron](https://github.com/bmrf/tron), el script libre de limpieza y desinfección.
Kitsu descarga el paquete **oficial**, verifica su **SHA-256**, y lo ejecuta con el perfil que elijas,
mostrando el avance por etapas.

- **Segura** (recomendada): desinfecta y repara, no desinstala nada tuyo.
- **Completa**: todo Tron, incluido quitar bloatware y actualizar Windows.
- **Simulación**: recorre las etapas sin cambiar nada.

Tarda de 3 a 10 horas. Reinicia antes, no lo canceles a medias y reinicia al terminar.

## Instalación del motor
Ejecuta `INSTALAR-TRANSCRIPCION.bat` una vez (ahora instala también los componentes del traductor).

## v4.22.1
- **Tron corre dentro de Kitsu**: sin ventana externa; toda su salida aparece en el panel en vivo.
- Al pulsar "Iniciar limpieza" la vista cambia al instante a "Esperando permiso de administrador".
- Kitsu se añade a la lista blanca de Tron para que el panel no se cierre en la etapa 0, y si Kitsu
  se reinicia, se reengancha a la limpieza en curso. Botón "Detener Tron".
- Las tareas de fondo de Kitsu ya no pueden acumular procesos de PowerShell (máximo 3 a la vez).
