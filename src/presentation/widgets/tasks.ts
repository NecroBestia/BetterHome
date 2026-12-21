// Accesorio "Tareas / Kanban": delega el tablero al runtime de tareas.
// Solo conoce `context.services`; nunca toca app.vault ni metadataCache.

import type {
  TaskBoardHandle,
  TaskBoardOptions,
  WidgetServices,
} from "../../application/ports";
import type { TaskDiagnostic, TaskView } from "../../domain/model";
import { parseTaskWidgetOptions } from "../../domain/policies/tasks-config";
import type { WidgetContext, WidgetHandle } from "../types";
import { createErrorCard } from "../ui/error-card";
import { openProjectCreateDialog } from "./project-create-dialog";
import { resolveVaultEntries } from "./pickers/vault-entries";
import {
  createVikunjaBoard,
  type VikunjaBoardHandle,
} from "./tasks-vikunja";

const VIEWS: readonly TaskView[] = ["today", "project", "global"];
const DEFAULT_VIEW: TaskView = "today";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `projectId` manda; `project` queda como alias de compatibilidad. */
export function resolveProjectId(config: Record<string, unknown>): string | null {
  for (const key of ["projectId", "project"]) {
    const value = config[key];
    if (typeof value === "string" && value.trim() !== "") return value.trim();
  }
  return null;
}

/** Fuente del tablero: `vikunja` (API) o `local` (Tasks.md); cualquier otro valor cae a `local`. */
export function resolveSource(config: Record<string, unknown>): "local" | "vikunja" {
  return config.source === "vikunja" ? "vikunja" : "local";
}

/** Solo un `view` válido se respeta; cualquier otro valor cae a `today`. */
export function resolveView(config: Record<string, unknown>): TaskView {
  const value = config.view;
  return typeof value === "string" && VIEWS.includes(value as TaskView)
    ? (value as TaskView)
    : DEFAULT_VIEW;
}

/** La habilitación de escritura es local al dispositivo y va por id de instancia. */
export function resolveWrites(services: WidgetServices, instanceId: string): boolean {
  try {
    const writes = services.device.get()?.tasksWrites;
    return isRecord(writes) ? writes[instanceId] === true : false;
  } catch {
    return false;
  }
}

function diagnosticText(row: TaskDiagnostic): string {
  const parts: string[] = [row.code];
  if (row.source_path) {
    parts.push(row.line !== undefined ? `${row.source_path}:${row.line}` : row.source_path);
  }
  if (row.message) parts.push(row.message);
  return parts.join(" — ");
}

