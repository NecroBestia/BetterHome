// Importador del dashboard legacy. Dominio de aplicación: solo habla puertos,
// nunca Obsidian ni el DOM. Escribe backups antes de mutar layout o device.

import { EMPTY_BOOK, migrateBook } from "../domain/layout";
import { DEFAULT_DEVICE_SETTINGS, type DeviceSettings } from "../domain/device-settings";
import { EMPTY_LAYOUT, type HomeBook, type HomeLayout, type WidgetInstance } from "../domain/layout";
import type { ProjectRecord, RamoStatus } from "../domain/model";
import {
  parseLegacyConfig,
  type LegacyConfigFiles,
} from "../domain/policies/legacy";
import type { CanvasBook } from "./ports";
import type {
  Clock,
  DeepPartial,
  DeviceSettingsRepository,
  LegacyConfig,
  LayoutRepository,
  Notifier,
  VaultFiles,
} from "../domain/ports";

export type LegacyImportMode = "parity" | "empty";

export interface LegacyImportDeps {
  vault: VaultFiles;
  layout: LayoutRepository;
  device: DeviceSettingsRepository;
  clock: Clock;
  notifier: Notifier;
  /** Libro de canvases: el backup/export cubre todas las pestañas. */
  canvases: CanvasBook;
}

export interface LegacyImportPreview {
  projects: number;
  pinnedRamos: number;
  ramoStatus: number;
  paths: number;
  heuristics: number;
  closedSections: number;
  warnings: string[];
}

export interface LegacyImportResult {
  imported: boolean;
  skipped: boolean;
  mode: LegacyImportMode | null;
  backupPath: string | null;
  preview: LegacyImportPreview;
}

const LEGACY_PATHS = {
  "schema.md": "99. Meta/schema.md",
  "config/ramos.md": "99. Meta/config/ramos.md",
  "config/dashboard.md": "99. Meta/config/dashboard.md",
  "config/ui.md": "99. Meta/config/ui.md",
  "config/projects.md": "99. Meta/config/projects.md",
} as const;

const BACKUP_DIR = "99. Meta/home";
const RAMO_STATUSES: readonly RamoStatus[] = [
  "activo",
  "pausado",
  "completado",
  "archivado",
];

/** Default de paridad de §6.6 del diseño. */
const PARITY_SECTIONS = [
  { title: "Proyectos", bases: ["01.Proyectos"], limit: 5 },
  { title: "Personal", bases: ["02. Areas/Personal"], limit: 5 },
  {
    title: "Escritura",
    bases: [
      "05. Notas Fugaces",
      "06. Notas de Literatura",
      "07. Notas Permanentes",
    ],
    limit: 6,
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Copia del device sin credenciales: backups/export van al vault sincronizado. */
function redactDevice(device: DeviceSettings): DeviceSettings {
  const safe = clone(device);
  safe.vikunja.apiToken = "";
  safe.vikunja.cfAccessClientSecret = "";
  return safe;
}

function stringRecord(value: unknown): Record<string, string> | null {
  if (!isRecord(value)) return null;
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw === "string") out[key] = raw;
  }
  return out;
}

function boolRecord(value: unknown): Record<string, boolean> | null {
  if (!isRecord(value)) return null;
  const out: Record<string, boolean> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw === "boolean") out[key] = raw;
  }
  return out;
}

function stringList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((item): item is string => typeof item === "string");
}

function toProject(raw: unknown): ProjectRecord | null {
  if (!isRecord(raw)) return null;
  const keys = [
    "project_id",
    "title",
    "root",
    "tasks_path",
    "kanban_path",
  ] as const;
  for (const key of keys) {
    const value = raw[key];
    if (typeof value !== "string" || value.length === 0) return null;
  }
  return {
    project_id: raw.project_id as string,
    title: raw.title as string,
    root: raw.root as string,
    tasks_path: raw.tasks_path as string,
    kanban_path: raw.kanban_path as string,
  };
}

function projectList(config: LegacyConfig): ProjectRecord[] | null {
  const raw = config.projects?.projects;
  if (!Array.isArray(raw)) return null;
  const projects = raw.map(toProject).filter(
    (project): project is ProjectRecord => project !== null,
  );
  return projects.length > 0 ? projects : null;
}

