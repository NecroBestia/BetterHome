import type { ManualRamo, ProjectRecord, RamoStatus } from "./model";

export interface GridSpec {
  columns: number;
  rowHeight: number;
  gap: number;
}

export type WidgetDensity = "comfortable" | "compact";

/** Apariencia común por instancia (defaults: header visible, cómodo, sin acento/icono). */
export interface WidgetAppearance {
  showHeader?: boolean;
  density?: WidgetDensity;
  accent?: string;
  icon?: string;
}

export interface WidgetInstance {
  id: string;
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  title?: string;
  appearance?: WidgetAppearance;
  config: Record<string, unknown>;
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

/** Normaliza `appearance`: descarta campos inválidos y devuelve `undefined` si queda vacío. */
export function normalizeWidgetAppearance(raw: unknown): WidgetAppearance | undefined {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const source = raw as Record<string, unknown>;
  const appearance: WidgetAppearance = {};
  if (typeof source.showHeader === "boolean") appearance.showHeader = source.showHeader;
  if (source.density === "comfortable" || source.density === "compact") {
    appearance.density = source.density;
  }
  if (typeof source.accent === "string" && HEX_COLOR.test(source.accent)) {
    appearance.accent = source.accent;
  }
  if (typeof source.icon === "string" && source.icon.trim() !== "") {
    appearance.icon = source.icon.trim();
  }
  return Object.keys(appearance).length > 0 ? appearance : undefined;
}

export interface PathsSettings {
  daily: string;
  projects: string;
  areas: string;
  personal: string;
  academic: string;
  resources: string;
  workshops: string;
  fugaces: string;
  literature: string;
  permanents: string;
  meta: string;
  templates: string;
  tasks: string;
}

export interface PropsSettings {
  type: string;
  status: string;
  ramo: string;
  semestre: string;
  pinned_ramos: string;
  ramo_status: string;
  source: string;
  related: string;
  aliases: string;
}

export interface HeuristicsSettings {
  clase_folder_names: string[];
  clase_filename_prefix: string;
  semestre_pattern: string;
  folder_number_prefix_pattern: string;
}

export interface HomeLayout {
  version: 1;
  grid: GridSpec;
  widgets: WidgetInstance[];
  projects: ProjectRecord[];
  ramos: {
    pinned: string[];
    status: Record<string, RamoStatus>;
    manual: ManualRamo[];
    /** Color personalizado por nombre de ramo (`#rrggbb`). */
    colors?: Record<string, string>;
  };
  paths: PathsSettings;
  props: PropsSettings;
  types: Record<string, string>;
  heuristics: HeuristicsSettings;
  exclusions: { tags: string[] };
}

export type LayoutValidation =
  | { ok: true; layout: HomeLayout }
  | { ok: false; error: string };

export const DEFAULT_GRID: GridSpec = { columns: 12, rowHeight: 80, gap: 16 };

const DEFAULT_PATHS: PathsSettings = {
  daily: "00. Diarias",
  projects: "01.Proyectos",
  areas: "02. Areas",
  personal: "02. Areas/Personal",
  academic: "02. Areas/Academico/ingeniería",
  resources: "03. Recursos",
  workshops: "04. Archivos",
  fugaces: "05. Notas Fugaces",
  literature: "06. Notas de Literatura",
  permanents: "07. Notas Permanentes",
  meta: "99. Meta",
  templates: "99. Meta/templates",
  tasks: "99. Meta/tasks",
};

const DEFAULT_PROPS: PropsSettings = {
  type: "type",
  status: "status",
  ramo: "ramo",
  semestre: "semestre",
  pinned_ramos: "pinnedRamos",
  ramo_status: "ramoStatus",
  source: "source",
  related: "related",
  aliases: "aliases",
};

const DEFAULT_HEURISTICS: HeuristicsSettings = {
  clase_folder_names: ["Clases", "clases"],
  clase_filename_prefix: "Clase ",
  semestre_pattern: "^Semestre \\d+$",
  folder_number_prefix_pattern: "^\\d+[\\.\\s]+\\s*",
};

const DEFAULT_TYPES: Record<string, string> = {
  daily: "daily",
  clase: "clase",
  fugaz: "fugaz",
  literatura: "literatura",
  permanente: "permanente",
  proyecto: "proyecto",
  area: "area",
  ramo: "ramo",
  contenido: "contenido",
  nota: "nota",
};

const DEFAULT_EXCLUSION_TAGS: string[] = ["archive"];

const RAMO_STATUSES: RamoStatus[] = [
  "activo",
  "pausado",
  "completado",
  "archivado",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Clona valores JSON-like (objetos/arrays) para no compartir referencias. */
function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item)) as unknown as T;
  }
  if (isRecord(value)) {
    const result: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      result[key] = cloneValue(inner);
    }
    return result as T;
  }
  return value;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value as Record<string, unknown>)) {
      if (child !== null && typeof child === "object") deepFreeze(child);
    }
    Object.freeze(value);
  }
  return value;
}

