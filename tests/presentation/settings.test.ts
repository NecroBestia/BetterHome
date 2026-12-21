import { afterEach, describe, expect, it, vi } from "vitest";
import type { HomeContext } from "../../src/application/ports";
import { DEFAULT_DEVICE_SETTINGS } from "../../src/domain/device-settings";
import type { ManualRamo, ProjectRecord, RamoCard } from "../../src/domain/model";
import type { LayoutRepository, SecretStore } from "../../src/domain/ports";
import type { HomeLayout } from "../../src/domain/layout";
import { renderCanvas } from "../../src/presentation/settings/sections/canvas";
import { renderGeneral } from "../../src/presentation/settings/sections/general";
import { renderProjects } from "../../src/presentation/settings/sections/projects";
import { renderRamos } from "../../src/presentation/settings/sections/ramos";
import { renderVikunja } from "../../src/presentation/settings/sections/vikunja";

function host(): HTMLElement {
  const node = document.createElement("div");
  node.className = "nv-settings";
  document.body.appendChild(node);
  return node;
}

/** Dos ticks cubren el `.then` de los handlers asíncronos de los settings. */
async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function project(overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  return {
    project_id: "calculo",
    title: "Cálculo",
    root: "Academico/Calculo",
    tasks_path: "Academico/Calculo/Tasks.md",
    kanban_path: "Academico/Calculo/Kanban.md",
    ...overrides,
  };
}

function ramo(name: string, status: RamoCard["status"] = "activo", pinned = false): RamoCard {
  const clases = [{ path: `Notas/${name}/Clase 1.md`, name: "Clase 1" }];
  const contenido = [{ path: `Notas/${name}/Resumen.md`, name: "Resumen" }];
  return {
    ramo: name,
    semestre: "2026-1",
    status,
    pinned,
    groups: [
      { label: "Clases", tags: ["clase"], pages: clases },
      { label: "Contenido", tags: [], pages: contenido },
    ],
    pages: [...clases, ...contenido],
    mtime: 1,
  };
}

function settingsContext(options: {
  projects?: ProjectRecord[];
  ramos?: RamoCard[];
  createError?: Error | null;
  updateError?: Error | null;
  secrets?: SecretStore;
} = {}) {
  let projects = [...(options.projects ?? [])];
  const ramos = options.ramos ?? [];

  const create = vi.fn(
    async (input: {
      title: string;
      root: string;
      tasks_path?: string;
      kanban_path?: string;
    }) => {
      if (options.createError) throw options.createError;
      const record = project({
        project_id:
          input.title
            .normalize("NFD")
            .replace(/\p{M}/gu, "")
            .toLowerCase()
            .replace(/\s+/g, "-") || "proyecto",
        title: input.title,
        root: input.root,
        tasks_path: input.tasks_path ?? `${input.root}/Tasks.md`,
        kanban_path: input.kanban_path ?? `${input.root}/Kanban.md`,
      });
      projects = [...projects, record];
      return record;
    },
  );
  const update = vi.fn(
    async (
      _id: string,
      _patch: { title?: string; tasks_path?: string; kanban_path?: string },
    ) => {
      if (options.updateError) throw options.updateError;
      return project();
    },
  );
  const remove = vi.fn(async (_id: string) => {});
  const listProjects = vi.fn(() => projects);

  const listRamos = vi.fn((_scope: "reciente" | "todos") => ramos);
  const togglePin = vi.fn(async (_name: string) => {});
  const cycleStatus = vi.fn(async (_name: string) => {});
  let manualRamos: ManualRamo[] = [];
  const manual = vi.fn(() => manualRamos);
  const addManualRamo = vi.fn(
    async (input: { ramo: string; semestre: string; folders?: string[] }) => {
      manualRamos = [
        ...manualRamos,
        { ramo: input.ramo, semestre: input.semestre, folders: input.folders ?? [] },
      ];
    },
  );
  const removeManualRamo = vi.fn(async (ramo: string, semestre: string) => {
    manualRamos = manualRamos.filter(
      (entry) => entry.ramo !== ramo || entry.semestre !== semestre,
    );
  });

  const settings = {
    ...DEFAULT_DEVICE_SETTINGS,
    vikunja: {
      baseUrl: "",
      apiToken: "",
      cfAccessClientId: "",
      cfAccessClientSecret: "",
      cacheInVault: true,
    },
  };
  const get = vi.fn(() => settings);
  const updateDevice = vi.fn(async (_patch: unknown) => settings);
  const vikunjaTest = vi.fn(async () => true);

  const pages = [
    { path: "Notas/Fisica/Clase 1.md", folder: "Notas/Fisica" },
    { path: "Notas/Otro/Nota.md", folder: "Notas/Otro" },
  ];
  const context = {
    projects: { list: listProjects, create, update, remove },
    ramos: { list: listRamos, togglePin, cycleStatus, manual, addManualRamo, removeManualRamo },
    pages: { all: vi.fn(() => pages) },
    layout: { get: vi.fn(() => ({ paths: { academic: "02. Areas/Academico" } })) },
    vikunja: { testConnection: vikunjaTest },
    device: { get, update: updateDevice },
    ...(options.secrets ? { secrets: options.secrets } : {}),
  } as unknown as HomeContext;

  return {
    context,
    secrets: options.secrets,
    create,
    update,
    remove,
    listProjects,
    listRamos,
    togglePin,
    cycleStatus,
    manual,
    addManualRamo,
    removeManualRamo,
    vikunjaTest,
    updateDevice,
  };
}

