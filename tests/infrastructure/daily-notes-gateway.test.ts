import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ObsidianDailyNotesGateway,
  formatDailyPath,
  type DailyNotesConfig,
  type DailyNotesCore,
  type DailyNotesDeps,
} from "../../src/infrastructure/obsidian/daily-notes-gateway";

interface Harness extends DailyNotesDeps {
  readonly created: string[];
  readonly folders: string[];
  readonly opened: string[];
  readonly existsSet: Set<string>;
}

function makeDeps(overrides: Partial<DailyNotesDeps> = {}): Harness {
  const created: string[] = [];
  const folders: string[] = [];
  const opened: string[] = [];
  const existsSet = new Set<string>();

  const base: DailyNotesDeps = {
    fallback: { folder: "00. Diarias", format: "YYYY-MM-DD" },
    today: () => "2026-12-13",
    core: () => null,
    exists: (path) => existsSet.has(path),
    createFolder: async (path) => {
      folders.push(path);
    },
    create: async (path) => {
      created.push(path);
      existsSet.add(path);
    },
    open: async (path) => {
      opened.push(path);
    },
  };

  const deps = { ...base, ...overrides, created, folders, opened, existsSet };
  return deps as Harness;
}

describe("formatDailyPath", () => {
  it("respeta una configuración simple", () => {
    expect(formatDailyPath("00. Diarias", "YYYY-MM-DD", "2026-12-13")).toBe(
      "00. Diarias/2026-12-13.md",
    );
  });

  it("respeta formatos anidados", () => {
    expect(formatDailyPath("Diarios", "YYYY/MM/YYYY-MM-DD", "2026-12-13")).toBe(
      "Diarios/2026/12/2026-12-13.md",
    );
  });

  it("acepta carpeta vacía", () => {
    expect(formatDailyPath("", "YYYY-MM-DD", "2026-12-13")).toBe(
      "2026-12-13.md",
    );
  });
});

