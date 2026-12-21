# BetterHome

Turn your Obsidian vault into a customizable home dashboard made of widgets on
isolated canvases. BetterHome replaces Dataview/Homepage-style dashboards with
native widgets, vault-aware file and folder pickers, local Kanban boards, and
an optional Vikunja integration.

![Courses widget with tag-based columns](docs/images/ramos.png)

![Tag separations editor in the widget settings](docs/images/settings-ramos.png)

> The plugin interface is currently in Spanish; this README documents it in
> English for the Obsidian community.

## Features

- **Multiple canvases**: create, rename, duplicate and delete tabs. Each canvas
  has its own isolated layout (widgets, grid, projects, courses, paths and
  heuristics). The active canvas is restored per device.
- **10 configurable widgets**: add, move, resize, duplicate, remove and style
  each instance independently.
- **Declarative widget configuration**: every widget declares the folders and
  files it uses in its `configSchema`. The settings modal renders generic
  vault pickers (folders, including empty ones, and files filtered by
  extension) and editable path inputs, with no per-widget picker code.
- **Local Kanban**: point a widget at an existing Markdown file or register
  projects with their own folder, tasks file and Kanban file. Several projects
  can share the same folder; the dialog proposes a project-name subfolder for
  their files.
- **Optional Vikunja integration**: Kanban board over the Vikunja v1/v2 API
  with automatic dialect detection, Cloudflare Access service tokens, drag and
  drop, offline cache (opt-out), and one-way local project migration.
- **Academic courses (Ramos)**: group notes in each course folder into
  configurable tag-based columns (by default Classes / Content). Add, reorder
  or remove separations per widget.
- **Scheme export/import**: portable JSON of all canvases and widgets, without
  local preferences or credentials, with a backup before replacing data.
- **Appearance**: global theme/accent plus per-widget title, header visibility,
  density, accent color and icon.

## Installation

**Requirements:** Obsidian **1.11.5** or newer (needed for encrypted secret
storage). No Node.js or Electron APIs are used, so `isDesktopOnly` is `false`.
Desktop is the primary target.

### From Obsidian (after directory approval)

Settings → **Community plugins** → **Browse** → search for **BetterHome** →
Install → Enable.

### Cross-platform installer (Windows, macOS, Linux)

With Node.js 18+ installed (no shell, nix or OS-specific tools needed):

```bash
node scripts/install.mjs "<Vault path>"
# or, from the repository:
npm run install-plugin -- "<Vault path>"
```

The installer uses local build artifacts (`main.js`, `manifest.json`,
`styles.css`) when available and otherwise downloads them from the latest
GitHub release. Options: `--version 0.5.0` installs a specific release,
`--from-release` forces downloading. The vault can also be passed with
`BETTERHOME_VAULT` (or legacy `NECROS_VAULT`). Quotes and `~` are handled, and
paths with spaces work on every platform. It creates
`<Vault>/.obsidian/plugins/better-home/` (`<Vault>\.obsidian\plugins\better-home`
on Windows) and never touches an existing `data.json` or vault notes.

### Manual installation (any OS)

1. Download `main.js`, `manifest.json` and `styles.css` from the latest GitHub
   release.
2. Copy them into `.obsidian/plugins/better-home/` inside your vault folder
   (on Windows: `.obsidian\plugins\better-home`).
3. Reload Obsidian and enable **BetterHome** in Settings → Community plugins.

## Getting started

1. Open the dashboard from the ribbon icon or the command **Abrir BetterHome**
   (`Open BetterHome`), or enable opening it on startup in Settings →
   BetterHome → General.
2. Add widgets with the canvas **+ Accesorio** button. A fresh vault starts
   with an empty canvas and guided empty states for every widget.
3. Configure a widget from its menu → **Configurar**. Pick folders/files with
   the vault picker or type paths manually; leave overrides empty to use the
   canvas defaults.

## Widgets

