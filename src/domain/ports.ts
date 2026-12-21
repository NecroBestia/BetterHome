// Tipos de datos abstractos (TDAs) del dominio. Implementaciones en otras capas.

import type { DeviceSettings } from "./device-settings";
import type {
  VikunjaBucket,
  VikunjaProject,
  VikunjaTask,
} from "./policies/vikunja";
import type { HomeBook, LayoutValidation } from "./layout";
import type { HomeLayout } from "./layout";
import type {
  ManualRamo,
  ProjectRecord,
  RamoCard,
  RamoSeparation,
  RamoStatus,
  VaultPage,
} from "./model";

/**
 * Parche parcial, conservando arrays como arrays. `null` en un campo objeto
 * significa "restablecer a los defaults" (lo interpreta mergeDeviceSettings).
 */
export type DeepPartial<T> = T extends (infer U)[]
  ? U[]
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> | null }
    : T;

export interface LayoutRepository {
  get(): HomeLayout;
  load(): Promise<LayoutValidation>;
  update(mutator: (layout: HomeLayout) => HomeLayout): Promise<HomeLayout>;
  subscribe(listener: (layout: HomeLayout) => void): () => void;
  dispose(): void;
  /** Contenido crudo de layout.json cuando la última carga falló (corrupto/inválido), o null. */
  corruptRaw?(): string | null;
}

/** Store del libro v2: expone el libro completo y la vista del canvas activo. */
export interface CanvasBookStore {
  getBook(): HomeBook;
  updateBook(mutator: (book: HomeBook) => HomeBook): Promise<HomeBook>;
  subscribeBook(listener: (book: HomeBook) => void): () => void;
  selectCanvas(id: string): boolean;
  activeCanvasId(): string;
}

export interface DeviceSettingsRepository {
  get(): DeviceSettings;
  update(patch: DeepPartial<DeviceSettings>): Promise<DeviceSettings>;
  subscribe(listener: (settings: DeviceSettings) => void): () => void;
}

/**
 * Almacén de secretos del dispositivo. En Obsidian se implementa sobre
 * `app.secretStorage` (1.11.4+; encriptado en disco desde 1.11.5). Si el host
 * no lo expone, `available()` devuelve false y el llamador cae al
 * almacenamiento legacy en `data.json`.
 */
export interface SecretStore {
  available(): boolean;
  get(id: string): string | null;
  set(id: string, value: string): void;
}