function createEmptyLayout(): HomeLayout {
  return {
    version: 1,
    grid: { ...DEFAULT_GRID },
    widgets: [],
    // Un vault nuevo arranca sin proyectos ni ramos: los datos del vault del
    // autor solo entran por importación de su layout/legacy, nunca por default.
    projects: [],
    ramos: {
      pinned: [],
      status: {},
      manual: [],
    },
    paths: { ...DEFAULT_PATHS },
    props: { ...DEFAULT_PROPS },
    types: { ...DEFAULT_TYPES },
    heuristics: {
      ...DEFAULT_HEURISTICS,
      clase_folder_names: [...DEFAULT_HEURISTICS.clase_folder_names],
    },
    exclusions: { tags: [...DEFAULT_EXCLUSION_TAGS] },
  };
}

/**
 * Layout de arranque: congelado en profundidad para que nadie lo mute. Los
 * productores de layouts frescos (`createEmptyLayout`, `validateLayout` y
 * `createEmptyCanvas`) siguen devolviendo copias mutables independientes.
 */
export const EMPTY_LAYOUT: HomeLayout = deepFreeze(createEmptyLayout());

function fail(error: string): LayoutValidation {
  return { ok: false, error };
}

function validateGrid(
  raw: unknown,
): { ok: true; grid: GridSpec } | { ok: false; error: string } {
  if (raw === undefined) return { ok: true, grid: { ...DEFAULT_GRID } };
  if (!isRecord(raw)) return { ok: false, error: "grid debe ser un objeto" };

  const grid = {
    ...(cloneValue(raw) as Record<string, unknown>),
    ...DEFAULT_GRID,
  } as GridSpec;
  for (const key of ["columns", "rowHeight", "gap"] as const) {
    const value = raw[key];
    if (value === undefined) continue;
    if (typeof value !== "number" || !Number.isFinite(value)) {
      return { ok: false, error: `grid.${key} debe ser un número` };
    }
    (grid as unknown as Record<string, number>)[key] = value;
  }
  if (!Number.isInteger(grid.columns) || grid.columns < 1) {
    return { ok: false, error: "grid.columns fuera de rango" };
  }
  if (grid.rowHeight <= 0 || grid.gap < 0) {
    return { ok: false, error: "grid.rowHeight/gap fuera de rango" };
  }
  return { ok: true, grid };
}

function validateWidget(
  raw: unknown,
  index: number,
  columns: number,
): { ok: true; widget: WidgetInstance } | { ok: false; error: string } {
  if (!isRecord(raw)) {
    return { ok: false, error: `widget[${index}] debe ser un objeto` };
  }
  if (typeof raw.type !== "string" || raw.type.length === 0) {
    return { ok: false, error: `widget[${index}] sin type` };
  }
  if (typeof raw.id !== "string" || raw.id.length === 0) {
    return { ok: false, error: `widget[${index}] sin id` };
  }

  const coords: Record<string, number> = {};
  for (const key of ["x", "y", "w", "h"] as const) {
    const value = raw[key];
    if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value)) {
      return { ok: false, error: `widget[${index}].${key} debe ser entero` };
    }
    coords[key] = value;
  }
  if (coords.x! < 0 || coords.x! >= columns) {
    return { ok: false, error: `widget[${index}].x fuera de rango` };
  }
  if (coords.y! < 0) {
    return { ok: false, error: `widget[${index}].y fuera de rango` };
  }
  if (coords.w! < 1 || coords.w! > columns) {
    return { ok: false, error: `widget[${index}].w fuera de rango` };
  }
  if (coords.x! + coords.w! > columns) {
    return { ok: false, error: `widget[${index}] excede las columnas de la grilla` };
  }
  if (coords.h! < 1) {
    return { ok: false, error: `widget[${index}].h fuera de rango` };
  }

  const widget = {
    ...(cloneValue(raw) as Record<string, unknown>),
    id: raw.id,
    type: raw.type,
    x: coords.x!,
    y: coords.y!,
    w: coords.w!,
    h: coords.h!,
    config: isRecord(raw.config) ? cloneValue(raw.config) : {},
  } as WidgetInstance;
  if (typeof raw.title === "string") widget.title = raw.title;
  else delete widget.title;
  const appearance = normalizeWidgetAppearance(raw.appearance);
  if (appearance) widget.appearance = appearance;
  else delete widget.appearance;
  return { ok: true, widget };
}

