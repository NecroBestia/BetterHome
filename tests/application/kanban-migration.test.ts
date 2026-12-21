// Comando de migración Kanban/Tablero: process, reporte, confirmación, sin borrado.

import type { App, Plugin } from "obsidian";
import { describe, expect, it, vi } from "vitest";
import type { VaultFiles } from "../../src/domain/ports";
import {
  DEFAULT_KANBAN_TARGETS,
  migrateKanbanFiles,
  registerKanbanMigrationCommand,
  runKanbanMigrationCommand,
  type KanbanMigrationTarget,
} from "../../src/migrations/kanban-command";
import { FakeNotifier } from "./fakes";

function legacyBlock(projectId: string): string {
  return [
    "```dataviewjs",
    `await dv.view("99. Meta/dashboard/tasks", { project_id: "${projectId}", writesEnabled: false });`,
    "```",
  ].join("\n");
}

function fakeVault(files: Record<string, string> = {}) {
  const state = new Map(Object.entries(files));
  const processed: string[] = [];
  const created: string[] = [];
  const removed: string[] = [];
  const vault: VaultFiles = {
    exists: (path) => state.has(path),
    read: async (path) => state.get(path) ?? null,
    createFolder: async () => {},
    create: async (path, content) => {
      created.push(path);
      state.set(path, content);
    },
    process: async (path, mutate) => {
      processed.push(path);
      const before = state.get(path);
      if (before === undefined) throw new Error(`archivo no encontrado: ${path}`);
      state.set(path, await mutate(before));
    },
    processFrontMatter: async () => {},
  };
  return { vault, state, processed, created, removed };
}

const TARGETS: readonly KanbanMigrationTarget[] = [
  { path: "Kanban.md", projectId: "paiep" },
  { path: "Tablero.md", projectId: "" },
];

describe("DEFAULT_KANBAN_TARGETS", () => {
  it("apunta a Kanban.md y Tablero.md", () => {
    expect(DEFAULT_KANBAN_TARGETS.map((t) => t.path)).toEqual(["Kanban.md", "Tablero.md"]);
  });
});

describe("migrateKanbanFiles", () => {
  it("migra ambos archivos con VaultFiles.process y reporta los cambiados", async () => {
    const { vault, state, processed, created } = fakeVault({
      "Kanban.md": `# Kanban\n\n${legacyBlock("paiep")}\n`,
      "Tablero.md": `# Tablero\n\n${legacyBlock("")}\n`,
    });

    const report = await migrateKanbanFiles(vault, TARGETS);

    expect(report.changed).toEqual(["Kanban.md", "Tablero.md"]);
    expect(report.unchanged).toEqual([]);
    expect(report.missing).toEqual([]);
    expect(report.errors).toEqual([]);
    expect(processed).toEqual(["Kanban.md", "Tablero.md"]);
    expect(state.get("Kanban.md")).toContain("```necros-tasks\nproject_id: paiep\n```");
    expect(state.get("Tablero.md")).toContain("```necros-tasks\nview: today\n```");
    expect(state.get("Kanban.md")).not.toContain("dataviewjs");
    expect(created).toEqual([]);
  });

  it("ya migrado no cambia", async () => {
    const content = "```necros-tasks\nproject_id: paiep\n```\n";
    const { vault, state } = fakeVault({ "Kanban.md": content });

    const report = await migrateKanbanFiles(vault, [{ path: "Kanban.md", projectId: "paiep" }]);

    expect(report.changed).toEqual([]);
    expect(report.unchanged).toEqual(["Kanban.md"]);
    expect(state.get("Kanban.md")).toBe(content);
  });

  it("sin bloque legacy changed:false", async () => {
    const content = "# Sin bloque\n\nTexto.\n";
    const { vault, state } = fakeVault({ "Tablero.md": content });

    const report = await migrateKanbanFiles(vault, [{ path: "Tablero.md", projectId: "" }]);

    expect(report.changed).toEqual([]);
    expect(report.unchanged).toEqual(["Tablero.md"]);
    expect(state.get("Tablero.md")).toBe(content);
  });

  it("archivos ausentes se reportan como missing y no se procesan", async () => {
    const { vault, processed } = fakeVault({ "Kanban.md": legacyBlock("paiep") });

    const report = await migrateKanbanFiles(vault, TARGETS);

    expect(report.missing).toEqual(["Tablero.md"]);
    expect(processed).toEqual(["Kanban.md"]);
  });

  it("conserva el project_id del bloque legacy cuando no se pasa uno", async () => {
    const { vault, state } = fakeVault({ "Kanban.md": legacyBlock("paiep") });

    const report = await migrateKanbanFiles(vault, [{ path: "Kanban.md", projectId: "" }]);

    expect(report.changed).toEqual(["Kanban.md"]);
    expect(state.get("Kanban.md")).toContain("project_id: paiep");
  });

  it("captura errores de process y sigue con los demás", async () => {
    const vault = fakeVault({ "Kanban.md": legacyBlock("paiep"), "Tablero.md": legacyBlock("") }).vault;
    const original = vault.process.bind(vault);
    vault.process = vi.fn(async (path: string, mutate: (content: string) => string | Promise<string>) => {
      if (path === "Kanban.md") throw new Error("disco ocupado");
      return original(path, mutate);
    }) as VaultFiles["process"];

    const report = await migrateKanbanFiles(vault, TARGETS);

    expect(report.errors).toEqual([{ path: "Kanban.md", message: "disco ocupado" }]);
    expect(report.changed).toEqual(["Tablero.md"]);
  });
});

