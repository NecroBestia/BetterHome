// Preferencias del mountHome vendorizado y mapeo del adaptador Obsidian.

import { webcrypto } from "node:crypto";
import { Component } from "obsidian";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createTaskIndex, mountHome, readProjectRegistry } from "../../src/tasks/runtime.js";
import { ObsidianTaskRuntime } from "../../src/infrastructure/obsidian/task-runtime";
import { DEMO_PROJECT, REGISTRY, TASKS_PATH, activeListenerCount, makeFakeVault } from "./fake-task-vault";

beforeAll(() => {
  if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, "crypto", { configurable: true, value: webcrypto });
  }
});

type AppMock = { loadLocalStorage: ReturnType<typeof vi.fn>; saveLocalStorage: ReturnType<typeof vi.fn> };

function makeApp(): AppMock {
  return { loadLocalStorage: vi.fn(() => null), saveLocalStorage: vi.fn() };
}

function mountDeps() {
  const vault = makeFakeVault();
  const index = createTaskIndex({ vault, registry: REGISTRY });
  const app = makeApp();
  const container = document.createElement("div");
  document.body.append(container);
  return { vault, index, app, container };
}

function viewButton(container: HTMLElement, label: string): HTMLButtonElement {
  const nav = container.querySelector('[aria-label="Vista de tareas"]');
  const found = Array.from(nav?.querySelectorAll("button") ?? []).find((button) => button.textContent === label);
  if (!found) throw new Error(`No view button: ${label}`);
  return found as HTMLButtonElement;
}

function clean(container: HTMLElement, index: { dispose(): void }): void {
  container.remove();
  index.dispose();
}

class TestComponent extends Component {
  readonly registered: (() => void)[] = [];
  register(callback: () => void): void {
    this.registered.push(callback);
  }
}

function makeRuntime() {
  const vault = makeFakeVault();
  vault.set("tasks/demo/Kanban.md", "---\ntype: kanban_view\n---\n");
  const app = makeApp();
  const component = new TestComponent();
  const container = document.createElement("div");
  document.body.append(container);
  const runtime = new ObsidianTaskRuntime({
    app,
    vault,
    component,
    registryFrontmatter: { projects: [DEMO_PROJECT] },
    vaultPaths: [...vault.files.keys(), DEMO_PROJECT.root],
  });
  return { vault, app, component, container, runtime };
}

