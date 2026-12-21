import { afterEach, describe, expect, it, vi } from "vitest";
import type { VikunjaGateway } from "../../src/domain/ports";
import type { VikunjaTask } from "../../src/domain/policies/vikunja";
import { createVikunjaBoard } from "../../src/presentation/widgets/tasks-vikunja";

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function task(overrides: Partial<VikunjaTask> = {}): VikunjaTask {
  return {
    id: 1,
    project_id: 7,
    bucket_id: 10,
    title: "Primera",
    description: "Descripción de la tarea",
    done: false,
    priority: 3,
    due_date: "2026-03-01T00:00:00Z",
    created: "2026-01-01T00:00:00Z",
    updated: "2026-01-01T00:00:00Z",
    position: 0,
    ...overrides,
  };
}

function fakeGateway(overrides: Partial<VikunjaGateway> = {}): VikunjaGateway {
  return {
    configured: vi.fn(() => true),
    testConnection: vi.fn(async () => true),
    listProjects: vi.fn(async () => [
      { id: 7, title: "PAIEP", hexColor: "#4a90d9" },
      { id: 9, title: "Inbox", hexColor: null },
    ]),
    createProject: vi.fn(async (input: { title: string }) => ({
      id: 12,
      title: input.title,
      hexColor: null,
    })),
    listBoard: vi.fn(async (projectId: string) => ({
      viewId: 8,
      buckets: [
        { id: 10, title: "Backlog", position: 0 },
        { id: 11, title: "Done", position: 1 },
      ],
      tasks: projectId === "7" ? [task()] : [task({ id: 2, project_id: 9, title: "Otra" })],
    })),
    moveTask: vi.fn(async () => {}),
    createTask: vi.fn(async () => task({ id: 50, title: "Nueva" })),
    updateTask: vi.fn(async () => {}),
    deleteTask: vi.fn(async () => {}),
    createBucket: vi.fn(async (_projectId: string, _viewId: number, title: string, position?: number) => ({
      id: 13,
      title,
      position: position ?? 0,
    })),
    prefetchBuckets: vi.fn(async () => {}),
    ...overrides,
  };
}

function mount(
  gateway: VikunjaGateway,
  options: {
    projectId?: string | null;
    writes?: boolean;
    saveConfig?: (patch: Record<string, unknown>) => Promise<void>;
    config?: Record<string, unknown>;
    initialView?: "today" | "project" | "global";
    today?: () => string;
    onError?: (error: Error) => void;
  } = {},
) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const handle = createVikunjaBoard(container, {
    vikunja: gateway,
    projectId: options.projectId === undefined ? "7" : options.projectId,
    writes: options.writes ?? true,
    saveConfig: options.saveConfig,
    config: options.config,
    initialView: options.initialView,
    today: options.today,
    onError: options.onError,
  });
  return { container, handle };
}

function field(root: HTMLElement, name: string): HTMLInputElement {
  const node = root.querySelector(`[data-nv-vikunja-field="${name}"]`);
  if (!node) throw new Error(`falta campo ${name}`);
  return node as HTMLInputElement;
}

function dialog(root: HTMLElement): HTMLDialogElement {
  const node = root.querySelector("[data-nv-vikunja-dialog]");
  if (!node) throw new Error("falta diálogo");
  return node as HTMLDialogElement;
}

