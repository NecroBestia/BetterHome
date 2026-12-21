// Adaptador Obsidian del runtime de tareas vendorizado. Única capa que toca
// el bundle y la API de Obsidian; el dominio y la aplicación ven `TaskRuntime`.

import { Component } from "obsidian";
import type { TaskBoardHandle, TaskBoardOptions, TaskRuntime } from "../../application/ports";
import type { ProjectRecord, TaskDiagnostic } from "../../domain/model";
import {
  createTaskIndex,
  createTaskWriter,
  mountHome,
  parseFiles,
  projectIdFromTitle,
  readProjectRegistry,
  type TaskIndex,
  type TaskRegistry,
} from "../../tasks/runtime.js";

export interface ObsidianTaskRuntimeDeps {
  app: unknown;
  vault: unknown;
  /** Frontmatter de la nota de registro (clave `projects`). Se resuelve en
   * cada `createBoard` para reflejar proyectos creados sin recargar el plugin. */
  registryFrontmatter: Record<string, unknown> | (() => Record<string, unknown>);
  /** Paths existentes del vault, para validar el registro (incluye carpetas). */
  vaultPaths: string[] | (() => string[]);
  /** Opcional por compatibilidad; cada board usa su propio Component hijo. */
  component?: Component;
  clock?: () => Date;
}

interface ComponentLifecycle {
  load?: () => void;
  unload?: () => void;
}

interface BoardEntry {
  index: TaskIndex;
  disposeMount: () => void;
  lifecycle: ComponentLifecycle;
  disposed: boolean;
}

interface FileBoardSlot {
  index: TaskIndex | null;
  disposeMount: (() => void) | null;
  lifecycle: ComponentLifecycle | null;
  disposed: boolean;
}

export class ObsidianTaskRuntime implements TaskRuntime {
  private registry: TaskRegistry | null = null;
  private readonly boards = new Set<BoardEntry>();
  private readonly fileBoards = new Set<FileBoardSlot>();

  constructor(private readonly deps: ObsidianTaskRuntimeDeps) {
    // Sin lectura en el constructor: `vaultPaths()` recorre todos los
    // archivos cargados y en `onload` el vault aún está arrancando.
  }

  createBoard(options: TaskBoardOptions): TaskBoardHandle {
    const sourceFile =
      typeof options.sourceFile === "string" ? options.sourceFile.trim() : "";
    if (sourceFile !== "") {
      return this.createFileBoard({ ...options, sourceFile });
    }
    // Reconstrucción diferida: el layout puede haber cambiado desde el arranque.
    this.registry = this.readRegistry();
    const fromRegistry = this.registry.projects.flatMap((project) => [
      project.tasks_path,
      project.kanban_path,
    ]);
    // Sin proyectos registrados el escaneo es vacío (`[]`), nunca `null`
    // (que en el runtime significa "escaneá todo el vault").
    const scanPaths = options.scanPaths ?? fromRegistry;
    const index = createTaskIndex({
      vault: this.deps.vault,
      registry: this.registry,
      scanPaths,
      clock: this.deps.clock,
    });
    const writer = options.writes
      ? createTaskWriter({ vault: this.deps.vault, index, registry: this.registry, clock: this.deps.clock })
      : null;
    // Crear proyecto desde el tablero local: el runtime vendorizado habla un
    // `projectWriter` con resultado `{ok, message?}`; lo adaptamos al servicio
    // de aplicación y devolvemos el registro creado para seleccionarlo.
    const projectWriter = options.createProject
      ? {
          create: async (input: {
            title: string;
            root: string;
            color?: string | null;
          }): Promise<Record<string, unknown>> => {
            try {
              const project = await options.createProject!(input);
              return { ok: true, ...project };
            } catch (error) {
              return {
                ok: false,
                message: error instanceof Error ? error.message : String(error),
              };
            }
          },
        }
      : null;
    // Componente por board: el `component` del plugin es longevo y retendría
    // los callbacks de boards ya desechados. El mock de tests no tiene
    // `load`/`unload`, de ahí el encadenado opcional.
    const lifecycle = new Component() as unknown as ComponentLifecycle;
    lifecycle.load?.();

    let disposeMount: () => void;
    try {
      disposeMount = mountHome({
        container: options.container,
        app: this.deps.app,
        component: lifecycle as unknown as Component,
        index,
        writer,
        projectWriter,
        state: {
          project_id: options.projectId ?? null,
          initialView: options.initialView ?? options.view,
          preferencesKey: options.preferencesKey,
          persistPreferences: options.persistPreferences !== false,
          writesEnabled: options.writes,
          clock: this.deps.clock,
          initialFilter: options.initialFilter,
          hideCompleted: options.hideCompleted === true,
          refreshSeconds: options.refreshSeconds,
          hiddenColumns: options.hiddenColumns,
          onHiddenColumnsChange: options.onHiddenColumnsChange,
          onProjectCreated: options.onProjectCreated,
          onRequestCreateProject: options.onRequestCreateProject,
        },
      });
    } catch (error) {
      // Sin board montado, el índice no debe quedar registrado ni escuchando.
      index.dispose();
      lifecycle.unload?.();
      throw error;
    }

    const entry: BoardEntry = { index, disposeMount, lifecycle, disposed: false };
    this.boards.add(entry);
    return {
      refresh: () => {
        if (!entry.disposed) void index.refresh();
      },
      dispose: () => this.disposeEntry(entry),
    };
  }