describe("mountHome preferences", () => {
  it("persistPreferences false no lee ni escribe localStorage", async () => {
    const { index, app, container } = mountDeps();
    const dispose = mountHome({
      container,
      app,
      index,
      state: { persistPreferences: false, initialView: "global" },
    });
    await index.refresh();

    expect(app.loadLocalStorage).not.toHaveBeenCalled();
    viewButton(container, "Hoy").click();
    expect(app.saveLocalStorage).not.toHaveBeenCalled();

    dispose();
    clean(container, index);
  });

  it("preferencesKey elige la clave de localStorage", async () => {
    const { index, app, container } = mountDeps();
    const dispose = mountHome({
      container,
      app,
      index,
      state: { preferencesKey: "nv:widget:abc", initialView: "global" },
    });
    await index.refresh();

    expect(app.loadLocalStorage).toHaveBeenCalledWith("nv:widget:abc");
    viewButton(container, "Hoy").click();
    expect(app.saveLocalStorage).toHaveBeenCalledWith(
      "nv:widget:abc",
      expect.objectContaining({ view: "today" }),
    );

    dispose();
    clean(container, index);
  });

  it("initialView se respeta aunque localStorage tenga otra vista", async () => {
    const { index, app, container } = mountDeps();
    app.loadLocalStorage.mockReturnValue({ view: "today", project_id: null, urgent: false, overdue: false });
    const dispose = mountHome({ container, app, index, state: { initialView: "global" } });
    await index.refresh();

    expect(viewButton(container, "Global").getAttribute("aria-pressed")).toBe("true");
    expect(viewButton(container, "Hoy").getAttribute("aria-pressed")).toBe("false");
    expect(container.querySelector(".nv-heading")?.textContent).toBe("Global");

    dispose();
    clean(container, index);
  });

  it("aplica initialFilter, hideCompleted, hiddenColumns y los resetea al cambiar de vista", async () => {
    const { index, container } = mountDeps();
    const hiddenChanges: string[][] = [];
    const dispose = mountHome({
      container,
      app: makeApp(),
      index,
      state: {
        project_id: "demo",
        initialView: "project",
        initialFilter: "all",
        hideCompleted: true,
        hiddenColumns: ["Listas"],
        onHiddenColumnsChange: (columns) => hiddenChanges.push(columns),
      },
    });
    await index.refresh();

    expect(container.querySelector('.nv-column[data-status="Ready"]')).toBeNull();
    const show = container.querySelector<HTMLButtonElement>('[data-nv-show-column="Listas"]');
    expect(show).not.toBeNull();
    show!.click();
    expect(container.querySelector('.nv-column[data-status="Ready"]')).not.toBeNull();
    expect(hiddenChanges).toEqual([[]]);

    const urgent = Array.from(container.querySelectorAll("button")).find((button) =>
      button.textContent?.startsWith("Urgente"),
    ) as HTMLButtonElement;
    urgent.click();
    expect(urgent.getAttribute("aria-pressed")).toBe("true");

    viewButton(container, "Global").click();
    expect(urgent.getAttribute("aria-pressed")).toBe("false");

    dispose();
    clean(container, index);
  });

  it("oculta tareas completadas y respeta el filtro inicial", async () => {
    const line = (id: string, check: string, status: string, title: string, extra = "") =>
      `- [${check}] [task_id:: nv-00000000-0000-4000-8000-${id}] [project_id:: demo] [task_status:: ${status}] ${title}${extra}`;
    const vault = makeFakeVault();
    vault.set(DEMO_PROJECT.kanban_path, "---\ntype: kanban_view\n---\n");
    vault.set(
      TASKS_PATH,
      [
        line("000000000011", " ", "To do", "Normal"),
        line(
          "000000000012",
          " ",
          "Doing",
          "Urgente vencida",
          " [priority:: high] [deadline:: 2020-01-01]",
        ),
        line(
          "000000000013",
          "x",
          "Done",
          "Hecha",
          " [priority:: low] [completed:: 2026-11-19T20:19:22-03:00]",
        ),
      ].join("\n") + "\n",
    );
    const runtime = new ObsidianTaskRuntime({
      app: makeApp(),
      vault,
      component: new TestComponent(),
      registryFrontmatter: { projects: [DEMO_PROJECT] },
      vaultPaths: [...vault.files.keys(), DEMO_PROJECT.root],
    });
    const container2 = document.createElement("div");
    document.body.append(container2);
    const handle = runtime.createBoard({
      container: container2,
      projectId: "demo",
      view: "project",
      writes: false,
      initialView: "project",
      initialFilter: "overdue",
      hideCompleted: true,
      hiddenColumns: ["Completadas"],
    });
    await vi.waitFor(() =>
      expect(container2.querySelector(".necros-kanban")).not.toBeNull(),
    );
    await vi.waitFor(() =>
      expect(container2.querySelector(".nv-task-title")?.textContent).toBe("Urgente vencida"),
    );

    expect(
      Array.from(container2.querySelectorAll<HTMLElement>(".nv-task-title")).map(
        (node) => node.textContent,
      ),
    ).toEqual(["Urgente vencida"]);
    expect(container2.querySelector('.nv-column[data-status="Done"]')).toBeNull();
    expect(
      container2
        .querySelector<HTMLButtonElement>(".nv-filter-bar button")
        ?.textContent,
    ).toBe("Urgente (1)");

    handle.dispose();
    runtime.dispose();
    container2.remove();
  });

  it("crea un proyecto local desde el diálogo con color y avisa al adaptador", async () => {
    const { container, runtime } = makeRuntime();
    const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    const originalShow = proto.showModal;
    const originalClose = proto.close;
    proto.showModal = function (this: HTMLElement) {
      this.setAttribute("open", "");
    };
    proto.close = function (this: HTMLElement) {
      this.removeAttribute("open");
    };
    try {
      const createProject = vi.fn(async (input: { title: string; root: string; color?: string | null }) => ({
        project_id: "nuevo",
        title: input.title,
        root: input.root,
        tasks_path: `${input.root}/Tasks.md`,
        kanban_path: `${input.root}/Kanban.md`,
        color: input.color ?? "#000000",
      }));
      const onProjectCreated = vi.fn();
      const handle = runtime.createBoard({
        container,
        projectId: "demo",
        view: "project",
        writes: true,
        initialView: "project",
        createProject,
        onProjectCreated,
      });
      const add = Array.from(container.querySelectorAll("button")).find(
        (button) => button.textContent === "Agregar proyecto",
      ) as HTMLButtonElement;
      await vi.waitFor(() => expect(add.disabled).toBe(false));
      add.click();

      const dialog = container.querySelector("dialog")!;
      expect(dialog.textContent).toContain("Color");
      const title = dialog.querySelector<HTMLInputElement>('input[name="title"]')!;
      title.value = "Nuevo";
      const swatch = dialog.querySelector<HTMLButtonElement>(
        '[data-nv-project-color="#a84ad9"]',
      )!;
      swatch.click();
      dialog.querySelector("form")!.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );

      await vi.waitFor(() => expect(createProject).toHaveBeenCalledTimes(1));
      expect(createProject).toHaveBeenCalledWith({
        title: "Nuevo",
        root: "01. Proyectos",
        color: "#a84ad9",
      });
      await vi.waitFor(() => expect(onProjectCreated).toHaveBeenCalledTimes(1));
      expect(onProjectCreated).toHaveBeenCalledWith(
        expect.objectContaining({ ok: true, project_id: "nuevo" }),
      );
      handle.dispose();
    } finally {
      if (originalShow === undefined) delete proto.showModal;
      else proto.showModal = originalShow;
      if (originalClose === undefined) delete proto.close;
      else proto.close = originalClose;
    }
  });

  it("con onRequestCreateProject el botón Agregar proyecto delega en el hook sin diálogo embebido", async () => {
    const { vault, container, runtime } = makeRuntime();
    const hook = vi.fn();
    const handle = runtime.createBoard({
      container,
      projectId: "demo",
      view: "project",
      writes: true,
      onRequestCreateProject: hook,
    });
    const add = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Agregar proyecto",
    ) as HTMLButtonElement;
    await vi.waitFor(() => expect(add.disabled).toBe(false));
    add.click();

    expect(hook).toHaveBeenCalledTimes(1);
    expect(container.querySelector("dialog")).toBeNull();
    handle.dispose();
    runtime.dispose();
    container.remove();
    expect(activeListenerCount(vault)).toBe(0);
  });

  it("readProjectRegistry acepta color opcional de proyecto y rechaza inválidos", () => {
    const vault = makeFakeVault();
    vault.set(DEMO_PROJECT.kanban_path, "---\ntype: kanban_view\n---\n");
    const paths = [...vault.files.keys(), DEMO_PROJECT.root];
    const ok = readProjectRegistry(
      { projects: [{ ...DEMO_PROJECT, color: "#aabbcc" }] },
      paths,
    );
    expect(ok.diagnostics).toEqual([]);
    expect(ok.projects[0]).toMatchObject({ project_id: "demo", color: "#aabbcc" });

    const bad = readProjectRegistry(
      { projects: [{ ...DEMO_PROJECT, color: "violeta" }] },
      paths,
    );
    expect(bad.projects).toEqual([]);
    expect(bad.diagnostics.map((row) => row.code)).toContain("INVALID_PROJECT_RECORD");
  });

  it("readProjectRegistry permite root compartido y diagnostica destinos repetidos", () => {
    const vault = makeFakeVault();
    const sandbox = {
      project_id: "sandbox",
      title: "Sandbox",
      root: "01. Proyectos",
      tasks_path: "01. Proyectos/Tasks.md",
      kanban_path: "01. Proyectos/Kanban.md",
    };
    const ola = {
      project_id: "ola",
      title: "Ola",
      root: "01. Proyectos",
      tasks_path: "01. Proyectos/Ola/Tasks.md",
      kanban_path: "01. Proyectos/Ola/Kanban.md",
    };
    for (const path of [
      sandbox.tasks_path,
      sandbox.kanban_path,
      ola.tasks_path,
      ola.kanban_path,
    ]) {
      vault.set(path, path.endsWith("Tasks.md") ? "" : "---\ntype: kanban_view\n---\n");
    }
    const paths = [...vault.files.keys(), "01. Proyectos", "01. Proyectos/Ola"];

    const ok = readProjectRegistry({ projects: [sandbox, ola] }, paths);
    expect(ok.diagnostics).toEqual([]);
    expect(ok.projects.map((project) => project.project_id)).toEqual(["sandbox", "ola"]);

    const clash = readProjectRegistry(
      {
        projects: [
          sandbox,
          { ...ola, tasks_path: sandbox.tasks_path, kanban_path: ola.kanban_path },
        ],
      },
      paths,
    );
    expect(clash.projects).toEqual([]);
    expect(clash.diagnostics.map((row) => row.code)).toEqual([
      "PROJECT_DESTINATION_COLLISION",
      "PROJECT_DESTINATION_COLLISION",
    ]);
  });
});

