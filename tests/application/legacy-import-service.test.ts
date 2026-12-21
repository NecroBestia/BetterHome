import { describe, expect, it } from "vitest";
import { LegacyImportService } from "../../src/application/legacy-import-service";
import type { CanvasBook } from "../../src/application/ports";
import {
  DEFAULT_DEVICE_SETTINGS,
  type DeviceSettings,
} from "../../src/domain/device-settings";
import {
  EMPTY_BOOK,
  EMPTY_LAYOUT,
  type CanvasDocument,
  type HomeBook,
  type HomeLayout,
  type LayoutValidation,
} from "../../src/domain/layout";
import type {
  DeepPartial,
  LayoutRepository,
  VaultFiles,
} from "../../src/domain/ports";
import {
  FakeClock,
  FakeDeviceSettingsRepository,
  FakeNotifier,
} from "./fakes";

const SCHEMA_MD = `---
schema_version: 1
paths:
  academic: 02. Areas/Academico/ingeniería
  meta: 99. Meta
props:
  ramo: ramo
types:
  clase: clase
heuristics:
  clase_folder_names:
    - Clases
  clase_filename_prefix: "Clase "
exclusions:
  tags:
    - archive
---
`;

const RAMOS_MD = `---
pinnedRamos:
  - Paradigmas Programacion
ramoStatus:
  Calculo I: completado
---
`;

const UI_MD = `---
closedSections:
  archivado: true
---
`;

const PROJECTS_MD = `---
projects:
  - project_id: paiep
    title: PAIEP
    root: 99. Meta/tasks/projects/paiep
    tasks_path: 99. Meta/tasks/projects/paiep/Tasks.md
    kanban_path: 99. Meta/tasks/projects/paiep/Kanban.md
---
`;