describe("ObsidianDailyNotesGateway", () => {
  let deps: Harness;
  let gateway: ObsidianDailyNotesGateway;

  beforeEach(() => {
    deps = makeDeps();
    gateway = new ObsidianDailyNotesGateway(deps);
  });

  it("todayPath usa la configuración de respaldo cuando el core no está", () => {
    expect(gateway.todayPath()).toBe("00. Diarias/2026-12-13.md");
  });

  it("todayPath respeta la configuración del core cuando está habilitado", () => {
    const core: DailyNotesCore = {
      config: () => ({ folder: "Diarios", format: "YYYY/MM/YYYY-MM-DD" }),
      create: async () => null,
    };
    gateway = new ObsidianDailyNotesGateway(makeDeps({ core: () => core }));
    expect(gateway.todayPath()).toBe("Diarios/2026/12/2026-12-13.md");
  });

  it("ensure crea la nota de respaldo y devuelve su path", async () => {
    await expect(gateway.ensure("2026-12-13")).resolves.toBe(
      "00. Diarias/2026-12-13.md",
    );
    expect(deps.created).toEqual(["00. Diarias/2026-12-13.md"]);
    expect(deps.folders).toEqual(["00. Diarias"]);
  });

  it("ensure no recrea una nota existente", async () => {
    deps.existsSet.add("00. Diarias/2026-12-13.md");
    await expect(gateway.ensure("2026-12-13")).resolves.toBe(
      "00. Diarias/2026-12-13.md",
    );
    expect(deps.created).toEqual([]);
  });

  it("ensure devuelve null si falla la creación", async () => {
    gateway = new ObsidianDailyNotesGateway(
      makeDeps({
        create: async () => {
          throw new Error("sin permisos");
        },
      }),
    );
    await expect(gateway.ensure("2026-12-13")).resolves.toBeNull();
  });

  it("ensure crea las carpetas intermedias de un formato anidado", async () => {
    const config: DailyNotesConfig = {
      folder: "Diarios",
      format: "YYYY/MM/YYYY-MM-DD",
    };
    deps = makeDeps({ fallback: config });
    gateway = new ObsidianDailyNotesGateway(deps);
    await expect(gateway.ensure("2026-12-13")).resolves.toBe(
      "Diarios/2026/12/2026-12-13.md",
    );
    expect(deps.folders).toEqual(["Diarios", "Diarios/2026", "Diarios/2026/12"]);
  });

  it("ensure delega en el core cuando está habilitado", async () => {
    const create = vi.fn(async () => "Diarios/2026-12-13.md");
    const core: DailyNotesCore = {
      config: () => ({ folder: "Diarios", format: "YYYY-MM-DD" }),
      create,
    };
    gateway = new ObsidianDailyNotesGateway(makeDeps({ core: () => core }));

    await expect(gateway.ensure("2026-12-13")).resolves.toBe(
      "Diarios/2026-12-13.md",
    );
    expect(create).toHaveBeenCalledWith("2026-12-13");
    expect(deps.created).toEqual([]);
  });

  it("ensure devuelve null si el core falla", async () => {
    const core: DailyNotesCore = {
      config: () => ({ folder: "Diarios", format: "YYYY-MM-DD" }),
      create: async () => null,
    };
    gateway = new ObsidianDailyNotesGateway(makeDeps({ core: () => core }));
    await expect(gateway.ensure("2026-12-13")).resolves.toBeNull();
  });

  it("open delega en el workspace", async () => {
    await gateway.open("00. Diarias/2026-12-13.md");
    expect(deps.opened).toEqual(["00. Diarias/2026-12-13.md"]);
  });

  it("con requireCore false ignora el core aunque exista y crea manualmente", async () => {
    const create = vi.fn(async () => "Diarios/2026-12-13.md");
    const config = vi.fn(() => ({ folder: "Diarios", format: "YYYY-MM-DD" }));
    const core: DailyNotesCore = { config, create };
    deps = makeDeps({ core: () => core, requireCore: () => false });
    gateway = new ObsidianDailyNotesGateway(deps);

    expect(gateway.todayPath()).toBe("00. Diarias/2026-12-13.md");
    expect(config).not.toHaveBeenCalled();

    await expect(gateway.ensure("2026-12-13")).resolves.toBe(
      "00. Diarias/2026-12-13.md",
    );
    expect(create).not.toHaveBeenCalled();
    expect(deps.created).toEqual(["00. Diarias/2026-12-13.md"]);
  });

  it("con requireCore true y core presente usa el core, y sin core todayPath es null", async () => {
    const create = vi.fn(async () => "Diarios/2026-12-13.md");
    const core: DailyNotesCore = {
      config: () => ({ folder: "Diarios", format: "YYYY-MM-DD" }),
      create,
    };
    gateway = new ObsidianDailyNotesGateway(
      makeDeps({ core: () => core, requireCore: () => true }),
    );
    expect(gateway.todayPath()).toBe("Diarios/2026-12-13.md");
    await expect(gateway.ensure("2026-12-13")).resolves.toBe("Diarios/2026-12-13.md");
    expect(create).toHaveBeenCalledWith("2026-12-13");

    gateway = new ObsidianDailyNotesGateway(
      makeDeps({ core: () => null, requireCore: () => true }),
    );
    expect(gateway.todayPath()).toBeNull();
  });

  it("reevalúa el fallback en cada llamada", () => {
    let config: DailyNotesConfig = { folder: "Viejo", format: "YYYY-MM-DD" };
    gateway = new ObsidianDailyNotesGateway(
      makeDeps({ fallback: () => config }),
    );
    expect(gateway.todayPath()).toBe("Viejo/2026-12-13.md");

    config = { folder: "Nuevo", format: "YYYY/MM/DD" };
    expect(gateway.todayPath()).toBe("Nuevo/2026/12/13.md");
  });
});