function withStringDefaults<T extends object>(defaults: T, raw: unknown): T {
  const result: Record<string, unknown> = {
    ...(isRecord(raw) ? (cloneValue(raw) as Record<string, unknown>) : {}),
    ...defaults,
  };
  if (isRecord(raw)) {
    for (const key of Object.keys(defaults)) {
      const value = raw[key];
      if (typeof value === "string") result[key] = value;
    }
  }
  return result as T;
}

/** Ruta relativa canónica: sin backslashes, slash inicial, ni segmentos vacíos, "." o "..". */
function isValidRelativePath(path: string): boolean {
  if (path.length === 0 || path.startsWith("/") || path.includes("\\")) return false;
  const segments = path.split("/");
  return segments.every(
    (segment) => segment !== "" && segment !== "." && segment !== "..",
  );
}

/** Un proyecto persistido debe ser un registro completo y coherente. */
function validateProject(
  raw: unknown,
  index: number,
): { ok: true; project: ProjectRecord } | { ok: false; error: string } {
  if (!isRecord(raw)) return { ok: false, error: `projects[${index}] debe ser un objeto` };
  for (const key of ["project_id", "title", "root", "tasks_path", "kanban_path"] as const) {
    if (typeof raw[key] !== "string" || (raw[key] as string).trim().length === 0) {
      return { ok: false, error: `projects[${index}].${key} debe ser un texto no vacío` };
    }
  }
  // Comprobar el slash inicial sobre el texto crudo ANTES de quitar slashes finales.
  const rawRoot = (raw.root as string).trim();
  if (rawRoot.startsWith("/") || rawRoot.includes("\\")) {
    return { ok: false, error: `projects[${index}].root debe ser una ruta relativa` };
  }
  const root = rawRoot.replace(/\/+$/g, "");
  if (!isValidRelativePath(root)) {
    return { ok: false, error: `projects[${index}].root debe ser una ruta relativa canónica` };
  }
  for (const key of ["tasks_path", "kanban_path"] as const) {
    const value = raw[key] as string;
    if (!isValidRelativePath(value)) {
      return { ok: false, error: `projects[${index}].${key} debe ser una ruta relativa canónica` };
    }
    if (!value.toLowerCase().endsWith(".md")) {
      return { ok: false, error: `projects[${index}].${key} debe terminar en .md` };
    }
    const fileName = value.slice(value.lastIndexOf("/") + 1);
    if (fileName.slice(0, -3).length === 0) {
      return { ok: false, error: `projects[${index}].${key} debe tener un nombre antes de .md` };
    }
    if (!value.startsWith(`${root}/`)) {
      return { ok: false, error: `projects[${index}].${key} debe estar dentro de root` };
    }
  }
  const project = {
    ...(cloneValue(raw) as Record<string, unknown>),
    project_id: raw.project_id as string,
    title: raw.title as string,
    root,
    tasks_path: raw.tasks_path as string,
    kanban_path: raw.kanban_path as string,
  } as ProjectRecord;
  return { ok: true, project };
}

