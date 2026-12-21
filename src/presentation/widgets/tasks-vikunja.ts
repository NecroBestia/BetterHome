// Tablero Kanban de Vikunja: usa las mismas clases visuales que el tablero
// local (`.necros-home`, `.necros-kanban`, `.nv-task`, `.nv-dialog`) para
// verse igual que el resto de BetterHome. Lectura vía API, drag & drop,
// y diálogo completo de crear/editar/eliminar tarea.

import type { VikunjaGateway, VikunjaTaskPatch } from "../../domain/ports";
import type { TaskRow } from "../../domain/model";
import {
  boardFromVikunja,
  priorityFromVikunja,
  type VikunjaBucket,
  type VikunjaProject,
  type VikunjaTask,
} from "../../domain/policies/vikunja";
import {
  isVikunjaTaskOverdue,
  isVikunjaTaskUrgent,
  matchesVikunjaFilters,
} from "../../domain/policies/vikunja-filters";
import {
  buildVikunjaOverviewRows,
  selectVikunjaOverviewRows,
  type VikunjaOverviewRow,
} from "../../domain/policies/vikunja-overview";
import {
  setHiddenColumn,
  visibleHiddenColumns,
} from "../../domain/policies/vikunja-columns";
import { parseTaskWidgetOptions } from "../../domain/policies/tasks-config";
import { el } from "../ui/modal";
import { createProjectColorField } from "../ui/project-color-field";
import { openTaskDialog as openTaskDialogDialog } from "./tasks-vikunja-dialog";
import {
  DragTracker,
  enableCardDrag,
  enableColumnDrop,
} from "./tasks-vikunja-drag";

export interface VikunjaBoardHandle {
  refresh(): void;
  dispose(): void;
}

const EMPTY_MESSAGE = "Sin tareas en este proyecto.";
const PRIORITY_OPTIONS: readonly [string, string][] = [
  ["0", "Sin prioridad"],
  ["1", "Baja"],
  ["2", "Media"],
  ["3", "Alta"],
  ["4", "Urgente"],
  ["5", "Inmediata"],
];
const PRIORITY_LABELS: Record<string, string> = {
  low: "Baja",
  medium: "Media",
  high: "Urgente",
};

export type VikunjaViewMode = "today" | "project" | "global";

const ORPHAN_COLUMN_TITLE = "Sin columna";
const PREFETCH_DELAY_MS = 800;

function showDialog(dialog: HTMLDialogElement): void {
  if (typeof dialog.showModal === "function") {
    try {
      dialog.showModal();
      return;
    } catch {
      // jsdom u otros entornos sin modal nativo: se muestra igual.
    }
  }
  dialog.setAttribute("open", "");
}

function closeDialog(dialog: HTMLDialogElement): void {
  if (typeof dialog.close === "function") {
    try {
      dialog.close();
    } catch {
      // sin close nativo
    }
  }
  dialog.removeAttribute("open");
  dialog.remove();
}