describe("runKanbanMigrationCommand", () => {
  it("no migra si la confirmación es falsa", async () => {
    const { vault, processed } = fakeVault({ "Kanban.md": legacyBlock("paiep") });
    const notifier = new FakeNotifier();
    const confirm = vi.fn(async () => false);

    const report = await runKanbanMigrationCommand({ vault, notifier, targets: TARGETS, confirm });

    expect(report).toBeNull();
    expect(confirm).toHaveBeenCalledWith(["Kanban.md", "Tablero.md"]);
    expect(processed).toEqual([]);
    expect(notifier.infos.join("\n")).toMatch(/cancelada/i);
  });

  it("migra y reporta un resumen cuando se confirma", async () => {
    const { vault, processed } = fakeVault({
      "Kanban.md": legacyBlock("paiep"),
      "Tablero.md": "sin bloque\n",
    });
    const notifier = new FakeNotifier();

    const report = await runKanbanMigrationCommand({
      vault,
      notifier,
      targets: TARGETS,
      confirm: () => true,
    });

    expect(processed).toEqual(["Kanban.md", "Tablero.md"]);
    expect(report?.changed).toEqual(["Kanban.md"]);
    expect(report?.unchanged).toEqual(["Tablero.md"]);
    expect(notifier.infos.join("\n")).toMatch(/1 migrado|1 sin cambios/i);
  });
});

describe("registerKanbanMigrationCommand", () => {
  it("registra el comando sin ejecutar la migración directamente", async () => {
    const { vault, processed } = fakeVault({ "Kanban.md": legacyBlock("paiep") });
    const notifier = new FakeNotifier();
    let callback: (() => void) | null = null;
    const plugin = {
      addCommand: vi.fn((command: { id: string; callback: () => void }) => {
        callback = command.callback;
      }),
    } as unknown as Plugin;

    registerKanbanMigrationCommand(plugin, {
      app: {} as unknown as App,
      vault,
      notifier,
      targets: TARGETS,
      confirm: () => false,
    });

    expect(plugin.addCommand).toHaveBeenCalledTimes(1);
    expect(processed).toEqual([]);
    callback!();
    await vi.waitFor(() => expect(notifier.infos.length).toBeGreaterThan(0));
    expect(processed).toEqual([]);
  });
});