/** Solo pinned/status: los ramos manuales se conservan del layout actual. */
function ramoPatch(config: LegacyConfig): Omit<HomeLayout["ramos"], "manual"> | null {
  const raw = config.ramos ?? config.dashboard;
  if (!isRecord(raw)) return null;
  const pinned = stringList(raw.pinnedRamos);
  let status: Record<string, RamoStatus> | null = null;
  if (isRecord(raw.ramoStatus)) {
    status = {};
    for (const [name, value] of Object.entries(raw.ramoStatus)) {
      if (RAMO_STATUSES.includes(value as RamoStatus)) {
        status[name] = value as RamoStatus;
      }
    }
  }
  if (pinned === null && status === null) return null;
  return {
    pinned: pinned ?? [...EMPTY_LAYOUT.ramos.pinned],
    status: status ?? { ...EMPTY_LAYOUT.ramos.status },
  };
}

function heuristicPatch(config: LegacyConfig): HomeLayout["heuristics"] | null {
  const raw = config.schema?.heuristics;
  if (!isRecord(raw)) return null;
  const patch: HomeLayout["heuristics"] = {
    ...EMPTY_LAYOUT.heuristics,
    clase_folder_names: [...EMPTY_LAYOUT.heuristics.clase_folder_names],
  };
  const names = stringList(raw.clase_folder_names);
  if (names !== null) patch.clase_folder_names = names;
  for (const key of [
    "clase_filename_prefix",
    "semestre_pattern",
    "folder_number_prefix_pattern",
  ] as const) {
    if (typeof raw[key] === "string") patch[key] = raw[key] as string;
  }
  return patch;
}

function exclusionPatch(config: LegacyConfig): HomeLayout["exclusions"] | null {
  const raw = config.schema?.exclusions;
  if (!isRecord(raw)) return null;
  const tags = stringList(raw.tags);
  return tags === null ? null : { tags };
}

/** Las 7 instancias de paridad, en el orden y posiciones de §6.8. */
function parityWidgets(): WidgetInstance[] {
  return [
    { id: "legacy-today", type: "today", x: 0, y: 0, w: 12, h: 1, config: {} },
    {
      id: "legacy-tasks",
      type: "tasks",
      x: 0,
      y: 1,
      w: 12,
      h: 7,
      config: { view: "today" },
    },
    { id: "legacy-week", type: "week", x: 0, y: 8, w: 6, h: 5, config: {} },
    {
      id: "legacy-ramos",
      type: "ramos",
      x: 6,
      y: 8,
      w: 6,
      h: 5,
      config: { scope: "reciente" },
    },
    {
      id: "legacy-blocks",
      type: "blocks",
      x: 0,
      y: 13,
      w: 12,
      h: 6,
      config: { sections: clone(PARITY_SECTIONS), limit: 5 },
    },
    {
      id: "legacy-recent",
      type: "recent",
      x: 0,
      y: 19,
      w: 6,
      h: 5,
      config: { base: "07. Notas Permanentes", limit: 8 },
    },
    { id: "legacy-stats", type: "stats", x: 6, y: 19, w: 6, h: 3, config: {} },
  ];
}

export class LegacyImportService {
  private inFlight: Promise<LegacyImportResult> | null = null;

  constructor(private readonly deps: LegacyImportDeps) {}

  /** Resumen sin efectos: conteos y avisos de la configuración legacy. */
  async preview(): Promise<LegacyImportPreview> {
    return summarize(await this.readConfig());
  }

  /**
   * Importa la configuración legacy. Idempotente: si ya hay
   * `legacyImportedAt`, no escribe nada. Nunca borra archivos del vault.
   *
   * Concurrente: si otra importación está en curso, esta espera a que
   * termine (propagando su error si falla) y devuelve `skipped` sin volver a
   * escribir backups ni mutar layout/device.
   */
  async import(mode: LegacyImportMode): Promise<LegacyImportResult> {
    const pending = this.inFlight;
    if (pending !== null) {
      await pending;
      const preview = summarize(await this.readConfig());
      this.deps.notifier.info("Legacy ya importado; no se modificó nada.");
      return {
        imported: false,
        skipped: true,
        mode: null,
        backupPath: null,
        preview,
      };
    }

    const run = this.performImport(mode);
    this.inFlight = run;
    try {
      return await run;
    } finally {
      if (this.inFlight === run) this.inFlight = null;
    }
  }