function field(scope: HTMLElement, name: string): HTMLInputElement {
  const node = scope.querySelector(`[data-nv-field="${name}"]`);
  if (!node) throw new Error(`falta field ${name}`);
  return node as HTMLInputElement;
}

function setting<T extends HTMLElement = HTMLInputElement>(
  scope: HTMLElement,
  name: string,
): T {
  const node = scope.querySelector(`[data-nv-setting="${name}"]`);
  if (!node) throw new Error(`falta setting ${name}`);
  return node as T;
}

function action(scope: HTMLElement, name: string): HTMLButtonElement {
  const node = scope.querySelector(`[data-nv-action="${name}"]`);
  if (!node) throw new Error(`falta action ${name}`);
  return node as HTMLButtonElement;
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("renderProjects", () => {
  it("lista los proyectos con título, id, root y paths", () => {
    const { context } = settingsContext({ projects: [project()] });
    const root = host();

    renderProjects(root, context);

    const item = root.querySelector('[data-project-id="calculo"]');
    expect(item).not.toBeNull();
    expect(item?.textContent).toContain("Cálculo");
    expect(item?.textContent).toContain("Academico/Calculo");
    expect(field(item as HTMLElement, "tasks_path").value).toBe(
      "Academico/Calculo/Tasks.md",
    );
    expect(field(item as HTMLElement, "kanban_path").value).toBe(
      "Academico/Calculo/Kanban.md",
    );
  });

  it("crear llama projects.create y refresca la lista", async () => {
    const { context, create } = settingsContext();
    const root = host();

    renderProjects(root, context);
    field(root, "title").value = "Física";
    field(root, "root").value = "Academico/Fisica";
    action(root, "create").click();
    await flush();

    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith({ title: "Física", root: "Academico/Fisica" });
    expect(root.querySelector('[data-project-id="fisica"]')).not.toBeNull();
  });

  it("el placeholder de la fila de alta propone subcarpeta si la carpeta está ocupada", () => {
    const sandbox = project({
      project_id: "sandbox",
      title: "Sandbox",
      root: "01. Proyectos",
      tasks_path: "01. Proyectos/Tasks.md",
      kanban_path: "01. Proyectos/Kanban.md",
    });
    const { context } = settingsContext({ projects: [sandbox] });
    const root = host();

    renderProjects(root, context);
    field(root, "title").value = "Ola";
    field(root, "title").dispatchEvent(new Event("input", { bubbles: true }));
    field(root, "root").value = "01. Proyectos";
    field(root, "root").dispatchEvent(new Event("input", { bubbles: true }));

    expect(field(root, "tasks_path").placeholder).toBe("Opcional: 01. Proyectos/Ola/Tasks.md");
    expect(field(root, "kanban_path").placeholder).toBe("Opcional: 01. Proyectos/Ola/Kanban.md");
  });

  it("crear con rutas explícitas las envía al servicio", async () => {
    const { context, create } = settingsContext();
    const root = host();

    renderProjects(root, context);
    field(root, "title").value = "Demo";
    field(root, "root").value = "Notas/Fisica";
    field(root, "tasks_path").value = "Notas/Fisica/Tareas.md";
    field(root, "kanban_path").value = "Notas/Fisica/Tablero.md";
    action(root, "create").click();
    await flush();

    expect(create).toHaveBeenCalledWith({
      title: "Demo",
      root: "Notas/Fisica",
      tasks_path: "Notas/Fisica/Tareas.md",
      kanban_path: "Notas/Fisica/Tablero.md",
    });
  });

  it("el picker de archivos de crear actualiza tasks_path con un archivo real del vault", () => {
    const { context } = settingsContext();
    const root = host();

    renderProjects(root, context);
    const pick = root.querySelector<HTMLButtonElement>('[data-nv-pick="tasks_path"]')!;
    expect(pick).not.toBeNull();
    const createRow = pick.closest(".nv-settings__row--create")!;
    pick.dispatchEvent(new Event("click", { bubbles: true }));
    const picker = createRow.querySelector("[data-nv-folder-picker]")!;
    expect(picker.hasAttribute("hidden")).toBe(false);
    picker
      .querySelector<HTMLElement>('[data-nv-folder-toggle="Notas/Fisica"]')!
      .click();
    const file = picker.querySelector<HTMLElement>(
      '[data-nv-file="Notas/Fisica/Clase 1.md"]',
    )!;
    file.click();
    expect(field(root, "tasks_path").value).toBe("Notas/Fisica/Clase 1.md");
  });

  it("editar permite elegir tasks_path con el picker de archivos", async () => {
    const { context, update } = settingsContext({ projects: [project()] });
    const root = host();

    renderProjects(root, context);
    const item = root.querySelector('[data-project-id="calculo"]') as HTMLElement;
    const pick = item.querySelector<HTMLButtonElement>('[data-nv-pick="tasks_path"]')!;
    pick.dispatchEvent(new Event("click", { bubbles: true }));
    const picker = item.querySelector("[data-nv-folder-picker]")!;
    picker.querySelector<HTMLElement>('[data-nv-folder-toggle="Notas/Otro"]')!.click();
    picker.querySelector<HTMLElement>('[data-nv-file="Notas/Otro/Nota.md"]')!.click();
    expect(field(item, "tasks_path").value).toBe("Notas/Otro/Nota.md");
    action(item, "save").click();
    await flush();
    expect(update).toHaveBeenCalledWith("calculo", {
      title: "Cálculo",
      tasks_path: "Notas/Otro/Nota.md",
      kanban_path: "Academico/Calculo/Kanban.md",
    });
  });

  it("muestra el error de validación inline si create falla", async () => {
    const { context } = settingsContext({ createError: new Error("root inválido") });
    const root = host();

    renderProjects(root, context);
    field(root, "title").value = "Física";
    field(root, "root").value = "/absoluta";
    action(root, "create").click();
    await flush();

    const error = root.querySelector(".nv-settings__error");
    expect(error?.textContent).toContain("root inválido");
    expect(root.querySelector('[data-project-id="fisica"]')).toBeNull();
  });

  it("editar llama update con id y patch", async () => {
    const { context, update } = settingsContext({ projects: [project()] });
    const root = host();

    renderProjects(root, context);
    const item = root.querySelector('[data-project-id="calculo"]') as HTMLElement;
    field(item, "title").value = "Cálculo II";
    field(item, "tasks_path").value = "Academico/Calculo/Tareas.md";
    action(item, "save").click();
    await flush();

    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith("calculo", {
      title: "Cálculo II",
      tasks_path: "Academico/Calculo/Tareas.md",
      kanban_path: "Academico/Calculo/Kanban.md",
    });
  });

  it("muestra el error inline si update falla", async () => {
    const { context } = settingsContext({
      projects: [project()],
      updateError: new Error("tasks_path fuera de root"),
    });
    const root = host();

    renderProjects(root, context);
    const item = root.querySelector('[data-project-id="calculo"]') as HTMLElement;
    action(item, "save").click();
    await flush();

    expect(item.querySelector(".nv-settings__error")?.textContent).toContain(
      "tasks_path fuera de root",
    );
  });

  it("quitar pide confirmación y llama remove solo al registro", async () => {
    const { context, remove } = settingsContext({ projects: [project()] });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const root = host();

    renderProjects(root, context);
    const item = root.querySelector('[data-project-id="calculo"]') as HTMLElement;
    expect(root.querySelector(".nv-settings__hint")?.textContent).toContain(
      "no borra archivos",
    );
    action(item, "remove").click();
    await flush();

    expect(confirm).toHaveBeenCalledTimes(1);
    expect(remove).toHaveBeenCalledWith("calculo");
  });

  it("cancelar la confirmación no llama remove", async () => {
    const { context, remove } = settingsContext({ projects: [project()] });
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const root = host();

    renderProjects(root, context);
    action(root.querySelector('[data-project-id="calculo"]') as HTMLElement, "remove").click();
    await flush();

    expect(remove).not.toHaveBeenCalled();
  });

  it("muestra estado vacío sin proyectos", () => {
    const { context } = settingsContext();
    const root = host();

    renderProjects(root, context);

    expect(root.querySelector(".nv-settings__empty")?.textContent).toMatch(/sin proyectos/i);
  });
});

describe("renderRamos", () => {
  it("lista todos los ramos con badge de estado, semestre y conteos", () => {
    const { context, listRamos } = settingsContext({
      ramos: [ramo("Cálculo"), ramo("Física", "pausado", true)],
    });
    const root = host();

    renderRamos(root, context);

    expect(listRamos).toHaveBeenCalledWith("todos");
    const items = root.querySelectorAll("[data-ramo]");
    expect(items).toHaveLength(2);
    const calculo = root.querySelector('[data-ramo="Cálculo"]') as HTMLElement;
    expect(calculo.querySelector(".nv-settings__badge")?.textContent).toBe("activo");
    expect(calculo.textContent).toContain("2026-1");
    expect(calculo.textContent).toContain("Clases: 1");
    expect(calculo.textContent).toContain("Contenido: 1");
  });

  it("el botón pin llama togglePin y refresca", async () => {
    const { context, togglePin } = settingsContext({ ramos: [ramo("Cálculo")] });
    const root = host();

    renderRamos(root, context);
    action(root.querySelector('[data-ramo="Cálculo"]') as HTMLElement, "pin").click();
    await flush();

    expect(togglePin).toHaveBeenCalledTimes(1);
    expect(togglePin).toHaveBeenCalledWith("Cálculo");
    // 1 lista inicial + 1 picker de detectados + 1 refresco tras el pin.
    expect(context.ramos.list).toHaveBeenCalledTimes(3);
  });

  it("el botón estado llama cycleStatus y refresca", async () => {
    const { context, cycleStatus } = settingsContext({ ramos: [ramo("Física")] });
    const root = host();

    renderRamos(root, context);
    action(root.querySelector('[data-ramo="Física"]') as HTMLElement, "status").click();
    await flush();

    expect(cycleStatus).toHaveBeenCalledTimes(1);
    expect(cycleStatus).toHaveBeenCalledWith("Física");
    expect(context.ramos.list).toHaveBeenCalledTimes(3);
  });

  it("muestra el error inline si togglePin falla sin romper la lista", async () => {
    const { context, togglePin } = settingsContext({ ramos: [ramo("Cálculo")] });
    togglePin.mockRejectedValueOnce(new Error("no se pudo fijar"));
    const root = host();

    renderRamos(root, context);
    action(root.querySelector('[data-ramo="Cálculo"]') as HTMLElement, "pin").click();
    await flush();

    const error = root.querySelector(".nv-settings__error") as HTMLElement;
    expect(error.hasAttribute("hidden")).toBe(false);
    expect(error.textContent).toContain("no se pudo fijar");
    expect(root.querySelector('[data-ramo="Cálculo"]')).not.toBeNull();
    expect(root.querySelectorAll("[data-ramo]")).toHaveLength(1);
  });

  it("muestra el error inline si cycleStatus falla sin romper la lista", async () => {
    const { context, cycleStatus } = settingsContext({ ramos: [ramo("Física")] });
    cycleStatus.mockRejectedValueOnce(new Error("no se pudo cambiar el estado"));
    const root = host();

    renderRamos(root, context);
    action(root.querySelector('[data-ramo="Física"]') as HTMLElement, "status").click();
    await flush();

    const error = root.querySelector(".nv-settings__error") as HTMLElement;
    expect(error.hasAttribute("hidden")).toBe(false);
    expect(error.textContent).toContain("no se pudo cambiar el estado");
    expect(root.querySelector('[data-ramo="Física"]')).not.toBeNull();
    expect(root.querySelectorAll("[data-ramo]")).toHaveLength(1);
  });

  it("limpia el error inline cuando una acción posterior tiene éxito", async () => {
    const { context, togglePin } = settingsContext({ ramos: [ramo("Cálculo")] });
    togglePin.mockRejectedValueOnce(new Error("fallo temporal"));
    const root = host();

    renderRamos(root, context);
    const item = root.querySelector('[data-ramo="Cálculo"]') as HTMLElement;
    action(item, "pin").click();
    await flush();

    expect(root.querySelector(".nv-settings__error")?.textContent).toContain("fallo temporal");

    action(root.querySelector('[data-ramo="Cálculo"]') as HTMLElement, "pin").click();
    await flush();

    const error = root.querySelector(".nv-settings__error") as HTMLElement;
    expect(error.hasAttribute("hidden")).toBe(true);
    expect(error.textContent).toBe("");
    expect(root.querySelector('[data-ramo="Cálculo"]')).not.toBeNull();
  });

  it("muestra estado vacío sin ramos", () => {
    const { context } = settingsContext();
    const root = host();

    renderRamos(root, context);

    expect(root.querySelector(".nv-settings__empty")?.textContent).toMatch(/sin ramos/i);
  });

  it("agrega un ramo manual eligiendo carpetas en el picker gráfico", async () => {
    const { context, addManualRamo } = settingsContext();
    const root = host();

    renderRamos(root, context);
    field(root, "manual-ramo").value = "Física II";
    field(root, "manual-semestre").value = "Semestre 2";
    action(root, "pick-manual-folders").click();
    const picker = root.querySelector("[data-nv-folder-picker]") as HTMLElement;
    expect(picker.hasAttribute("hidden")).toBe(false);
    root
      .querySelector('[data-nv-folder="Notas/Fisica"]')!
      .dispatchEvent(new Event("click", { bubbles: true }));
    action(root, "add-manual").click();
    await flush();

    expect(addManualRamo).toHaveBeenCalledTimes(1);
    expect(addManualRamo).toHaveBeenCalledWith({
      ramo: "Física II",
      semestre: "Semestre 2",
      folders: ["Notas/Fisica"],
    });
    const manualItem = root.querySelector(
      '.nv-settings__item[data-ramo="Física II"]',
    ) as HTMLElement;
    expect(manualItem).not.toBeNull();
    expect(manualItem.textContent).toContain("Semestre 2");
    expect(manualItem.textContent).toContain("Notas/Fisica");
  });

  it("agrega un ramo manual sin carpetas si no se abrió el picker", async () => {
    const { context, addManualRamo } = settingsContext();
    const root = host();

    renderRamos(root, context);
    field(root, "manual-ramo").value = "Física II";
    field(root, "manual-semestre").value = "Semestre 2";
    action(root, "add-manual").click();
    await flush();

    expect(addManualRamo).toHaveBeenCalledWith({
      ramo: "Física II",
      semestre: "Semestre 2",
      folders: [],
    });
  });

  it("elegir un ramo detectado completa el formulario con su carpeta académica", async () => {
    const { context, addManualRamo } = settingsContext({ ramos: [ramo("Cálculo")] });
    const root = host();

    renderRamos(root, context);
    action(root, "pick-detected-ramo").click();
    const picker = root.querySelector("[data-nv-ramo-picker]") as HTMLElement;
    expect(picker.hasAttribute("hidden")).toBe(false);
    root
      .querySelector('[data-nv-ramo="Cálculo"]')!
      .dispatchEvent(new Event("click", { bubbles: true }));

    expect(field(root, "manual-ramo").value).toBe("Cálculo");
    expect(field(root, "manual-semestre").value).toBe("2026-1");

    action(root, "add-manual").click();
    await flush();

    expect(addManualRamo).toHaveBeenCalledWith({
      ramo: "Cálculo",
      semestre: "2026-1",
      folders: ["02. Areas/Academico/2026-1/Cálculo"],
    });
  });

  it("quita un ramo manual y refresca su lista", async () => {
    const { context, addManualRamo, removeManualRamo } = settingsContext();
    const root = host();

    renderRamos(root, context);
    field(root, "manual-ramo").value = "Física II";
    field(root, "manual-semestre").value = "Semestre 2";
    action(root, "add-manual").click();
    await flush();
    expect(addManualRamo).toHaveBeenCalledTimes(1);

    action(root.querySelector('.nv-settings__item[data-ramo="Física II"]')!, "remove-manual").click();
    await flush();

    expect(removeManualRamo).toHaveBeenCalledWith("Física II", "Semestre 2");
    expect(root.querySelector('.nv-settings__item[data-ramo="Física II"]')).toBeNull();
  });
});

describe("renderVikunja", () => {
  it("guarda URL y token en device settings", () => {
    const { context, updateDevice } = settingsContext();
    const root = host();

    renderVikunja(root, context);
    setting(root, "vikunja:baseUrl").value = "https://vikunja.example.com";
    setting(root, "vikunja:baseUrl").dispatchEvent(new Event("change", { bubbles: true }));
    setting(root, "vikunja:apiToken").value = "token-123";
    setting(root, "vikunja:apiToken").dispatchEvent(new Event("change", { bubbles: true }));

    expect(updateDevice).toHaveBeenCalledWith({
      vikunja: {
        baseUrl: "https://vikunja.example.com",
        apiToken: "",
        cfAccessClientId: "",
        cfAccessClientSecret: "",
        cacheInVault: true,
      },
    });
    expect(updateDevice).toHaveBeenLastCalledWith({
      vikunja: {
        baseUrl: "https://vikunja.example.com",
        apiToken: "token-123",
        cfAccessClientId: "",
        cfAccessClientSecret: "",
        cacheInVault: true,
      },
    });
  });

  it("permite desactivar la caché offline en el vault y avisa qué se guarda", () => {
    const { context, updateDevice } = settingsContext();
    const root = host();

    renderVikunja(root, context);

    expect(root.textContent).toContain("99. Meta/home/vikunja");
    expect(root.textContent).toMatch(/pending\.json|sin sincronizar/i);
    const toggle = setting(root, "vikunja:cacheInVault") as HTMLInputElement;
    expect(toggle.type).toBe("checkbox");
    expect(toggle.checked).toBe(true);
    toggle.checked = false;
    toggle.dispatchEvent(new Event("change", { bubbles: true }));

    expect(updateDevice).toHaveBeenLastCalledWith(
      expect.objectContaining({ vikunja: expect.objectContaining({ cacheInVault: false }) }),
    );
  });

  it("advierte que los secretos quedan en data.json y que no se sincronice .obsidian/", () => {
    const { context } = settingsContext();
    const root = host();

    renderVikunja(root, context);

    expect(root.textContent).toContain("data.json");
    expect(root.textContent).toMatch(/no sincron\w+/i);
    expect(root.textContent).toContain(".obsidian/");
  });

  it("probar conexión muestra el resultado", async () => {
    const { context, vikunjaTest } = settingsContext();
    const root = host();

    renderVikunja(root, context);
    action(root, "vikunja-test").click();
    await flush();

    expect(vikunjaTest).toHaveBeenCalledTimes(1);
    expect(root.querySelector("[data-nv-vikunja-status]")?.textContent).toContain(
      "Conexión correcta",
    );
  });

  it("con almacén seguro guarda token y Client Secret fuera de data.json", () => {
    const values = new Map<string, string>();
    const secrets: SecretStore = {
      available: () => true,
      get: (id) => values.get(id) ?? null,
      set: (id, value) => {
        values.set(id, value);
      },
    };
    const { context, updateDevice } = settingsContext({ secrets });
    const root = host();

    renderVikunja(root, context);
    expect(root.textContent).toContain("almacén seguro");
    expect(root.textContent).not.toContain("texto plano");
    const token = setting(root, "vikunja:apiToken") as HTMLInputElement;
    token.value = "token-123";
    token.dispatchEvent(new Event("change", { bubbles: true }));
    const cfSecret = setting(root, "vikunja:cfAccessClientSecret") as HTMLInputElement;
    cfSecret.value = "cf-123";
    cfSecret.dispatchEvent(new Event("change", { bubbles: true }));

    expect(values.get("better-home-vikunja-api-token")).toBe("token-123");
    expect(values.get("better-home-vikunja-cf-client-secret")).toBe("cf-123");
    expect(token.value).toBe("");
    expect(token.placeholder).toContain("almacén seguro");
    expect(updateDevice).toHaveBeenLastCalledWith({
      vikunja: {
        baseUrl: "",
        apiToken: "",
        cfAccessClientId: "",
        cfAccessClientSecret: "",
        cacheInVault: true,
      },
    });
  });

  it("con almacén seguro muestra placeholder de guardado y reporta si falla al guardar", () => {
    const failing: SecretStore = {
      available: () => true,
      get: (id) => (id === "better-home-vikunja-api-token" ? "ya-guardado" : null),
      set: () => {
        throw new Error("disco lleno");
      },
    };
    const { context, updateDevice } = settingsContext({ secrets: failing });
    const root = host();

    renderVikunja(root, context);
    const token = setting(root, "vikunja:apiToken") as HTMLInputElement;
    expect(token.value).toBe("");
    expect(token.placeholder).toContain("almacén seguro");
    const before = updateDevice.mock.calls.length;
    token.value = "nuevo";
    token.dispatchEvent(new Event("change", { bubbles: true }));

    expect(updateDevice.mock.calls.length).toBe(before);
    expect(root.querySelector("[data-nv-vikunja-status]")?.textContent).toContain(
      "No se pudo guardar",
    );
  });
});

describe("renderCanvas", () => {
  function canvasContext(
    updateImpl?: (mutator: (layout: HomeLayout) => HomeLayout) => Promise<HomeLayout>,
  ) {
    let grid = { columns: 12, rowHeight: 80, gap: 16 };
    const get = vi.fn(() => ({ grid }) as unknown as HomeLayout);
    const update = vi.fn(async (mutator: (layout: HomeLayout) => HomeLayout) => {
      if (updateImpl) return updateImpl(mutator);
      const next = mutator({ grid } as unknown as HomeLayout);
      grid = next.grid;
      return next;
    });
    const layout = { get, update } as unknown as LayoutRepository;
    const notifier = { info: vi.fn(), error: vi.fn() };
    return { layout, get, update, notifier };
  }

  it("actualiza columns con layout.update", async () => {
    const { layout, update, notifier } = canvasContext();
    const root = host();

    renderCanvas(root, layout, notifier);
    const input = root.querySelector("input.nv-settings__input") as HTMLInputElement;
    expect(input.value).toBe("12");
    input.value = "8";
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();

    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0]![0]({ grid: { columns: 12, rowHeight: 80, gap: 16 } } as HomeLayout).grid.columns).toBe(8);
    const error = root.querySelector('[role="alert"]') as HTMLElement;
    expect(error.hasAttribute("hidden")).toBe(true);
    expect(notifier.error).not.toHaveBeenCalled();
  });

  it("muestra error y restaura el valor si layout.update rechaza", async () => {
    const { layout, update, notifier } = canvasContext(async () => {
      throw new Error("grid.columns fuera de rango");
    });
    const root = host();

    renderCanvas(root, layout, notifier);
    const input = root.querySelector("input.nv-settings__input") as HTMLInputElement;
    input.value = "4";
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    await flush();

    const error = root.querySelector('[role="alert"]') as HTMLElement;
    expect(error.hasAttribute("hidden")).toBe(false);
    expect(error.textContent).toContain("No se pudo actualizar el canvas");
    expect(error.textContent).toContain("grid.columns fuera de rango");
    expect(input.value).toBe("12");
    expect(update).toHaveBeenCalledTimes(1);
    expect(notifier.error).toHaveBeenCalledWith(
      expect.stringContaining("grid.columns fuera de rango"),
    );
  });

  it("restaura el valor sin llamar a update si el input es inválido", () => {
    const { layout, update } = canvasContext();
    const root = host();

    renderCanvas(root, layout);
    const input = root.querySelector("input.nv-settings__input") as HTMLInputElement;
    input.value = "0";
    input.dispatchEvent(new Event("change", { bubbles: true }));

    expect(update).not.toHaveBeenCalled();
    expect(input.value).toBe("12");
  });
});