function validateLayoutValue(raw: unknown): LayoutValidation {
  if (!isRecord(raw)) return fail("layout debe ser un objeto");
  if (raw.version !== undefined && raw.version !== 1) {
    return fail("version de layout no soportada (se esperaba 1)");
  }

  const gridResult = validateGrid(raw.grid);
  if (!gridResult.ok) return fail(gridResult.error);

  const rawWidgets = raw.widgets === undefined ? [] : raw.widgets;
  if (!Array.isArray(rawWidgets)) return fail("widgets debe ser un array");

  const defaults = createEmptyLayout();

  const widgets: WidgetInstance[] = [];
  const seenWidgetIds = new Set<string>();
  for (let i = 0; i < rawWidgets.length; i += 1) {
    const result = validateWidget(rawWidgets[i], i, gridResult.grid.columns);
    if (!result.ok) return fail(result.error);
    if (seenWidgetIds.has(result.widget.id)) {
      return fail(`widget[${i}].id duplicado: "${result.widget.id}"`);
    }
    seenWidgetIds.add(result.widget.id);
    widgets.push(result.widget);
  }

  let projects = defaults.projects;
  if (Array.isArray(raw.projects)) {
    const validated: ProjectRecord[] = [];
    const seenProjectIds = new Set<string>();
    for (let i = 0; i < raw.projects.length; i += 1) {
      const project = validateProject(raw.projects[i], i);
      if (!project.ok) return fail(project.error);
      if (seenProjectIds.has(project.project.project_id)) {
        return fail(
          `projects[${i}].project_id duplicado: "${project.project.project_id}"`,
        );
      }
      seenProjectIds.add(project.project.project_id);
      validated.push(project.project);
    }
    projects = validated;
  }

  let ramos = defaults.ramos;
  if (isRecord(raw.ramos)) {
    const rawRamos = raw.ramos;
    const pinned = Array.isArray(rawRamos.pinned)
      ? rawRamos.pinned.filter((value): value is string => typeof value === "string")
      : defaults.ramos.pinned;
    const status: Record<string, RamoStatus> = { ...defaults.ramos.status };
    if (isRecord(rawRamos.status)) {
      for (const [name, value] of Object.entries(rawRamos.status)) {
        if (RAMO_STATUSES.includes(value as RamoStatus)) {
          status[name] = value as RamoStatus;
        }
      }
    }
    let manual = defaults.ramos.manual;
    if (Array.isArray(rawRamos.manual)) {
      const seen = new Set<string>();
      const parsed: ManualRamo[] = [];
      for (const entry of rawRamos.manual) {
        if (!isRecord(entry)) continue;
        const ramo = typeof entry.ramo === "string" ? entry.ramo.trim() : "";
        const semestre = typeof entry.semestre === "string" ? entry.semestre.trim() : "";
        if (ramo === "" || semestre === "") continue;
        const key = `${semestre}/${ramo}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const folders = Array.isArray(entry.folders)
          ? [
              ...new Set(
                entry.folders
                  .filter((value): value is string => typeof value === "string")
                  .map((value) => value.trim().replace(/^\/+|\/+$/g, ""))
                  .filter((value) => value !== ""),
              ),
            ]
          : [];
        parsed.push({ ramo, semestre, folders });
      }
      manual = parsed;
    }
    const ramosMerged = {
      ...(cloneValue(rawRamos) as Record<string, unknown>),
      pinned,
      status,
      manual,
    } as typeof defaults.ramos;
    if (rawRamos.colors !== undefined) {
      const colors: Record<string, string> = {};
      if (isRecord(rawRamos.colors)) {
        for (const [name, value] of Object.entries(rawRamos.colors)) {
          if (typeof value !== "string") continue;
          const hex = value.trim().replace(/^#/, "");
          if (/^[0-9a-fA-F]{6}$/.test(hex)) colors[name] = `#${hex.toLowerCase()}`;
        }
      }
      ramosMerged.colors = colors;
    } else {
      delete (ramosMerged as Record<string, unknown>).colors;
    }
    ramos = ramosMerged;
  }

  const paths = withStringDefaults(DEFAULT_PATHS, raw.paths);
  const props = withStringDefaults(DEFAULT_PROPS, raw.props);

  const types: Record<string, string> = { ...defaults.types };
  if (isRecord(raw.types)) {
    for (const [key, value] of Object.entries(raw.types)) {
      if (typeof value === "string") types[key] = value;
    }
  }

  let heuristics = defaults.heuristics;
  if (isRecord(raw.heuristics)) {
    const h = raw.heuristics;
    heuristics = {
      ...(cloneValue(h) as Record<string, unknown>),
      clase_folder_names: Array.isArray(h.clase_folder_names)
        ? h.clase_folder_names.filter(
            (value): value is string => typeof value === "string",
          )
        : defaults.heuristics.clase_folder_names,
      clase_filename_prefix:
        typeof h.clase_filename_prefix === "string"
          ? h.clase_filename_prefix
          : defaults.heuristics.clase_filename_prefix,
      semestre_pattern:
        typeof h.semestre_pattern === "string"
          ? h.semestre_pattern
          : defaults.heuristics.semestre_pattern,
      folder_number_prefix_pattern:
        typeof h.folder_number_prefix_pattern === "string"
          ? h.folder_number_prefix_pattern
          : defaults.heuristics.folder_number_prefix_pattern,
    } as typeof defaults.heuristics;
  }

  let exclusions = defaults.exclusions;
  if (isRecord(raw.exclusions)) {
    exclusions = {
      ...(cloneValue(raw.exclusions) as Record<string, unknown>),
      tags: Array.isArray(raw.exclusions.tags)
        ? raw.exclusions.tags.filter(
            (value): value is string => typeof value === "string",
          )
        : defaults.exclusions.tags,
    } as typeof defaults.exclusions;
  }

  // Se parte del raw clonado para preservar campos desconocidos; luego se
  // sobrescriben TODOS los campos conocidos con los valores ya validados.
  const layout = {
    ...(cloneValue(raw) as Record<string, unknown>),
    version: 1,
    grid: gridResult.grid,
    widgets,
    projects,
    ramos,
    paths,
    props,
    types,
    heuristics,
    exclusions,
  } as HomeLayout;

  return { ok: true, layout };
}