  /**
   * Fuente directa local (`sourceFile`): lee el `.md` elegido, deriva un
   * registro virtual en memoria con los `project_id` presentes y monta el
   * tablero sin tocar el registro de proyectos ni crear archivos.
   */
  private createFileBoard(options: TaskBoardOptions & { sourceFile: string }): TaskBoardHandle {
    const slot: FileBoardSlot = {
      index: null,
      disposeMount: null,
      lifecycle: null,
      disposed: false,
    };
    this.fileBoards.add(slot);
    void this.mountFileBoard(options, slot).catch((error: unknown) => {
      if (slot.disposed) return;
      this.disposeFileSlot(slot);
      const doc = options.container.ownerDocument ?? document;
      const errorEl = doc.createElement("p");
      errorEl.className = "nv-error";
      errorEl.setAttribute("role", "alert");
      errorEl.textContent = `No se pudo leer el archivo de tareas: ${
        error instanceof Error ? error.message : String(error)
      }`;
      options.container.appendChild(errorEl);
    });
    return {
      refresh: () => {
        if (!slot.disposed) void slot.index?.refresh();
      },
      dispose: () => this.disposeFileSlot(slot),
    };
  }

  private async mountFileBoard(
    options: TaskBoardOptions & { sourceFile: string },
    slot: FileBoardSlot,
  ): Promise<void> {
    const sourceFile = options.sourceFile;
    const vault = this.deps.vault as {
      getAbstractFileByPath?: (path: string) => unknown;
      read?: (file: unknown) => Promise<string>;
    } | null;
    const file = vault?.getAbstractFileByPath?.(sourceFile);
    const read = vault?.read;
    if (!file || typeof read !== "function") {
      throw new Error(`archivo no encontrado: ${sourceFile}`);
    }
    const content = await read.call(vault, file);
    if (slot.disposed) return;

    const parsed = parseFiles([{ source_path: sourceFile, content }]);
    const foundIds = [...new Set(parsed.tasks.map((task) => task.project_id))];
    const stem = (sourceFile.split("/").pop() ?? sourceFile).replace(/\.md$/i, "");
    const folder = sourceFile.includes("/")
      ? sourceFile.slice(0, sourceFile.lastIndexOf("/"))
      : "";
    let ids = foundIds;
    if (ids.length === 0) {
      const candidate = projectIdFromTitle(stem);
      ids = [/^[a-z][a-z0-9-]*$/.test(candidate) ? candidate : "tasks"];
    }
    const projects: ProjectRecord[] = ids.map((id) => ({
      project_id: id,
      title: ids.length === 1 ? stem || id : `${stem} · ${id}`,
      root: folder,
      tasks_path: sourceFile,
      kanban_path: "",
    }));
    const registry: TaskRegistry = { projects, diagnostics: [] };
    const index = createTaskIndex({
      vault: this.deps.vault,
      registry,
      scanPaths: [sourceFile],
      clock: this.deps.clock,
    });
    if (slot.disposed) {
      index.dispose();
      return;
    }
    const writer = options.writes
      ? createTaskWriter({
          vault: this.deps.vault,
          index,
          registry,
          clock: this.deps.clock,
        })
      : null;
    const lifecycle = new Component() as unknown as ComponentLifecycle;
    lifecycle.load?.();
    slot.index = index;
    slot.lifecycle = lifecycle;

    const requestedView = options.initialView ?? options.view;
    const selected =
      options.projectId && ids.includes(options.projectId)
        ? options.projectId
        : requestedView === "project"
          ? ids[0] ?? null
          : null;
    try {
      const disposeMount = mountHome({
        container: options.container,
        app: this.deps.app,
        component: lifecycle as unknown as Component,
        index,
        writer,
        state: {
          project_id: selected,
          initialView: options.initialView ?? options.view,
          preferencesKey: options.preferencesKey,
          persistPreferences: options.persistPreferences !== false,
          writesEnabled: options.writes,
          clock: this.deps.clock,
          initialFilter: options.initialFilter,
          hideCompleted: options.hideCompleted === true,
          refreshSeconds: options.refreshSeconds,
          hiddenColumns: options.hiddenColumns,
          onHiddenColumnsChange: options.onHiddenColumnsChange,
        },
      });
      slot.disposeMount = () => {
        try {
          disposeMount();
        } finally {
          lifecycle.unload?.();
        }
      };
    } catch (error) {
      slot.index = null;
      slot.lifecycle = null;
      try {
        index.dispose();
      } finally {
        lifecycle.unload?.();
      }
      throw error;
    }
  }