describe("renderGeneral", () => {
  it("mantiene startup y persiste cambios con device.update", async () => {
    const { context, updateDevice } = settingsContext();
    const root = host();

    renderGeneral(root, context.device);

    setting(root, "openOnStartup").checked = false;
    setting(root, "openOnStartup").dispatchEvent(new Event("change"));
    const mode = setting<HTMLSelectElement>(root, "startupMode");
    mode.value = "replace-active";
    mode.dispatchEvent(new Event("change"));
    await flush();

    expect(updateDevice).toHaveBeenCalledWith({ openOnStartup: false });
    expect(updateDevice).toHaveBeenCalledWith({ startupMode: "replace-active" });
  });

  it("persiste Daily Notes (useCorePlugin, folder, format) y debug", async () => {
    const { context, updateDevice } = settingsContext();
    const root = host();

    renderGeneral(root, context.device);

    setting(root, "daily:useCorePlugin").checked = false;
    setting(root, "daily:useCorePlugin").dispatchEvent(new Event("change"));
    setting(root, "daily:folder").value = "Diarias";
    setting(root, "daily:folder").dispatchEvent(new Event("change"));
    setting(root, "daily:format").value = "YYYY-MM";
    setting(root, "daily:format").dispatchEvent(new Event("change"));
    setting(root, "debug").checked = true;
    setting(root, "debug").dispatchEvent(new Event("change"));
    await flush();

    expect(updateDevice).toHaveBeenCalledWith({ daily: { useCorePlugin: false } });
    expect(updateDevice).toHaveBeenCalledWith({ daily: { folder: "Diarias" } });
    expect(updateDevice).toHaveBeenCalledWith({ daily: { format: "YYYY-MM" } });
    expect(updateDevice).toHaveBeenCalledWith({ debug: true });
  });
});
