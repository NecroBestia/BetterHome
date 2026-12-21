// Declaraciones mínimas del bundle vendorizado (`runtime.js`). Solo se tipan
// las funciones que consume el plugin; el resto queda como API opaca.

import type {
  ProjectRecord,
  TaskDiagnostic,
  TaskInitialFilter,
  TaskRow,
  TaskView,
} from "../domain/model";

export interface TaskRegistry {
  readonly projects: readonly ProjectRecord[];
  readonly diagnostics: readonly TaskDiagnostic[];
}

export interface TaskRepository {
  getById(taskId: string): TaskRow | null;
  getGlobal(query?: Record<string, unknown>): readonly TaskRow[];
  getByProject(projectId: string, query?: Record<string, unknown>): readonly TaskRow[];
  getByStatus(status: string, query?: Record<string, unknown>): readonly TaskRow[];
}

export interface TaskPreimage {
  source_path: string;
  line_hint: number;
  raw_line: string;
}

export interface TaskIndexSnapshot {
  readonly revision: number;
  readonly registry: TaskRegistry;
  readonly repository: TaskRepository;
  readonly diagnostics: readonly TaskDiagnostic[];
  readonly complete: boolean;
  readonly writable: boolean;
  readonly taskPreimages: Readonly<Record<string, TaskPreimage>>;
}

export interface TaskIndex {
  getSnapshot(): TaskIndexSnapshot;
  refresh(): Promise<TaskIndexSnapshot>;
  subscribe(listener: (snapshot: TaskIndexSnapshot) => void): () => void;
  dispose(): void;
}

export interface CreateTaskIndexOptions {
  vault: unknown;
  registry: TaskRegistry;
  exclusions?: string[];
  clock?: () => Date;
  dueSoonDays?: number;
  scanPaths?: string[] | null;
}

export function createTaskIndex(options: CreateTaskIndexOptions): TaskIndex;

/** Escritor opaco: el adaptador solo lo pasa a `mountHome`. */
export interface TaskWriter {}

export interface CreateTaskWriterOptions {
  vault: unknown;
  index: TaskIndex;
  registry: TaskRegistry;
  clock?: () => Date;
  newId?: () => string;
}

export function createTaskWriter(options: CreateTaskWriterOptions): TaskWriter;

export function readProjectRegistry(
  frontmatter: Record<string, unknown>,
  vaultPaths: string[],
): TaskRegistry;

export function projectIdFromTitle(title: string): string;

export function parseFiles(
  files: readonly { source_path: string; content: string }[],
): { tasks: TaskRow[]; diagnostics: TaskDiagnostic[] };

export interface MountHomeState {
  project_id?: string | null;
  initialView?: TaskView;
  preferencesKey?: string;
  persistPreferences?: boolean;
  writesEnabled?: boolean;
  clock?: () => Date;
  initialFilter?: TaskInitialFilter;
  hideCompleted?: boolean;
  refreshSeconds?: number;
  hiddenColumns?: readonly string[];
  onHiddenColumnsChange?: (columns: string[]) => void;
  onProjectCreated?: (result: unknown) => void;
  /** Hook: si existe, el botón Agregar proyecto abre el diálogo del plugin. */
  onRequestCreateProject?: () => void;
  modules?: readonly { id?: string; title?: string; render: (element: HTMLElement) => unknown }[];
}

export interface MountHomeOptions {
  container: HTMLElement;
  app: unknown;
  component?: unknown;
  index: TaskIndex;
  writer?: TaskWriter | null;
  projectWriter?: unknown;
  state?: MountHomeState;
}

export function mountHome(options: MountHomeOptions): () => void;

declare const NecrosTasks: {
  createTaskIndex: typeof createTaskIndex;
  createTaskWriter: typeof createTaskWriter;
  readProjectRegistry: typeof readProjectRegistry;
  projectIdFromTitle: typeof projectIdFromTitle;
  parseFiles: typeof parseFiles;
  mountHome: typeof mountHome;
};

export default NecrosTasks;
