# Changelog

Todos los cambios notables de BetterHome (antes Necros Home) se documentan acá.
El formato sigue [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/);
las versiones se numeran con [SemVer](https://semver.org/lang/es/).

## [0.5.1] — 2026-12-22

### Corregido

- **Ramos académicos**: las tarjetas de una misma fila ahora comparten la
  altura de la más alta (`align-items: stretch` en la grilla de activos y en
  la de secciones), evitando huecos y tarjetas desparejas dentro del widget.

## [0.5.0] — 2026-12-21

Primera versión pública como **BetterHome** (antes Necros Home).

### Agregado

- **Token de Vikunja encriptado**: el token de API y el Client Secret de
  Cloudflare Access se guardan en el almacén seguro de Obsidian
  (`app.secretStorage`; encriptado en disco desde Obsidian 1.11.5). `data.json`
  solo conserva URL, Client ID y preferencias. Migración automática de los
  valores en texto plano existentes; si el host no expone `secretStorage`, se
  mantiene el almacenamiento legacy con el aviso correspondiente.
- **Publicación como plugin de Obsidian**: README en inglés con capturas y
  divulgación de uso de red, `LICENSE` MIT, workflow de release con
  attestation (`.github/workflows/release.yml`), `docs/PUBLISHING.md` con el
  checklist de envío y metadatos de manifest listos (`id: better-home`,
  `authorUrl`, `minAppVersion: 1.11.5`).
- **Instalador agnóstico del sistema operativo**: `scripts/install.mjs`
  (Windows, macOS y Linux, solo Node.js) instala el plugin en el vault usando
  artefactos locales o descargando el release de GitHub; soporta `--version`,
  `--from-release`, `BETTERHOME_VAULT` y rutas con espacios o `~`. CI de
  verificación corre en Ubuntu, macOS y Windows.

### Cambiado

- Rebrand a **BetterHome**: id `better-home`, nombre visible, comandos, textos
  de interfaz, nombres de archivos exportados y tipo de vista. Los esquemas
  exportados previamente (`necros-home-scheme`) se siguen importando.
- `deploy` resuelve la carpeta del plugin desde `manifest.id` y acepta
  `BETTERHOME_VAULT` (o `NECROS_VAULT` legacy).
- Requiere Obsidian **1.11.5+** para el almacenamiento encriptado de secretos.

### Corregido

- `versions.json` pasa al formato plano `versión → minAppVersion` que espera
  Obsidian (antes estaba anidado por id de plugin).

## [0.4.0] — 2026-12-21

Cambios desde `0.3.0` (auditoría 010–022, configuración declarativa de widgets
y mejoras de Kanban y Ramos).

### Agregado

- **Configuración declarativa de widgets**: el `configSchema` suma campos
  `file`/`files`/`separations` e `hint`; el modal es genérico y usa
  `createVaultPicker` (carpetas reales incluidas las vacías y archivos por
  extensión) en `recent`, `ramos`, `blocks`, `photo`, `pinned`, `stats`, `week`
  y `tasks`. Overrides por widget: `ramos.base`, `stats.academicBase`/
  `dailyBase`, `week.dailyBase`, `photo.folder` + `photo.paths`,
  `pinned.paths` y `tasks.tasksFile`.
- **Kanban local adaptable**: «Archivo de tareas» lee un `.md` existente
  directo, sin registrar proyecto ni crear archivos. Proyectos declarables con
  carpeta, archivo de tareas y archivo Kanban desde Ajustes → Proyectos y desde
  el diálogo «Agregar proyecto» del tablero (reutiliza archivos existentes y
  crea solo lo faltante). Varios proyectos pueden compartir la misma carpeta
  (`root`): si está ocupada, el alta propone `<carpeta>/<Nombre>/Tasks.md` y
  `.../Kanban.md`; la validación rechaza archivos de tareas/Kanban compartidos
  en vez de roots solapados.
- **Ramos académicos con separaciones configurables por tag**: `RamoCard`
  reemplaza `clases`/`contenido` fijos por `groups` (etiqueta + tags). Cada
  separación agrupa las notas que tengan alguno de sus tags; la primera
  coincidencia gana, un tag padre cubre sub-tags y una separación sin tags
  recibe el resto (si no hay, se agrega «Otros»). Editor en el modal del widget
  (agregar, reordenar, quitar, sugerencias de tags del vault); columnas
  adaptativas que ocultan las vacías y muestran su tag; conteos por separación
  en Ajustes → Ramos. Default: Clases (`clase` + heurística histórica) y
  Contenido (resto).
- **Esquema y ajustes**: `VaultFiles.listEntries()` expone el árbol real del
  vault; `scripts/deploy.mjs` exige vault destino (sin ruta personal por
  defecto); LICENSE MIT, `versions.json` y CI mínimo (`verify.yml`).

### Cambiado

- **Ramos**: `showClasses`/`showContent` dejan de usarse (las configs viejas
  siguen funcionando con las separaciones por defecto).
- **Runtime vendorizado**: parches documentados (`scanPaths`, preferencias por
  instancia, hook `onRequestCreateProject`, registro con roots compartidos y
  colisiones de destino) con SHA actualizado en `docs/runtime-provenance.md`.
- **UI**: modal de configuración con scroll y acciones no sticky (019, 021);
  picker de carpetas a ancho completo y jerarquía propia (022); look de
  referencia del Kanban local; editor de bloques y nuevos campos con el mismo
  lenguaje visual.
- **Arranque**: diagnóstico con debug y tablero Vikunja en paralelo (020);
  defaults neutros en widgets nuevos y arranque de vault limpio sin datos del
  autor (009).

### Corregido

- Selector de color del diálogo «Agregar proyecto»: usaba un `<input type="color">`
  que heredaba el ancho completo; ahora comparte el control de color del
  diálogo de Vikunja (muestras + input compacto + hex).
- Errores de arranque ya no se tragan (010); caché offline de Vikunja se puede
  desactivar (011); `lastView` muerto eliminado (014); documentación aclarada
  sobre Esquema vs Avanzado (012); `tasks` refleja en vivo altas/bajas de
  proyectos desde Ajustes; vista Proyecto directa y validación de rutas
  distintas.
- Tests: 95 archivos / 1041 tests; e2e de vault limpio ampliado (proyectos,
  archivo directo, pickers y separaciones de Ramos); README y
  `docs/manual-verification.md` actualizados.

## [0.3.0] — 2026-12-20

Cambios desde `0.2.4` (`955b1aa` sobre `e45b184`: 136 archivos,
+20.208/−1.136 líneas).

### Agregado

- **Fuente Vikunja**: tablero Kanban contra la API de Vikunja v1/v2 con
  detección automática del dialecto, caché offline, buckets y colores,
  migración de proyectos locales y soporte de Cloudflare Access.
- **Esquemas portables**: exportar, importar y crear desde cero un lienzo,
  con backups antes de reemplazar.
- **Widgets nuevos**: foto, notas fijadas y progreso de proyectos.
- **Configuración por widget**: opciones configurables en todos los widgets,
  con parser compartido de Kanban y paridad en el Kanban local (filtros,
  refresco, columnas ocultas y proyectos con color).

### Cambiado

- **Optimización de arranque**: catálogo de páginas progresivo, lecturas en
  paralelo y precarga diferida de buckets.

### Corregido

- Correcciones de layout, ramos con color, fotos a pantalla completa y
  diagnóstico de UI.
- Seguridad: `http://` remoto ya no envía el token de Vikunja ni los headers
  de Cloudflare Access en claro; solo se permite `http://` en loopback
  (`localhost`/`127.0.0.1`/`::1`) y `https://` en cualquier host.