function allFiles(): Record<string, string | null> {
  return {
    "99. Meta/schema.md": SCHEMA_MD,
    "99. Meta/config/ramos.md": RAMOS_MD,
    "99. Meta/config/ui.md": UI_MD,
    "99. Meta/config/projects.md": PROJECTS_MD,
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Estado compartido entre el fake de `CanvasBook` y el de `LayoutRepository`,
 *  igual que `CanvasBookService` + `ObsidianLayoutRepository` en producción. */
class MemoryBook {
  book: HomeBook = clone(EMPTY_BOOK);
  activeId = "home";

  active(): CanvasDocument {
    return (
      this.book.canvases.find((canvas) => canvas.id === this.activeId) ??
      this.book.canvases[0]!
    );
  }

  snapshot(): HomeBook {
    return clone(this.book);
  }

  setActiveLayout(layout: HomeLayout): void {
    this.active().layout = clone(layout);
  }

  resetAll(): void {
    this.book = clone(EMPTY_BOOK);
    this.activeId = "home";
  }
}

class FakeCanvasBook implements CanvasBook {
  constructor(
    private readonly mem: MemoryBook,
    private readonly events: string[],
  ) {}

  async initialize(): Promise<void> {}

  list(): readonly { id: string; name: string }[] {
    return this.mem.book.canvases.map(({ id, name }) => ({ id, name }));
  }

  activeId(): string {
    return this.mem.activeId;
  }

  select(id: string): boolean {
    if (!this.mem.book.canvases.some((canvas) => canvas.id === id)) return false;
    this.mem.activeId = id;
    return true;
  }

  async create(): Promise<string> {
    return "nuevo";
  }

  async rename(): Promise<void> {}

  async duplicate(): Promise<string> {
    return "copia";
  }

  async remove(): Promise<void> {}

  async resetAll(): Promise<void> {
    this.events.push("canvases.resetAll");
    this.mem.resetAll();
  }

  async importBook(book: HomeBook, activeId?: string): Promise<void> {
    this.events.push("canvases.importBook");
    this.mem.book = clone(book);
    this.mem.activeId =
      activeId !== undefined && book.canvases.some((canvas) => canvas.id === activeId)
        ? activeId
        : book.canvases[0]!.id;
  }

  snapshot(): HomeBook {
    return this.mem.snapshot();
  }

  subscribe(): () => void {
    return () => undefined;
  }

  dispose(): void {}
}

/** Expone el layout del canvas activo y reemplaza solo ese al escribir. */
class BookLayoutRepository implements LayoutRepository {
  constructor(
    private readonly mem: MemoryBook,
    private readonly events: string[],
  ) {}

  get(): HomeLayout {
    return clone(this.mem.active().layout);
  }

  async load(): Promise<LayoutValidation> {
    return { ok: true, layout: this.get() };
  }

  async update(mutator: (layout: HomeLayout) => HomeLayout): Promise<HomeLayout> {
    this.events.push("layout.update");
    this.mem.setActiveLayout(clone(mutator(this.get())));
    return this.get();
  }

  subscribe(): () => void {
    return () => undefined;
  }

  dispose(): void {}
}

class TrackingVaultFiles implements VaultFiles {
  readonly created: { path: string; content: string }[] = [];
  readonly createdFolders: string[] = [];
  readonly folders = new Set<string>();
  readonly failReads = new Set<string>();
  strictFolders = false;

  constructor(
    private readonly events: string[],
    private readonly files: Record<string, string | null>,
  ) {}

  exists(path: string): boolean {
    return this.created.some((entry) => entry.path === path);
  }

  async read(path: string): Promise<string | null> {
    if (this.failReads.has(path)) throw new Error(`no se pudo leer ${path}`);
    return this.files[path] ?? null;
  }

  async createFolder(path: string): Promise<void> {
    this.createdFolders.push(path);
    let accumulated = "";
    for (const piece of path.split("/").filter(Boolean)) {
      accumulated = accumulated ? `${accumulated}/${piece}` : piece;
      this.folders.add(accumulated);
    }
  }

  async create(path: string, content: string): Promise<void> {
    if (this.strictFolders) {
      const slash = path.lastIndexOf("/");
      const parent = slash > 0 ? path.slice(0, slash) : "";
      if (parent !== "" && !this.folders.has(parent)) {
        throw new Error(`No se pudo crear ${path}: falta la carpeta ${parent}`);
      }
    }
    this.events.push(`backup:${path}`);
    this.created.push({ path, content });
  }

  async process(): Promise<void> {}
  async processFrontMatter(): Promise<void> {}
}

class TrackingDeviceRepository extends FakeDeviceSettingsRepository {
  constructor(
    private readonly events: string[],
    initial: DeepPartial<DeviceSettings> = {},
  ) {
    super(initial);
  }

  async update(patch: DeepPartial<DeviceSettings>): Promise<DeviceSettings> {
    this.events.push("device.update");
    return super.update(patch);
  }
}

/** Layout del segundo canvas, distinto en projects/ramos/paths/widgets. */
function otherCanvasLayout(): HomeLayout {
  const layout = clone(EMPTY_LAYOUT);
  layout.projects = [
    {
      project_id: "otro-proyecto",
      title: "Otro Proyecto",
      root: "99. Meta/tasks/projects/otro",
      tasks_path: "99. Meta/tasks/projects/otro/Tasks.md",
      kanban_path: "99. Meta/tasks/projects/otro/Kanban.md",
    },
  ];
  layout.ramos = { pinned: ["Otro Ramo"], status: { "Otro Ramo": "pausado" }, manual: [] };
  layout.paths = { ...layout.paths, academic: "OTRO/Academico", meta: "OTRO/Meta" };
  layout.widgets = [
    { id: "otro-widget", type: "stats", x: 0, y: 0, w: 6, h: 3, config: {} },
  ];
  return layout;
}

function harness(files: Record<string, string | null> = allFiles()) {
  const events: string[] = [];
  const mem = new MemoryBook();
  const other = otherCanvasLayout();
  mem.book = {
    version: 2,
    canvases: [
      { id: "home", name: "Home", layout: clone(EMPTY_LAYOUT) },
      { id: "otro", name: "Otro", layout: clone(other) },
    ],
  };
  mem.activeId = "home";

  const vault = new TrackingVaultFiles(events, files);
  const layout = new BookLayoutRepository(mem, events);
  const canvases = new FakeCanvasBook(mem, events);
  const device = new TrackingDeviceRepository(events);
  const clock = new FakeClock("2026-12-13", new Date("2026-12-13T14:05:09Z"));
  const notifier = new FakeNotifier();
  const service = new LegacyImportService({
    vault,
    layout,
    device,
    clock,
    notifier,
    canvases,
  });
  return { service, events, vault, layout, device, canvases, clock, notifier, mem, other };
}

function redactExpected(device: DeviceSettings): DeviceSettings {
  const copy = clone(device);
  copy.vikunja.apiToken = "";
  copy.vikunja.cfAccessClientSecret = "";
  return copy;
}

function canvasOf(mem: MemoryBook, id: string): CanvasDocument {
  const canvas = mem.book.canvases.find((item) => item.id === id);
  if (!canvas) throw new Error(`falta canvas ${id}`);
  return canvas;
}

const PARITY_SECTIONS = [
  { title: "Proyectos", bases: ["01.Proyectos"], limit: 5 },
  { title: "Personal", bases: ["02. Areas/Personal"], limit: 5 },
  {
    title: "Escritura",
    bases: [
      "05. Notas Fugaces",
      "06. Notas de Literatura",
      "07. Notas Permanentes",
    ],
    limit: 6,
  },
];

const PARITY_WIDGETS = [
  { id: "legacy-today", type: "today", x: 0, y: 0, w: 12, h: 1, config: {} },
  {
    id: "legacy-tasks",
    type: "tasks",
    x: 0,
    y: 1,
    w: 12,
    h: 7,
    config: { view: "today" },
  },
  { id: "legacy-week", type: "week", x: 0, y: 8, w: 6, h: 5, config: {} },
  {
    id: "legacy-ramos",
    type: "ramos",
    x: 6,
    y: 8,
    w: 6,
    h: 5,
    config: { scope: "reciente" },
  },
  {
    id: "legacy-blocks",
    type: "blocks",
    x: 0,
    y: 13,
    w: 12,
    h: 6,
    config: { sections: PARITY_SECTIONS, limit: 5 },
  },
  {
    id: "legacy-recent",
    type: "recent",
    x: 0,
    y: 19,
    w: 6,
    h: 5,
    config: { base: "07. Notas Permanentes", limit: 8 },
  },
  { id: "legacy-stats", type: "stats", x: 6, y: 19, w: 6, h: 3, config: {} },
];

describe("LegacyImportService", () => {
  it("preview informa conteos y avisos sin escribir nada", async () => {
    const { service, events, vault } = harness();

    const preview = await service.preview();

    expect(preview.projects).toBe(1);
    expect(preview.pinnedRamos).toBe(1);
    expect(preview.ramoStatus).toBe(1);
    expect(preview.paths).toBeGreaterThan(0);
    expect(preview.closedSections).toBe(1);
    expect(preview.warnings.join("\n")).toMatch(/dashboard/);
    expect(events).toEqual([]);
    expect(vault.created).toEqual([]);
  });

  it("import(paridad) hace backup antes de tocar layout/device y escribe los 7 accesorios", async () => {
    const { service, events, vault, layout, device, notifier } = harness();

    const result = await service.import("parity");

    expect(result.imported).toBe(true);
    expect(result.mode).toBe("parity");
    expect(events[0]).toMatch(
      /^backup:99\. Meta\/home\/layout\.backup-\d{8}-\d{6}\.json$/,
    );
    expect(events.indexOf("layout.update")).toBeGreaterThan(0);
    expect(events.indexOf("device.update")).toBeGreaterThan(
      events.indexOf("layout.update"),
    );
    expect(vault.created).toHaveLength(1);
    expect(vault.created[0]!.content).toContain('"widgets"');

    const imported = layout.get();
    expect(imported.widgets).toEqual(PARITY_WIDGETS);
    expect(imported.projects.map((project) => project.title)).toEqual(["PAIEP"]);
    expect(imported.ramos.pinned).toEqual(["Paradigmas Programacion"]);
    expect(imported.ramos.status["Calculo I"]).toBe("completado");
    expect(imported.paths.academic).toBe("02. Areas/Academico/ingeniería");
    expect(imported.heuristics.clase_filename_prefix).toBe("Clase ");

    expect(device.get().legacyImportedAt).toBe("2026-12-13T14:05:09.000Z");
    expect(device.get().closedSections.archivado).toBe(true);
    expect(notifier.infos.join("\n")).toMatch(/paridad/i);
  });

  it("import(empty) deja widgets vacío pero importa los datos compartidos", async () => {
    const { service, vault, layout, device } = harness();

    const result = await service.import("empty");

    expect(result.imported).toBe(true);
    expect(result.mode).toBe("empty");
    expect(vault.created).toHaveLength(1);
    const imported = layout.get();
    expect(imported.widgets).toEqual([]);
    expect(imported.projects.map((project) => project.title)).toEqual(["PAIEP"]);
    expect(imported.ramos.pinned).toEqual(["Paradigmas Programacion"]);
    expect(imported.paths.academic).toBe("02. Areas/Academico/ingeniería");
    expect(imported.heuristics.clase_filename_prefix).toBe("Clase ");
    expect(device.get().legacyImportedAt).not.toBeNull();
  });

  it("import(paridad) reemplaza solo los widgets del canvas activo y preserva el otro canvas", async () => {
    const { service, mem, other } = harness();

    await service.import("parity");

    const active = canvasOf(mem, "home");
    expect(active.layout.widgets).toEqual(PARITY_WIDGETS);
    expect(active.layout.projects.map((project) => project.title)).toEqual([
      "PAIEP",
    ]);
    expect(mem.book.canvases).toHaveLength(2);
    expect(canvasOf(mem, "otro").layout).toEqual(other);
  });

  it("import(empty) deja el canvas activo sin widgets y preserva el otro canvas", async () => {
    const { service, mem, other } = harness();

    await service.import("empty");

    expect(canvasOf(mem, "home").layout.widgets).toEqual([]);
    expect(canvasOf(mem, "otro").layout).toEqual(other);
  });

  it("el backup contiene el libro completo y el canvas activo antes de escribir", async () => {
    const { service, vault, events } = harness();

    await service.import("parity");

    const payload = JSON.parse(vault.created[0]!.content);
    expect(events[0]).toMatch(/^backup:/);
    expect(payload.activeCanvasId).toBe("home");
    expect(payload.book.version).toBe(2);
    expect(payload.book.canvases.map((canvas: CanvasDocument) => canvas.id)).toEqual([
      "home",
      "otro",
    ]);
    // El backup es anterior a la escritura: device aún no tiene legacyImportedAt.
    expect(payload.device.legacyImportedAt).toBeNull();
    expect(vault.created[0]!.content).toContain('"book"');
  });

  it("la segunda importación es idempotente y no borra archivos", async () => {
    const { service, vault, layout, device } = harness();

    await service.import("parity");
    const before = JSON.stringify({ layout: layout.get(), device: device.get() });
    const second = await service.import("parity");

    expect(second.imported).toBe(false);
    expect(second.skipped).toBe(true);
    expect(vault.created).toHaveLength(1);
    expect(JSON.stringify({ layout: layout.get(), device: device.get() })).toBe(
      before,
    );
    expect(await vault.read("99. Meta/schema.md")).not.toBeNull();
  });

  it("exportJson incluye book y activeCanvasId además del layout activo", async () => {
    const { service, other, layout, device } = harness();
    await service.import("parity");

    const parsed = JSON.parse(service.exportJson());

    expect(parsed.activeCanvasId).toBe("home");
    expect(parsed.book.version).toBe(2);
    expect(parsed.book.canvases).toHaveLength(2);
    expect(
      parsed.book.canvases.find((canvas: CanvasDocument) => canvas.id === "otro")
        .layout,
    ).toEqual(other);
    expect(parsed.device.legacyImportedAt).toBe("2026-12-13T14:05:09.000Z");
    expect(parsed.layout).toEqual(layout.get());
    expect(parsed.device).toEqual(redactExpected(device.get()));
  });

  it("backup y export redactan tokens y secretos de Vikunja", async () => {
    const { service, vault, device } = harness();
    await device.update({
      vikunja: {
        baseUrl: "https://vikunja.example",
        apiToken: "token-secreto-123",
        cfAccessClientId: "client-id-publico",
        cfAccessClientSecret: "cf-secreto-456",
      },
    });

    await service.import("parity");

    const backupText = vault.created[0]!.content;
    const backup = JSON.parse(backupText);
    expect(backup.device.vikunja).toEqual({
      baseUrl: "https://vikunja.example",
      apiToken: "",
      cfAccessClientId: "client-id-publico",
      cfAccessClientSecret: "",
      cacheInVault: true,
    });
    expect(backupText).not.toContain("token-secreto-123");
    expect(backupText).not.toContain("cf-secreto-456");

    const exportText = service.exportJson();
    const exported = JSON.parse(exportText);
    expect(exported.device.vikunja.apiToken).toBe("");
    expect(exported.device.vikunja.cfAccessClientSecret).toBe("");
    expect(exported.device.vikunja.baseUrl).toBe("https://vikunja.example");
    expect(exported.device.vikunja.cfAccessClientId).toBe("client-id-publico");
    expect(exportText).not.toContain("token-secreto-123");
    expect(exportText).not.toContain("cf-secreto-456");
  });

  it("crea la carpeta de backups antes de escribir en un vault sin 99. Meta/home", async () => {
    const { service, vault, events } = harness();
    vault.strictFolders = true;

    await expect(service.import("parity")).resolves.toMatchObject({ imported: true });

    expect(vault.createdFolders).toContain("99. Meta/home");
    expect(vault.created).toHaveLength(1);
    expect(events[0]).toMatch(/^backup:/);
  });

  it("exportScheme guarda solo book/canvases y nunca credenciales", async () => {
    const { service, device } = harness();
    await device.update({
      vikunja: {
        baseUrl: "https://vikunja.example",
        apiToken: "token-secreto-123",
        cfAccessClientId: "client-id",
        cfAccessClientSecret: "cf-secreto-456",
      },
    });
    const raw = service.exportScheme();
    const parsed = JSON.parse(raw);
    expect(parsed.kind).toBe("better-home-scheme");
    expect(parsed.version).toBe(1);
    expect(parsed.book.version).toBe(2);
    expect(parsed.book.canvases.length).toBeGreaterThan(0);
    expect(parsed.activeCanvasId).toBeTruthy();
    expect(raw).not.toContain("token-secreto-123");
    expect(raw).not.toContain("cf-secreto-456");
    expect(raw).not.toContain("apiToken");
  });

  it("importScheme valida, guarda backup, reemplaza el libro y persiste el canvas activo", async () => {
    const { service, device, mem, vault, events } = harness();
    const custom = clone(EMPTY_BOOK);
    custom.canvases[0]!.name = "Importado";
    const raw = JSON.stringify({
      kind: "better-home-scheme",
      version: 1,
      activeCanvasId: "home",
      book: custom,
    });

    const result = await service.importScheme(raw);

    expect(result.canvases).toBe(1);
    expect(result.backupPath).toMatch(/layout\.backup-/);
    expect(mem.book.canvases[0]!.name).toBe("Importado");
    expect(device.get().lastCanvasId).toBe("home");
    expect(events).toContain("canvases.importBook");
    expect(vault.created.some((entry) => entry.path === result.backupPath)).toBe(true);
  });

  it("importScheme rechaza archivos inválidos o de otra versión sin escribir backup", async () => {
    const { service, vault } = harness();
    await expect(service.importScheme("no-json")).rejects.toThrow(/JSON/);
    await expect(service.importScheme("{}")).rejects.toThrow(/esquema/);
    await expect(
      service.importScheme(
        JSON.stringify({ kind: "better-home-scheme", version: 99, book: EMPTY_BOOK }),
      ),
    ).rejects.toThrow(/Versión/);
    await expect(
      service.importScheme(
        JSON.stringify({ kind: "better-home-scheme", version: 1, book: { version: 2, canvases: [] } }),
      ),
    ).rejects.toThrow(/inválido/);
    expect(vault.created).toHaveLength(0);
  });

  it("newScheme guarda backup y crea un Home vacío desde cero", async () => {
    const { service, mem, device, vault, layout } = harness();
    mem.book.canvases[0]!.name = "Personalizado";
    mem.book.canvases[0]!.layout.widgets = [
      { id: "w1", type: "stats", x: 0, y: 0, w: 4, h: 3, config: {} },
    ];
    mem.activeId = "home";

    const result = await service.newScheme();

    expect(result.backupPath).toMatch(/layout\.backup-/);
    expect(mem.book.canvases).toHaveLength(1);
    expect(mem.book.canvases[0]!.name).toBe("Home");
    expect(mem.book.canvases[0]!.layout.widgets).toEqual([]);
    expect(device.get().lastCanvasId).toBe("home");
    expect(vault.created.some((entry) => entry.path === result.backupPath)).toBe(true);
    expect(layout.get()).toEqual(EMPTY_LAYOUT);
  });

  it("dos importaciones concurrentes: solo una escribe y muta", async () => {
    const { service, events, vault, device, layout } = harness();

    const [first, second] = await Promise.all([
      service.import("parity"),
      service.import("empty"),
    ]);

    expect(first.imported).toBe(true);
    expect(second.imported).toBe(false);
    expect(second.skipped).toBe(true);
    expect(second.mode).toBeNull();
    expect(second.backupPath).toBeNull();
    expect(vault.created).toHaveLength(1);
    expect(events.filter((event) => event.startsWith("backup:"))).toHaveLength(1);
    expect(events.filter((event) => event === "layout.update")).toHaveLength(1);
    expect(events.filter((event) => event === "device.update")).toHaveLength(1);
    expect(device.get().legacyImportedAt).not.toBeNull();
    expect(layout.get().widgets.length).toBeGreaterThan(0);
  });

  it("los fallos de lectura se reportan como avisos antes que los del parser", async () => {
    const { service, vault } = harness();
    vault.failReads.add("99. Meta/config/ui.md");

    const preview = await service.preview();

    expect(preview.warnings[0]).toBe("no se pudo leer 99. Meta/config/ui.md");
    expect(preview.warnings).toContain("falta config/ui.md");
  });

  it("resetCanvas vacía solo los widgets del canvas activo y conserva el otro", async () => {
    const { service, vault, layout, device, mem, other } = harness();
    await service.import("parity");
    const before = layout.get();

    await service.resetCanvas();

    const after = layout.get();
    expect(after.widgets).toEqual([]);
    expect(after.projects).toEqual(before.projects);
    expect(after.ramos).toEqual(before.ramos);
    expect(after.paths).toEqual(before.paths);
    expect(device.get().legacyImportedAt).not.toBeNull();
    expect(canvasOf(mem, "otro").layout).toEqual(other);
    expect(vault.created).toHaveLength(2);
  });

  it("resetAll deja un único Home vacío y device en defaults, con backup del libro", async () => {
    const { service, events, vault, layout, device, canvases, mem } = harness();
    await service.import("parity");

    await service.resetAll();

    expect(events).toContain("canvases.resetAll");
    expect(mem.book.version).toBe(2);
    expect(mem.book.canvases).toHaveLength(1);
    expect(mem.book.canvases[0]!.id).toBe("home");
    expect(mem.activeId).toBe("home");
    expect(layout.get()).toEqual(EMPTY_LAYOUT);
    expect(device.get().legacyImportedAt).toBeNull();
    expect(device.get().closedSections).toEqual({});
    expect(device.get().recents).toEqual([]);
    expect(device.get().daily).toEqual(DEFAULT_DEVICE_SETTINGS.daily);
    expect(canvases.snapshot().canvases).toHaveLength(1);
    expect(vault.created).toHaveLength(2);
    expect(events.filter((event) => event.startsWith("backup:"))).toHaveLength(2);
  });

  it("importa sin archivos legacy sin lanzar y conserva el layout válido", async () => {
    const { service, layout } = harness({});

    const result = await service.import("empty");

    expect(result.imported).toBe(true);
    expect(result.preview.warnings.length).toBeGreaterThan(0);
    expect(layout.get().widgets).toEqual([]);
  });
});