describe("ObsidianTaskRuntime", () => {
  it("no lee el registro en el constructor (arranque perezoso)", () => {
    const vaultPaths = vi.fn(() => ["tasks/demo"]);
    const runtime = new ObsidianTaskRuntime({
      app: makeApp(),
      vault: makeFakeVault(),
      registryFrontmatter: { projects: [DEMO_PROJECT] },
      vaultPaths,
    });
    expect(vaultPaths).not.toHaveBeenCalled();
    runtime.diagnostics();
    expect(vaultPaths).toHaveBeenCalledTimes(1);
    runtime.dispose();
  });

  it("createBoard arma registry, scanPaths, writes, projectId y preferencesKey", async () => {
    const { vault, app, container, runtime } = makeRuntime();
    const handle = runtime.createBoard({
      container,
      projectId: "demo",
      view: "project",
      scanPaths: [TASKS_PATH],
      writes: true,
      preferencesKey: "nv:widget:board-1",
      persistPreferences: true,
      initialView: "project",
    });
    await vi.waitFor(() => expect(container.querySelector(".nv-completion-toggle")).not.toBeNull());

    expect(vault.reads).toEqual([TASKS_PATH]);
    expect(container.querySelector('[aria-label="Proyectos registrados"] [aria-pressed="true"]')?.textContent).toBe("Demo");
    expect(container.querySelector(".nv-completion-toggle")?.hasAttribute("disabled")).toBe(false);

    viewButton(container, "Hoy").click();
    expect(app.saveLocalStorage).toHaveBeenCalledWith(
      "nv:widget:board-1",
      expect.objectContaining({ view: "today", project_id: "demo" }),
    );

    expect(runtime.diagnostics()).toEqual([]);
    handle.dispose();
    container.remove();
  });

  it("createBoard con proyectos que comparten root muestra ambos tableros e indexa sus tareas", async () => {
    const vault = makeFakeVault();
    const sandbox = {
      project_id: "sandbox",
      title: "Sandbox",
      root: "01. Proyectos",
      tasks_path: "01. Proyectos/Tasks.md",
      kanban_path: "01. Proyectos/Kanban.md",
    };
    const ola = {
      project_id: "ola",
      title: "Ola",
      root: "01. Proyectos",
      tasks_path: "01. Proyectos/Ola/Tasks.md",
      kanban_path: "01. Proyectos/Ola/Kanban.md",
    };
    const taskLine = (id: string, project: string, title: string) =>
      `- [ ] [task_id:: nv-00000000-0000-4000-8000-${id}] [project_id:: ${project}] [task_status:: To do] ${title}\n`;
    vault.set(sandbox.kanban_path, "---\ntype: kanban_view\n---\n");
    vault.set(ola.kanban_path, "---\ntype: kanban_view\n---\n");
    vault.set(sandbox.tasks_path, taskLine("000000000101", "sandbox", "Tarea sandbox"));
    vault.set(ola.tasks_path, taskLine("000000000102", "ola", "Tarea ola"));
    const container = document.createElement("div");
    document.body.append(container);
    const runtime = new ObsidianTaskRuntime({
      app: makeApp(),
      vault,
      component: new TestComponent(),
      registryFrontmatter: { projects: [sandbox, ola] },
      vaultPaths: [...vault.files.keys(), "01. Proyectos", "01. Proyectos/Ola"],
    });
    const handle = runtime.createBoard({
      container,
      projectId: "ola",
      view: "project",
      writes: false,
      initialView: "project",
    });
    await vi.waitFor(() =>
      expect(container.querySelectorAll("[data-nv-project-tab]").length).toBe(2),
    );
    const tabs = Array.from(
      container.querySelectorAll<HTMLButtonElement>("[data-nv-project-tab]"),
    );
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Sandbox", "Ola"]);
    expect(tabs[1]!.getAttribute("aria-pressed")).toBe("true");
    await vi.waitFor(() =>
      expect(container.querySelector(".nv-task")?.textContent).toContain("Tarea ola"),
    );
    expect(runtime.diagnostics()).toEqual([]);
    handle.dispose();
    runtime.dispose();
    container.remove();
    document.body.replaceChildren();
  });

  it("createBoard respeta view/initialView sin projectId", async () => {
    const { container, runtime } = makeRuntime();
    const handle = runtime.createBoard({
      container,
      projectId: null,
      view: "today",
      scanPaths: [TASKS_PATH],
      writes: false,
      initialView: "global",
    });
    await vi.waitFor(() => expect(container.querySelector(".nv-completion-toggle")).not.toBeNull());
    expect(viewButton(container, "Global").getAttribute("aria-pressed")).toBe("true");

    expect(viewButton(container, "Hoy").getAttribute("aria-pressed")).toBe("false");
    expect(container.querySelector(".nv-completion-toggle")?.hasAttribute("disabled")).toBe(true);
    handle.dispose();
    container.remove();
  });

  it("dispose limpia el DOM y las suscripciones", async () => {
    const { vault, container, runtime } = makeRuntime();
    const handle = runtime.createBoard({
      container,
      projectId: null,
      view: "today",
      writes: false,
    });
    await vi.waitFor(() => expect(container.querySelector(".necros-home")).not.toBeNull());
    expect(activeListenerCount(vault)).toBe(4);

    handle.dispose();
    expect(container.querySelector(".necros-home")).toBeNull();
    expect(activeListenerCount(vault)).toBe(0);

    runtime.dispose();
    container.remove();
  });

  it("sin proyectos en el registro el board no escanea el vault", async () => {
    const vault = makeFakeVault();
    const runtime = new ObsidianTaskRuntime({
      app: makeApp(),
      vault,
      registryFrontmatter: { projects: [] },
      vaultPaths: [...vault.files.keys()],
    });
    const container = document.createElement("div");
    document.body.append(container);
    const handle = runtime.createBoard({
      container,
      projectId: null,
      view: "today",
      writes: false,
    });
    await vi.waitFor(() => expect(container.querySelector(".necros-home")).not.toBeNull());
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(vault.reads).toEqual([]);

    handle.dispose();
    runtime.dispose();
    container.remove();
  });

  it("cada board crea su propio Component y lo descarga al disponer", async () => {
    const proto = Component.prototype as unknown as Record<string, unknown>;
    const originalLoad = proto.load;
    const originalUnload = proto.unload;
    const load = vi.fn();
    const unload = vi.fn();
    proto.load = load;
    proto.unload = unload;
    try {
      const { vault, container, runtime } = makeRuntime();
      const handle = runtime.createBoard({
        container,
        projectId: null,
        view: "today",
        writes: false,
      });
      await vi.waitFor(() => expect(container.querySelector(".necros-home")).not.toBeNull());
      expect(load).toHaveBeenCalledTimes(1);

      handle.dispose();
      expect(unload).toHaveBeenCalledTimes(1);
      expect(activeListenerCount(vault)).toBe(0);
      runtime.dispose();
      container.remove();
    } finally {
      if (originalLoad === undefined) delete proto.load;
      else proto.load = originalLoad;
      if (originalUnload === undefined) delete proto.unload;
      else proto.unload = originalUnload;
    }
  });

  it("diagnostics relee el registro en cada llamada", () => {
    const vault = makeFakeVault();
    let frontmatter: Record<string, unknown> = { projects: [DEMO_PROJECT] };
    const runtime = new ObsidianTaskRuntime({
      app: makeApp(),
      vault,
      registryFrontmatter: () => frontmatter,
      vaultPaths: [
        ...vault.files.keys(),
        DEMO_PROJECT.root,
        DEMO_PROJECT.kanban_path,
      ],
    });
    expect(runtime.diagnostics()).toEqual([]);

    frontmatter = {
      projects: [{ ...DEMO_PROJECT, tasks_path: "tasks/demo/Missing.md" }],
    };
    expect(runtime.diagnostics().map((row) => row.code)).toContain(
      "PROJECT_PATH_MISSING",
    );
    runtime.dispose();
  });
});

