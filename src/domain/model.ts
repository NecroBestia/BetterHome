// Modelos puros del dominio. Sin dependencias de Obsidian ni de otras capas.

export type RamoStatus = "activo" | "pausado" | "completado" | "archivado";

export type TaskStatus = "To do" | "Doing" | "Ready" | "Done";

export type TaskView = "today" | "project" | "global";

/** Filtro con el que arranca (y se resetea) el tablero Kanban. */
export type TaskInitialFilter = "all" | "urgent" | "overdue";

/** Página del vault ya proyectada por el catálogo (sin objetos de Obsidian). */
export interface VaultPage {
  path: string;
  basename: string;
  name: string;
  folder: string;
  mtime: number;
  tags: string[];
  frontmatter: Record<string, unknown>;
  day: string | null;
}

/** Referencia liviana a una página, para listas y tarjetas. */
export interface PageRef {
  path: string;
  name: string;
}

/**
 * Separación configurable de notas de un ramo: una columna con su etiqueta y
 * los tags que agrupa (sin `#`, minúsculas). `tags: []` recibe las notas que
 * no coinciden con ninguna otra separación (resto).
 */
export interface RamoSeparation {
  label: string;
  tags: string[];
}

/** Separación ya resuelta para un ramo, con sus páginas (hasta `limit`). */
export interface RamoGroup extends RamoSeparation {
  pages: PageRef[];
}

/** Tarjeta de un ramo usada por el widget y por los servicios. */
export interface RamoCard {
  ramo: string;
  semestre: string;
  status: RamoStatus;
  pinned: boolean;
  /** Color personalizado `#rrggbb` guardado en el layout, si existe. */
  color?: string;
  /** Separaciones en orden de prioridad (la primera coincidencia gana). */
  groups: RamoGroup[];
  /** Todas las páginas del ramo, sin duplicados. */
  pages: PageRef[];
  mtime: number;
}

/** Proyecto registrado en el layout compartido (snake_case del runtime). */
export interface ProjectRecord {
  project_id: string;
  title: string;
  root: string;
  tasks_path: string;
  kanban_path: string;
  /** Color del proyecto (`#rrggbb`) para las tabs del Kanban. */
  color?: string;
}

/** Diagnóstico producido por el índice/runtime de tareas. */
export interface TaskDiagnostic {
  code: string;
  source_path?: string;
  line?: number;
  message?: string;
}

/** Fila de tarea del tablero, con los campos del runtime. */
export interface TaskRow {
  task_id: string;
  project_id: string;
  title: string;
  task_status: TaskStatus;
  priority: "low" | "medium" | "high";
  scheduled: string | null;
  deadline: string | null;
  completed: string | null;
  path?: string;
  line?: number;
}

/** Columna del tablero de tareas. */
export interface TaskColumn {
  status: TaskStatus;
  label: string;
  rows: TaskRow[];
}

/** Sección del widget de bloques de carpetas. */
export interface BlockSection {
  title: string;
  bases: string[];
  limit: number;
}

/**
 * Ramo agregado manualmente (layout compartido). La detección heurística
 * (carpeta académica o frontmatter) sigue aplicando; un ramo manual se
 * registra siempre y además agrupa las páginas de sus `folders`, que pueden
 * vivir fuera de la estructura académica.
 */
export interface ManualRamo {
  ramo: string;
  semestre: string;
  folders: string[];
}

interface ConfigFieldBase {
  key: string;
  label: string;
  hint?: string;
}

export type ConfigField =
  | (ConfigFieldBase & { type: "text"; default: string; placeholder?: string })
  | (ConfigFieldBase & {
      type: "number";
      default: number;
      min?: number;
      max?: number;
      step?: number;
    })
  | (ConfigFieldBase & { type: "checkbox"; default: boolean })
  | (ConfigFieldBase & {
      type: "select";
      options: { value: string; label: string }[];
      default: string;
    })
  | (ConfigFieldBase & { type: "project"; default: string | null })
  | (ConfigFieldBase & { type: "folder"; default: string; placeholder?: string })
  | (ConfigFieldBase & {
      type: "file";
      default: string;
      extensions?: readonly string[];
      placeholder?: string;
    })
  | (ConfigFieldBase & {
      type: "files";
      default: string[];
      extensions?: readonly string[];
    })
  | (ConfigFieldBase & { type: "json"; default: unknown })
  /** Editor estructurado de secciones de bloques: título, límite y carpetas base. */
  | (ConfigFieldBase & { type: "blocks"; default: BlockSection[] })
  /** Editor ordenado de separaciones por tag para ramos (etiqueta + tags). */
  | (ConfigFieldBase & { type: "separations"; default: RamoSeparation[] })
  /** Lista de casillas: el valor guardado es el array de `value` seleccionados. */
  | (ConfigFieldBase & {
      type: "multiselect";
      options: { value: string; label: string }[];
      default: string[];
    });

/** Especificación de datos de un accesorio. No contiene render ni `create`. */
export interface WidgetSpec {
  type: string;
  name: string;
  description: string;
  icon: string;
  defaultSize: { w: number; h: number };
  configSchema: ConfigField[];
}