| Type | Name | What it shows |
|------|------|---------------|
| `tasks` | Tareas / Kanban | Local Kanban board (direct tasks file or declarable projects) or Vikunja (API), with filters, refresh and hidden columns. |
| `recent` | Archivos recientes | Recently opened notes, optionally limited to a base folder. |
| `today` | Nota de hoy | Quick access to today's daily note. |
| `ramos` | Ramos académicos | Courses with status, semester and configurable tag-based separations. |
| `stats` | Estadísticas | Vault metrics (notes, pinned, closed, academic, daily notes, typed notes). |
| `blocks` | Bloques de carpetas | Configurable lists grouped by subfolder for one or more base folders. |
| `week` | Tareas de la semana | Weekly view of tasks from daily notes. |
| `progress` | Progreso de proyectos | Vikunja project progress (done/total, next due date, overdue). |
| `pinned` | Notas fijadas | Quick links to a configurable list of notes. |
| `photo` | Fotos | Photo gallery from the vault; add photos by file or drag and drop. |

### Declarative fields

Each widget's `configSchema` may declare `folder`, `file`, `files`, `blocks`
and `separations` fields. Path fields are editable and support declaring paths
that do not exist yet. Widget overrides include:

- `tasks`: `tasksFile` (direct `.md` source), `projectId`, `view`.
- `ramos`: `base` (academic folder override), `separations` (tag-based columns).
- `stats`: `academicBase`, `dailyBase`; `week`: `dailyBase`.
- `photo`: `folder` (destination) and `paths` (existing images).
- `pinned`: `paths` (pinned notes).
- `recent` and `blocks`: real vault folder entries in their pickers.

## Local Kanban

- **Direct file**: set **Archivo de tareas** to an existing `.md` file to read
  it directly without registering a project or creating files.
- **Projects**: register projects from **Settings → Projects** or with the
  **Agregar proyecto** dialog on the board. Each project has a folder, a tasks
  file and a Kanban file; existing folders and files are reused and never
  overwritten, only missing ones are created.
- **Shared folders**: several projects can live in the same folder (`root`).
  When the folder is already used, the dialog proposes
  `<folder>/<Project name>/Tasks.md` and `.../Kanban.md`. Validation rejects
  duplicate project IDs and shared tasks/Kanban files instead of overlapping
  roots.
- Writing to a board is enabled per widget on each device.

## Vikunja (optional network integration)

BetterHome connects **only** to the Vikunja server URL that you configure.
There is no telemetry, analytics or other outbound traffic.

- **Security**: remote servers must use `https://`; `http://` is accepted only
  for loopback addresses (`localhost`, `127.0.0.1`, `::1`) so tokens are never
  sent in clear text.
- **Secrets**: the API token and the Cloudflare Access Client Secret are stored
  in Obsidian's secure storage (`app.secretStorage`, encrypted on disk since
  Obsidian 1.11.5). `data.json` only keeps the URL, the Client ID and
  preferences. Plaintext tokens from older versions are migrated
  automatically on startup. SecretStorage is per vault/device and is not
  synced by the plugin.
- **Cloudflare Access**: optional service token Client ID / Client Secret
  headers for Vikunja behind Access.
- **Offline cache**: optional cache under `99. Meta/home/vikunja/` inside the
  vault (projects, boards, `pending.json`). Disable **Caché offline en el
  vault** in Settings → Vikunja to delegate everything to the API.
- **Migration**: a command migrates local projects (layout + `Tasks.md`) to
  Vikunja; it is idempotent.

Do not sync `.obsidian/plugins/*/data.json` across devices or share it. Secret
values are not included in exported schemes or JSON backups.

## Academic courses (Ramos)

Courses are detected from `<academic>/<semester>/<course>/...` folders or
`ramo`/`semestre` frontmatter; manual courses can be added in Settings →
Courses.

Each course card renders one column per configured **separation**. A
separation has a **name** and a list of **tags**:

- A note joins the first separation (in order) that matches one of its tags
  (frontmatter or inline, `#` optional, case-insensitive). A parent tag also
  matches sub-tags (`course` matches `course/class`).
