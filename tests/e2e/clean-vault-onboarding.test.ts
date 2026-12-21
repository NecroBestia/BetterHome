// E2E de onboarding: plugin compuesto real sobre un vault vacío (FakeApp +
// jsdom). Cubre el arranque sin layout.json ni datos legacy, sin Daily Notes
// core y sin Vikunja, y los 10 widgets del catálogo con su config por defecto.

import { webcrypto } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { App, CachedMetadata, Plugin, WorkspaceLeaf } from "obsidian";
import { compose, type Container } from "../../src/composition/container";
import { LAYOUT_PATH } from "../../src/infrastructure/obsidian/layout-repository";
import { HomeView } from "../../src/presentation/home-view";
import { WidgetSettingsModal } from "../../src/presentation/canvas/widget-settings-modal";
import { SettingsTab } from "../../src/presentation/settings/settings-tab";
import { WIDGETS, widgetCatalog } from "../../src/presentation/widgets";
import { resolveVaultEntries } from "../../src/presentation/widgets/pickers/vault-entries";
import { FakeApp, FakePlugin } from "../infrastructure/fake-app";

beforeAll(() => {
  if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      value: webcrypto,
    });
  }
});

function homeContent(): HTMLElement {
  const content = document.createElement("div");
  (content as unknown as { empty(): void }).empty = () => content.replaceChildren();
  return content;
}

async function bootCleanVault(initialData: unknown = {}): Promise<{
  app: FakeApp;
  plugin: FakePlugin;
  container: Container;
  view: HomeView;
  content: HTMLElement;
  errors: string[];
}> {
  const app = new FakeApp();
  const plugin = new FakePlugin(initialData) as FakePlugin & { app: App };
  (plugin as any).app = app.asApp();
  const errors: string[] = [];
  let counter = 0;
  const container = await compose({
    plugin: plugin as unknown as Plugin,
    app: app.asApp(),
    ids: { next: () => `w-${(counter += 1)}` },
    notifier: {
      info: () => {},
      error: (message: string) => {
        errors.push(message);
      },
    },
  });
  const view = new HomeView({} as WorkspaceLeaf, container);
  const content = homeContent();
  (view as unknown as { contentEl: HTMLElement }).contentEl = content;
  return { app, plugin, container, view, content, errors };
}

function frameText(content: HTMLElement, title: string): string {
  const frame = Array.from(content.querySelectorAll(".nv-widget-frame")).find(
    (node) => node.querySelector(".nv-widget-frame__title")?.textContent === title,
  );
  expect(frame, `falta el widget "${title}"`).toBeTruthy();
  return (frame!.textContent ?? "").replace(/\s+/g, " ").trim();
}