export function createTasksWidget(context: WidgetContext): WidgetHandle {
  const { instance, services } = context;
  const config = isRecord(instance.config) ? instance.config : {};
  let projectId = resolveProjectId(config);
  const view = resolveView(config);
  const source = resolveSource(config);
  const sourceFile =
    source === "local" &&
    typeof config.tasksFile === "string" &&
    config.tasksFile.trim() !== ""
      ? config.tasksFile.trim()
      : null;
  const taskOptions = parseTaskWidgetOptions(config);

  const root = document.createElement("div");
  root.className = "nv-tasks";

  const controls = document.createElement("div");
  controls.className = "nv-tasks__controls";
  root.appendChild(controls);

  const writesToggle = document.createElement("button");
  writesToggle.type = "button";
  writesToggle.className = "nv-tasks__writes-toggle";
  controls.appendChild(writesToggle);

  const board = document.createElement("div");
  // El runtime monta su raíz `.necros-home` y abre los diálogos de tarea dentro
  // de este contenedor: la clase le da el contexto de estilos del tablero.
  board.className = "nv-tasks__board necros-home";
  root.appendChild(board);

  const details = document.createElement("details");
  details.className = "nv-tasks__diagnostics";
  const summary = document.createElement("summary");
  summary.className = "nv-tasks__diagnostics-summary";
  details.appendChild(summary);
  const diagnosticsBody = document.createElement("div");
  diagnosticsBody.className = "nv-tasks__diagnostics-body";
  details.appendChild(diagnosticsBody);
  root.appendChild(details);

  let disposed = false;
  let boardHandle: TaskBoardHandle | null = null;
  let vikunjaHandle: VikunjaBoardHandle | null = null;
  let writes = resolveWrites(services, instance.id);
  let creatingProject = false;
  let projectDialog: { close(): void } | null = null;

  const currentProjectsKey = (): string => {
    try {
      return JSON.stringify(services.projects?.list?.() ?? []);
    } catch {
      return "";
    }
  };
  let liveProjectsKey = currentProjectsKey();

  const renderToggle = (): void => {
    writesToggle.setAttribute("aria-pressed", String(writes));
    writesToggle.textContent = writes
      ? "Escritura activada · desactivar"
      : "Escritura desactivada · activar";
  };

  const renderDiagnostics = (): void => {
    let rows: TaskDiagnostic[] = [];
    try {
      rows = services.tasks.diagnostics() ?? [];
    } catch {
      rows = [];
    }
    summary.textContent = `Diagnósticos (${rows.length})`;
    diagnosticsBody.replaceChildren();
    if (rows.length === 0) {
      const empty = document.createElement("p");
      empty.className = "nv-tasks__diagnostics-empty";
      empty.textContent = "Sin diagnósticos.";
      diagnosticsBody.appendChild(empty);
      return;
    }
    const list = document.createElement("ul");
    list.className = "nv-tasks__diagnostics-list";
    for (const row of rows) {
      const item = document.createElement("li");
      item.className = "nv-tasks__diagnostics-item";
      item.dataset.code = row.code;
      item.textContent = diagnosticText(row);
      list.appendChild(item);
    }
    diagnosticsBody.appendChild(list);
  };

  const disposeBoard = (): void => {
    const handle = boardHandle;
    boardHandle = null;
    const vikunja = vikunjaHandle;
    vikunjaHandle = null;
    if (handle) {
      try {
        handle.dispose();
      } catch {
        // Un fallo del runtime no debe impedir el desmontaje del accesorio.
      }
    }
    if (vikunja) {
      try {
        vikunja.dispose();
      } catch {
        // Un fallo del tablero Vikunja no debe impedir el desmontaje.
      }
    }
    board.replaceChildren();
  };

  const handleProjectCreated = (result: unknown): void => {
    if (disposed) return;
    const createdId = isRecord(result)
      ? typeof result.project_id === "string"
        ? result.project_id
        : isRecord(result.project) && typeof result.project.project_id === "string"
          ? result.project.project_id
          : null
      : null;
    if (createdId !== null) {
      projectId = createdId;
      void Promise.resolve(context.saveConfig({ projectId: createdId })).catch(
        (error: unknown) => {
          if (!disposed) {
            services.notifier?.error?.(
              `No se pudo guardar la configuración: ${
                error instanceof Error ? error.message : String(error)
              }`,
            );
          }
        },
      );
    }
    // El runtime capturó la lista de proyectos al montar: remontamos para
    // incluir el proyecto nuevo y seleccionarlo.
    Promise.resolve().then(() => {
      if (disposed) return;
      disposeBoard();
      mountBoard();
    });
  };

  const requestCreateProject = (): void => {
    if (disposed || projectDialog) return;
    projectDialog = openProjectCreateDialog({
      container: board,
      entries: resolveVaultEntries(services),
      projects: services.projects?.list?.() ?? [],
      createProject: async (input) => {
        creatingProject = true;
        try {
          return await services.projects.create(input);
        } finally {
          creatingProject = false;
        }
      },
      onCreated: (project) => {
        handleProjectCreated(project);
      },
      onClose: () => {
        projectDialog = null;
      },
    });
  };

  const mountBoard = (): void => {
    if (source === "vikunja") {
      if (!services.vikunja) {
        board.replaceChildren(
          createErrorCard(new Error("Vikunja no está disponible en este entorno.")),
        );
        return;
      }
      try {
        vikunjaHandle = createVikunjaBoard(board, {
          vikunja: services.vikunja,
          // En Vikunja el id es numérico; un projectId local no aplica.
          projectId: /^\d+$/.test(projectId ?? "") ? projectId : null,
          writes,
          config,
          initialView: view,
          today: () => services.clock.today(),
          saveConfig: (patch) => context.saveConfig(patch),
          onError: (error) => {
            if (!disposed) services.notifier?.error(`Vikunja: ${error.message}`);
          },
        });
      } catch (error) {
        board.replaceChildren(createErrorCard(error));
      }
      return;
    }
    if (source === "local" && sourceFile !== null) {
      if (
        typeof services.vault?.exists === "function" &&
        !services.vault.exists(sourceFile)
      ) {
        board.replaceChildren(
          createErrorCard(new Error(`El archivo de tareas no existe: ${sourceFile}`)),
        );
        renderDiagnostics();
        return;
      }
    }
    const canCreateProject =
      sourceFile === null && typeof services.projects?.create === "function";
    const options: TaskBoardOptions = {
      container: board,
      projectId,
      view,
      ...(sourceFile !== null ? { sourceFile } : {}),
      writes,
      preferencesKey: instance.id,
      persistPreferences: true,
      initialFilter: taskOptions.initialFilter,
      hideCompleted: taskOptions.hideCompleted,
      refreshSeconds: taskOptions.refreshSeconds,
      hiddenColumns: taskOptions.hiddenColumns,
      onHiddenColumnsChange: (hiddenColumns) => {
        void Promise.resolve(context.saveConfig({ hiddenColumns })).catch((error: unknown) => {
          if (!disposed) {
            services.notifier?.error?.(
              `No se pudo guardar la configuración: ${
                error instanceof Error ? error.message : String(error)
              }`,
            );
          }
        });
      },
      ...(canCreateProject
        ? {
            createProject: async (input: {
              title: string;
              root: string;
              color?: string | null;
            }) => {
              // El alta desde el propio diálogo emite un cambio de registro
              // mientras sigue abierto; ese caso lo remonta `onProjectCreated`.
              creatingProject = true;
              try {
                return await services.projects.create(input);
              } finally {
                creatingProject = false;
              }
            },
            onProjectCreated: (result: unknown) => handleProjectCreated(result),
            onRequestCreateProject: () => requestCreateProject(),
          }
        : {}),
    };
    try {
      boardHandle = services.tasks.mount(options);
    } catch (error) {
      board.replaceChildren(createErrorCard(error));
    }
    renderDiagnostics();
  };

  // El tablero captura los proyectos (y sus `scanPaths`) al montar: si se
  // crean, editan o quitan desde Ajustes u otra vista, hay que remontarlo.
  const unsubscribeProjects =
    source === "local" &&
    sourceFile === null &&
    typeof services.projects?.subscribe === "function"
      ? services.projects.subscribe(() => {
          if (disposed) return;
          const next = currentProjectsKey();
          if (next === liveProjectsKey) return;
          liveProjectsKey = next;
          if (creatingProject) return;
          disposeBoard();
          mountBoard();
        })
      : () => {};

  const onToggle = (): void => {
    if (disposed) return;
    const enabled = !writes;
    const message = enabled
      ? "¿Permitir escritura en este tablero de tareas?"
      : "¿Desactivar la escritura en este tablero de tareas?";
    if (!window.confirm(message)) return;

    let update: Promise<unknown>;
    try {
      update = Promise.resolve(
        services.device.update({ tasksWrites: { [instance.id]: enabled } }),
      );
    } catch {
      return;
    }
    void update
      .then(() => {
        if (disposed) return;
        writes = enabled;
        renderToggle();
        disposeBoard();
        mountBoard();
      })
      .catch(() => {
        // Si no se pudo persistir, el estado visible queda intacto.
      });
  };

  writesToggle.addEventListener("click", onToggle);
  renderToggle();
  mountBoard();

  return {
    element: root,
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      unsubscribeProjects();
      projectDialog?.close();
      projectDialog = null;
      writesToggle.removeEventListener("click", onToggle);
      disposeBoard();
      root.replaceChildren();
      root.remove();
    },
  };
}
