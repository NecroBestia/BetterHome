import type { App } from "obsidian";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  TaskBoard,
  TaskBoardHandle,
  TaskBoardOptions,
  WidgetServices,
} from "../../src/application/ports";
import type { WidgetInstance } from "../../src/domain/layout";
import type { DeviceSettings } from "../../src/domain/device-settings";
import type { ProjectRecord, TaskDiagnostic } from "../../src/domain/model";
import type { ProjectRegistry, VikunjaGateway } from "../../src/domain/ports";
import { WidgetSettingsModal } from "../../src/presentation/canvas/widget-settings-modal";
import type { WidgetContext } from "../../src/presentation/types";
import { widgetCatalog } from "../../src/presentation/widgets/registry";
import { createTasksWidget } from "../../src/presentation/widgets/tasks";

const PROJECTS: ProjectRecord[] = [
  {
    project_id: "paiep",
    title: "PAIEP",
    root: "99. Meta/tasks/projects/paiep",
    tasks_path: "99. Meta/tasks/projects/paiep/Tasks.md",
    kanban_path: "99. Meta/tasks/projects/paiep/Kanban.md",
  },
  {
    project_id: "ingles",
    title: "Inglés IV",
    root: "99. Meta/tasks/projects/ingles",
    tasks_path: "99. Meta/tasks/projects/ingles/Tasks.md",
    kanban_path: "99. Meta/tasks/projects/ingles/Kanban.md",
  },
];

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

type Fixture = {
  context: WidgetContext;
  instance: WidgetInstance;
  mount: ReturnType<typeof vi.fn>;
  boardHandle: TaskBoardHandle;
  diagnostics: ReturnType<typeof vi.fn>;
  deviceGet: ReturnType<typeof vi.fn>;
  deviceUpdate: ReturnType<typeof vi.fn>;
  projectList: ReturnType<typeof vi.fn>;
  projectCreate: ReturnType<typeof vi.fn>;
  setProjects: (next: ProjectRecord[]) => void;
  emitProjects: () => void;
};