describe("onboarding en vault limpio", () => {
  it("abre un Home vacío, sin proyectos/ramos precargados ni escrituras al abrir", async () => {
    const { app, container, view, content, errors } = await bootCleanVault();
    await view.onOpen();

    expect(errors).toEqual([]);
    expect(content.querySelector(".nv-layout-error")).toBeNull();
    expect(content.querySelector(".nv-canvas__empty")?.textContent).toContain(
      "Agregá tu primer accesorio",
    );
    expect(content.querySelector(".nv-canvas__add")).not.toBeNull();

    const layout = container.layout.get();
    expect(layout.widgets).toEqual([]);
    expect(layout.projects).toEqual([]);
    expect(layout.ramos).toEqual({ pinned: [], status: {}, manual: [] });
    expect(container.projects.list()).toEqual([]);
    expect(container.ramos.list("todos")).toEqual([]);
    expect(container.ramos.manual()).toEqual([]);
    // Abrir la vista no debe escribir nada en el vault.
    expect(app.vault.files.has(LAYOUT_PATH)).toBe(false);

    await view.onClose();
    container.dispose();
  });

  it("migra el token de Vikunja de data.json al almacén seguro al componer", async () => {
    const { app, container, errors } = await bootCleanVault({
      vikunja: {
        baseUrl: "https://vikunja.example.com",
        apiToken: "token-plano",
        cfAccessClientId: "client-id",
        cfAccessClientSecret: "cf-plano",
        cacheInVault: true,
      },
    });

    expect(errors).toEqual([]);
    expect(app.secretStorage.getSecret("better-home-vikunja-api-token")).toBe("token-plano");
    expect(app.secretStorage.getSecret("better-home-vikunja-cf-client-secret")).toBe("cf-plano");
    expect(container.device.get().vikunja.apiToken).toBe("");
    expect(container.device.get().vikunja.cfAccessClientSecret).toBe("");
    expect(container.device.get().vikunja.cfAccessClientId).toBe("client-id");
    expect(container.device.get().vikunja.baseUrl).toBe("https://vikunja.example.com");
    container.dispose();
  });

  it("los 10 widgets por defecto muestran su estado vacío guiado y persisten en layout.json", async () => {
    const { app, container, view, content, errors } = await bootCleanVault();
    await view.onOpen();
    for (const spec of WIDGETS) await container.canvas.add(spec.type);

    await vi.waitFor(() => {
      expect(content.querySelectorAll(".nv-widget-frame").length).toBe(WIDGETS.length);
    });

    expect(content.querySelectorAll(".nv-widget-error").length).toBe(0);
    expect(errors).toEqual([]);

    expect(frameText(content, "Archivos recientes")).toContain("Sin archivos recientes.");
    expect(frameText(content, "Nota de hoy")).toContain("Abrir nota de hoy");
    expect(frameText(content, "Ramos académicos")).toContain("Sin ramos para mostrar.");
    expect(frameText(content, "Bloques de carpetas")).toContain("Sin secciones");
    expect(frameText(content, "Tareas de la semana")).toContain(
      "Sin tareas pendientes esta semana.",
    );
    expect(frameText(content, "Progreso de proyectos")).toContain(
      "Vikunja no configurado",
    );
    expect(frameText(content, "Notas fijadas")).toContain("Sin notas fijadas.");
    expect(frameText(content, "Fotos")).toContain("Sin fotos.");
    const stats = frameText(content, "Estadísticas");
    expect(stats).toContain("0Total");
    expect(stats).toContain("0Fijados");
    expect(stats).toContain("0Cerrados");
    const tasks = frameText(content, "Tareas / Kanban");
    expect(tasks).toContain("Sin tareas para hoy");
    for (const personal of ["PAIEP", "Inglés IV", "Paradigmas", "Teoría de la Computación"]) {
      expect(tasks).not.toContain(personal);
    }

    const raw = app.vault.files.get(LAYOUT_PATH)?.content;
    expect(raw).toBeTruthy();
    const book = JSON.parse(raw!);
    expect(book.version).toBe(2);
    expect(book.canvases).toHaveLength(1);
    expect(book.canvases[0].name).toBe("Home");
    expect(book.canvases[0].layout.widgets).toHaveLength(WIDGETS.length);
    expect(book.canvases[0].layout.projects).toEqual([]);
    expect(book.canvases[0].layout.ramos).toEqual({ pinned: [], status: {}, manual: [] });
    expect(app.vault.createdFolders).toContain("99. Meta");
    expect(app.vault.createdFolders).toContain("99. Meta/home");

    await view.onClose();
    container.dispose();
  });

  it("Nota de hoy sin Daily Notes core avisa cómo seguir y no crea archivos", async () => {
    const { app, container, view, content, errors } = await bootCleanVault();
    await view.onOpen();
    await container.canvas.add("today");
    await vi.waitFor(() => {
      expect(content.querySelector(".nv-today__open")).not.toBeNull();
    });

    (content.querySelector(".nv-today__open") as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(errors.length).toBeGreaterThan(0);
    });
    expect(errors.join(" ")).toContain("Daily Notes (core) deshabilitado");
    // Solo existe el layout; no se creó ninguna nota diaria.
    expect([...app.vault.files.keys()]).toEqual([LAYOUT_PATH]);

    await view.onClose();
    container.dispose();
  });

  it("Ajustes arranca vacío y el primer proyecto creado ahí aparece en el tablero ya montado", async () => {
    const { app, plugin, container, view, content, errors } = await bootCleanVault();
    await view.onOpen();
    await container.canvas.add("tasks");
    await vi.waitFor(() => {
      expect(content.querySelector(".nv-tasks__board .necros-home")).not.toBeNull();
    });
    expect(content.querySelectorAll("[data-nv-project-tab]")).toHaveLength(0);

    const tab = new SettingsTab(
      app.asApp(),
      plugin as unknown as Plugin,
      container,
    );
    document.body.appendChild(tab.containerEl);
    tab.display();

    expect(
      Array.from(tab.containerEl.querySelectorAll(".nv-settings__title")).map(
        (node) => node.textContent,
      ),
    ).toEqual(["General", "Esquema", "Canvas", "Proyectos", "Ramos", "Vikunja", "Avanzado"]);
    const settingsText = tab.containerEl.textContent ?? "";
    expect(settingsText).toContain("Sin proyectos registrados.");
    expect(settingsText).toContain("Sin ramos detectados.");
    expect(settingsText).toContain("Sin ramos manuales.");
    for (const personal of [
      "PAIEP",
      "Inglés IV",
      "Teoría de la Computación",
      "Paradigmas de Programación",
      "Fundamentos de Economía",
      "Calculo I",
    ]) {
      expect(settingsText).not.toContain(personal);
    }

    const section = Array.from(
      tab.containerEl.querySelectorAll<HTMLElement>(".nv-settings__section"),
    ).find((node) => node.querySelector(".nv-settings__title")?.textContent === "Proyectos")!;
    const titleInput = section.querySelector<HTMLInputElement>('[data-nv-field="title"]')!;
    const rootInput = section.querySelector<HTMLInputElement>('[data-nv-field="root"]')!;
    titleInput.value = "Proyecto Demo";
    rootInput.value = "Proyectos/Demo";
    section.querySelector<HTMLButtonElement>('[data-nv-action="create"]')!.click();

    await vi.waitFor(() => {
      expect(container.layout.get().projects).toHaveLength(1);
      expect(app.vault.files.has("Proyectos/Demo/Tasks.md")).toBe(true);
      expect(app.vault.files.has("Proyectos/Demo/Kanban.md")).toBe(true);
    });
    await vi.waitFor(() => {
      expect(section.querySelector(".nv-settings__empty")).toBeNull();
      expect(section.textContent).toContain("Proyecto Demo");
    });
    expect(container.layout.get().projects[0]).toMatchObject({
      project_id: "proyecto-demo",
      title: "Proyecto Demo",
      root: "Proyectos/Demo",
    });
    expect(errors).toEqual([]);

    // El tablero local ya montado se remonta y ofrece el chip del proyecto.
    await vi.waitFor(() => {
      expect(
        content.querySelector('[data-nv-project-tab="proyecto-demo"]'),
      ).not.toBeNull();
    });
    const projectView = Array.from(
      content.querySelectorAll<HTMLButtonElement>(
        ".nv-tasks__board .nv-context-bar > .nv-toolbar button",
      ),
    ).find((button) => button.textContent === "Proyecto")!;
    projectView.click();
    await vi.waitFor(() => {
      const chip = content.querySelector<HTMLButtonElement>(
        '[data-nv-project-tab="proyecto-demo"]',
      )!;
      expect(chip.textContent).toBe("Proyecto Demo");
      expect(chip.closest(".nv-project-tabs")?.hasAttribute("hidden")).toBe(false);
    });

    tab.containerEl.remove();
    await view.onClose();
    container.dispose();
    document.body.replaceChildren();
  });

  it("crea un segundo lienzo, lo aísla y restaura el último activo al reabrir la vista", async () => {
    const { app, container, view, content, errors } = await bootCleanVault();
    await view.onOpen();
    const tabsOf = (scope: HTMLElement) =>
      Array.from(scope.querySelectorAll<HTMLButtonElement>(".nv-tabs__tab"));
    expect(tabsOf(content).map((tab) => tab.textContent)).toEqual(["Home"]);
    expect(tabsOf(content)[0]!.getAttribute("aria-selected")).toBe("true");

    (content.querySelector(".nv-tabs__add") as HTMLButtonElement).click();
    await vi.waitFor(() => {
      expect(tabsOf(content).map((tab) => tab.textContent)).toEqual(["Home", "Lienzo 2"]);
      expect(tabsOf(content)[1]!.getAttribute("aria-selected")).toBe("true");
    });
    expect(content.querySelector(".nv-canvas__empty")?.textContent).toContain(
      "Agregá tu primer accesorio",
    );
    expect(content.querySelectorAll(".nv-widget-frame")).toHaveLength(0);

    await container.canvas.add("stats");
    await vi.waitFor(() => {
      expect(content.querySelectorAll(".nv-widget-frame")).toHaveLength(1);
      expect(content.querySelector(".nv-widget-frame__title")?.textContent).toBe(
        "Estadísticas",
      );
    });

    // Home sigue vacío y se le agrega otro accesorio sin tocar Lienzo 2.
    tabsOf(content)[0]!.click();
    await vi.waitFor(() => {
      expect(tabsOf(content)[0]!.getAttribute("aria-selected")).toBe("true");
      expect(content.querySelectorAll(".nv-widget-frame")).toHaveLength(0);
      expect(content.querySelector(".nv-canvas__empty")).not.toBeNull();
    });
    await container.canvas.add("tasks");
    await vi.waitFor(() => {
      expect(content.querySelectorAll(".nv-widget-frame")).toHaveLength(1);
      expect(content.querySelector(".nv-widget-frame__title")?.textContent).toBe(
        "Tareas / Kanban",
      );
    });

    tabsOf(content)[1]!.click();
    await vi.waitFor(() => {
      expect(tabsOf(content)[1]!.getAttribute("aria-selected")).toBe("true");
      expect(content.querySelectorAll(".nv-widget-frame")).toHaveLength(1);
      expect(content.querySelector(".nv-widget-frame__title")?.textContent).toBe(
        "Estadísticas",
      );
    });

    const canvases = container.canvases.list();
    expect(canvases.map((canvas) => canvas.name)).toEqual(["Home", "Lienzo 2"]);
    expect(container.device.get().lastCanvasId).toBe(canvases[1]!.id);
    const rawBook = app.vault.files.get(LAYOUT_PATH)?.content;
    expect(rawBook).toBeTruthy();
    const book = JSON.parse(rawBook!);
    expect(book.canvases).toHaveLength(2);
    expect(book.canvases[0].layout.widgets.map((w: { type: string }) => w.type)).toEqual([
      "tasks",
    ]);
    expect(book.canvases[1].layout.widgets.map((w: { type: string }) => w.type)).toEqual([
      "stats",
    ]);
    expect(errors).toEqual([]);

    // Reabrir la vista en el mismo dispositivo restaura Lienzo 2 y su widget.
    await view.onClose();
    const reopened = new HomeView({} as WorkspaceLeaf, container);
    const reopenedContent = homeContent();
    (reopened as unknown as { contentEl: HTMLElement }).contentEl = reopenedContent;
    await reopened.onOpen();
    await vi.waitFor(() => {
      const tabs = tabsOf(reopenedContent);
      expect(tabs.map((tab) => tab.textContent)).toEqual(["Home", "Lienzo 2"]);
      expect(tabs[1]!.getAttribute("aria-selected")).toBe("true");
      expect(reopenedContent.querySelectorAll(".nv-widget-frame")).toHaveLength(1);
      expect(
        reopenedContent.querySelector(".nv-widget-frame__title")?.textContent,
      ).toBe("Estadísticas");
    });
    expect(errors).toEqual([]);

    await reopened.onClose();
    container.dispose();
  });

  it("Kanban local lee un archivo fuente directo sin registrar proyecto ni crear archivos", async () => {
    const { app, container, view, content, errors } = await bootCleanVault();
    const sourcePath = "Tablero/MiTablero.md";
    app.vault.setFile(
      sourcePath,
      "- [ ] [task_id:: nv-00000000-0000-4000-8000-000000000201] [project_id:: proyecto-x] [task_status:: To do] Tarea directa\n",
    );
    await view.onOpen();
    await container.canvas.add("tasks", { tasksFile: sourcePath, view: "global" });

    await vi.waitFor(() => {
      expect(content.querySelector(".nv-task-title")?.textContent).toBe("Tarea directa");
    });
    expect(container.layout.get().projects).toEqual([]);
    expect(app.vault.files.has("Tablero/Tasks.md")).toBe(false);
    expect(app.vault.files.has("Tablero/Kanban.md")).toBe(false);
    expect(app.vault.files.has("01. Proyectos/Tasks.md")).toBe(false);
    expect(errors).toEqual([]);

    await view.onClose();
    container.dispose();
  });

  it("Ajustes reutiliza archivos existentes al crear un proyecto declarable", async () => {
    const { app, plugin, container, view, errors } = await bootCleanVault();
    app.vault.setFile("MiEstructura/Tareas.md", "# Mis tareas\n- [ ] existente\n");
    app.vault.setFile("MiEstructura/Vista.md", "---\ntype: kanban_view\n---\n");
    await view.onOpen();
    const tab = new SettingsTab(
      app.asApp(),
      plugin as unknown as Plugin,
      container,
    );
    document.body.appendChild(tab.containerEl);
    tab.display();
    const section = Array.from(
      tab.containerEl.querySelectorAll<HTMLElement>(".nv-settings__section"),
    ).find((node) => node.querySelector(".nv-settings__title")?.textContent === "Proyectos")!;
    const input = (name: string) =>
      section.querySelector<HTMLInputElement>(`[data-nv-field="${name}"]`)!;
    input("title").value = "Mi Proyecto";
    input("root").value = "MiEstructura";
    input("tasks_path").value = "MiEstructura/Tareas.md";
    input("kanban_path").value = "MiEstructura/Vista.md";
    section.querySelector<HTMLButtonElement>('[data-nv-action="create"]')!.click();

    await vi.waitFor(() => {
      expect(container.layout.get().projects).toHaveLength(1);
    });
    expect(container.layout.get().projects[0]).toMatchObject({
      project_id: "mi-proyecto",
      root: "MiEstructura",
      tasks_path: "MiEstructura/Tareas.md",
      kanban_path: "MiEstructura/Vista.md",
    });
    expect(app.vault.files.get("MiEstructura/Tareas.md")?.content).toBe(
      "# Mis tareas\n- [ ] existente\n",
    );
    expect(app.vault.files.get("MiEstructura/Vista.md")?.content).toBe(
      "---\ntype: kanban_view\n---\n",
    );
    expect(app.vault.files.has("MiEstructura/Tasks.md")).toBe(false);
    expect(app.vault.files.has("MiEstructura/Kanban.md")).toBe(false);
    expect(errors).toEqual([]);
    tab.containerEl.remove();
    await view.onClose();
    container.dispose();
    document.body.replaceChildren();
  });

  it("el widget Ramos académico agrupa por separaciones de tags configurables", async () => {
    const { app, container, view, content, errors } = await bootCleanVault();
    const cache = (
      tags: string[],
      frontmatter: Record<string, unknown> = {},
    ): CachedMetadata => ({ tags: tags.map((tag) => ({ tag })), frontmatter }) as unknown as CachedMetadata;
    app.vault.setFile(
      "Academico/Semestre 1/Calculo/Clase 1.md",
      "",
      cache(["#Clase"], { ramo: "Calculo", semestre: "Semestre 1", type: "clase" }),
      4,
    );
    app.vault.setFile(
      "Academico/Semestre 1/Calculo/Ejercicio 1.md",
      "",
      cache(["#Ejercicios"], { ramo: "Calculo", semestre: "Semestre 1" }),
      3,
    );
    app.vault.setFile(
      "Academico/Semestre 1/Calculo/Apunte.md",
      "",
      cache(["#Calculo"], { ramo: "Calculo", semestre: "Semestre 1" }),
      2,
    );
    await view.onOpen();
    const separations = [
      { label: "Ejercicios", tags: ["ejercicios"] },
      { label: "Clases", tags: ["clase"] },
      { label: "Apuntes", tags: [] },
    ];
    const instance = await container.canvas.add("ramos", {
      base: "Academico",
      scope: "todos",
      separations,
    });

    await vi.waitFor(() => {
      expect(content.querySelectorAll(".nv-ramos__column")).toHaveLength(3);
    });
    const columns = Array.from(
      content.querySelectorAll<HTMLElement>(".nv-ramos__column"),
    );
    expect(columns.map((column) => column.dataset.nvRamosGroup)).toEqual([
      "Ejercicios",
      "Clases",
      "Apuntes",
    ]);
    expect(
      columns.map(
        (column) => column.querySelector(".nv-ramos__column-tags")?.textContent ?? null,
      ),
    ).toEqual(["#ejercicios", "#clase", null]);
    expect(
      columns.map((column) => column.querySelector(".nv-ramos__link")?.textContent),
    ).toEqual(["Ejercicio 1", "Clase 1", "Apunte"]);
    expect(
      container.layout.get().widgets.find((widget) => widget.id === instance.id)?.config
        .separations,
    ).toEqual(separations);
    expect(errors).toEqual([]);

    await view.onClose();
    container.dispose();
  });

  it("el modal de widget lista archivos reales del vault con el picker genérico", async () => {
    const { app, container, errors } = await bootCleanVault();
    app.vault.setFile("Fotos/uno.png", "");
    app.vault.folders.add("Fotos");
    const entries = resolveVaultEntries(container);
    expect(entries).toEqual(
      expect.arrayContaining([
        { path: "Fotos", kind: "folder" },
        { path: "Fotos/uno.png", kind: "file", extension: "png" },
      ]),
    );
    const instance = {
      id: "photo-1",
      type: "photo",
      x: 0,
      y: 0,
      w: 4,
      h: 4,
      config: {},
    };
    const modal = new WidgetSettingsModal(
      app.asApp(),
      instance,
      widgetCatalog.get("photo")!,
      container.projects,
      vi.fn(),
      vi.fn(),
      entries,
    );
    const content = document.createElement("div");
    (content as unknown as { empty(): void }).empty = () => content.replaceChildren();
    (modal as unknown as { contentEl: HTMLElement }).contentEl = content;
    modal.onOpen();
    content.querySelector('[data-nv-files-pick="paths"]')!.dispatchEvent(
      new Event("click", { bubbles: true }),
    );
    const picker = content.querySelector("[data-nv-folder-picker]")!;
    expect(picker.querySelector('[data-nv-file="Fotos/uno.png"]')).not.toBeNull();
    expect(errors).toEqual([]);
    modal.close();
    container.dispose();
  });
});