export interface PageCatalog {
  all(): readonly VaultPage[];
  byPath(path: string): VaultPage | undefined;
  inFolder(base: string): VaultPage[];
  groupByFirstSegment(base: string): Map<string, VaultPage[]>;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

export interface RecentHistory {
  list(): string[];
  record(path: string): void;
  isOpen(path: string): boolean;
  seed(paths: string[]): void;
  subscribe(listener: () => void): () => void;
}

/** Semilla de recientes: solo expone paths, sin leer archivos. */
export interface RecentSeed {
  read(): string[];
}

export interface DailyNotes {
  todayDay(): string;
  todayPath(): string;
  ensure(day: string): Promise<string | null>;
  openToday(): Promise<void>;
}

/** Gateway para la nota de hoy; la implementación decide la fuente. */
export interface DailyNotesGateway {
  todayPath(): string | null;
  ensure(day: string): Promise<string | null>;
  open(path: string): Promise<void>;
}

export interface RamoCatalog {
  list(
    scope: "reciente" | "todos",
    limit?: number,
    academicBase?: string,
    separations?: readonly RamoSeparation[],
  ): RamoCard[];
  togglePin(name: string): Promise<void>;
  cycleStatus(name: string, academicBase?: string): Promise<void>;
  /** Ramos agregados a mano, en orden de alta. */
  manual(): readonly ManualRamo[];
  /** Agrega (o reemplaza las carpetas de) un ramo manual. Lanza si falta ramo o semestre. */
  addManualRamo(input: {
    ramo: string;
    semestre: string;
    folders?: string[];
  }): Promise<void>;
  removeManualRamo(ramo: string, semestre: string): Promise<void>;
  /** Asigna o quita (`null`) el color personalizado de un ramo. */
  setColor?(ramo: string, color: string | null): Promise<void>;
  subscribe(listener: () => void): () => void;
}

/** Campos editables de una tarea en Vikunja. `dueDate` es YYYY-MM-DD o null. */
export interface VikunjaTaskPatch {
  title?: string;
  description?: string;
  dueDate?: string | null;
  /** Prioridad Vikunja 0-5 (0 sin prioridad, 5 inmediata). */
  priority?: number;
  done?: boolean;
}

export interface VikunjaTaskDraft extends VikunjaTaskPatch {
  title: string;
  bucketId: number;
}

/** Estado de la caché offline de Vikunja (para indicadores en el widget). */
export interface VikunjaSyncStatus {
  online: boolean;
  pending: number;
  syncing: boolean;
  lastSyncAt: string | null;
}

/** Acceso a la API de Vikunja (instancia + token en device settings). */
export interface VikunjaGateway {
  /** `false` sin URL o sin token: el widget cae a un aviso, no a error. */
  configured(): boolean;
  /** Verifica credenciales consultando `/projects`. */
  testConnection(): Promise<boolean>;
  listProjects(): Promise<VikunjaProject[]>;
  createProject(input: {
    title: string;
    description?: string;
    /** Color del proyecto (`#rrggbb` o `rrggbb`); opcional. */
    hexColor?: string | null;
  }): Promise<VikunjaProject>;
  /**
   * Buckets y tareas de un proyecto, ya parseados. `viewId` es la vista
   * Kanban (los buckets de Vikunja cuelgan de la vista, no del proyecto).
   */
  listBoard(projectId: string): Promise<{
    viewId: number | null;
    buckets: VikunjaBucket[];
    tasks: VikunjaTask[];
  }>;
  /** Mueve una tarea a otro bucket (columna) de la vista Kanban. */
  moveTask(input: {
    projectId: string;
    viewId: number;
    taskId: string;
    bucketId: number;
  }): Promise<void>;
  createTask(projectId: string, draft: VikunjaTaskDraft): Promise<VikunjaTask>;
  updateTask(taskId: string, patch: VikunjaTaskPatch): Promise<void>;
  deleteTask(taskId: string): Promise<void>;
  /** Opcional: crea un bucket (columna Kanban) en la vista del proyecto. */
  createBucket?(projectId: string, viewId: number, title: string, position?: number): Promise<VikunjaBucket>;
  /** Opcional: catálogo de columnas Kanban del proyecto, incluidas las vacías. */
  listBuckets?(projectId: string): Promise<{ viewId: number | null; buckets: VikunjaBucket[] }>;
  /** Opcional: precarga los catálogos de columnas de los proyectos indicados. */
  prefetchBuckets?(projectIds?: readonly string[]): Promise<void>;
  /** Opcional: la caché offline notifica cuando llegan datos frescos o cambia la cola. */
  subscribe?(listener: () => void): () => void;
  /** Opcional: envía pendientes y refresca (el tablero indicado o proyectos). */
  syncNow?(projectId?: string): Promise<void>;
  /** Opcional: estado de conexión/cola pendiente. */
  status?(): VikunjaSyncStatus;
}

/** Devuelve los paths que no se pudieron actualizar. */
export interface RamoWriter {
  writeStatus(paths: readonly string[], status: RamoStatus): Promise<string[]>;
}

export interface ProjectRegistry {
  list(): readonly ProjectRecord[];
  validate(record: ProjectRecord): { ok: true } | { ok: false; error: string };
  create(input: {
    title: string;
    root: string;
    tasks_path?: string;
    kanban_path?: string;
    color?: string | null;
  }): Promise<ProjectRecord>;
  /** `project_id` y `root` son inmutables; el resto se puede editar. */
  update(
    id: string,
    patch: { title?: string; tasks_path?: string; kanban_path?: string },
  ): Promise<ProjectRecord>;
  remove(id: string): Promise<void>;
  subscribe(listener: () => void): () => void;
}

/** Entrada real del vault para los selectores de carpeta/archivo. */
export interface VaultEntry {
  path: string;
  kind: "file" | "folder";
  /** Extensión en minúsculas sin punto cuando `kind === "file"`. */
  extension?: string;
}

export interface VaultFiles {
  exists(path: string): boolean;
  /** Árbol real del vault (incluye carpetas vacías); opcional en fakes viejos. */
  listEntries?(): readonly VaultEntry[];
  /** Contenido de la nota, o null si no existe. */
  read(path: string): Promise<string | null>;
  createFolder(path: string): Promise<void>;
  create(path: string, content: string): Promise<void>;
  /** Escribe un archivo binario (imágenes, adjuntos). Opcional en fakes viejos. */
  createBinary?(path: string, data: ArrayBuffer): Promise<void>;
  process(
    path: string,
    mutate: (content: string) => string | Promise<string>,
  ): Promise<void>;
  processFrontMatter(
    path: string,
    mutate: (frontmatter: Record<string, unknown>) => void,
  ): Promise<void>;
}

export interface WorkspaceGateway {
  openFile(path: string): Promise<void>;
  /** Devuelve los paths abiertos actuales; no abre archivos. */
  openPaths(): readonly string[];
  onFileOpen(listener: (path: string) => void): () => void;
  /** URL local para mostrar un archivo del vault (imágenes). Opcional en fakes. */
  resourceUrl?(path: string): string;
}

export interface Clock {
  today(): string;
  now(): Date;
}

export interface Notifier {
  info(message: string): void;
  error(message: string): void;
}

export interface LegacyConfig {
  schema: Record<string, unknown> | null;
  ramos: Record<string, unknown> | null;
  dashboard: Record<string, unknown> | null;
  ui: Record<string, unknown> | null;
  projects: Record<string, unknown> | null;
  warnings: string[];
}

export interface IdGenerator {
  next(): string;
}