function makeContext(
  options: {
    id?: string;
    config?: Record<string, unknown>;
    tasksWrites?: Record<string, boolean>;
    diagnostics?: TaskDiagnostic[];
    mountError?: Error;
    missingFile?: string;
    vikunja?: Partial<VikunjaGateway>;
  } = {},
): Fixture {
  const instance: WidgetInstance = {
    id: options.id ?? "tasks-1",
    type: "tasks",
    x: 0,
    y: 0,
    w: 4,
    h: 4,
    config: options.config ?? {},
  };
  const boardHandle: TaskBoardHandle = { refresh: vi.fn(), dispose: vi.fn() };
  const mount = vi.fn((opts: TaskBoardOptions): TaskBoardHandle => {
    if (options.mountError) throw options.mountError;
    const root = document.createElement("div");
    root.className = "necros-home";
    root.dataset.projectId = opts.projectId ?? "";
    root.dataset.view = opts.view;
    root.dataset.writes = String(opts.writes);
    root.dataset.preferencesKey = opts.preferencesKey ?? "";
    root.textContent = `board:${opts.projectId ?? "none"}`;
    opts.container.appendChild(root);
    return boardHandle;
  });
  const tasks = {
    mount,
    diagnostics: vi.fn((): TaskDiagnostic[] => options.diagnostics ?? []),
    refresh: vi.fn(),
    dispose: vi.fn(),
  } as unknown as TaskBoard;
  const settings = {
    tasksWrites: options.tasksWrites ?? {},
  } as unknown as DeviceSettings;
  const deviceGet = vi.fn(() => settings);
  const deviceUpdate = vi.fn(async (_patch: unknown) => settings);
  let projectRecords = [...PROJECTS];
  const projectListeners = new Set<() => void>();
  const projectList = vi.fn(() => projectRecords);
  const projectSubscribe = vi.fn((listener: () => void) => {
    projectListeners.add(listener);
    return () => {
      projectListeners.delete(listener);
    };
  });
  const projectCreate = vi.fn(
    async (input: { title: string; root: string; color?: string | null }): Promise<ProjectRecord> => ({
      project_id: "nuevo",
      title: input.title,
      root: input.root,
      tasks_path: `${input.root}/Tasks.md`,
      kanban_path: `${input.root}/Kanban.md`,
      ...(typeof input.color === "string" ? { color: input.color } : {}),
    }),
  );
  const vikunja = {
    configured: vi.fn(() => true),
    testConnection: vi.fn(async () => true),
    listProjects: vi.fn(async () => [{ id: 7, title: "PAIEP", hexColor: null }]),
    createProject: vi.fn(async () => ({ id: 12, title: "Nuevo", hexColor: null })),
    listBoard: vi.fn(async () => ({
      viewId: 8,
      buckets: [{ id: 10, title: "Backlog", position: 0 }],
      tasks: [
        {
          id: 1,
          project_id: 7,
          bucket_id: 10,
          title: "Atrasada",
          description: "",
          done: false,
          priority: 0,
          due_date: "2099-01-09T00:00:00Z",
          created: "",
          updated: "",
          position: 0,
        },
      ],
    })),
    moveTask: vi.fn(async () => {}),
    createTask: vi.fn(async () => ({
      id: 50,
      project_id: 7,
      bucket_id: 10,
      title: "Nueva",
      description: "",
      done: false,
      priority: 0,
      due_date: null,
      created: "",
      updated: "",
      position: 0,
    })),
    updateTask: vi.fn(async () => {}),
    deleteTask: vi.fn(async () => {}),
    ...options.vikunja,
  } as unknown as VikunjaGateway;
  const services = {
    tasks,
    projects: {
      list: projectList,
      create: projectCreate,
      subscribe: projectSubscribe,
    } as unknown as ProjectRegistry,
    vault: {
      exists: vi.fn((path: string) => path !== options.missingFile),
    },
    device: { get: deviceGet, update: deviceUpdate },
    clock: { today: () => "2099-01-10", now: () => new Date("2099-01-10T12:00:00") },
    vikunja,
    notifier: { info: vi.fn(), error: vi.fn() },
  } as unknown as WidgetServices;
  const context: WidgetContext = {
    services,
    instance,
    saveConfig: vi.fn(async () => {}),
  };
  return {
    context,
    instance,
    mount,
    boardHandle,
    diagnostics: tasks.diagnostics as unknown as ReturnType<typeof vi.fn>,
    deviceGet,
    deviceUpdate,
    projectList,
    projectCreate,
    setProjects: (next: ProjectRecord[]) => {
      projectRecords = next;
    },
    emitProjects: () => {
      for (const listener of [...projectListeners]) listener();
    },
  };
}