function submit(root: HTMLElement): void {
  dialog(root)
    .querySelector("form")!
    .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("createVikunjaBoard (estilo y diálogo completo)", () => {
  it("usa las clases del tema del tablero local y muestra columnas y tareas", async () => {
    const { container, handle } = mount(fakeGateway());
    await flush();

    const root = container.querySelector(".nv-vikunja") as HTMLElement;
    expect(root.classList.contains("necros-home")).toBe(true);
    expect(container.querySelector(".necros-kanban")).not.toBeNull();
    expect(
      Array.from(container.querySelectorAll(".nv-column-heading")).map((n) => n.textContent),
    ).toEqual(["Backlog (1)", "Done (0)"]);
    const card = container.querySelector('[data-nv-vikunja-task="1"]') as HTMLElement;
    expect(card.classList.contains("nv-task")).toBe(true);
    expect(card.textContent).toContain("Primera");
    expect(card.textContent).toContain("Urgente");
    expect(card.textContent).toContain("Vencimiento: 2026-03-01");
    expect(card.querySelector(".nv-priority")?.getAttribute("data-priority")).toBe("high");

    // Panel superior con el mismo markup que el tablero local.
    expect(container.querySelector("header.nv-header h2.nv-heading")?.textContent).toBe("PAIEP");
    expect(
      Array.from(container.querySelectorAll(".nv-header-actions button")).map((b) => b.textContent),
    ).toEqual(["Nueva tarea", "Agregar columna", "Actualizar"]);
    expect(container.querySelector(".nv-vikunja__new")?.classList.contains("nv-primary")).toBe(true);
    // El selector de proyectos vive en el widget, incluso con proyecto fijo.
    expect((container.querySelector(".nv-context-bar") as HTMLElement).hidden).toBe(false);
    expect(
      Array.from(
        container.querySelectorAll<HTMLButtonElement>(
          ".nv-project-tabs button[data-nv-vikunja-project]",
        ),
      ).map((b) => b.textContent),
    ).toEqual(["PAIEP", "Inbox"]);
    expect(
      Array.from(container.querySelectorAll(".nv-filter-bar .nv-toolbar button")).map(
        (b) => b.textContent,
      ),
    ).toEqual(["Urgente (1)", "Atrasada (1)", "Quitar filtros"]);
    expect(container.querySelector(".nv-filter-bar .nv-summary")).not.toBeNull();
    handle.dispose();
  });

  it("los filtros Urgente/Atrasada ocultan tareas y actualizan el resumen", async () => {
    const gateway = fakeGateway({
      listBoard: vi.fn(async () => ({
        viewId: 8,
        buckets: [{ id: 10, title: "Backlog", position: 0 }],
        tasks: [
          task({ id: 1, title: "Urgente y atrasada", priority: 5, due_date: "2026-03-01T00:00:00Z" }),
          task({ id: 2, title: "Normal", priority: 1, due_date: null, position: 1 }),
        ],
      })),
    });
    const { container, handle } = mount(gateway);
    await flush();

    const summary = container.querySelector(".nv-summary") as HTMLElement;
    expect(summary.hidden).toBe(true);

    (container.querySelector(".nv-vikunja__filter-urgent") as HTMLButtonElement).click();
    expect(container.querySelectorAll("[data-nv-vikunja-task]")).toHaveLength(1);
    expect(container.querySelector('[data-nv-vikunja-task="1"]')).not.toBeNull();
    expect(summary.hidden).toBe(false);
    expect(summary.textContent).toBe("1 de 2 tareas");
    expect(
      (container.querySelector(".nv-vikunja__filter-urgent") as HTMLElement).getAttribute("aria-pressed"),
    ).toBe("true");

    (container.querySelector(".nv-vikunja__filter-reset") as HTMLButtonElement).click();
    expect(container.querySelectorAll("[data-nv-vikunja-task]")).toHaveLength(2);
    expect(summary.hidden).toBe(true);
    handle.dispose();
  });

  it("los filtros Urgente/Atrasada excluyen tareas completadas (también en Global)", async () => {
    const tasks = [
      task({
        id: 1,
        title: "Hecha urgente y atrasada",
        priority: 5,
        due_date: "2000-01-01T00:00:00Z",
        done: true,
      }),
      task({ id: 2, title: "Pendiente urgente", priority: 4, due_date: null }),
      task({ id: 3, title: "Pendiente normal", priority: 1, due_date: null, position: 1 }),
    ];
    const gateway = fakeGateway({
      listBoard: vi.fn(async (projectId: string) => ({
        viewId: 8,
        buckets: [{ id: 10, title: "Backlog", position: 0 }],
        tasks: projectId === "7" ? tasks : [],
      })),
    });
    const { container, handle } = mount(gateway);
    await flush();

    const urgent = container.querySelector(".nv-vikunja__filter-urgent") as HTMLButtonElement;
    const overdue = container.querySelector(".nv-vikunja__filter-overdue") as HTMLButtonElement;
    expect(urgent.textContent).toBe("Urgente (1)");
    expect(overdue.textContent).toBe("Atrasada (0)");

    urgent.click();
    expect(
      Array.from(container.querySelectorAll<HTMLElement>("[data-nv-vikunja-task]")).map(
        (node) => node.dataset.nvVikunjaTask,
      ),
    ).toEqual(["2"]);
    (container.querySelector(".nv-vikunja__filter-reset") as HTMLButtonElement).click();

    overdue.click();
    expect(container.querySelectorAll("[data-nv-vikunja-task]")).toHaveLength(0);
    handle.dispose();

    const overview = mount(gateway, { initialView: "global" });
    await flush();
    const overviewUrgent = overview.container.querySelector(
      ".nv-vikunja__filter-urgent",
    ) as HTMLButtonElement;
    expect(overviewUrgent.textContent).toBe("Urgente (1)");
    overviewUrgent.click();
    expect(
      Array.from(
        overview.container.querySelectorAll<HTMLElement>(".nv-today .nv-task-title"),
      ).map((node) => node.textContent),
    ).toEqual(["Pendiente urgente"]);
    overview.handle.dispose();
  });

  it("sin configuración avisa en vez de fallar", async () => {
    const { container, handle } = mount(fakeGateway({ configured: vi.fn(() => false) }));
    await flush();
    expect(container.textContent).toContain("no configurado");
    handle.dispose();
  });

  it("al arrastrar a otra columna llama moveTask y recarga", async () => {
    const gateway = fakeGateway();
    const { container, handle } = mount(gateway);
    await flush();

    const card = container.querySelector('[data-nv-vikunja-task="1"]') as HTMLElement;
    card.dispatchEvent(new Event("dragstart", { bubbles: true }));
    const target = container.querySelector('[data-nv-vikunja-column="1"]') as HTMLElement;
    target.dispatchEvent(new Event("dragover", { bubbles: true, cancelable: true }));
    target.dispatchEvent(new Event("drop", { bubbles: true, cancelable: true }));
    await flush();

    expect(gateway.moveTask).toHaveBeenCalledWith({
      projectId: "7",
      viewId: 8,
      taskId: "1",
      bucketId: 11,
    });
    expect(gateway.listBoard).toHaveBeenCalledTimes(2);
    handle.dispose();
  });

  it("Completar llama updateTask con done invertido", async () => {
    const gateway = fakeGateway();
    const { container, handle } = mount(gateway);
    await flush();

    const toggle = container.querySelector(".nv-completion-toggle") as HTMLButtonElement;
    expect(toggle.textContent).toBe("Completar");
    toggle.click();
    await flush();

    expect(gateway.updateTask).toHaveBeenCalledWith("1", { done: true });
    handle.dispose();
  });

  it("Nueva tarea abre el diálogo completo y crea con todos los campos", async () => {
    const gateway = fakeGateway();
    const { container, handle } = mount(gateway);
    await flush();

    (container.querySelector(".nv-vikunja__new") as HTMLButtonElement).click();
    const modal = dialog(container);
    expect(modal.classList.contains("nv-dialog")).toBe(true);
    expect(modal.querySelector("h2")?.textContent).toBe("Nueva tarea");

    field(modal, "title").value = "Con fecha";
    field(modal, "description").value = "Detalle largo";
    field(modal, "priority").value = "5";
    field(modal, "dueDate").value = "2026-12-31";
    field(modal, "bucket").value = "11";
    submit(container);
    await flush();

    expect(gateway.createTask).toHaveBeenCalledWith("7", {
      title: "Con fecha",
      description: "Detalle largo",
      priority: 5,
      dueDate: "2026-12-31",
      bucketId: 11,
    });
    expect(container.querySelector("[data-nv-vikunja-dialog]")).toBeNull();
    handle.dispose();
  });

  it("el botón de cada columna abre el diálogo con esa columna preseleccionada", async () => {
    const { container, handle } = mount(fakeGateway());
    await flush();

    (container.querySelector('[data-nv-vikunja-add="1"]') as HTMLButtonElement).click();
    expect(field(dialog(container), "bucket").value).toBe("11");
    handle.dispose();
  });

  it("permite crear una tarea en una columna vacía listada por el catálogo", async () => {
    const gateway = fakeGateway({
      listBoard: vi.fn(async () => ({
        viewId: 8,
        buckets: [
          { id: 10, title: "Backlog", position: 0 },
          { id: 12, title: "Vacía", position: 2 },
        ],
        tasks: [task()],
      })),
    });
    const { container, handle } = mount(gateway);
    await flush();

    (container.querySelector(".nv-vikunja__new") as HTMLButtonElement).click();
    const modal = dialog(container);
    const select = field(modal, "bucket") as unknown as HTMLSelectElement;
    expect(Array.from(select.options).map((option) => option.textContent)).toEqual([
      "Backlog",
      "Vacía",
    ]);
    field(modal, "title").value = "En columna vacía";
    select.value = "12";
    submit(container);
    await flush();

    expect(gateway.createTask).toHaveBeenCalledWith("7", {
      title: "En columna vacía",
      description: "",
      priority: 0,
      dueDate: null,
      bucketId: 12,
    });
    handle.dispose();
  });

  it("respeta hideCompleted e initialFilter del config", async () => {
    const gateway = fakeGateway({
      listBoard: vi.fn(async () => ({
        viewId: 8,
        buckets: [{ id: 10, title: "Backlog", position: 0 }],
        tasks: [
          task({ id: 1, title: "Hecha urgente", priority: 5, done: true }),
          task({ id: 2, title: "Atrasada pendiente", priority: 1, due_date: "2000-01-01T00:00:00Z" }),
          task({ id: 3, title: "Normal", priority: 1, due_date: null }),
        ],
      })),
    });
    const hidden = mount(gateway, { config: { hideCompleted: true } });
    await flush();
    expect(
      Array.from(hidden.container.querySelectorAll<HTMLElement>("[data-nv-vikunja-task]")).map(
        (node) => node.dataset.nvVikunjaTask,
      ),
    ).toEqual(["2", "3"]);
    expect(
      (hidden.container.querySelector(".nv-vikunja__filter-urgent") as HTMLElement).textContent,
    ).toBe("Urgente (0)");
    hidden.handle.dispose();

    const overdue = mount(gateway, { config: { initialFilter: "overdue" } });
    await flush();
    expect(
      (overdue.container.querySelector(".nv-vikunja__filter-overdue") as HTMLElement).getAttribute(
        "aria-pressed",
      ),
    ).toBe("true");
    expect(
      Array.from(overdue.container.querySelectorAll<HTMLElement>("[data-nv-vikunja-task]")).map(
        (node) => node.dataset.nvVikunjaTask,
      ),
    ).toEqual(["2"]);
    overdue.handle.dispose();
  });

  it("prefetchea los buckets de todos los proyectos sin romper si falla", async () => {
    const prefetch = vi.fn(async () => {
      throw new Error("sin permiso");
    });
    const gateway = fakeGateway({ prefetchBuckets: prefetch });
    const { container, handle } = mount(gateway, { projectId: null });
    await flush();

    expect(prefetch).toHaveBeenCalledTimes(0);
    await new Promise((resolve) => setTimeout(resolve, 850));
    expect(prefetch).toHaveBeenCalledTimes(1);
    expect(prefetch).toHaveBeenCalledWith(["7", "9"]);
    expect(container.querySelectorAll(".nv-column")).toHaveLength(2);
    handle.dispose();
  });

  it("Agregar columna crea el bucket en la vista y recarga el tablero", async () => {
    let buckets = [
      { id: 10, title: "Backlog", position: 0 },
      { id: 11, title: "Done", position: 1 },
    ];
    const gateway = fakeGateway({
      listBoard: vi.fn(async () => ({ viewId: 8, buckets: [...buckets], tasks: [task()] })),
      createBucket: vi.fn(async (_projectId: string, _viewId: number, title: string, position?: number) => {
        const bucket = { id: 13, title, position: position ?? 0 };
        buckets = [...buckets, bucket];
        return bucket;
      }),
    });
    const { container, handle } = mount(gateway);
    await flush();

    const button = container.querySelector<HTMLButtonElement>("[data-nv-vikunja-add-column]")!;
    expect(button).not.toBeNull();
    expect(button.hidden).toBe(false);
    button.click();
    const modal = container.querySelector<HTMLDialogElement>("[data-nv-vikunja-bucket-dialog]")!;
    expect(modal).not.toBeNull();
    expect(modal.querySelector("h2")?.textContent).toBe("Agregar columna");
    const input = modal.querySelector<HTMLInputElement>('[data-nv-vikunja-bucket-field="title"]')!;
    input.value = "En revisión";
    modal.querySelector("form")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await flush();

    expect(gateway.createBucket).toHaveBeenCalledWith("7", 8, "En revisión", 2);
    expect(container.querySelector("[data-nv-vikunja-bucket-dialog]")).toBeNull();
    expect(
      Array.from(container.querySelectorAll(".nv-column-heading")).map((node) => node.textContent),
    ).toContain("En revisión (0)");
    expect(gateway.listBoard).toHaveBeenCalledTimes(2);
    handle.dispose();
  });

  it("Agregar columna valida nombre vacío y muestra error si la API falla", async () => {
    const gateway = fakeGateway({
      createBucket: vi.fn(async () => {
        throw new Error("sin permiso de buckets");
      }),
    });
    const { container, handle } = mount(gateway);
    await flush();

    (container.querySelector("[data-nv-vikunja-add-column]") as HTMLButtonElement).click();
    const modal = container.querySelector<HTMLDialogElement>("[data-nv-vikunja-bucket-dialog]")!;
    modal.querySelector("form")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await flush();
    expect(gateway.createBucket).not.toHaveBeenCalled();
    expect((modal.querySelector(".nv-error") as HTMLElement).hasAttribute("hidden")).toBe(false);

    const input = modal.querySelector<HTMLInputElement>('[data-nv-vikunja-bucket-field="title"]')!;
    input.value = "Nueva";
    modal.querySelector("form")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await flush();
    expect(gateway.createBucket).toHaveBeenCalledTimes(1);
    expect(modal.querySelector(".nv-error")?.textContent).toContain("sin permiso de buckets");
    expect(container.querySelector("[data-nv-vikunja-bucket-dialog]")).not.toBeNull();
    handle.dispose();
  });

  it("no crea si el título está vacío", async () => {
    const gateway = fakeGateway();
    const { container, handle } = mount(gateway);
    await flush();

    (container.querySelector(".nv-vikunja__new") as HTMLButtonElement).click();
    submit(container);
    await flush();

    expect(gateway.createTask).not.toHaveBeenCalled();
    const error = dialog(container).querySelector(".nv-error") as HTMLElement;
    expect(error.hasAttribute("hidden")).toBe(false);
    handle.dispose();
  });

  it("Editar abre el diálogo precargado y guarda cambios + cambio de columna", async () => {
    const gateway = fakeGateway();
    const { container, handle } = mount(gateway);
    await flush();

    (container.querySelector(".nv-vikunja__edit") as HTMLButtonElement).click();
    const modal = dialog(container);
    expect(modal.querySelector("h2")?.textContent).toBe("Editar tarea");
    expect(field(modal, "title").value).toBe("Primera");
    expect(field(modal, "description").value).toBe("Descripción de la tarea");
    expect(field(modal, "priority").value).toBe("3");
    expect(field(modal, "dueDate").value).toBe("2026-03-01");
    expect(field(modal, "bucket").value).toBe("10");
    expect(field(modal, "done").checked).toBe(false);
    expect(field(modal, "done").getAttribute("role")).toBe("switch");
    expect(field(modal, "done").classList.contains("nv-switch__input")).toBe(true);
    expect(modal.querySelector(".nv-switch .nv-switch__label")?.textContent).toBe("Completada");
    expect(modal.querySelector(".nv-switch__track")).not.toBeNull();

    field(modal, "title").value = "Renombrada";
    field(modal, "bucket").value = "11";
    field(modal, "done").checked = true;
    submit(container);
    await flush();

    expect(gateway.updateTask).toHaveBeenCalledWith("1", {
      title: "Renombrada",
      description: "Descripción de la tarea",
      priority: 3,
      dueDate: "2026-03-01",
      done: true,
    });
    expect(gateway.moveTask).toHaveBeenCalledWith({
      projectId: "7",
      viewId: 8,
      taskId: "1",
      bucketId: 11,
    });
    handle.dispose();
  });

  it("Eliminar pide confirmación y llama deleteTask", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const gateway = fakeGateway();
    const { container, handle } = mount(gateway);
    await flush();

    (container.querySelector(".nv-vikunja__edit") as HTMLButtonElement).click();
    (dialog(container).querySelector(".nv-vikunja__danger") as HTMLButtonElement).click();
    await flush();

    expect(confirm).toHaveBeenCalled();
    expect(gateway.deleteTask).toHaveBeenCalledWith("1");
    confirm.mockRestore();
    handle.dispose();
  });

  it("en modo solo lectura no hay drag, edición, completar ni creación", async () => {
    const gateway = fakeGateway();
    const { container, handle } = mount(gateway, { writes: false });
    await flush();

    const card = container.querySelector('[data-nv-vikunja-task="1"]') as HTMLElement;
    expect(card.draggable).toBe(false);
    expect(card.dataset.dragEnabled).toBe("false");
    expect((container.querySelector(".nv-vikunja__new") as HTMLButtonElement).disabled).toBe(true);
    expect(
      (container.querySelector("[data-nv-vikunja-create-project]") as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(container.querySelector(".nv-summary")?.textContent).toBe("Solo lectura");
    expect((container.querySelector(".nv-summary") as HTMLElement).hidden).toBe(false);
    expect(container.querySelector(".nv-completion-toggle")).toBeNull();
    expect(container.querySelector(".nv-vikunja__edit")).toBeNull();
    expect(container.querySelector("[data-nv-vikunja-add]")).toBeNull();
    expect(
      (container.querySelector("[data-nv-vikunja-add-column]") as HTMLButtonElement).hidden,
    ).toBe(true);
    handle.dispose();
  });

  it("sin projectId muestra tabs de proyectos y cambia de tablero al elegir otro", async () => {
    const gateway = fakeGateway();
    const saveConfig = vi.fn(async (_patch: Record<string, unknown>) => {});
    const { container, handle } = mount(gateway, { projectId: null, saveConfig });
    await flush();

    const contextBar = container.querySelector(".nv-context-bar") as HTMLElement;
    expect(contextBar.hidden).toBe(false);
    const tabs = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        ".nv-project-tabs button[data-nv-vikunja-project]",
      ),
    );
    expect(tabs.map((tab) => tab.textContent)).toEqual(["PAIEP", "Inbox"]);
    expect(tabs[0]!.getAttribute("aria-pressed")).toBe("true");
    expect(tabs[1]!.getAttribute("aria-pressed")).toBe("false");
    expect(tabs[0]!.style.getPropertyValue("--nv-project-color")).toBe("#4a90d9");
    expect(tabs[0]!.dataset.nvProjectColor).toBe("#4a90d9");
    expect(tabs[1]!.style.getPropertyValue("--nv-project-color")).toBe("");
    expect(tabs[1]!.dataset.nvProjectColor).toBeUndefined();
    expect(container.querySelector(".nv-heading")?.textContent).toBe("PAIEP");

    tabs[1]!.click();
    await flush();

    expect(gateway.listBoard).toHaveBeenLastCalledWith("9");
    expect(saveConfig).toHaveBeenCalledWith({ projectId: "9" });
    expect(container.querySelector(".nv-heading")?.textContent).toBe("Inbox");
    expect(container.textContent).toContain("Otra");
    const refreshed = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        ".nv-project-tabs button[data-nv-vikunja-project]",
      ),
    );
    expect(refreshed[0]!.getAttribute("aria-pressed")).toBe("false");
    expect(refreshed[1]!.getAttribute("aria-pressed")).toBe("true");
    expect(refreshed[0]!.style.getPropertyValue("--nv-project-color")).toBe("#4a90d9");
    expect(refreshed[1]!.style.getPropertyValue("--nv-project-color")).toBe("");
    handle.dispose();
  });

  it("las tabs de proyecto exponen --nv-project-color solo si el proyecto tiene color", async () => {
    const gateway = fakeGateway();
    const { container, handle } = mount(gateway, { projectId: null });
    await flush();

    const tabs = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        ".nv-project-tabs button[data-nv-vikunja-project]",
      ),
    );
    expect(tabs).toHaveLength(2);
    expect(tabs[0]!.style.getPropertyValue("--nv-project-color")).toBe("#4a90d9");
    expect(tabs[0]!.dataset.nvProjectColor).toBe("#4a90d9");
    expect(tabs[0]!.getAttribute("aria-pressed")).toBe("true");
    expect(tabs[1]!.style.getPropertyValue("--nv-project-color")).toBe("");
    expect(tabs[1]!.dataset.nvProjectColor).toBeUndefined();
    expect(tabs[1]!.getAttribute("aria-pressed")).toBe("false");

    const addTab = container.querySelector<HTMLButtonElement>(
      "[data-nv-vikunja-create-project]",
    )!;
    expect(addTab.style.getPropertyValue("--nv-project-color")).toBe("");

    tabs[1]!.click();
    await flush();

    const switched = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        ".nv-project-tabs button[data-nv-vikunja-project]",
      ),
    );
    expect(switched[0]!.getAttribute("aria-pressed")).toBe("false");
    expect(switched[0]!.style.getPropertyValue("--nv-project-color")).toBe("#4a90d9");
    expect(switched[1]!.getAttribute("aria-pressed")).toBe("true");
    expect(switched[1]!.style.getPropertyValue("--nv-project-color")).toBe("");
    handle.dispose();
  });

  it("con proyecto fijo en config el selector inline permite cambiar y persiste", async () => {
    const gateway = fakeGateway();
    const saveConfig = vi.fn(async (_patch: Record<string, unknown>) => {});
    const { container, handle } = mount(gateway, { saveConfig });
    await flush();

    const inbox = container.querySelector<HTMLButtonElement>(
      '.nv-project-tabs button[data-nv-vikunja-project="9"]',
    )!;
    expect(inbox).not.toBeNull();
    inbox.click();
    await flush();

    expect(gateway.listBoard).toHaveBeenLastCalledWith("9");
    expect(saveConfig).toHaveBeenCalledWith({ projectId: "9" });
    expect(container.querySelector(".nv-heading")?.textContent).toBe("Inbox");
    handle.dispose();
  });

  it("el + de las tabs crea el proyecto en Vikunja y lo selecciona", async () => {
    const gateway = fakeGateway();
    const saveConfig = vi.fn(async (_patch: Record<string, unknown>) => {});
    const { container, handle } = mount(gateway, { projectId: null, saveConfig });
    await flush();

    (container.querySelector("[data-nv-vikunja-create-project]") as HTMLButtonElement).click();
    const modal = container.querySelector("[data-nv-vikunja-project-dialog]") as HTMLDialogElement;
    expect(modal).not.toBeNull();
    expect(modal.querySelector("h2")?.textContent).toBe("Agregar proyecto");

    const titleInput = modal.querySelector(
      '[data-nv-vikunja-project-field="title"]',
    ) as HTMLInputElement;
    const descInput = modal.querySelector(
      '[data-nv-vikunja-project-field="description"]',
    ) as HTMLTextAreaElement;
    const colorInput = modal.querySelector(
      '[data-nv-vikunja-project-field="color"]',
    ) as HTMLInputElement;
    expect(colorInput.type).toBe("color");
    expect(colorInput.value).toBe("#4a90d9");
    const defaultSwatch = modal.querySelector(
      '[data-nv-project-color="#4a90d9"]',
    ) as HTMLButtonElement;
    expect(defaultSwatch.getAttribute("aria-pressed")).toBe("true");
    const redSwatch = modal.querySelector(
      '[data-nv-project-color="#d94a4a"]',
    ) as HTMLButtonElement;
    redSwatch.click();
    expect(colorInput.value).toBe("#d94a4a");
    expect(redSwatch.getAttribute("aria-pressed")).toBe("true");
    expect(defaultSwatch.getAttribute("aria-pressed")).toBe("false");
    const colorValue = modal.querySelector(".nv-color-picker__value") as HTMLElement;
    expect(colorValue.textContent).toBe("#D94A4A");

    titleInput.value = "Nuevo proyecto";
    descInput.value = "Detalle";
    modal.querySelector("form")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await flush();

    expect(gateway.createProject).toHaveBeenCalledWith({
      title: "Nuevo proyecto",
      description: "Detalle",
      hexColor: "#d94a4a",
    });
    expect(container.querySelector("[data-nv-vikunja-project-dialog]")).toBeNull();
    const tabs = Array.from(
      container.querySelectorAll<HTMLButtonElement>(
        ".nv-project-tabs button[data-nv-vikunja-project]",
      ),
    );
    expect(tabs.map((tab) => tab.textContent)).toEqual(["PAIEP", "Inbox", "Nuevo proyecto"]);
    expect(tabs[2]!.getAttribute("aria-pressed")).toBe("true");
    expect(tabs[2]!.style.getPropertyValue("--nv-project-color")).toBe("");
    expect(tabs[2]!.dataset.nvProjectColor).toBeUndefined();
    expect(gateway.listBoard).toHaveBeenLastCalledWith("12");
    expect(saveConfig).toHaveBeenCalledWith({ projectId: "12" });
    handle.dispose();
  });

  it("crear proyecto no crea si falta el nombre", async () => {
    const gateway = fakeGateway();
    const { container, handle } = mount(gateway);
    await flush();

    (container.querySelector("[data-nv-vikunja-create-project]") as HTMLButtonElement).click();
    const modal = container.querySelector("[data-nv-vikunja-project-dialog]") as HTMLDialogElement;
    modal.querySelector("form")!.dispatchEvent(
      new Event("submit", { bubbles: true, cancelable: true }),
    );
    await flush();

    expect(gateway.createProject).not.toHaveBeenCalled();
    expect((modal.querySelector(".nv-error") as HTMLElement).hasAttribute("hidden")).toBe(false);
    handle.dispose();
  });

  it("muestra la barra de vistas Hoy/Proyecto/Global como el tablero local", async () => {
    const gateway = fakeGateway({
      listBoard: vi.fn(async (projectId: string) => ({
        viewId: 8,
        buckets: [
          { id: 10, title: "Backlog", position: 0 },
          { id: 11, title: "Done", position: 1 },
        ],
        tasks:
          projectId === "7"
            ? [
                task({ id: 1, title: "Atrasada", due_date: "2000-01-01T00:00:00Z" }),
                task({ id: 2, title: "Futura", due_date: "2099-01-01T00:00:00Z", position: 1 }),
                task({ id: 3, title: "Hecha", done: true, due_date: "2000-01-01T00:00:00Z", position: 2 }),
              ]
            : [task({ id: 4, project_id: 9, title: "Sin fecha", due_date: null })],
      })),
    });
    const { container, handle } = mount(gateway);
    await flush();

    const views = Array.from(container.querySelectorAll<HTMLButtonElement>("[data-nv-vikunja-view]"));
    expect(views.map((button) => button.textContent)).toEqual(["Hoy", "Proyecto", "Global"]);
    expect(container.querySelector('[data-nv-vikunja-view="project"]')?.getAttribute("aria-pressed")).toBe("true");
    expect((container.querySelector(".nv-project-tabs") as HTMLElement).hidden).toBe(false);

    views[0]!.click();
    await flush();
    expect(container.querySelector(".nv-heading")?.textContent).toBe("Hoy");
    expect((container.querySelector(".nv-project-tabs") as HTMLElement).hidden).toBe(true);
    expect(container.querySelector('[data-nv-vikunja-view="today"]')?.getAttribute("aria-pressed")).toBe("true");
    // Solo tareas abiertas con vencimiento hoy o anterior.
    expect(Array.from(container.querySelectorAll<HTMLElement>(".nv-today .nv-task-title")).map((n) => n.textContent)).toEqual(["Atrasada"]);
    expect(container.querySelector(".nv-today .nv-task-meta")?.textContent).toContain("PAIEP · Backlog");
    expect(container.querySelector(".nv-today .nv-task-meta")?.textContent).toContain("Vence: 2000-01-01");

    views[2]!.click();
    await flush();
    expect(container.querySelector(".nv-heading")?.textContent).toBe("Global");
    expect(container.querySelectorAll(".nv-today .nv-task")).toHaveLength(4);

    views[1]!.click();
    await flush();
    expect(container.querySelector(".nv-heading")?.textContent).toBe("PAIEP");
    expect((container.querySelector(".nv-project-tabs") as HTMLElement).hidden).toBe(false);
    handle.dispose();
  });

  it("Ver proyecto en la vista Hoy cambia al tablero de ese proyecto", async () => {
    const gateway = fakeGateway({
      listBoard: vi.fn(async (projectId: string) => ({
        viewId: 8,
        buckets: [{ id: 10, title: "Backlog", position: 0 }],
        tasks:
          projectId === "7"
            ? [task({ id: 1, title: "De PAIEP", due_date: "2000-01-01T00:00:00Z" })]
            : [task({ id: 2, project_id: 9, title: "De Inbox", due_date: "2000-01-01T00:00:00Z" })],
      })),
    });
    const { container, handle } = mount(gateway);
    await flush();
    (container.querySelector('[data-nv-vikunja-view="today"]') as HTMLButtonElement).click();
    await flush();

    const open = container.querySelector('[data-nv-vikunja-project="9"] .nv-vikunja__open-project') as HTMLButtonElement;
    open.click();
    await flush();

    expect(container.querySelector(".nv-heading")?.textContent).toBe("Inbox");
    expect(gateway.listBoard).toHaveBeenLastCalledWith("9");
    expect(container.querySelector(".necros-kanban")).not.toBeNull();
    handle.dispose();
  });

  it("oculta una columna y la restaura desde la barra de filtros, persistiendo en config", async () => {
    const gateway = fakeGateway();
    const saveConfig = vi.fn(async (_patch: Record<string, unknown>) => {});
    const { container, handle } = mount(gateway, { saveConfig });
    await flush();

    expect(
      Array.from(container.querySelectorAll(".nv-column-heading")).map((n) => n.textContent),
    ).toEqual(["Backlog (1)", "Done (0)"]);

    (container.querySelector('[data-nv-hide-column="Backlog"]') as HTMLButtonElement).click();
    expect(saveConfig).toHaveBeenCalledWith({ hiddenColumns: ["Backlog"] });
    expect(
      Array.from(container.querySelectorAll(".nv-column-heading")).map((n) => n.textContent),
    ).toEqual(["Done (0)"]);
    expect(
      (container.querySelector(".necros-kanban") as HTMLElement).style.getPropertyValue(
        "--nv-vikunja-cols",
      ),
    ).toBe("1");
    const restore = container.querySelector('[data-nv-show-column="Backlog"]') as HTMLButtonElement;
    expect(restore.textContent).toBe("Mostrar Backlog");

    restore.click();
    expect(saveConfig).toHaveBeenLastCalledWith({ hiddenColumns: [] });
    expect(
      Array.from(container.querySelectorAll(".nv-column-heading")).map((n) => n.textContent),
    ).toEqual(["Backlog (1)", "Done (0)"]);
    handle.dispose();
  });

  it("respeta hiddenColumns de la config inicial (Backlog y Done)", async () => {
    const { container, handle } = mount(fakeGateway(), {
      config: { hiddenColumns: ["Backlog", "Done"] },
    });
    await flush();

    expect(container.querySelectorAll(".nv-column")).toHaveLength(0);
    expect(container.textContent).toContain("Todas las columnas están ocultas.");
    expect(
      Array.from(container.querySelectorAll("[data-nv-show-column]")).map((b) => b.textContent),
    ).toEqual(["Mostrar Backlog", "Mostrar Done"]);
    handle.dispose();
  });

  it("Actualizar recarga el tablero", async () => {
    const gateway = fakeGateway();
    const { container, handle } = mount(gateway);
    await flush();

    (container.querySelector(".nv-vikunja__refresh") as HTMLButtonElement).click();
    await flush();

    expect(gateway.listBoard).toHaveBeenCalledTimes(2);
    handle.dispose();
  });

  it("una respuesta tardía del proyecto A no pisa el tablero del proyecto B", async () => {
    const boardA = deferred<Awaited<ReturnType<VikunjaGateway["listBoard"]>>>();
    const boardB = deferred<Awaited<ReturnType<VikunjaGateway["listBoard"]>>>();
    const gateway = fakeGateway({
      listBoard: vi.fn((projectId: string) => {
        if (projectId === "7") return boardA.promise;
        if (projectId === "9") return boardB.promise;
        return Promise.resolve({ viewId: 8, buckets: [], tasks: [] });
      }),
    });
    const { container, handle } = mount(gateway);
    await flush();

    (
      container.querySelector(
        '.nv-project-tabs button[data-nv-vikunja-project="9"]',
      ) as HTMLButtonElement
    ).click();
    await flush();

    boardB.resolve({
      viewId: 9,
      buckets: [{ id: 10, title: "Backlog", position: 0 }],
      tasks: [task({ id: 2, project_id: 9, title: "De Inbox" })],
    });
    await flush();
    boardA.resolve({
      viewId: 8,
      buckets: [{ id: 10, title: "Backlog", position: 0 }],
      tasks: [task({ id: 1, project_id: 7, title: "De PAIEP" })],
    });
    await flush();

    expect(container.querySelector(".nv-heading")?.textContent).toBe("Inbox");
    expect(container.textContent).toContain("De Inbox");
    expect(container.textContent).not.toContain("De PAIEP");
    expect(
      container
        .querySelector('.nv-project-tabs button[data-nv-vikunja-project="9"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    handle.dispose();
  });

  it("una carga de tablero tardía no pinta el tablero al cambiar a la vista Hoy", async () => {
    const stale = deferred<Awaited<ReturnType<VikunjaGateway["listBoard"]>>>();
    let calls = 0;
    const gateway = fakeGateway({
      listBoard: vi.fn((projectId: string) => {
        calls += 1;
        if (calls === 1) return stale.promise;
        return Promise.resolve({
          viewId: 8,
          buckets: [{ id: 10, title: "Backlog", position: 0 }],
          tasks:
            projectId === "7"
              ? [task({ id: 3, title: "Para hoy", due_date: "2099-01-05T00:00:00Z" })]
              : [],
        });
      }),
    });
    const { container, handle } = mount(gateway, { today: () => "2099-01-10" });
    await flush();

    (container.querySelector('[data-nv-vikunja-view="today"]') as HTMLButtonElement).click();
    await flush();

    expect(container.querySelector(".nv-heading")?.textContent).toBe("Hoy");
    expect(container.querySelector(".nv-today")?.textContent).toContain("Para hoy");

    stale.resolve({
      viewId: 8,
      buckets: [{ id: 10, title: "Backlog", position: 0 }],
      tasks: [task({ id: 1, title: "Tarea vieja de proyecto" })],
    });
    await flush();

    expect(container.querySelector(".nv-heading")?.textContent).toBe("Hoy");
    expect(container.querySelector(".necros-kanban")).toBeNull();
    expect(container.textContent).not.toContain("Tarea vieja de proyecto");
    handle.dispose();
  });

  it("editar una tarea Sin columna sin cambiar la columna no llama moveTask", async () => {
    const gateway = fakeGateway({
      listBoard: vi.fn(async () => ({
        viewId: 8,
        buckets: [
          { id: 10, title: "Backlog", position: 0 },
          { id: 11, title: "Done", position: 1 },
        ],
        tasks: [task({ id: 5, bucket_id: null, title: "Huérfana" })],
      })),
    });
    const { container, handle } = mount(gateway);
    await flush();

    // La columna huérfana no se puede ocultar.
    expect(container.querySelector('[data-nv-hide-column="Sin columna"]')).toBeNull();

    (container.querySelector(".nv-vikunja__edit") as HTMLButtonElement).click();
    const modal = dialog(container);
    const bucket = field(modal, "bucket") as unknown as HTMLSelectElement;
    expect(bucket.value).toBe("");
    expect(Array.from(bucket.options).map((option) => [option.value, option.textContent])).toEqual([
      ["10", "Backlog"],
      ["11", "Done"],
      ["", "Sin columna"],
    ]);
    field(modal, "title").value = "Huérfana renombrada";
    submit(container);
    await flush();

    expect(gateway.updateTask).toHaveBeenCalledWith(
      "5",
      expect.objectContaining({ title: "Huérfana renombrada" }),
    );
    expect(gateway.moveTask).not.toHaveBeenCalled();
    expect(container.querySelector("[data-nv-vikunja-dialog]")).toBeNull();
    handle.dispose();
  });

  it("elegir una columna real al editar una tarea Sin columna llama moveTask", async () => {
    const gateway = fakeGateway({
      listBoard: vi.fn(async () => ({
        viewId: 8,
        buckets: [
          { id: 10, title: "Backlog", position: 0 },
          { id: 11, title: "Done", position: 1 },
        ],
        tasks: [task({ id: 5, bucket_id: 999, title: "Huérfana" })],
      })),
    });
    const { container, handle } = mount(gateway);
    await flush();

    (container.querySelector(".nv-vikunja__edit") as HTMLButtonElement).click();
    const modal = dialog(container);
    expect(field(modal, "bucket").value).toBe("");
    field(modal, "bucket").value = "11";
    submit(container);
    await flush();

    expect(gateway.updateTask).toHaveBeenCalledTimes(1);
    expect(gateway.moveTask).toHaveBeenCalledWith({
      projectId: "7",
      viewId: 8,
      taskId: "5",
      bucketId: 11,
    });
    handle.dispose();
  });

  it("crear una tarea no ofrece la opción Sin columna", async () => {
    const { container, handle } = mount(fakeGateway());
    await flush();

    (container.querySelector(".nv-vikunja__new") as HTMLButtonElement).click();
    const modal = dialog(container);
    const bucket = field(modal, "bucket") as unknown as HTMLSelectElement;
    expect(Array.from(bucket.options).map((option) => option.value)).toEqual(["10", "11"]);
    handle.dispose();
  });

  it("si updateTask funciona pero moveTask falla, el diálogo sigue abierto con error", async () => {
    const gateway = fakeGateway({
      moveTask: vi.fn(async () => {
        throw new Error("500");
      }),
    });
    const { container, handle } = mount(gateway);
    await flush();

    (container.querySelector(".nv-vikunja__edit") as HTMLButtonElement).click();
    const modal = dialog(container);
    field(modal, "bucket").value = "11";
    submit(container);
    await flush();

    expect(gateway.updateTask).toHaveBeenCalledTimes(1);
    expect(gateway.moveTask).toHaveBeenCalledTimes(1);
    const stillOpen = dialog(container);
    const error = stillOpen.querySelector(".nv-error") as HTMLElement;
    expect(error.hasAttribute("hidden")).toBe(false);
    expect(error.textContent).toContain("No se pudo guardar");
    expect((stillOpen.querySelector("button.nv-primary") as HTMLButtonElement).disabled).toBe(false);
    handle.dispose();
  });

  it("usa el today inyectado para Atrasada y la vista Hoy", async () => {
    const gateway = fakeGateway({
      listBoard: vi.fn(async (projectId: string) => ({
        viewId: 8,
        buckets: [{ id: 10, title: "Backlog", position: 0 }],
        tasks:
          projectId === "7"
            ? [
                task({ id: 1, title: "Atrasada", due_date: "2099-01-09T00:00:00Z" }),
                task({ id: 2, title: "Hoy", due_date: "2099-01-10T00:00:00Z", position: 1 }),
                task({ id: 3, title: "Futura", due_date: "2099-01-11T00:00:00Z", position: 2 }),
              ]
            : [],
      })),
    });
    const { container, handle } = mount(gateway, { today: () => "2099-01-10" });
    await flush();

    expect(container.querySelector(".nv-vikunja__filter-overdue")?.textContent).toBe(
      "Atrasada (1)",
    );

    (container.querySelector('[data-nv-vikunja-view="today"]') as HTMLButtonElement).click();
    await flush();
    const titles = Array.from(
      container.querySelectorAll<HTMLElement>(".nv-today .nv-task-title"),
    ).map((node) => node.textContent);
    expect(titles).toEqual(["Atrasada", "Hoy"]);
    handle.dispose();
  });

  it("oculta y restaura la columna Sin columna desde hiddenColumns", async () => {
    const saveConfig = vi.fn(async (_patch: Record<string, unknown>) => {});
    const gateway = fakeGateway({
      listBoard: vi.fn(async () => ({
        viewId: 8,
        buckets: [
          { id: 10, title: "Backlog", position: 0 },
          { id: 11, title: "Done", position: 1 },
        ],
        tasks: [task({ id: 1 }), task({ id: 2, bucket_id: null, title: "Huérfana" })],
      })),
    });
    const { container, handle } = mount(gateway, {
      saveConfig,
      config: { hiddenColumns: ["Sin columna"] },
    });
    await flush();

    expect(
      Array.from(container.querySelectorAll(".nv-column-heading")).map((n) => n.textContent),
    ).toEqual(["Backlog (1)", "Done (0)"]);
    const restore = container.querySelector(
      '[data-nv-show-column="Sin columna"]',
    ) as HTMLButtonElement;
    expect(restore).not.toBeNull();
    expect(restore.textContent).toBe("Mostrar Sin columna");

    restore.click();
    expect(saveConfig).toHaveBeenCalledWith({ hiddenColumns: [] });
    expect(
      Array.from(container.querySelectorAll(".nv-column-heading")).map((n) => n.textContent),
    ).toEqual(["Backlog (1)", "Done (0)", "Sin columna (1)"]);
    handle.dispose();
  });

  it("refresca las tabs de proyectos en cada carga y conserva la selección", async () => {
    let calls = 0;
    const listProjects = vi.fn(async () => {
      calls += 1;
      return calls === 1
        ? [
            { id: 7, title: "PAIEP", hexColor: "#4a90d9" },
            { id: 9, title: "Inbox", hexColor: null },
          ]
        : [
            { id: 7, title: "PAIEP", hexColor: "#4a90d9" },
            { id: 9, title: "Inbox", hexColor: null },
            { id: 12, title: "Nuevo", hexColor: null },
          ];
    });
    const gateway = fakeGateway({ listProjects });
    const { container, handle } = mount(gateway, { projectId: "9" });
    await flush();
    const tabTitles = () =>
      Array.from(
        container.querySelectorAll<HTMLButtonElement>(
          ".nv-project-tabs button[data-nv-vikunja-project]",
        ),
      ).map((tab) => tab.textContent);
    expect(tabTitles()).toEqual(["PAIEP", "Inbox"]);

    handle.refresh();
    await flush();

    expect(listProjects).toHaveBeenCalledTimes(2);
    expect(tabTitles()).toEqual(["PAIEP", "Inbox", "Nuevo"]);
    expect(container.querySelector(".nv-heading")?.textContent).toBe("Inbox");
    expect(gateway.listBoard).toHaveBeenLastCalledWith("9");
    handle.dispose();
  });

  it("si el proyecto seleccionado desaparece al refrescar elige el primero", async () => {
    let calls = 0;
    const listProjects = vi.fn(async () => {
      calls += 1;
      return calls === 1
        ? [
            { id: 7, title: "PAIEP", hexColor: "#4a90d9" },
            { id: 9, title: "Inbox", hexColor: null },
          ]
        : [{ id: 7, title: "PAIEP", hexColor: "#4a90d9" }];
    });
    const gateway = fakeGateway({ listProjects });
    const { container, handle } = mount(gateway, { projectId: "9" });
    await flush();

    handle.refresh();
    await flush();

    expect(container.querySelector(".nv-heading")?.textContent).toBe("PAIEP");
    expect(gateway.listBoard).toHaveBeenLastCalledWith("7");
    handle.dispose();
  });

  it("si falla el refresco de proyectos conserva los existentes y no rompe el tablero", async () => {
    let calls = 0;
    const listProjects = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return [
          { id: 7, title: "PAIEP", hexColor: "#4a90d9" },
          { id: 9, title: "Inbox", hexColor: null },
        ];
      }
      throw new Error("sin red");
    });
    const gateway = fakeGateway({ listProjects });
    const { container, handle } = mount(gateway, { projectId: "9" });
    await flush();

    handle.refresh();
    await flush();

    expect(
      Array.from(
        container.querySelectorAll<HTMLButtonElement>(
          ".nv-project-tabs button[data-nv-vikunja-project]",
        ),
      ).map((tab) => tab.textContent),
    ).toEqual(["PAIEP", "Inbox"]);
    expect(container.querySelector(".nv-heading")?.textContent).toBe("Inbox");
    expect(container.textContent).toContain("Otra");
    expect(container.querySelector(".nv-error")).toBeNull();
    handle.dispose();
  });

  it("respeta initialView today al arrancar", async () => {
    const gateway = fakeGateway({
      listBoard: vi.fn(async (projectId: string) => ({
        viewId: 8,
        buckets: [{ id: 10, title: "Backlog", position: 0 }],
        tasks:
          projectId === "7"
            ? [task({ id: 1, title: "Hoy", due_date: "2099-01-10T00:00:00Z" })]
            : [],
      })),
    });
    const { container, handle } = mount(gateway, {
      initialView: "today",
      today: () => "2099-01-10",
    });
    await flush();

    expect(container.querySelector(".nv-heading")?.textContent).toBe("Hoy");
    expect(
      container.querySelector('[data-nv-vikunja-view="today"]')?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(container.querySelector(".necros-kanban")).toBeNull();
    expect(container.querySelector(".nv-today")?.textContent).toContain("Hoy");
    handle.dispose();
  });

  it("respeta initialView global al arrancar", async () => {
    const { container, handle } = mount(fakeGateway(), { initialView: "global" });
    await flush();

    expect(container.querySelector(".nv-heading")?.textContent).toBe("Global");
    expect(
      container.querySelector('[data-nv-vikunja-view="global"]')?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(container.querySelectorAll(".nv-today .nv-task")).toHaveLength(2);
    handle.dispose();
  });

  it("avisa si saveConfig falla sin romper el tablero", async () => {
    const saveConfig = vi.fn(async (_patch: Record<string, unknown>) => {
      throw new Error("disco lleno");
    });
    const onError = vi.fn();
    const { container, handle } = mount(fakeGateway(), { saveConfig, onError });
    await flush();

    (container.querySelector('[data-nv-hide-column="Backlog"]') as HTMLButtonElement).click();
    await flush();

    expect(onError).toHaveBeenCalledTimes(1);
    const message = onError.mock.calls[0]![0] as Error;
    expect(message.message).toContain("No se pudo guardar la configuración");
    expect(message.message).toContain("disco lleno");
    expect(container.querySelector('[data-nv-hide-column="Backlog"]')).toBeNull();
    expect(container.querySelector('[data-nv-show-column="Backlog"]')).not.toBeNull();
    handle.dispose();
  });

  it("con projectId guardado pide el tablero en paralelo con los proyectos (020)", async () => {
    const projectsGate = deferred<
      Awaited<ReturnType<VikunjaGateway["listProjects"]>>
    >();
    const listProjects = vi.fn(() => projectsGate.promise);
    const gateway = fakeGateway({ listProjects });
    const { container, handle } = mount(gateway, { projectId: "7" });
    await flush();

    // Sin esperar a que resuelva listProjects: el tablero ya se pidió.
    expect(gateway.listBoard).toHaveBeenCalledTimes(1);
    expect(gateway.listBoard).toHaveBeenCalledWith("7");

    projectsGate.resolve([
      { id: 7, title: "PAIEP", hexColor: "#4a90d9" },
      { id: 9, title: "Inbox", hexColor: null },
    ]);
    await flush();

    expect(container.querySelector('.nv-vikunja__board .nv-column')).not.toBeNull();
    handle.dispose();
  });
});
