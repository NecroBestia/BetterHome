# Procedencia del runtime de tareas vendorizado

## Origen

| Campo | Valor |
| --- | --- |
| Archivo canónico | `99. Meta/dashboard/tasks/runtime.js` (vault original del autor) |
| `mtime` del vault | 2026-11-23T20:17:06-03:00 (stat local; `Birth` 2026-11-19T20:00:39-03:00) |
| Fecha de vendorización | 2026-12-13 |
| SHA-256 del original | `772cb26b2eae6f7c3a4bfc6ff4d7cb011807d61c13a33a43d2946e006b4ad8ab` |
| SHA-256 después del *shim* (antes de parches) | `2d9390c729328c1aa3a6664c7169fdb702b80776499ae90884a01ba6bba1a49c` |
| SHA-256 de la copia local ya parcheada | `3f0706bd384f8a826d6b4144bedf47c2fa15c03c2aeba24648fb80e5e7d6a34d` |
| Copia local | `src/tasks/runtime.js` |

El archivo se copió byte a byte (verificado con `diff` contra la fuente antes de
cualquier modificación). Sobre esa copia se añadió el *shim* ESM de dos líneas al
final (`export default NecrosTasks` y los `export const` re-exportados), exigido
por el plan para importarlo desde TypeScript, y después los cuatro parches acotados
que se listan abajo. No se tocó ninguna otra sección del bundle.

`tests/tasks-runtime-provenance.test.ts` verifica que el SHA-256 de la copia
local coincida con el documentado acá: cualquier cambio al bundle o a los parches
debe actualizar este documento.

## Divergencias

1. **Exports ESM (local, intencional).** El bundle del vault es un IIFE que define
   `var NecrosTasks` sin exportarlo. El plugin añade el *shim* indicado arriba; no
   cambia ninguna función.
2. **Parches funcionales acotados (local, intencional).** Sobre la copia vendorizada
   se aplican los parches del §6.5 del diseño, necesarios para el plugin:
   - `createTaskIndex` / `makeService`: parámetro `scanPaths = null`, filtro del
     escaneo inicial y de las invalidaciones, y `scanPaths` incluido en la clave
     del cache de servicios.
   - `createHomePreferences`: parámetros `key` y `persist`, con key por instancia
     y sin lectura/escritura de `localStorage` cuando `persist: false`.
   - `mountHome`: `state.preferencesKey`, `state.initialView` y
     `state.persistPreferences` propagados a las preferencias y a la vista inicial.
   - `mountHome`: `state.onRequestCreateProject`, hook que delega el botón
     «Agregar proyecto» en el diálogo declarable del plugin; si no está,
     conserva el diálogo embebido.
   - `readProjectRegistry`: se permite que varios proyectos compartan o aniden
     `root`; el antiguo diagnóstico `OVERLAPPING_PROJECT_ROOT` se reemplazó por
     `PROJECT_DESTINATION_COLLISION`, que invalida dos filas si comparten
     `tasks_path` o `kanban_path` entre sí (`createProjectWriter` conserva su
     chequeo de root propio).
   Estos parches se cubren con `tests/infrastructure/task-scan-paths.test.ts` y
   `tests/infrastructure/task-runtime.test.ts`.
3. **`necrosvault-development`.** Checkout local del repositorio fuente (no
   incluido en este repo), HEAD `291f425` (2026-11-19T19:04:36-03:00), detrás
   del bundle del vault (2026-11-23). El diff verificable es:

   | Artefacto | SHA-256 |
   | --- | --- |
   | `dist/tasks-runtime.js` del repo fuente | `a44df6504015b4303feae705cb1d16e156454fa7e24ed7933c5b48ec6b2b5b93` |
   | Bundle del vault | `772cb26b2eae6f7c3a4bfc6ff4d7cb011807d61c13a33a43d2946e006b4ad8ab` |

   Divergencias confirmadas (31 líneas de diff, todas en la capa de presentación
   `home/view.js`): el bundle del vault tiene etiquetas más cortas
   (`Ready: "Listas"`, `Done: "Completadas"`, prioridades `Baja/Media/Urgente`),
   `emptyStatusMessages` por columna, `unfilteredTotal` en el modelo y resumen
   con `hasActiveFilters`/`showSummary` y botón `reset.hidden`. Ni los labels
   ni esos tres campos existen en `implementation/js/src/home/view.js` del repo
   fuente. La lógica de índice/escritura/registro no difiere. La reconciliación
   queda como tarea posterior, no bloquea esta entrega; el TDA `TaskRuntime`
   (`src/application/ports.ts`) aísla cualquier reemplazo futuro del bundle.

## Plan de reconciliación

1. Portar de la copia del vault a `implementation/js/src/home/view.js` los
   cambios de presentación listados arriba (labels, `emptyStatusMessages`,
   `unfilteredTotal`, `hasActiveFilters`/`showSummary`, `reset.hidden`).
2. Re-generar `dist/tasks-runtime.js` desde la fuente y publicarlo al vault;
   verificar que el diff restante contra el bundle canónico sea vacío.
3. Actualizar este documento con el nuevo SHA, re-aplicar los cuatro parches
   acotados (`scanPaths`, `preferencesKey`/`persistPreferences`/`initialView`,
   `onRequestCreateProject`, exports) y correr los tests de
   scan-paths/preferencias/adaptador antes de
   cambiar la copia vendorizada.

> Nota: el SHA documentado es el del archivo del vault, no el del archivo ya
> parcheado; cualquier cambio al bundle o a los parches debe reflejarse aquí.