function boardOptions(mount: ReturnType<typeof vi.fn>, call = 0): TaskBoardOptions {
  return mount.mock.calls[call]![0] as TaskBoardOptions;
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("createTasksWidget", () => {
  it("monta con projectId, view por defecto today, writes false y preferencesKey por instancia", () => {
    const f = makeContext({ config: { projectId: "paiep" } });
    const handle = createTasksWidget(f.context);
    const opts = boardOptions(f.mount);

    expect(f.mount).toHaveBeenCalledTimes(1);
    expect(opts.projectId).toBe("paiep");
    expect(opts.view).toBe("today");
    expect(opts.writes).toBe(false);
    expect(opts.preferencesKey).toBe("tasks-1");
    expect(opts.persistPreferences).toBe(true);
    expect(opts.container).toBe(handle.element.querySelector(".nv-tasks__board"));
    expect(handle.element.querySelector(".nv-tasks__board .necros-home")).not.toBeNull();
    handle.dispose();
  });

  it("projectId cae a project y respeta la view configurada", () => {
    const f = makeContext({ config: { project: "ingles", view: "global" } });
    const handle = createTasksWidget(f.context);
    const opts = boardOptions(f.mount);

    expect(opts.projectId).toBe("ingles");
    expect(opts.view).toBe("global");
    handle.dispose();
  });

  it("projectId manda sobre project y acepta view project", () => {
    const f = makeContext({
      config: { projectId: "paiep", project: "ingles", view: "project" },
    });
    const handle = createTasksWidget(f.context);
    const opts = boardOptions(f.mount);

    expect(opts.projectId).toBe("paiep");
    expect(opts.view).toBe("project");
    handle.dispose();
  });

  it("pasa las opciones Kanban compartidas al tablero local y persiste columnas ocultas", () => {
    const f = makeContext({
      config: {
        source: "local",
        initialFilter: "urgent",
        hideCompleted: true,
        refreshSeconds: 45,
        hiddenColumns: ["Listas", "Listas", " "],
      },
    });
    const handle = createTasksWidget(f.context);
    const opts = boardOptions(f.mount);

    expect(opts.initialFilter).toBe("urgent");
    expect(opts.hideCompleted).toBe(true);
    expect(opts.refreshSeconds).toBe(45);
    expect(opts.hiddenColumns).toEqual(["Listas"]);
    opts.onHiddenColumnsChange!(["Listas", "Completadas"]);
    expect(f.context.saveConfig).toHaveBeenCalledWith({
      hiddenColumns: ["Listas", "Completadas"],
    });
    handle.dispose();
  });

  it("crear proyecto local desde el tablero persiste el nuevo projectId y remonta", async () => {
    const f = makeContext({ config: { source: "local" } });
    const handle = createTasksWidget(f.context);
    const opts = boardOptions(f.mount);

    expect(opts.createProject).toBeTypeOf("function");
    const created = await opts.createProject!({
      title: "Nuevo",
      root: "Proyectos/nuevo",
      color: "#aabbcc",
    });
    expect(f.projectCreate).toHaveBeenCalledWith({
      title: "Nuevo",
      root: "Proyectos/nuevo",
      color: "#aabbcc",
    });

    opts.onProjectCreated!(created);
    await flush();
    await flush();

    expect(f.context.saveConfig).toHaveBeenCalledWith({ projectId: "nuevo" });
    expect(f.mount).toHaveBeenCalledTimes(2);
    expect(boardOptions(f.mount, 1).projectId).toBe("nuevo");
    handle.dispose();
  });

  it("remonta el tablero local cuando cambian los proyectos desde Ajustes", () => {
    const f = makeContext({ config: { source: "local" } });
    const handle = createTasksWidget(f.context);
    expect(f.mount).toHaveBeenCalledTimes(1);

    // Emitir sin cambios reales no remonta.
    f.emitProjects();
    expect(f.mount).toHaveBeenCalledTimes(1);

    f.setProjects([
      ...PROJECTS,
      {
        project_id: "nuevo",
        title: "Nuevo",
        root: "Proyectos/nuevo",
        tasks_path: "Proyectos/nuevo/Tasks.md",
        kanban_path: "Proyectos/nuevo/Kanban.md",
      },
    ]);
    f.emitProjects();
    expect(f.mount).toHaveBeenCalledTimes(2);
    expect(f.boardHandle.dispose).toHaveBeenCalledTimes(1);

    // Tras dispose deja de escuchar.
    handle.dispose();
    f.setProjects([]);
    f.emitProjects();
    expect(f.mount).toHaveBeenCalledTimes(2);
  });

  it("el alta desde el diálogo del tablero no duplica el remonte", async () => {
    const f = makeContext({ config: { source: "local" } });
    const created: ProjectRecord = {
      project_id: "nuevo",
      title: "Nuevo",
      root: "Proyectos/nuevo",
      tasks_path: "Proyectos/nuevo/Tasks.md",
      kanban_path: "Proyectos/nuevo/Kanban.md",
    };
    f.projectCreate.mockImplementationOnce(async () => {
      // El servicio real emite el cambio de registro antes de resolver.
      f.setProjects([...PROJECTS, created]);
      f.emitProjects();
      return created;
    });
    const handle = createTasksWidget(f.context);
    const opts = boardOptions(f.mount);

    const result = await opts.createProject!({ title: "Nuevo", root: "Proyectos/nuevo" });
    expect(f.mount).toHaveBeenCalledTimes(1);

    opts.onProjectCreated!(result);
    await flush();
    await flush();
    expect(f.mount).toHaveBeenCalledTimes(2);
    expect(boardOptions(f.mount, 1).projectId).toBe("nuevo");
    handle.dispose();
  });

  it("source local con tasksFile usa la fuente directa sin proyectos ni suscripción", () => {
    const f = makeContext({
      config: { source: "local", tasksFile: "Tablero/Mi.md" },
    });
    const handle = createTasksWidget(f.context);
    const opts = boardOptions(f.mount);

    expect(opts.sourceFile).toBe("Tablero/Mi.md");
    expect(opts.createProject).toBeUndefined();
    expect(opts.onProjectCreated).toBeUndefined();
    expect(opts.onRequestCreateProject).toBeUndefined();
    expect(f.mount).toHaveBeenCalledTimes(1);
    f.setProjects([]);
    f.emitProjects();
    expect(f.mount).toHaveBeenCalledTimes(1);
    handle.dispose();
  });

  it("onRequestCreateProject abre el diálogo declarable y crea el proyecto al guardar", async () => {
    const f = makeContext({ config: { source: "local" } });
    const handle = createTasksWidget(f.context);
    const opts = boardOptions(f.mount);
    expect(opts.onRequestCreateProject).toBeTypeOf("function");

    opts.onRequestCreateProject!();
    const dialog = handle.element.querySelector<HTMLDialogElement>(
      "dialog.nv-project-dialog",
    )!;
    expect(dialog).not.toBeNull();
    const title = dialog.querySelector<HTMLInputElement>('[data-nv-field="title"]')!;
    const root = dialog.querySelector<HTMLInputElement>('[data-nv-field="root"]')!;
    title.value = "Nuevo";
    title.dispatchEvent(new Event("input", { bubbles: true }));
    root.value = "Proyectos/nuevo";
    root.dispatchEvent(new Event("input", { bubbles: true }));
    dialog
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await vi.waitFor(() =>
      expect(f.context.saveConfig).toHaveBeenCalledWith({ projectId: "nuevo" }),
    );
    await vi.waitFor(() => expect(f.mount).toHaveBeenCalledTimes(2));
    expect(f.projectCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Nuevo",
        root: "Proyectos/nuevo",
        tasks_path: "Proyectos/nuevo/Tasks.md",
        kanban_path: "Proyectos/nuevo/Kanban.md",
      }),
    );
    handle.dispose();
  });

  it("source local con tasksFile inexistente muestra error y no monta el tablero", () => {
    const f = makeContext({
      config: { source: "local", tasksFile: "Tablero/Mi.md" },
      missingFile: "Tablero/Mi.md",
    });
    const handle = createTasksWidget(f.context);

    expect(f.mount).not.toHaveBeenCalled();
    expect(handle.element.querySelector(".nv-widget-error")?.textContent).toContain(
      "El archivo de tareas no existe",
    );
    handle.dispose();
  });

  it("source vikunja ignora tasksFile", () => {
    const f = makeContext({
      config: { source: "vikunja", tasksFile: "Tablero/Mi.md" },
    });
    const handle = createTasksWidget(f.context);
    expect(f.mount).not.toHaveBeenCalled();
    expect(handle.element.querySelector(".nv-vikunja")).not.toBeNull();
    handle.dispose();
  });

  it("una view inválida cae a today", () => {
    const f = makeContext({ config: { view: "semana" } });
    const handle = createTasksWidget(f.context);

    expect(boardOptions(f.mount).view).toBe("today");
    handle.dispose();
  });

  it("writes sale de device.tasksWrites por id, no del config", () => {
    const ignoreConfig = makeContext({ config: { writes: true }, tasksWrites: {} });
    const h1 = createTasksWidget(ignoreConfig.context);
    expect(boardOptions(ignoreConfig.mount).writes).toBe(false);
    h1.dispose();

    const fromDevice = makeContext({
      id: "tX",
      config: { writes: false },
      tasksWrites: { tX: true },
    });
    const h2 = createTasksWidget(fromDevice.context);
    expect(boardOptions(fromDevice.mount).writes).toBe(true);
    h2.dispose();
  });

  it("dos instancias con proyectos distintos montan boards distintos", () => {
    const a = makeContext({ id: "t1", config: { projectId: "paiep" } });
    const b = makeContext({
      id: "t2",
      config: { projectId: "ingles" },
      tasksWrites: { t2: true },
    });
    const ha = createTasksWidget(a.context);
    const hb = createTasksWidget(b.context);
    const oa = boardOptions(a.mount);
    const ob = boardOptions(b.mount);

    expect(oa.projectId).toBe("paiep");
    expect(ob.projectId).toBe("ingles");
    expect(oa.preferencesKey).toBe("t1");
    expect(ob.preferencesKey).toBe("t2");
    expect(oa.writes).toBe(false);
    expect(ob.writes).toBe(true);
    expect(oa.container).not.toBe(ob.container);
    expect(ha.element.textContent).toContain("board:paiep");
    expect(hb.element.textContent).toContain("board:ingles");
    ha.dispose();
    hb.dispose();
  });

  it("el toggle cancelado no persiste ni remonta", () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    const f = makeContext({ config: { projectId: "paiep" } });
    const handle = createTasksWidget(f.context);
    const toggle = handle.element.querySelector(".nv-tasks__writes-toggle") as HTMLButtonElement;

    expect(toggle).not.toBeNull();
    toggle.click();

    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(f.deviceUpdate).not.toHaveBeenCalled();
    expect(f.mount).toHaveBeenCalledTimes(1);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    handle.dispose();
  });

  it("el toggle confirmado persiste en device.tasksWrites[id] y remonta con writes", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const f = makeContext({ config: { projectId: "paiep" } });
    const handle = createTasksWidget(f.context);
    const toggle = handle.element.querySelector(".nv-tasks__writes-toggle") as HTMLButtonElement;

    toggle.click();
    expect(f.deviceUpdate).toHaveBeenCalledWith({ tasksWrites: { "tasks-1": true } });
    await flush();

    expect(f.mount).toHaveBeenCalledTimes(2);
    const remount = boardOptions(f.mount, 1);
    expect(remount.writes).toBe(true);
    expect(remount.projectId).toBe("paiep");
    expect(remount.view).toBe("today");
    expect(remount.preferencesKey).toBe("tasks-1");
    expect(remount.persistPreferences).toBe(true);
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(f.boardHandle.dispose).toHaveBeenCalledTimes(1);
    handle.dispose();
  });

  it("el toggle confirmado también puede desactivar la escritura", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const f = makeContext({ tasksWrites: { "tasks-1": true } });
    const handle = createTasksWidget(f.context);
    const toggle = handle.element.querySelector(".nv-tasks__writes-toggle") as HTMLButtonElement;

    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    toggle.click();
    expect(f.deviceUpdate).toHaveBeenCalledWith({ tasksWrites: { "tasks-1": false } });
    await flush();

    expect(boardOptions(f.mount, 1).writes).toBe(false);
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    handle.dispose();
  });

  it("duplicar con id nuevo arranca apagado aunque el original escriba", () => {
    const originalConfig = { projectId: "paiep" };
    const original = makeContext({
      id: "original",
      config: originalConfig,
      tasksWrites: { original: true },
    });
    const copy = makeContext({
      id: "copia",
      config: { ...originalConfig },
      tasksWrites: { original: true },
    });
    const h1 = createTasksWidget(original.context);
    const h2 = createTasksWidget(copy.context);

    expect(boardOptions(original.mount).writes).toBe(true);
    expect(boardOptions(copy.mount).writes).toBe(false);
    expect(boardOptions(copy.mount).preferencesKey).toBe("copia");
    h1.dispose();
    h2.dispose();
  });

  it("los diagnósticos se muestran dentro de un details", () => {
    const f = makeContext({
      diagnostics: [
        { code: "WARN_KANBAN", message: "Sin kanban" },
        { code: "E_PARSE", source_path: "Tasks.md", line: 3, message: "Falla" },
      ],
    });
    const handle = createTasksWidget(f.context);
    const details = handle.element.querySelector(
      "details.nv-tasks__diagnostics",
    ) as HTMLDetailsElement;

    expect(details).not.toBeNull();
    expect(details.querySelector("summary")?.textContent).toContain("Diagnósticos");
    expect(details.textContent).toContain("WARN_KANBAN");
    expect(details.textContent).toContain("Sin kanban");
    expect(details.textContent).toContain("Tasks.md");
    expect(f.diagnostics).toHaveBeenCalled();
    handle.dispose();
  });

  it("el details existe aunque no haya diagnósticos", () => {
    const f = makeContext();
    const handle = createTasksWidget(f.context);

    expect(handle.element.querySelector("details.nv-tasks__diagnostics")).not.toBeNull();
    expect(handle.element.querySelector(".nv-tasks__diagnostics-empty")).not.toBeNull();
    handle.dispose();
  });

  it("un error de montaje muestra una tarjeta de error sin lanzar", () => {
    const f = makeContext({ mountError: new Error("boom") });
    let handle!: ReturnType<typeof createTasksWidget>;
    expect(() => {
      handle = createTasksWidget(f.context);
    }).not.toThrow();

    const card = handle.element.querySelector(".nv-widget-error");
    expect(card).not.toBeNull();
    expect(card?.textContent).toContain("boom");
    expect(f.boardHandle.dispose).not.toHaveBeenCalled();
    handle.dispose();
  });

  it("monta el tablero Vikunja con la vista inicial y usa el reloj inyectado", async () => {
    const f = makeContext({
      config: { source: "vikunja", projectId: "7", view: "today" },
    });
    const handle = createTasksWidget(f.context);
    document.body.appendChild(handle.element);
    await flush();

    expect(handle.element.querySelector(".nv-vikunja")).not.toBeNull();
    expect(handle.element.querySelector(".nv-heading")?.textContent).toBe("Hoy");
    expect(
      handle.element
        .querySelector('[data-nv-vikunja-view="today"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(handle.element.querySelector(".nv-vikunja__filter-overdue")?.textContent).toBe(
      "Atrasada (1)",
    );
    expect(handle.element.querySelector(".nv-today")?.textContent).toContain("Atrasada");
    handle.dispose();
  });

  it("dispose desmonta el tablero, limpia el DOM y es idempotente", () => {
    const f = makeContext();
    const handle = createTasksWidget(f.context);
    const board = handle.element.querySelector(".nv-tasks__board")!;
    document.body.appendChild(handle.element);

    handle.dispose();

    expect(f.boardHandle.dispose).toHaveBeenCalledTimes(1);
    expect(document.body.contains(handle.element)).toBe(false);
    expect(board.childElementCount).toBe(0);
    expect(handle.element.childElementCount).toBe(0);
    expect(() => handle.dispose()).not.toThrow();
    expect(f.boardHandle.dispose).toHaveBeenCalledTimes(1);
  });
});