  private disposeFileSlot(slot: FileBoardSlot): void {
    if (slot.disposed) return;
    slot.disposed = true;
    this.fileBoards.delete(slot);
    const disposeMount = slot.disposeMount;
    const lifecycle = slot.lifecycle;
    const index = slot.index;
    slot.disposeMount = null;
    slot.index = null;
    slot.lifecycle = null;
    try {
      disposeMount?.();
    } finally {
      lifecycle?.unload?.();
      index?.dispose();
    }
  }

  diagnostics(): TaskDiagnostic[] {
    const rows: TaskDiagnostic[] = [];
    const seen = new Set<string>();
    const add = (row: TaskDiagnostic): void => {
      const key = `${row.code}|${row.source_path ?? ""}|${row.line ?? ""}|${row.message ?? ""}`;
      if (seen.has(key)) return;
      seen.add(key);
      rows.push({ ...row });
    };
    // Relee el registro en cada llamada: refleja el layout actual aunque no
    // se haya vuelto a montar un board.
    this.registry = this.readRegistry();
    for (const row of this.registry.diagnostics) add(row);
    for (const entry of this.boards) {
      if (entry.disposed) continue;
      for (const row of entry.index.getSnapshot().diagnostics) add(row);
    }
    for (const slot of this.fileBoards) {
      if (slot.disposed || !slot.index) continue;
      for (const row of slot.index.getSnapshot().diagnostics) add(row);
    }
    return rows;
  }

  refresh(): void {
    for (const entry of this.boards) {
      if (!entry.disposed) void entry.index.refresh();
    }
    for (const slot of this.fileBoards) {
      if (!slot.disposed) void slot.index?.refresh();
    }
  }

  dispose(): void {
    for (const entry of [...this.boards]) this.disposeEntry(entry);
    for (const slot of [...this.fileBoards]) this.disposeFileSlot(slot);
  }

  private disposeEntry(entry: BoardEntry): void {
    if (entry.disposed) return;
    entry.disposed = true;
    try {
      entry.disposeMount();
    } finally {
      entry.index.dispose();
      entry.lifecycle.unload?.();
      this.boards.delete(entry);
    }
  }

  /** Resuelve providers y vuelve a leer el registro (último estado para `diagnostics`). */
  private readRegistry(): TaskRegistry {
    const frontmatter =
      typeof this.deps.registryFrontmatter === "function"
        ? this.deps.registryFrontmatter()
        : this.deps.registryFrontmatter;
    const vaultPaths =
      typeof this.deps.vaultPaths === "function"
        ? this.deps.vaultPaths()
        : this.deps.vaultPaths;
    return readProjectRegistry(frontmatter, vaultPaths);
  }
}