/** Valida un layout persistido. Nunca descarta widgets por tipo desconocido. */
export function validateLayout(raw: unknown): LayoutValidation {
  return validateLayoutValue(raw);
}

// ---------------------------------------------------------------------------
// HomeBook v2: canvases aislados. El layout de cada canvas sigue siendo v1.
// ---------------------------------------------------------------------------

export interface CanvasDocument {
  id: string;
  name: string;
  layout: HomeLayout;
}

export interface HomeBook {
  version: 2;
  canvases: CanvasDocument[];
}

export type BookValidation =
  | { ok: true; book: HomeBook }
  | { ok: false; error: string };

const HOME_CANVAS_ID = "home";
const HOME_CANVAS_NAME = "Home";

/** Crea un canvas con un layout fresco, sin referencias compartidas. */
export function createEmptyCanvas(id: string, name: string): CanvasDocument {
  return { id, name, layout: createEmptyLayout() };
}

/**
 * Libro de arranque: un único canvas con un layout independiente de
 * EMPTY_LAYOUT, congelado en profundidad para impedir mutaciones compartidas.
 */
export const EMPTY_BOOK: HomeBook = deepFreeze({
  version: 2,
  canvases: [createEmptyCanvas(HOME_CANVAS_ID, HOME_CANVAS_NAME)],
});

function failBook(error: string): BookValidation {
  return { ok: false, error };
}

/** Valida un HomeBook v2 y normaliza el layout de cada canvas. */
export function validateBook(raw: unknown): BookValidation {
  if (!isRecord(raw)) return failBook("libro debe ser un objeto");
  if (raw.version !== 2) {
    return failBook("version de libro no soportada (se esperaba 2)");
  }
  if (!Array.isArray(raw.canvases)) return failBook("canvases debe ser un array");
  if (raw.canvases.length === 0) return failBook("canvases no puede estar vacío");

  const canvases: CanvasDocument[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < raw.canvases.length; i += 1) {
    const candidate: unknown = raw.canvases[i];
    if (!isRecord(candidate)) {
      return failBook(`canvas[${i}] debe ser un objeto`);
    }
    if (typeof candidate.id !== "string" || candidate.id.length === 0) {
      return failBook(`canvas[${i}] sin id`);
    }
    if (typeof candidate.name !== "string" || candidate.name.length === 0) {
      return failBook(`canvas[${i}] sin name`);
    }
    if (seen.has(candidate.id)) {
      return failBook(`canvas[${i}].id duplicado: "${candidate.id}"`);
    }
    seen.add(candidate.id);

    const layoutResult = validateLayout(candidate.layout);
    if (!layoutResult.ok) {
      return failBook(`canvas[${i}].layout: ${layoutResult.error}`);
    }
    canvases.push({
      ...(cloneValue(candidate) as Record<string, unknown>),
      id: candidate.id,
      name: candidate.name,
      layout: layoutResult.layout,
    } as CanvasDocument);
  }

  return {
    ok: true,
    book: {
      ...(cloneValue(raw) as Record<string, unknown>),
      version: 2,
      canvases,
    } as HomeBook,
  };
}

function isV1Layout(raw: unknown): boolean {
  if (!isRecord(raw)) return false;
  if (raw.version !== undefined && raw.version !== 1) return false;
  return raw.version === 1 || "widgets" in raw || "grid" in raw;
}

/** Acepta un v2 válido o envuelve un HomeLayout v1 en el canvas "home". */
export function migrateBook(raw: unknown): BookValidation {
  const bookResult = validateBook(raw);
  if (bookResult.ok) return bookResult;

  // Un v2 explícito con datos inválidos no se reinterpreta como v1.
  if (isRecord(raw) && raw.version === 2) return bookResult;

  if (!isV1Layout(raw)) {
    return failBook("raw no es un HomeBook v2 ni un HomeLayout v1");
  }
  const layoutResult = validateLayout(raw);
  if (!layoutResult.ok) {
    return failBook(`no se pudo migrar el layout v1: ${layoutResult.error}`);
  }
  return {
    ok: true,
    book: {
      version: 2,
      canvases: [
        { id: HOME_CANVAS_ID, name: HOME_CANVAS_NAME, layout: layoutResult.layout },
      ],
    },
  };
}