describe("WidgetSettingsModal (campo project)", () => {
  it("lista los proyectos registrados en el campo projectId", () => {
    const spec = widgetCatalog.get("tasks")!;
    const field = spec.configSchema.find((field) => field.key === "projectId");
    expect(field?.type).toBe("project");

    const instance: WidgetInstance = {
      id: "tasks-1",
      type: "tasks",
      x: 0,
      y: 0,
      w: 4,
      h: 4,
      config: {},
    };
    const projectList = vi.fn(() => PROJECTS);
    const projects = { list: projectList } as unknown as ProjectRegistry;
    const modal = new WidgetSettingsModal(
      {} as App,
      instance,
      spec,
      projects,
      vi.fn(),
      vi.fn(),
    );
    const content = document.createElement("div");
    (content as unknown as { empty(): void }).empty = () => content.replaceChildren();
    (modal as unknown as { contentEl: HTMLElement }).contentEl = content;

    modal.onOpen();

    const select = content.querySelectorAll("select.nv-settings-form__input")[2] as HTMLSelectElement;
    expect(projectList).toHaveBeenCalled();
    expect(Array.from(select.options).map((option) => option.value)).toEqual([
      "",
      "paiep",
      "ingles",
    ]);
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual([
      "— Ninguno —",
      "PAIEP",
      "Inglés IV",
    ]);
    modal.close();
  });

  it("preserva un projectId externo (Vikunja) al guardar la configuración", () => {
    const spec = widgetCatalog.get("tasks")!;
    const instance: WidgetInstance = {
      id: "tasks-1",
      type: "tasks",
      x: 0,
      y: 0,
      w: 4,
      h: 4,
      config: { source: "vikunja", projectId: "7" },
    };
    const projectList = vi.fn(() => PROJECTS);
    const projects = { list: projectList } as unknown as ProjectRegistry;
    const onSave = vi.fn();
    const modal = new WidgetSettingsModal(
      {} as App,
      instance,
      spec,
      projects,
      onSave,
      vi.fn(),
    );
    const content = document.createElement("div");
    (content as unknown as { empty(): void }).empty = () => content.replaceChildren();
    (modal as unknown as { contentEl: HTMLElement }).contentEl = content;
    modal.onOpen();

    const select = content.querySelectorAll("select.nv-settings-form__input")[2] as HTMLSelectElement;
    expect(select.value).toBe("7");
    expect(
      Array.from(select.options).find((option) => option.value === "7")?.textContent,
    ).toBe("Proyecto Vikunja (7)");

    content
      .querySelector(".nv-settings-form__save")!
      .dispatchEvent(new Event("click"));
    expect(onSave).toHaveBeenCalledTimes(1);
    const saved = (onSave.mock.calls[0]![0] as { config: Record<string, unknown> }).config;
    expect(saved.projectId).toBe("7");
    expect(saved.source).toBe("vikunja");
    modal.close();
  });
});
