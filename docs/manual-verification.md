# Verificación manual

Checklist para probar el plugin en un vault real. No incluye secretos ni datos
personales: reemplazá `<Vault>` por la ruta de tu vault y usá notas de prueba.

Antes de empezar: usar Obsidian 1.11.5+ (necesario para el almacén seguro de
secretos), hacer un backup del vault y ejecutar `npm run build`; instalar con
`npm run install-plugin -- "<Vault>"` o `npm run deploy -- "<Vault>"` (también
`BETTERHOME_VAULT=<Vault> npm run deploy`; en NixOS podés prefijar con
`nix-shell --run '...'`). Copian `main.js`, `manifest.json` y `styles.css` en
`<Vault>/.obsidian/plugins/better-home/` en cualquier sistema operativo.

## Vault limpio (onboarding)

El arranque sin `layout.json`, sin datos legacy, sin Daily Notes core y sin
Vikunja está automatizado en `tests/e2e/clean-vault-onboarding.test.ts` (jsdom
sobre el plugin compuesto real). En Obsidian real queda confirmar lo visual:

- [ ] Abrir un vault nuevo: canvas vacío con “Agregá tu primer accesorio” y
      botón “+ Accesorio”; no se escriben archivos al abrir la vista.
- [ ] Agregar los 10 accesorios y revisar que cada uno muestra su estado vacío
      guiado, sin proyectos, ramos ni nombres personales precargados.
- [ ] En Ajustes → Proyectos y Ramos verificar los estados vacíos (“Sin
      proyectos registrados.” / “Sin ramos detectados.”), sin datos del autor.
- [ ] Con el accesorio `tasks` ya en el Home, crear el primer proyecto en
      Ajustes → Proyectos y volver: la vista Proyecto del tablero debe mostrar
      el chip nuevo sin recargar; editar el título o quitar el proyecto también
      se refleja en vivo.
- [ ] Sin Daily Notes core activo, pulsar “Abrir nota de hoy”: debe avisar
      “Daily Notes (core) deshabilitado: actívalo o cambia a modo manual.” y no
      crear archivos.

## Lienzos

- [ ] Abrir la vista: debe existir la pestaña `Home` (migrada del layout v1) y el
      botón `+` para crear un lienzo.
- [ ] Crear un segundo lienzo, agregar un accesorio y moverlo; volver a `Home` y
      comprobar que el primero no cambió.
- [ ] Renombrar, duplicar y eliminar lienzos; verificar que no se puede eliminar
      el último y que duplicar regenera los ids internos de los accesorios.
- [ ] Recargar Obsidian: debe abrir el último lienzo activo en este dispositivo
      (`lastCanvasId` en `data.json`), no necesariamente el de otro dispositivo.
- [ ] Revisar que la primera escritura v2 deja un backup con el `layout.json` v1
      original en `99. Meta/home/layout.backup-*.json`.

## Canvas

- [ ] Partir de un canvas vacío: importar **vacío** desde el comando o desde
      Ajustes → Avanzado; comprobar que aparece el estado vacío y el botón de
      agregar accesorios en el canvas activo.
- [ ] Agregar los 10 tipos (`tasks`, `recent`, `today`, `ramos`, `stats`,
      `blocks`, `week`, `progress`, `pinned`, `photo`) desde el catálogo;
      verificar que cada uno renderiza sin errores. `progress` y `tasks` con
      fuente Vikunja requieren la conexión configurada (ver abajo).
- [ ] En `pinned`, agregar una nota con “+ Agregar nota”, fijarla y quitarla;
      recargar y comprobar que la lista se conserva en la config del widget.
- [ ] En `photo`, agregar una foto por archivo y otra arrastrándola; verificar
      que quedan en la carpeta configurada y en la galería.
- [ ] Mover, redimensionar, quitar y duplicar accesorios; confirmar que la grilla
      respeta columnas, alto de fila y espacio configurados.
- [ ] Recargar Obsidian y verificar que el layout de cada lienzo (posiciones,
      tamaños y configuración) se conserva leyendo `99. Meta/home/layout.json`.