  private async performImport(mode: LegacyImportMode): Promise<LegacyImportResult> {
    const config = await this.readConfig();
    const preview = summarize(config);

    if (this.deps.device.get().legacyImportedAt !== null) {
      this.deps.notifier.info("Legacy ya importado; no se modificó nada.");
      return {
        imported: false,
        skipped: true,
        mode: null,
        backupPath: null,
        preview,
      };
    }

    // El backup debe existir antes de cualquier escritura en layout/device.
    const backupPath = await this.writeBackup();

    const current = this.deps.layout.get();
    const layoutPatch = this.layoutPatch(config);
    const next: HomeLayout = {
      ...current,
      version: 1,
      grid: { ...current.grid },
      ...layoutPatch,
      widgets: mode === "parity" ? parityWidgets() : [],
    };
    // El parche legacy reemplaza pinned/status, pero los ramos manuales
    // son del usuario actual: se conservan tal cual.
    if (layoutPatch.ramos) {
      next.ramos = { ...layoutPatch.ramos, manual: current.ramos.manual ?? [] };
    }
    await this.deps.layout.update(() => next);

    const patch: DeepPartial<DeviceSettings> = {
      legacyImportedAt: this.timestamp(),
    };
    const closedSections = boolRecord(config.ui?.closedSections);
    if (closedSections !== null) patch.closedSections = closedSections;
    await this.deps.device.update(patch);

    this.deps.notifier.info(
      `Importación legacy completada (${mode === "parity" ? "paridad" : "vacío"}); backup en ${backupPath}.`,
    );
    return {
      imported: true,
      skipped: false,
      mode,
      backupPath,
      preview,
    };
  }

  /** Quita solo los accesorios; conserva datos compartidos y preferencias. */
  async resetCanvas(): Promise<void> {
    await this.writeBackup();
    await this.deps.layout.update((current) => ({ ...current, widgets: [] }));
    this.deps.notifier.info("Canvas activo restablecido: se quitaron los accesorios.");
  }

  /** Vuelve todos los canvas y las preferencias a defaults. No borra archivos. */
  async resetAll(): Promise<void> {
    await this.writeBackup();
    // Un único Home vacío: se reemplaza el libro completo, no solo el activo.
    await this.deps.canvases.resetAll();
    // `update` hace deep-merge: un objeto vacío NO limpia los mapas ya
    // existentes. `null` fuerza el reemplazo por el default correspondiente.
    const resetPatch: DeepPartial<DeviceSettings> = {
      ...DEFAULT_DEVICE_SETTINGS,
      closedSections: null,
      tasksWrites: null,
      daily: null,
      legacyImportedAt: null,
    };
    await this.deps.device.update(resetPatch);
    this.deps.notifier.info("BetterHome se restableció por completo.");
  }

  /** Estado actual del plugin para guardar/exportar como JSON.
   *  `book` cubre todas las pestañas; `layout` se mantiene por compatibilidad. */
  exportJson(): string {
    return JSON.stringify(this.snapshotState(), null, 2);
  }

  /**
   * Exporta un esquema portable: todas las pestañas/canvases con sus widgets y
   * configuración, sin preferencias locales ni credenciales.
   */
  exportScheme(): string {
    return JSON.stringify(
      {
        kind: "better-home-scheme",
        version: 1,
        exportedAt: this.timestamp(),
        activeCanvasId: this.deps.canvases.activeId(),
        book: clone(this.deps.canvases.snapshot()),
      },
      null,
      2,
    );
  }

  /** Importa un esquema exportado, validándolo y guardando backup previo. */
  async importScheme(raw: string): Promise<{ backupPath: string; canvases: number }> {
    const importBook = this.deps.canvases.importBook;
    if (typeof importBook !== "function") {
      throw new Error("El libro de canvases no soporta importar esquemas.");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error("El archivo no es un JSON válido.");
    }
    // Acepta también el identificador de esquema anterior (Necros Home).
    if (
      !isRecord(parsed) ||
      (parsed.kind !== "better-home-scheme" && parsed.kind !== "necros-home-scheme")
    ) {
      throw new Error("El archivo no es un esquema de BetterHome.");
    }
    if (parsed.version !== 1) {
      throw new Error("Versión de esquema no soportada (se esperaba 1).");
    }
    const bookResult = migrateBook(parsed.book);
    if (!bookResult.ok) {
      throw new Error(`Esquema inválido: ${bookResult.error}`);
    }
    const activeId =
      typeof parsed.activeCanvasId === "string" ? parsed.activeCanvasId : undefined;
    const backupPath = await this.writeBackup();
    await importBook.call(this.deps.canvases, bookResult.book, activeId);
    await this.deps.device.update({ lastCanvasId: this.deps.canvases.activeId() });
    this.deps.notifier.info(
      `Esquema importado (${bookResult.book.canvases.length} lienzo(s)); backup en ${backupPath}.`,
    );
    return { backupPath, canvases: bookResult.book.canvases.length };
  }

  /** Crea un esquema desde cero: un único Home vacío con los defaults. */
  async newScheme(): Promise<{ backupPath: string }> {
    const importBook = this.deps.canvases.importBook;
    if (typeof importBook !== "function") {
      throw new Error("El libro de canvases no soporta crear esquemas.");
    }
    const backupPath = await this.writeBackup();
    await importBook.call(this.deps.canvases, clone(EMPTY_BOOK), "home");
    await this.deps.device.update({ lastCanvasId: this.deps.canvases.activeId() });
    this.deps.notifier.info(`Esquema nuevo creado; backup del anterior en ${backupPath}.`);
    return { backupPath };
  }