- A separation with no tags receives all remaining notes. If none is defined,
  an implicit **Otros** column is added so no note is lost.
- The default separations are **Clases** (tag `clase`, plus the historical
  heuristics: `Clases` folder, `Clase ` prefix, `type: clase`) and
  **Contenido** (everything else).
- The widget editor lets you add, reorder and remove separations, and suggests
  tags present in the vault. Empty columns are hidden in the widget.

## Settings

Settings → BetterHome is organized into **General**, **Scheme** (Esquema),
**Canvas**, **Projects** (Proyectos), **Courses** (Ramos), **Vikunja** and
**Advanced** (Avanzado):

- **General**: open on startup, startup mode, theme/accent, Daily Notes
  (core plugin or manual folder/format), debug logging.
- **Scheme**: export/import a portable book of canvases and widgets, or start
  from scratch; a backup is written before replacing anything.
- **Canvas**: grid columns, row height and gap.
- **Projects**: create, edit and remove registered projects (the vault files
  are never deleted).
- **Courses**: pin/status/color per course with state written back to notes;
  manual courses with custom folders.
- **Vikunja**: URL, secrets, Cloudflare Access, offline cache, connection test
  and local migration.
- **Advanced**: full local JSON backup, reset active canvas, reset all
  canvases and device preferences, diagnostics.

## Data and privacy

- **Shared layout** (`99. Meta/home/layout.json`): book of canvases and
  widgets, shared projects/courses/paths. Every widget may override its own
  folders/files. Backups are written before migrations and destructive resets.
- **Local preferences** (`data.json` in the plugin folder, per device):
  startup, daily notes, recents, closed sections, per-widget write toggles,
  active canvas, non-secret network settings and theme. Secrets live in
  Obsidian's SecretStorage instead.
- **No telemetry**: BetterHome does not phone home. The only network requests
  are to the Vikunja server you configure.

## Development

Requires Node.js 22+ (or Nix: `shell.nix` provides it, so on NixOS you can
prefix the commands with `nix-shell --run '...'`). All commands work the same on
Windows, macOS and Linux.

```bash
npm ci                              # install dependencies
npm run verify                      # typecheck + vitest + build
npm run build                       # generates main.js and styles.css
npm run install-plugin -- "<Vault>" # cross-platform installer
npm run deploy -- "<Vault>"         # copy built artifacts to a vault
BETTERHOME_VAULT="<Vault>" npm run deploy
```

`install-plugin` and `deploy` copy `main.js`, `manifest.json` and `styles.css`
to `<Vault>/.obsidian/plugins/<manifest.id>/`. They require an explicit vault
path or `BETTERHOME_VAULT` (`NECROS_VAULT` is accepted as a legacy alias).
CI runs the verification suite on Ubuntu, macOS and Windows.

`styles.css` is generated from `src/styles/` by `scripts/build-css.mjs`; do not
edit it by hand. Tests use Vitest with jsdom; `tests/e2e/clean-vault-onboarding.test.ts`
composes the real plugin on a fake vault.

## Releasing

1. Update `manifest.json` (and `package.json`) to the new `x.y.z` version; if
   `minAppVersion` changed, add `"<version>": "<minAppVersion>"` to
   `versions.json` (flat object).
2. Commit and push, then create and push an annotated tag **matching the
   version without a `v` prefix**, for example `0.5.0`.
3. `.github/workflows/release.yml` runs `npm run verify`, creates build
   provenance attestations and opens a **draft** GitHub release with
   `main.js`, `manifest.json` and `styles.css` attached. Review the notes and
   publish the release.

See [docs/PUBLISHING.md](docs/PUBLISHING.md) for the Obsidian Community
directory submission checklist.

## License

[MIT](LICENSE) © NecroBestia.

The vendored task runtime in `src/tasks/runtime.js` and its documented patches
are described in [docs/runtime-provenance.md](docs/runtime-provenance.md).
BetterHome is an independent community project and is not affiliated with or
endorsed by Obsidian.