- [ ] Importar con **paridad** en un vault de prueba con dashboard legacy:
      revisar el diagnóstico, las 7 instancias legacy (la paridad no es el
      catálogo: ese sigue teniendo 10 tipos) y que proyectos/ramos/paths y
      heurísticas quedan migrados **solo en el canvas activo**, sin tocar otras
      pestañas.
- [ ] Repetir la importación: comprobar que es idempotente (no modifica nada) y
      que hay backup `99. Meta/home/layout.backup-*.json`.

## Configuración declarativa de widgets

Los selectores del modal de configuración usan el árbol real del vault
(carpetas vacías incluidas) y filtran archivos por extensión. Las rutas quedan
editables a mano para declarar archivos o carpetas que todavía no existen.

- [ ] En `ramos`, `photo`, `recent` y `blocks`, elegir carpeta con el botón
      “Cambiar”/“Elegir”: debe abrirse el árbol con búsqueda; verificar que una
      carpeta vacía del vault aparece y que al elegir se guarda la ruta.
- [ ] En Ajustes → Proyectos, crear un proyecto eligiendo con los botones
      “Elegir” una carpeta y archivos existentes (`Tareas.md`, `Tablero.md`
      propios): debe registrarlos sin sobrescribir su contenido y sin crear
      `Tasks.md`/`Kanban.md` si no faltan.
- [ ] En `tasks` (fuente Local), elegir «Archivo de tareas» existente y
      comprobar que lee las tareas de ese archivo sin registrar proyecto ni
      crear `Kanban.md`; con escritura activa, crear una tarea y verificar que
      se agrega al archivo elegido.
- [ ] En `tasks`, pulsar «Agregar proyecto» con el tablero en escritura: debe
      abrir el diálogo con carpeta, archivo de tareas y archivo Kanban
      editables/eligibles; cancelar no crea nada.
- [ ] En `pinned`, abrir el modal y agregar/quitar una nota con «Elegir
      archivos»; verificar que el widget usa la misma lista.
- [ ] En `stats` y `week`, definir carpetas académica/diarias propias y
      comprobar que los conteos/lecturas usan esa carpeta; vacío vuelve al
      layout.

## Proyectos y ramos en Ajustes

- [ ] En Proyectos, crear un proyecto con título y root; verificar que se crean
      las notas de tareas y kanban faltantes y que aparece en la lista con id,
      root y paths. Probar además declarar archivos existentes con los pickers:
      no se sobrescriben y solo se crea lo que falta.
- [ ] Crear un segundo proyecto en la misma carpeta de uno existente (por
      ejemplo `01. Proyectos`): el alta debe proponer
      `01. Proyectos/<Nombre>/Tasks.md` y `.../Kanban.md`, crear la subcarpeta y
      registrar ambos proyectos; en el tablero local deben aparecer las dos
      pestañas y cada una leer sus propias tareas.
- [ ] Pulsar «Agregar proyecto» desde el tablero de tareas y verificar que abre
      el mismo diálogo con carpeta/tareas/kanban editables; cancelar no crea
      nada.
- [ ] Probar un formulario inválido (root vacío o absoluto) y confirmar que el
      error aparece inline sin tocar el registro.
- [ ] Editar título y paths dentro de root; forzar un path fuera de root y
      confirmar el error inline.
- [ ] Quitar un proyecto: aceptar la confirmación y verificar que desaparece del
      registro **pero sus archivos siguen presentes**; cancelar la confirmación y
      comprobar que no cambia nada.
- [ ] En Ramos, verificar el listado agrupado por estado con badge, semestre y
      conteo por separación configurada (por defecto Clases y Contenido).
- [ ] Fijar/desfijar un ramo y ciclar su estado; recargar y comprobar que pin y
      estado persisten y que el estado se escribió en las notas del ramo.
- [ ] En el widget `ramos`, abrir su configuración → «Separaciones por tag»:
      agregar una separación «Ejercicios» con tag `ejercicios`, reordenarla y
      guardar. Con notas etiquetadas `#Ejercicios` y `#Clase` en un ramo, las
      columnas deben respetar el orden (una nota con ambos tags va a la primera)
      y mostrar el tag junto al título; las separaciones sin páginas no se
      dibujan. Sin ninguna separación con tags vacíos, las notas sueltas deben
      aparecer en «Otros».