  /** Payload común de export y backup: libro completo + canvas activo + device. */
  private snapshotState(): {
    exportedAt: string;
    activeCanvasId: string;
    layout: HomeLayout;
    book: ReturnType<CanvasBook["snapshot"]>;
    device: DeviceSettings;
  } {
    return {
      exportedAt: this.timestamp(),
      activeCanvasId: this.deps.canvases.activeId(),
      layout: this.deps.layout.get(),
      book: this.deps.canvases.snapshot(),
      device: redactDevice(this.deps.device.get()),
    };
  }

  private timestamp(): string {
    return this.deps.clock.now().toISOString();
  }

  private async readConfig(): Promise<LegacyConfig> {
    const files: LegacyConfigFiles = {};
    const readErrors: string[] = [];
    for (const [key, path] of Object.entries(LEGACY_PATHS)) {
      try {
        files[key] = await this.deps.vault.read(path);
      } catch {
        files[key] = null;
        readErrors.push(`no se pudo leer ${path}`);
      }
    }
    let config: LegacyConfig;
    try {
      config = parseLegacyConfig(files);
    } catch {
      config = {
        schema: null,
        ramos: null,
        dashboard: null,
        ui: null,
        projects: null,
        warnings: ["config legacy con formato inválido"],
      };
    }
    if (readErrors.length === 0) return config;
    return { ...config, warnings: [...readErrors, ...config.warnings] };
  }

  private async writeBackup(): Promise<string> {
    const date = this.deps.clock.now();
    const pad = (value: number): string => String(value).padStart(2, "0");
    const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
    const base = `${BACKUP_DIR}/layout.backup-${stamp}`;
    let path = `${base}.json`;
    let suffix = 1;
    // Nunca sobreescribe un backup previo del mismo segundo.
    while (this.deps.vault.exists(path)) {
      path = `${base}-${suffix}.json`;
      suffix += 1;
    }

    // Un vault legacy nuevo puede no tener `99. Meta/home`: crear la carpeta
    // es idempotente y evita que `create` falle por padre inexistente.
    await this.deps.vault.createFolder(BACKUP_DIR);
    const payload = JSON.stringify(this.snapshotState(), null, 2);
    await this.deps.vault.create(path, payload);
    return path;
  }

  private layoutPatch(config: LegacyConfig): Partial<HomeLayout> {
    const patch: Partial<HomeLayout> = {};
    const projects = projectList(config);
    if (projects !== null) patch.projects = projects;

    const ramos = ramoPatch(config);
    // `manual: []` es solo placeholder: `import` lo reemplaza por el actual.
    if (ramos !== null) patch.ramos = { ...ramos, manual: [] };

    const schema = config.schema;
    if (isRecord(schema)) {
      const paths = stringRecord(schema.paths);
      if (paths !== null) patch.paths = { ...EMPTY_LAYOUT.paths, ...paths };
      const props = stringRecord(schema.props);
      if (props !== null) patch.props = { ...EMPTY_LAYOUT.props, ...props };
      const types = stringRecord(schema.types);
      if (types !== null) patch.types = { ...EMPTY_LAYOUT.types, ...types };
      const heuristics = heuristicPatch(config);
      if (heuristics !== null) patch.heuristics = heuristics;
      const exclusions = exclusionPatch(config);
      if (exclusions !== null) patch.exclusions = exclusions;
    }
    return patch;
  }
}

function summarize(config: LegacyConfig): LegacyImportPreview {
  const ramos = config.ramos ?? config.dashboard;
  const pinned = isRecord(ramos) ? stringList(ramos.pinnedRamos) : null;
  const status = isRecord(ramos) && isRecord(ramos.ramoStatus) ? ramos.ramoStatus : null;
  const schema = config.schema;
  return {
    projects: projectList(config)?.length ?? 0,
    pinnedRamos: pinned?.length ?? 0,
    ramoStatus: status === null ? 0 : Object.keys(status).length,
    paths: isRecord(schema) ? Object.keys(stringRecord(schema.paths) ?? {}).length : 0,
    heuristics: isRecord(schema) && isRecord(schema.heuristics)
      ? Object.keys(schema.heuristics).length
      : 0,
    closedSections:
      isRecord(config.ui) && isRecord(config.ui.closedSections)
        ? Object.keys(config.ui.closedSections).length
        : 0,
    warnings: [...config.warnings],
  };
}