export function createVikunjaBoard(
  container: HTMLElement,
  options: {
    vikunja: VikunjaGateway;
    /** Id numérico de Vikunja como string; si falta, se elige con un selector. */
    projectId: string | null;
    writes: boolean;
    /** Persiste el proyecto elegido y las columnas ocultas en la config. */
    saveConfig?: (patch: Record<string, unknown>) => Promise<void>;
    /** Config actual del widget (para leer `hiddenColumns`). */
    config?: Record<string, unknown>;
    /** Vista inicial ("project" por defecto). */
    initialView?: VikunjaViewMode;
    /** Devuelve la fecha local YYYY-MM-DD (inyectable para tests). */
    today?: () => string;
    onError?: (error: Error) => void;
  },
): VikunjaBoardHandle {
  let disposed = false;
  let loadSeq = 0;
  let currentProjectId = options.projectId;
  let projects: VikunjaProject[] = [];
  /** Proyectos creados desde el widget que la caché de listProjects aún no ve. */
  const createdProjects = new Map<number, VikunjaProject>();
  let projectTitle: string | null = null;
  let buckets: VikunjaBucket[] = [];
  let tasks: VikunjaTask[] = [];
  let viewId: number | null = null;
  const dragTracker = new DragTracker();
  let errorMessage = "";
  let lastReported = "";
  let activeDialog: HTMLDialogElement | null = null;
  const sharedConfig = parseTaskWidgetOptions(options.config);
  const hideCompleted = sharedConfig.hideCompleted;
  const initialFilter = {
    urgent: sharedConfig.initialFilter === "urgent",
    overdue: sharedConfig.initialFilter === "overdue",
  };
  let filterUrgent = initialFilter.urgent;
  let filterOverdue = initialFilter.overdue;
  const resetFilters = (): void => {
    filterUrgent = initialFilter.urgent;
    filterOverdue = initialFilter.overdue;
  };
  const refreshMs = sharedConfig.refreshSeconds * 1000;
  let viewMode: VikunjaViewMode = options.initialView ?? "project";
  let hiddenColumns = [...sharedConfig.hiddenColumns];
  let overviewRows: VikunjaOverviewRow[] = [];
  /** Firma de proyectos ya prefetcheados para no repetir el pedido en cada refresh. */
  let prefetchedProjects = "";
  let prefetchTimer: ReturnType<typeof setTimeout> | null = null;

  // Mismo markup y clases que el panel superior del tablero local:
  // header (título + acciones), context bar (tabs de proyectos) y filter bar.
  const root = el("section", "nv-vikunja necros-home");
  const header = el("header", "nv-header");
  const heading = el("h2", "nv-heading", "Vikunja");
  const actions = el("div", "nv-header-actions");
  const statusEl = el("span", "nv-vikunja__status");
  statusEl.setAttribute("role", "status");
  statusEl.hidden = true;
  const newTaskButton = el("button", "nv-primary nv-vikunja__new", "Nueva tarea");
  newTaskButton.type = "button";
  const addColumnButton = el("button", "nv-vikunja__add-column", "Agregar columna");
  addColumnButton.type = "button";
  addColumnButton.dataset.nvVikunjaAddColumn = "";
  addColumnButton.hidden = true;
  addColumnButton.disabled = true;
  const refreshButton = el("button", "nv-vikunja__refresh", "Actualizar");
  refreshButton.type = "button";
  actions.append(statusEl, newTaskButton, addColumnButton, refreshButton);
  header.append(heading, actions);

  const contextBar = el("div", "nv-context-bar");
  const viewTabs = el("nav", "nv-toolbar");
  viewTabs.setAttribute("aria-label", "Vista de tareas");
  const viewButtons = new Map<VikunjaViewMode, HTMLButtonElement>();
  for (const [mode, label] of [
    ["today", "Hoy"],
    ["project", "Proyecto"],
    ["global", "Global"],
  ] as const) {
    const button = el("button", "nv-vikunja__view", label);
    button.type = "button";
    button.dataset.nvVikunjaView = mode;
    button.addEventListener("click", () => setViewMode(mode));
    viewButtons.set(mode, button);
    viewTabs.appendChild(button);
  }
  const projectTabs = el("div", "nv-project-tabs");
  projectTabs.setAttribute("role", "group");
  projectTabs.setAttribute("aria-label", "Proyectos de Vikunja");
  contextBar.append(viewTabs, projectTabs);

  const filterBar = el("div", "nv-filter-bar");
  const filterButtons = el("div", "nv-toolbar");
  filterButtons.setAttribute("aria-label", "Marcas de atención");
  const urgentButton = el("button", "nv-vikunja__filter-urgent", "Urgente");
  urgentButton.type = "button";
  const overdueButton = el("button", "nv-vikunja__filter-overdue", "Atrasada");
  overdueButton.type = "button";
  const resetButton = el("button", "nv-vikunja__filter-reset", "Quitar filtros");
  resetButton.type = "button";
  filterButtons.append(urgentButton, overdueButton, resetButton);
  const hiddenColsHost = el("div", "nv-toolbar nv-vikunja__hidden-cols");
  hiddenColsHost.setAttribute("aria-label", "Columnas ocultas");
  hiddenColsHost.hidden = true;
  const summary = el("p", "nv-summary", "");
  summary.setAttribute("role", "status");
  filterBar.append(filterButtons, hiddenColsHost, summary);

  const boardHost = el("div", "nv-results nv-vikunja__board");
  root.append(header, contextBar, filterBar, boardHost);
  container.appendChild(root);
  contextBar.hidden = true;
  newTaskButton.disabled = !options.writes;

  const reportError = (error: unknown): void => {
    if (disposed) return;
    const wrapped = error instanceof Error ? error : new Error(String(error));
    // El refresco automático no debe repetir la misma notificación cada 30 s.
    if (wrapped.message === lastReported) return;
    lastReported = wrapped.message;
    options.onError?.(wrapped);
  };

  const fail = (error: unknown, prefix: string): void => {
    errorMessage = `${prefix}: ${error instanceof Error ? error.message : String(error)}`;
    if (!disposed) renderBoard();
    reportError(error);
  };

  /** Best-effort: si persistir la config falla, se avisa sin romper el tablero. */
  const reportPersistError = (error: unknown): void => {
    const detail = error instanceof Error ? error.message : String(error);
    reportError(new Error(`No se pudo guardar la configuración: ${detail}`));
  };
  const persistConfig = (patch: Record<string, unknown>): void => {
    const save = options.saveConfig;
    if (!save) return;
    let result: Promise<void>;
    try {
      result = save(patch);
    } catch (error) {
      reportPersistError(error);
      return;
    }
    void Promise.resolve(result).catch(reportPersistError);
  };

  const bucketIdOfColumn = (columnIndex: number): number | undefined => {
    const bucket = buckets[columnIndex];
    return bucket?.id;
  };

  const hasOrphanTasks = (): boolean =>
    tasks.some(
      (task) =>
        (!hideCompleted || !task.done) &&
        (task.bucket_id === null || !buckets.some((bucket) => bucket.id === task.bucket_id)),
    );



  // --- Carga -----------------------------------------------------------------

  const selectProject = (project: VikunjaProject): void => {
    viewMode = "project";
    if (currentProjectId === String(project.id)) {
      renderViewTabs();
      return;
    }
    currentProjectId = String(project.id);
    projectTitle = project.title;
    buckets = [];
    tasks = [];
    viewId = null;
    resetFilters();
    renderProjectTabs();
    // El proyecto elegido queda como predeterminado del widget.
    persistConfig({ projectId: currentProjectId });
    void loadBoard();
  };

  const renderViewTabs = (): void => {
    for (const [mode, button] of viewButtons) {
      button.setAttribute("aria-pressed", String(mode === viewMode));
    }
    // Como en el tablero local, las tabs de proyecto solo se ven en "Proyecto".
    projectTabs.hidden = viewMode !== "project";
  };

  const renderProjectTabs = (): void => {
    projectTabs.replaceChildren();
    for (const project of projects) {
      const tab = el("button", undefined, project.title);
      tab.type = "button";
      tab.dataset.nvVikunjaProject = String(project.id);
      if (typeof project.hexColor === "string" && project.hexColor !== "") {
        tab.style.setProperty("--nv-project-color", project.hexColor);
        tab.dataset.nvProjectColor = project.hexColor;
      }
      tab.setAttribute("aria-pressed", String(String(project.id) === currentProjectId));
      tab.addEventListener("click", () => selectProject(project));
      projectTabs.appendChild(tab);
    }
    const addTab = el("button", "nv-project-tabs__add", "+");
    addTab.type = "button";
    addTab.dataset.nvVikunjaCreateProject = "";
    addTab.title = "Agregar proyecto";
    addTab.setAttribute("aria-label", "Agregar proyecto");
    addTab.disabled = !options.writes;
    addTab.addEventListener("click", () => openProjectDialog());
    projectTabs.appendChild(addTab);
    renderViewTabs();
    contextBar.hidden = projects.length === 0;
  };

  const loadProjects = async (seq: number): Promise<boolean> => {
    try {
      // Cache-first en el gateway: refrescar siempre permite ver proyectos
      // nuevos sin costo de red ni dejar tabs obsoletas.
      const refreshed = await options.vikunja.listProjects();
      if (disposed || seq !== loadSeq) return false;
      // La lista remota manda, salvo por un proyecto recién creado que la
      // caché todavía no incluye: se conserva hasta que aparezca.
      const merged = [...refreshed];
      for (const [id, project] of createdProjects) {
        if (merged.some((entry) => entry.id === id)) {
          createdProjects.delete(id);
        } else {
          merged.push(project);
        }
      }
      projects = merged;
      // Prefetch best-effort del catálogo de columnas (incluidas las vacías)
      // de todos los proyectos, una vez por conjunto de proyectos.
      const signature = projects
        .map((project) => String(project.id))
        .sort()
        .join(",");
      if (signature !== prefetchedProjects) {
        prefetchedProjects = signature;
        const ids = projects.map((project) => String(project.id));
        // Se difiere fuera del arranque para no competir con la carga visible.
        if (prefetchTimer !== null) clearTimeout(prefetchTimer);
        prefetchTimer = setTimeout(() => {
          prefetchTimer = null;
          if (disposed) return;
          const prefetch = options.vikunja.prefetchBuckets;
          if (typeof prefetch !== "function") return;
          try {
            void Promise.resolve(prefetch(ids)).catch(() => {});
          } catch {
            // El prefetch es optimista; el tablero pide sus buckets igual.
          }
        }, PREFETCH_DELAY_MS);
      }
    } catch (error) {
      if (disposed || seq !== loadSeq) return false;
      if (projects.length === 0) {
        fail(error, "No se pudo conectar con Vikunja");
        return false;
      }
      // Si ya teníamos proyectos, seguimos con la lista anterior.
    }
    if (disposed || seq !== loadSeq) return false;
    if (projects.length === 0) {
      errorMessage = "Sin proyectos en Vikunja.";
      renderBoard();
      renderProjectTabs();
      return false;
    }
    const exists = projects.some((p) => String(p.id) === currentProjectId);
    if (currentProjectId === null || !exists) currentProjectId = String(projects[0]!.id);
    renderProjectTabs();
    projectTitle = projects.find((p) => String(p.id) === currentProjectId)?.title ?? null;
    return true;
  };

  const loadBoard = async (): Promise<void> => {
    if (disposed) return;
    const seq = ++loadSeq;
    errorMessage = "";
    if (!options.vikunja.configured()) {
      renderBoard();
      return;
    }
    // Con un projectId guardado, el tablero no depende de la lista de
    // proyectos: pedirlos en paralelo ahorra un RTT en el arranque en frío.
    // Si `loadProjects` corrige el activo (id ya inexistente), se descarta
    // este tablero y se pide el del proyecto efectivamente activo.
    const knownId = currentProjectId;
    const boardPromise =
      knownId !== null ? options.vikunja.listBoard(knownId) : null;
    if (boardPromise) void boardPromise.catch(() => {});
    if (!(await loadProjects(seq)) || currentProjectId === null) return;
    if (disposed || seq !== loadSeq) return;
    if (viewMode !== "project") {
      // Cambió la vista mientras se resolvían los proyectos.
      void loadOverview();
      return;
    }
    try {
      const board =
        boardPromise && knownId === currentProjectId
          ? await boardPromise
          : await options.vikunja.listBoard(currentProjectId);
      if (disposed || seq !== loadSeq) return;
      buckets = board.buckets;
      tasks = board.tasks;
      viewId = board.viewId;
      lastReported = "";
      renderBoard();
    } catch (error) {
      if (disposed || seq !== loadSeq) return;
      fail(error, "No se pudo cargar el tablero");
    }
  };

  const loadOverview = async (): Promise<void> => {
    if (disposed) return;
    const seq = ++loadSeq;
    errorMessage = "";
    if (!options.vikunja.configured()) {
      renderBoard();
      return;
    }
    if (!(await loadProjects(seq))) return;
    if (disposed || seq !== loadSeq) return;
    try {
      const boards = await Promise.all(
        projects.map(async (project) => ({
          project,
          board: await options.vikunja.listBoard(String(project.id)),
        })),
      );
      if (disposed || seq !== loadSeq) return;
      overviewRows = buildVikunjaOverviewRows(boards);
      lastReported = "";
      renderBoard();
    } catch (error) {
      if (disposed || seq !== loadSeq) return;
      fail(error, "No se pudo cargar la vista");
    }
  };

  const reload = (): void => {
    if (viewMode === "project") void loadBoard();
    else void loadOverview();
  };

  const setViewMode = (mode: VikunjaViewMode): void => {
    if (viewMode === mode) return;
    viewMode = mode;
    resetFilters();
    renderViewTabs();
    renderProjectTabs();
    reload();
  };

  // --- Diálogo de tarea (crear / editar / eliminar) --------------------------

  const closeActiveDialog = (): void => {
    if (activeDialog) {
      closeDialog(activeDialog);
      activeDialog = null;
    }
  };

  const openTaskDialog = (task: VikunjaTask | null, initialBucketId?: number): void => {
    if (disposed || currentProjectId === null) return;
    openTaskDialogDialog(root, task, {
      vikunja: options.vikunja,
      projectId: currentProjectId,
      buckets,
      viewId,
      onSaved: () => void loadBoard(),
      closeActive: closeActiveDialog,
      trackDialog: (dialog) => { activeDialog = dialog; },
      clearActive: (dialog) => { if (activeDialog === dialog) activeDialog = null; },
    }, initialBucketId);
  };

  // --- Diálogo de proyecto (crear en Vikunja) --------------------------------

  const openProjectDialog = (): void => {
    if (disposed || !options.writes) return;
    closeActiveDialog();

    const dialog = document.createElement("dialog");
    dialog.className = "nv-dialog";
    dialog.dataset.nvVikunjaProjectDialog = "";
    dialog.setAttribute("aria-modal", "true");

    const titleHeading = document.createElement("h2");
    titleHeading.textContent = "Agregar proyecto";
    dialog.appendChild(titleHeading);

    const form = el("form", "nv-form");
    const titleLabel = document.createElement("label");
    titleLabel.textContent = "Nombre";
    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.required = true;
    titleInput.autofocus = true;
    titleInput.dataset.nvVikunjaProjectField = "title";
    titleLabel.appendChild(titleInput);
    form.appendChild(titleLabel);

    const descLabel = document.createElement("label");
    descLabel.textContent = "Descripción";
    const descInput = document.createElement("textarea");
    descInput.rows = 4;
    descInput.dataset.nvVikunjaProjectField = "description";
    descLabel.appendChild(descInput);
    form.appendChild(descLabel);

    const colorField = createProjectColorField();
    const colorInput = colorField.input;
    colorInput.dataset.nvVikunjaProjectField = "color";
    form.appendChild(colorField.element);

    const errorEl = el("p", "nv-error");
    errorEl.setAttribute("role", "alert");
    errorEl.hidden = true;
    form.appendChild(errorEl);

    const actionsEl = el("div", "nv-actions");
    const createButton = el("button", "nv-primary", "Crear proyecto");
    createButton.type = "submit";
    const cancelButton = el("button", "nv-vikunja__cancel", "Cancelar");
    cancelButton.type = "button";
    actionsEl.append(createButton, cancelButton);
    form.appendChild(actionsEl);
    dialog.appendChild(form);
    root.appendChild(dialog);
    activeDialog = dialog;

    const close = (): void => {
      if (activeDialog === dialog) activeDialog = null;
      closeDialog(dialog);
    };
    cancelButton.addEventListener("click", close);

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const title = titleInput.value.trim();
      if (title === "") {
        errorEl.textContent = "El nombre es obligatorio.";
        errorEl.hidden = false;
        return;
      }
      const hexColor = colorField.value();
      createButton.disabled = true;
      void options.vikunja
        .createProject({ title, description: descInput.value.trim(), hexColor })
        .then((project) => {
          createdProjects.set(project.id, project);
          projects = [...projects, project];
          currentProjectId = String(project.id);
          projectTitle = project.title;
          buckets = [];
          tasks = [];
          viewId = null;
          resetFilters();
          renderProjectTabs();
          persistConfig({ projectId: currentProjectId });
          close();
          void loadBoard();
        })
        .catch((error: unknown) => {
          createButton.disabled = false;
          errorEl.textContent = `No se pudo crear el proyecto: ${
            error instanceof Error ? error.message : String(error)
          }`;
          errorEl.hidden = false;
        });
    });

    showDialog(dialog);
    titleInput.focus?.();
  };

  // --- Diálogo de columna Kanban (crear bucket en Vikunja) -------------------

  const openBucketDialog = (): void => {
    if (disposed || !options.writes || currentProjectId === null || viewId === null) return;
    closeActiveDialog();

    const dialog = document.createElement("dialog");
    dialog.className = "nv-dialog";
    dialog.dataset.nvVikunjaBucketDialog = "";
    dialog.setAttribute("aria-modal", "true");

    const titleHeading = document.createElement("h2");
    titleHeading.textContent = "Agregar columna";
    dialog.appendChild(titleHeading);

    const form = el("form", "nv-form");
    const titleLabel = document.createElement("label");
    titleLabel.textContent = "Nombre";
    const titleInput = document.createElement("input");
    titleInput.type = "text";
    titleInput.required = true;
    titleInput.autofocus = true;
    titleInput.dataset.nvVikunjaBucketField = "title";
    titleLabel.appendChild(titleInput);
    form.appendChild(titleLabel);

    const errorEl = el("p", "nv-error");
    errorEl.setAttribute("role", "alert");
    errorEl.hidden = true;
    form.appendChild(errorEl);

    const actionsEl = el("div", "nv-actions");
    const createButton = el("button", "nv-primary", "Crear columna");
    createButton.type = "submit";
    const cancelButton = el("button", "nv-vikunja__cancel", "Cancelar");
    cancelButton.type = "button";
    actionsEl.append(createButton, cancelButton);
    form.appendChild(actionsEl);
    dialog.appendChild(form);
    root.appendChild(dialog);
    activeDialog = dialog;

    const close = (): void => {
      if (activeDialog === dialog) activeDialog = null;
      closeDialog(dialog);
    };
    cancelButton.addEventListener("click", close);

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const title = titleInput.value.trim();
      if (title === "") {
        errorEl.textContent = "El nombre es obligatorio.";
        errorEl.hidden = false;
        return;
      }
      const createBucket = options.vikunja.createBucket;
      if (typeof createBucket !== "function") {
        errorEl.textContent = "La API de Vikunja no permite crear columnas.";
        errorEl.hidden = false;
        return;
      }
      const projectId = currentProjectId;
      const targetViewId = viewId;
      if (projectId === null || targetViewId === null) return;
      const position =
        buckets.length === 0
          ? 0
          : Math.max(...buckets.map((bucket) => bucket.position)) + 1;
      createButton.disabled = true;
      void createBucket(projectId, targetViewId, title, position)
        .then((bucket) => {
          if (!disposed) {
            buckets = [...buckets.filter((item) => item.id !== bucket.id), bucket].sort(
              (a, b) => a.position - b.position || a.title.localeCompare(b.title),
            );
            renderBoard();
          }
          close();
          void loadBoard();
        })
        .catch((error: unknown) => {
          createButton.disabled = false;
          errorEl.textContent = `No se pudo crear la columna: ${
            error instanceof Error ? error.message : String(error)
          }`;
          errorEl.hidden = false;
        });
    });

    showDialog(dialog);
    titleInput.focus?.();
  };

  // --- Render ----------------------------------------------------------------

  const cardFor = (
    row: import("../../domain/model").TaskRow,
    task: VikunjaTask | undefined,
    bucketId: number | undefined,
  ): HTMLElement => {
    const card = el("article", "nv-task");
    card.dataset.nvVikunjaTask = row.task_id;
    card.dataset.taskStatus = row.task_status;
    const canDrag = options.writes && bucketId !== undefined;
    card.dataset.dragEnabled = String(canDrag);
    card.draggable = canDrag;

    const compact = el("div", "nv-task-compact");
    const marks = el("div", "nv-marks");
    const priority = el("span", "nv-priority", PRIORITY_LABELS[row.priority] ?? "Baja");
    priority.dataset.priority = row.priority;
    marks.appendChild(priority);
    compact.appendChild(marks);

    compact.appendChild(el("h3", "nv-task-title", row.title));
    if (row.deadline) {
      compact.appendChild(el("p", "nv-task-meta", `Vencimiento: ${row.deadline}`));
    }
    if (task?.description) {
      const summary = task.description.length > 120
        ? `${task.description.slice(0, 117)}…`
        : task.description;
      compact.appendChild(el("p", "nv-task-meta", summary));
    }

    if (options.writes && task) {
      const cardActions = el("div", "nv-card-actions nv-task-primary-actions");
      const toggle = el(
        "button",
        "nv-completion-toggle",
        task.done ? "Reabrir" : "Completar",
      );
      toggle.type = "button";
      toggle.addEventListener("click", (event) => {
        event.stopPropagation();
        toggle.disabled = true;
        void options.vikunja
          .updateTask(row.task_id, { done: !task.done })
          .then(() => void loadBoard())
          .catch((error: unknown) => {
            toggle.disabled = false;
            fail(error, "No se pudo actualizar la tarea");
          });
      });
      const edit = el("button", "nv-vikunja__edit", "Editar");
      edit.type = "button";
      edit.addEventListener("click", (event) => {
        event.stopPropagation();
        openTaskDialog(task, bucketId);
      });
      cardActions.append(toggle, edit);
      compact.appendChild(cardActions);
    }
    card.appendChild(compact);

    if (canDrag) {
      enableCardDrag(card, row.task_id, dragTracker);
    }
    return card;
  };

  const localTodayIso = (): string => {
    const now = new Date();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${now.getFullYear()}-${month}-${day}`;
  };

  const todayIso = (): string => options.today?.() ?? localTodayIso();

  const isOverdue = (task: VikunjaTask): boolean => isVikunjaTaskOverdue(task, todayIso());
  const isUrgent = (task: VikunjaTask): boolean => isVikunjaTaskUrgent(task);
  const matchesFilters = (task: VikunjaTask): boolean =>
    matchesVikunjaFilters(task, { urgent: filterUrgent, overdue: filterOverdue }, todayIso());

  const renderFilterBar = (
    sourceTasks: readonly VikunjaTask[],
    total: number,
    visible: number,
  ): void => {
    const urgentCount = sourceTasks.filter(isUrgent).length;
    const overdueCount = sourceTasks.filter(isOverdue).length;
    urgentButton.textContent = `Urgente (${urgentCount})`;
    overdueButton.textContent = `Atrasada (${overdueCount})`;
    urgentButton.setAttribute("aria-pressed", String(filterUrgent));
    overdueButton.setAttribute("aria-pressed", String(filterOverdue));
    const active = filterUrgent || filterOverdue;
    resetButton.hidden = !active;
    resetButton.disabled = !active;
    const readOnlySuffix = options.writes ? "" : " · Solo lectura";
    summary.hidden = !active && options.writes;
    summary.textContent = active
      ? `${visible} de ${total} tareas${readOnlySuffix}`
      : `Solo lectura`;
  };

  const persistHidden = (): void => {
    persistConfig({ hiddenColumns: [...hiddenColumns] });
  };

  const setColumnHidden = (title: string, hide: boolean): void => {
    hiddenColumns = setHiddenColumn(hiddenColumns, title, hide);
    persistHidden();
    renderBoard();
  };

  const renderHiddenColumns = (): void => {
    hiddenColsHost.replaceChildren();
    if (viewMode !== "project") {
      hiddenColsHost.hidden = true;
      return;
    }
    const presentTitles = buckets.map((bucket) => bucket.title);
    if (hasOrphanTasks()) presentTitles.push(ORPHAN_COLUMN_TITLE);
    const present = visibleHiddenColumns(hiddenColumns, presentTitles);
    hiddenColsHost.hidden = present.length === 0;
    for (const title of present) {
      const button = el("button", "nv-vikunja__show-col", `Mostrar ${title}`);
      button.type = "button";
      button.dataset.nvShowColumn = title;
      button.addEventListener("click", () => setColumnHidden(title, false));
      hiddenColsHost.appendChild(button);
    }
  };

  const renderStatus = (): void => {
    const status = options.vikunja.status?.();
    if (!status || (status.online && status.pending === 0 && !status.syncing)) {
      statusEl.hidden = true;
      statusEl.textContent = "";
      return;
    }
    statusEl.hidden = false;
    if (status.syncing) {
      statusEl.textContent = "Sincronizando…";
    } else if (!status.online && status.pending > 0) {
      statusEl.textContent = `${status.pending} sin sincronizar · sin conexión`;
    } else if (!status.online) {
      statusEl.textContent = "Sin conexión · mostrando caché";
    } else {
      statusEl.textContent = `${status.pending} pendiente${status.pending === 1 ? "" : "s"}`;
    }
    statusEl.dataset.offline = String(!status.online);
    statusEl.dataset.pending = String(status.pending);
  };

  const goToProject = (project: VikunjaProject): void => {
    viewMode = "project";
    currentProjectId = String(project.id);
    projectTitle = project.title;
    buckets = [];
    tasks = [];
    viewId = null;
    resetFilters();
    renderViewTabs();
    renderProjectTabs();
    persistConfig({ projectId: currentProjectId });
    void loadBoard();
  };

  const renderOverview = (): void => {
    // Solo se llama cuando viewMode !== "project" (hoy/global).
    const overviewMode = viewMode === "project" ? "global" : viewMode;
    // Totales de la barra de filtros: sin los filtros urgente/atrasada.
    const baseTasks = selectVikunjaOverviewRows(overviewRows, {
      hideCompleted,
      viewMode: overviewMode,
      today: todayIso(),
    }).map((row) => row.task);
    const rows = selectVikunjaOverviewRows(overviewRows, {
      hideCompleted,
      viewMode: overviewMode,
      filters: { urgent: filterUrgent, overdue: filterOverdue },
      today: todayIso(),
    });
    renderFilterBar(baseTasks, baseTasks.length, rows.length);
    renderHiddenColumns();

    if (rows.length === 0) {
      boardHost.appendChild(
        el(
          "p",
          "nv-empty",
          viewMode === "today" ? "Sin tareas para hoy." : "Sin tareas.",
        ),
      );
      return;
    }

    const list = el("div", "nv-today");
    for (const { project, task, bucketTitle } of rows) {
      const card = el("article", "nv-task");
      card.dataset.nvVikunjaTask = String(task.id);
      card.dataset.nvVikunjaProject = String(project.id);
      card.dataset.taskStatus = task.done ? "Done" : "To do";

      const compact = el("div", "nv-task-compact");
      const marks = el("div", "nv-marks");
      const tier = priorityFromVikunja(task.priority);
      const priority = el("span", "nv-priority", PRIORITY_LABELS[tier] ?? "Baja");
      priority.dataset.priority = tier;
      marks.appendChild(priority);
      compact.appendChild(marks);
      compact.appendChild(el("h3", "nv-task-title", task.title));
      const due = task.due_date && !task.due_date.startsWith("0001-") ? task.due_date.slice(0, 10) : null;
      const meta = [`${project.title}${bucketTitle ? ` · ${bucketTitle}` : ""}`, due ? `Vence: ${due}` : ""]
        .filter((part) => part !== "")
        .join(" · ");
      compact.appendChild(el("p", "nv-task-meta", meta));

      if (options.writes) {
        const cardActions = el("div", "nv-card-actions nv-task-primary-actions");
        const toggle = el("button", "nv-completion-toggle", task.done ? "Reabrir" : "Completar");
        toggle.type = "button";
        toggle.addEventListener("click", () => {
          toggle.disabled = true;
          void options.vikunja
            .updateTask(String(task.id), { done: !task.done })
            .then(() => reload())
            .catch((error: unknown) => fail(error, "No se pudo actualizar la tarea"));
        });
        const openProject = el("button", "nv-vikunja__open-project", "Ver proyecto");
        openProject.type = "button";
        openProject.addEventListener("click", () => goToProject(project));
        cardActions.append(toggle, openProject);
        compact.appendChild(cardActions);
      }
      card.appendChild(compact);
      list.appendChild(card);
    }
    boardHost.appendChild(list);
  };

  const renderBoard = (): void => {
    boardHost.replaceChildren();
    heading.textContent =
      viewMode === "today"
        ? "Hoy"
        : viewMode === "global"
          ? "Global"
          : projectTitle ?? "Vikunja";
    newTaskButton.disabled =
      !options.writes || viewMode !== "project" || buckets.length === 0;
    addColumnButton.hidden =
      !options.writes ||
      viewMode !== "project" ||
      viewId === null ||
      errorMessage !== "";
    addColumnButton.disabled = addColumnButton.hidden;
    renderStatus();
    renderViewTabs();
    filterBar.hidden = !options.vikunja.configured() || errorMessage !== "";

    if (!options.vikunja.configured()) {
      renderFilterBar([], 0, 0);
      renderHiddenColumns();
      boardHost.appendChild(
        el(
          "p",
          "nv-empty",
          "Vikunja no configurado: agregá la URL y el token en Ajustes → Vikunja.",
        ),
      );
      return;
    }
    if (errorMessage !== "") {
      renderFilterBar([], 0, 0);
      renderHiddenColumns();
      boardHost.appendChild(el("p", "nv-error", errorMessage));
      return;
    }
    if (viewMode !== "project") {
      renderOverview();
      return;
    }

    const sourceTasks = hideCompleted ? tasks.filter((task) => !task.done) : tasks;
    const columns = boardFromVikunja(buckets, sourceTasks);
    if (columns.length === 0) {
      renderFilterBar(sourceTasks, sourceTasks.length, 0);
      renderHiddenColumns();
      boardHost.appendChild(el("p", "nv-empty", EMPTY_MESSAGE));
      return;
    }
    const taskById = new Map(sourceTasks.map((task) => [String(task.id), task]));
    const matchesColumnFilters = (task: VikunjaTask | undefined): boolean =>
      task === undefined ? !filterUrgent && !filterOverdue : matchesFilters(task);
    const visibleColumns = columns
      .map((column, index) => ({ column, index }))
      .filter(({ column }) => !hiddenColumns.includes(column.label))
      .map(({ column, index }) => ({
        column: {
          ...column,
          rows: column.rows.filter((row) => matchesColumnFilters(taskById.get(row.task_id))),
        },
        index,
      }));
    const visibleCount = visibleColumns.reduce(
      (sum, entry) => sum + entry.column.rows.length,
      0,
    );
    renderFilterBar(sourceTasks, sourceTasks.length, visibleCount);
    renderHiddenColumns();
    if (visibleColumns.length === 0) {
      boardHost.appendChild(el("p", "nv-empty", "Todas las columnas están ocultas."));
      return;
    }

    const grid = el("div", "necros-kanban");
    grid.setAttribute("role", "region");
    grid.setAttribute("aria-label", "Tablero de tareas de Vikunja");
    // La grilla local asume 4 columnas; en Vikunja se adapta a las visibles.
    grid.style.setProperty("--nv-vikunja-cols", String(visibleColumns.length));

    visibleColumns.forEach(({ column, index: columnIndex }) => {
      const bucketId = bucketIdOfColumn(columnIndex);
      const section = el("section", "nv-column");
      section.dataset.status = column.status;
      section.dataset.nvVikunjaColumn = String(columnIndex);

      enableColumnDrop(section, dragTracker, {
        vikunja: options.vikunja,
        bucketId,
        viewId,
        projectId: currentProjectId,
        writes: options.writes,
        onSaved: () => void loadBoard(),
        fail,
      });

      const head = el("div", "nv-vikunja__column-head");
      head.appendChild(
        el("h3", "nv-column-heading", `${column.label} (${column.rows.length})`),
      );
      if (bucketId !== undefined) {
        const hideButton = el("button", "nv-vikunja__hide-col", "−");
        hideButton.type = "button";
        hideButton.title = "Ocultar columna";
        hideButton.setAttribute("aria-label", `Ocultar columna ${column.label}`);
        hideButton.dataset.nvHideColumn = column.label;
        hideButton.addEventListener("click", () => setColumnHidden(column.label, true));
        head.appendChild(hideButton);
      }
      section.appendChild(head);

      if (column.rows.length === 0) {
        section.appendChild(el("p", "nv-empty-column", "Sin tareas."));
      }
      for (const row of column.rows) {
        section.appendChild(cardFor(row, taskById.get(row.task_id), bucketId));
      }
      if (options.writes && bucketId !== undefined) {
        const add = el("button", "nv-vikunja__add-btn", "+ Agregar tarea");
        add.type = "button";
        add.dataset.nvVikunjaAdd = String(columnIndex);
        add.addEventListener("click", () => openTaskDialog(null, bucketId));
        section.appendChild(add);
      }
      grid.appendChild(section);
    });
    boardHost.appendChild(grid);
  };

  // --- Eventos y ciclo de vida ------------------------------------------------

  urgentButton.addEventListener("click", () => {
    filterUrgent = !filterUrgent;
    renderBoard();
  });
  overdueButton.addEventListener("click", () => {
    filterOverdue = !filterOverdue;
    renderBoard();
  });
  resetButton.addEventListener("click", () => {
    filterUrgent = false;
    filterOverdue = false;
    renderBoard();
  });
  refreshButton.addEventListener("click", () => {
    void (async () => {
      try {
        await options.vikunja.syncNow?.(currentProjectId ?? undefined);
      } catch (error) {
        reportError(error);
      }
      reload();
    })();
  });
  newTaskButton.addEventListener("click", () => openTaskDialog(null));
  addColumnButton.addEventListener("click", () => openBucketDialog());
  const unsubscribeGateway = options.vikunja.subscribe?.(() => {
    if (!disposed) reload();
  });

  const onVisibility = (): void => {
    if (!document.hidden) reload();
  };
  document.addEventListener("visibilitychange", onVisibility);
  const timer = setInterval(() => {
    if (!document.hidden) reload();
  }, refreshMs);

  const initialLoad = (): void => {
    if (viewMode === "project") void loadBoard();
    else void loadOverview();
  };
  initialLoad();

  return {
    refresh: () => reload(),
    dispose: () => {
      disposed = true;
      dragTracker.clear();
      clearInterval(timer);
      if (prefetchTimer !== null) {
        clearTimeout(prefetchTimer);
        prefetchTimer = null;
      }
      document.removeEventListener("visibilitychange", onVisibility);
      unsubscribeGateway?.();
      closeActiveDialog();
      root.replaceChildren();
      root.remove();
    },
  };
}