- [ ] En el editor de separaciones, verificar que el campo de tags sugiere los
      tags del vault, que Subir/Bajar cambian el orden y que un nombre vacío o
      una lista sin separaciones muestra el error inline sin guardar.

## Daily Notes y legacy

- [ ] Con el plugin core Daily Notes activo, abrir la diaria desde el accesorio
      `today` y verificar la ruta del día.
- [ ] Desactivar el core, configurar carpeta y formato manuales en General y
      repetir la apertura.
- [ ] Activar el modo depuración y revisar que no se producen errores al abrir
      la vista ni al usar los comandos.
- [ ] Después de revisar el backup, borrar manualmente `99. Meta/dashboard/`,
      `99. Meta/config/`, `Home.md`, `Tablero.md`, `Tablero experimental.md` y el
      snippet `dashboard.css`; conservar `schema.md` si se usan Templater.

## Vikunja

- [ ] En Ajustes → Vikunja, configurar una instancia remota con `https://` y
      un token de API válido; usar **Probar conexión** y comprobar que responde
      “Conexión correcta.”.
- [ ] Cambiar la URL a `http://` remoto y probar: debe fallar sin enviar el
      token. Con `http://localhost` (o `127.0.0.1`) debe funcionar.
- [ ] Cambiar la URL a `https://<instancia>/api/v1` y luego a
      `https://<instancia>` sin versión: la detección automática debe encontrar
      el dialecto en ambos casos.
- [ ] Configurar un widget `tasks` con fuente Vikunja y un widget `progress`:
      verificar tablero, avance y próximas fechas. Repetir con fuente local
      (`Tasks.md`).
- [ ] Migrar los proyectos locales a Vikunja y volver a migrar: la segunda
      pasada no debe duplicar proyectos ni tareas.
- [ ] Revisar que el caché offline queda en `99. Meta/home/vikunja/` y que los
      tokens no aparecen en el layout compartido ni en los esquemas.
- [ ] Comprobar que tras guardar el token, `.obsidian/plugins/better-home/data.json`
      no contiene `apiToken` ni `cfAccessClientSecret` (quedan en el almacén
      seguro de Obsidian, encriptados en disco) y que un token legacy en texto
      plano se migra y se limpia al arrancar.

## Esquemas

- [ ] En Ajustes → Esquema, exportar un esquema y abrir el JSON: debe contener
      los lienzos y la configuración de widgets, sin preferencias locales ni
      credenciales de Vikunja.
- [ ] Importar ese esquema en un segundo dispositivo: debe aparecer el mismo
      layout, con backup del anterior, y seguirá sin credenciales.
- [ ] Crear un esquema desde cero: debe quedar un único `Home` vacío, con
      backup y confirmación previa.

## Embeds y migración Kanban

- [ ] Insertar un bloque `necros-tasks` en una nota y verificar que el tablero
      embebido respeta `project_id` y es de solo lectura.
- [ ] Migrar `Kanban.md` y `Tablero.md`: reemplazar `dv.view("99. Meta/dashboard/tasks", ...)`
      por bloques `necros-tasks`; comprobar que no queda `dataviewjs`.
- [ ] Reemplazar `Tablero experimental.md` por una instancia `tasks` del canvas
      con escritura activada y probar una escritura real.

## Segundo dispositivo y responsive

- [ ] Sincronizar el vault con un segundo dispositivo (incluido mobile):
      verificar que los lienzos y los proyectos/ramos compartidos llegan, y que
      el canvas activo y las preferencias locales se ajustan por separado en ese
      dispositivo.
- [ ] Desactivar Homepage en cada dispositivo; confirmar que BetterHome abre
      según el arranque configurado.
- [ ] Reducir la ventana a 720 px y luego a 640 px: comprobar el modo stacked,
      sin drag ni resize, con accesorios legibles y sin desbordes; la barra de
      lienzos debe poder scrollear horizontalmente.
- [ ] Medir el arranque: abrir Obsidian varias veces y verificar que la vista
      aparece sin demoras perceptibles ni errores en la consola.