describe("ObsidianTaskRuntime archivo fuente directo", () => {
  function runtimeFor(vault: ReturnType<typeof makeFakeVault>) {
    const container = document.createElement("div");
    document.body.append(container);
    const runtime = new ObsidianTaskRuntime({
      app: makeApp(),
      vault,
      component: new TestComponent(),
      registryFrontmatter: { projects: [] },
      vaultPaths: [...vault.files.keys()],
    });
    return { runtime, container };
  }

  it("lee el archivo elegido sin registro ni crear archivos, con todos sus project_id", async () => {
    const vault = makeFakeVault();
    const sourceFile = "Tablero/Mi.md";
    vault.set(
      sourceFile,
      [
        "- [ ] [task_id:: nv-00000000-0000-4000-8000-000000000101] [project_id:: alfa] [task_status:: To do] Tarea A",
        "- [ ] [task_id:: nv-00000000-0000-4000-8000-000000000102] [project_id:: beta] [task_status:: Doing] Tarea B",
      ].join("\n") + "\n",
    );
    const before = [...vault.files.keys()];
    const { runtime, container } = runtimeFor(vault);
    const handle = runtime.createBoard({
      container,
      view: "global",
      writes: false,
      sourceFile,
    });

    await vi.waitFor(() => {
      expect(container.querySelectorAll(".nv-task-title").length).toBe(2);
    });
    const titles = Array.from(container.querySelectorAll(".nv-task-title")).map(
      (node) => node.textContent,
    );
    expect(titles).toEqual(["Tarea A", "Tarea B"]);
    const tabs = Array.from(container.querySelectorAll("[data-nv-project-tab]")).map(
      (node) => node.textContent,
    );
    expect(tabs).toEqual(["Mi · alfa", "Mi · beta"]);
    expect(runtime.diagnostics().filter((row) => row.code === "UNKNOWN_PROJECT_ID")).toEqual([]);
    expect([...vault.files.keys()]).toEqual(before);

    handle.dispose();
    runtime.dispose();
    container.remove();
    expect(activeListenerCount(vault)).toBe(0);
  });

  it("archivo vacío deriva un proyecto del nombre y habilita Nueva tarea con escritura", async () => {
    const vault = makeFakeVault();
    vault.set("Tablero/Vacio.md", "# Tareas\n");
    const { runtime, container } = runtimeFor(vault);
    const handle = runtime.createBoard({
      container,
      view: "today",
      writes: true,
      sourceFile: "Tablero/Vacio.md",
    });

    await vi.waitFor(() => {
      expect(container.querySelector(".necros-home")).not.toBeNull();
      expect(
        Array.from(container.querySelectorAll("[data-nv-project-tab]")).map(
          (node) => node.textContent,
        ),
      ).toEqual(["Vacio"]);
    });
    const create = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Nueva tarea",
    ) as HTMLButtonElement;
    await vi.waitFor(() => expect(create.disabled).toBe(false));

    handle.dispose();
    runtime.dispose();
    container.remove();
  });

  it("vista project sin projectId selecciona el primer proyecto virtual del archivo", async () => {
    const vault = makeFakeVault();
    const sourceFile = "Tablero/Mi.md";
    vault.set(
      sourceFile,
      [
        "- [ ] [task_id:: nv-00000000-0000-4000-8000-000000000301] [project_id:: alfa] [task_status:: To do] Tarea A",
        "- [ ] [task_id:: nv-00000000-0000-4000-8000-000000000302] [project_id:: beta] [task_status:: To do] Tarea B",
      ].join("\n") + "\n",
    );
    const { runtime, container } = runtimeFor(vault);
    const handle = runtime.createBoard({
      container,
      view: "project",
      writes: false,
      sourceFile,
    });

    await vi.waitFor(() => {
      expect(container.querySelectorAll(".nv-task-title").length).toBe(1);
    });
    expect(container.querySelector(".nv-task-title")?.textContent).toBe("Tarea A");
    expect(
      container
        .querySelector('[data-nv-project-tab="alfa"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");

    handle.dispose();
    runtime.dispose();
    container.remove();
  });

  it("archivo vacío con escritura: Nueva tarea escribe en el archivo elegido", async () => {
    const vault = makeFakeVault();
    const sourceFile = "Tablero/Vacio.md";
    vault.set(sourceFile, "# Tareas\n");
    const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
    const originalShow = proto.showModal;
    const originalClose = proto.close;
    proto.showModal = function (this: HTMLElement) {
      this.setAttribute("open", "");
    };
    proto.close = function (this: HTMLElement) {
      this.removeAttribute("open");
    };
    try {
      const { runtime, container } = runtimeFor(vault);
      const handle = runtime.createBoard({
        container,
        view: "today",
        writes: true,
        sourceFile,
      });
      const create = await vi.waitFor(() => {
        const button = Array.from(container.querySelectorAll("button")).find(
          (candidate) => candidate.textContent === "Nueva tarea",
        ) as HTMLButtonElement;
        expect(button.disabled).toBe(false);
        return button;
      });
      create.click();
      const dialog = container.querySelector("dialog")!;
      expect(dialog).not.toBeNull();
      const title = dialog.querySelector<HTMLInputElement>('input[name="title"]')!;
      title.value = "Nueva directa";
      const projectSelect = dialog.querySelector<HTMLSelectElement>(
        'select[name="project_id"]',
      )!;
      expect(projectSelect.value).toBe("vacio");
      dialog
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

      await vi.waitFor(() => {
        expect(vault.files.get(sourceFile)?.content).toContain("Nueva directa");
      });
      expect(vault.files.get(sourceFile)?.content).toContain("[project_id:: vacio]");

      handle.dispose();
      runtime.dispose();
      container.remove();
    } finally {
      if (originalShow === undefined) delete proto.showModal;
      else proto.showModal = originalShow;
      if (originalClose === undefined) delete proto.close;
      else proto.close = originalClose;
    }
  });

  it("dispose antes de que resuelva la lectura no monta ni deja listeners", async () => {
    const vault = makeFakeVault();
    vault.set("Tablero/Lento.md", "# Tareas\n");
    let resolveRead!: (value: string) => void;
    vault.read = () =>
      new Promise((resolve) => {
        resolveRead = resolve;
      });
    const before = activeListenerCount(vault);
    const { runtime, container } = runtimeFor(vault);
    const handle = runtime.createBoard({
      container,
      view: "today",
      writes: false,
      sourceFile: "Tablero/Lento.md",
    });
    handle.dispose();
    resolveRead("# Tareas\n");
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(container.querySelector(".necros-home")).toBeNull();
    expect(activeListenerCount(vault)).toBe(before);
    runtime.dispose();
    container.remove();
  });

  it("archivo inexistente muestra error legible en el contenedor", async () => {
    const vault = makeFakeVault();
    const { runtime, container } = runtimeFor(vault);
    const handle = runtime.createBoard({
      container,
      view: "today",
      writes: false,
      sourceFile: "Tablero/NoExiste.md",
    });

    await vi.waitFor(() => {
      expect(container.textContent).toContain("No se pudo leer el archivo de tareas");
    });
    handle.dispose();
    runtime.dispose();
    container.remove();
  });
});
