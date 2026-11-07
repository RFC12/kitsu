# Actualizaciones automáticas de Kitsu (desde GitHub)

Desde la **v4.21.1**, Kitsu se actualiza solo. Cuando publicas una versión nueva en
GitHub, cualquier Kitsu **instalado** la detecta, la descarga sola y la instala sin que
tengas que bajar otro `.exe` a mano. El zorro te avisa y, al cerrar Kitsu (o al hacer
clic en el aviso), queda actualizado.

> La auto-actualización funciona en la versión **instalada** (el `Kitsu-Instalador-…exe`).
> La versión **Portable** no se auto-actualiza (es de un solo archivo).

---

## 1) Una sola vez: crea el repositorio público de updates

Tu código sigue **privado** en `RFC12/kitsu`. Los archivos de actualización viven en un
repo aparte y **público** (así Kitsu puede descargarlos sin contraseñas):

1. En GitHub, crea un repo nuevo **público** llamado exactamente **`kitsu-releases`**
   (queda como `https://github.com/RFC12/kitsu-releases`). Déjalo vacío.

Eso es todo. No hace falta tocarlo más.

---

## 2) Cada vez que quieras publicar una versión nueva

1. Sube el número de versión (lo hago yo cuando te paso el código) y compila como siempre
   con **`CONSTRUIR-EXE.bat`**.
2. En la carpeta `dist/` ahora aparecen, además del instalador, estos archivos clave:
   - `Kitsu-Instalador-X.Y.Z.exe`
   - `Kitsu-Instalador-X.Y.Z.exe.blockmap`
   - `latest.yml`   ← **imprescindible**: es el que avisa a los Kitsu instalados.
3. En GitHub → **`kitsu-releases`** → **Releases** → **Draft a new release**:
   - **Tag**: `vX.Y.Z` (por ejemplo `v4.21.1`).
   - Arrastra los **3 archivos** de arriba desde `dist/`.
   - **Publish release**.

Listo. En cuanto alguien abra Kitsu (o a más tardar en 6 horas si lo deja abierto),
verá el aviso y se actualizará solo.

---

## Atajo: subir la release en un comando (opcional)

Si no quieres arrastrar archivos a mano, usa **`SUBIR-RELEASE.bat`**. Te pedirá un
**token de GitHub** (uno con permiso `repo`, lo creas en GitHub → Settings → Developer
settings → Personal access tokens) y compila + sube la release a `kitsu-releases`
automáticamente.

---

## Menú del zorro

- **Buscar actualizaciones de Kitsu 🔄** — comprueba ahora mismo.
- **Actualizar Kitsu automáticamente** — enciende/apaga la búsqueda automática.
- Debajo verás la versión instalada (p. ej. `Kitsu v4.21.1`).
