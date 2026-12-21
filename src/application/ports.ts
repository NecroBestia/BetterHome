// Contratos de aplicación. No importan Obsidian ni capas externas.

import type {
  HomeBook,
  HomeLayout,
  WidgetAppearance,
  WidgetInstance,
} from "../domain/layout";
import type {
  ProjectRecord,
  TaskDiagnostic,
  TaskInitialFilter,
  TaskView,
  WidgetSpec,
} from "../domain/model";
import type {
  Clock,
  DailyNotes,
  DeviceSettingsRepository,
  LayoutRepository,
  Notifier,
  PageCatalog,
  ProjectRegistry,
  RamoCatalog,
  RecentHistory,
  SecretStore,
  VaultFiles,
  VikunjaGateway,
  WorkspaceGateway,
} from "../domain/ports";

export type GridResult = { ok: true } | { ok: false; error: string };

/** Identidad visible de un canvas, sin el layout (para pestañas/selectores). */
export interface CanvasSummary {
  id: string;
  name: string;
}

/** Libro de canvases: CRUD de pestañas con canvas activo por dispositivo. */
export interface CanvasBook {
  initialize(): Promise<void>;
  list(): readonly CanvasSummary[];
  activeId(): string;
  select(id: string): boolean;
  create(): Promise<string>;
  rename(id: string, name: string): Promise<void>;
  duplicate(id: string): Promise<string>;
  remove(id: string): Promise<void>;
  resetAll(): Promise<void>;
  /** Reemplaza el libro completo (importar un esquema) y selecciona el canvas. */
  importBook?(book: HomeBook, activeId?: string): Promise<void>;
  snapshot(): HomeBook;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

export interface CanvasController {
  layout(): HomeLayout;
  add(type: string, config?: Record<string, unknown>): Promise<WidgetInstance>;
  remove(id: string): Promise<void>;
  move(id: string, x: number, y: number): Promise<GridResult>;
  resize(id: string, w: number, h: number): Promise<GridResult>;
  configure(
    id: string,
    patch: {
      title?: string;
      /** Presencia = aplicar (undefined limpia); ausencia = no tocar. */
      appearance?: WidgetAppearance;
      config?: Record<string, unknown>;
    },
  ): Promise<void>;
  duplicate(id: string): Promise<WidgetInstance>;
  subscribe(listener: (layout: HomeLayout) => void): () => void;
  dispose(): void;
}

/** Solo specs: el catálogo no renderiza ni conoce `create`. */
export interface WidgetCatalog {
  list(): readonly WidgetSpec[];
  get(type: string): WidgetSpec | undefined;
}

export interface TaskBoardOptions {
  container: HTMLElement;
  projectId?: string | null;
  view: TaskView;
  /** Fuente directa local: un .md del vault leído sin registro de proyectos. */
  sourceFile?: string | null;
  /** Hook para que el plugin abra su propio diálogo de alta de proyecto. */
  onRequestCreateProject?: () => void;
  scanPaths?: string[];
  writes: boolean;
  preferencesKey?: string;
  persistPreferences?: boolean;
  initialView?: TaskView;
  /** Opciones Kanban comunes a todas las fuentes. */
  initialFilter?: TaskInitialFilter;
  hideCompleted?: boolean;
  refreshSeconds?: number;
  hiddenColumns?: string[];
  onHiddenColumnsChange?: (columns: string[]) => void;
  /** Crear un proyecto desde el propio tablero (solo fuente local). */
  createProject?: (input: {
    title: string;
    root: string;
    color?: string | null;
  }) => Promise<ProjectRecord>;
  onProjectCreated?: (result: unknown) => void;
}

export interface TaskBoardHandle {
  refresh(): void;
  dispose(): void;
}

export interface TaskBoard {
  mount(options: TaskBoardOptions): TaskBoardHandle;
  diagnostics(): TaskDiagnostic[];
  refresh(): void;
  dispose(): void;
}

/** Aísla el runtime vendorizado de tareas. */
export interface TaskRuntime {
  createBoard(options: TaskBoardOptions): TaskBoardHandle;
  diagnostics(): TaskDiagnostic[];
  refresh(): void;
  dispose(): void;
}

/** Único conjunto de servicios que ve un widget. */
export interface WidgetServices {
  canvas: CanvasController;
  pages: PageCatalog;
  recents: RecentHistory;
  daily: DailyNotes;
  ramos: RamoCatalog;
  projects: ProjectRegistry;
  tasks: TaskBoard;
  vikunja: VikunjaGateway;
  workspace: WorkspaceGateway;
  clock: Clock;
  vault: VaultFiles;
  device: DeviceSettingsRepository;
  notifier: Notifier;
}

/** Servicios disponibles para la vista y los settings, sin conocer la composición. */
export interface HomeContext extends WidgetServices {
  layout: LayoutRepository;
  /** Libro de canvases: CRUD de pestañas y selección persistente. */
  canvases: CanvasBook;
  /** Almacén seguro del dispositivo (tokens de Vikunja); opcional en fakes. */
  secrets?: SecretStore;
}
