// Integración sin runtime de Obsidian: compose con fakes + contratos del canvas.
// No mockea el mundo: usa el fake de app existente y las fábricas reales.

import { webcrypto } from "node:crypto";
import { vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { App, Plugin } from "obsidian";
import { beforeAll, describe, expect, it } from "vitest";
import { CanvasService } from "../src/application/canvas-service";
import { compose, type Container } from "../src/composition/container";
import { EMPTY_LAYOUT } from "../src/domain/layout";
import type { LayoutRepository } from "../src/domain/ports";
import { WIDGETS, widgetCatalog } from "../src/presentation/widgets";
import { FakeApp, FakePlugin } from "./infrastructure/fake-app";

beforeAll(() => {
  if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      value: webcrypto,
    });
  }
});

async function makeComposed(
  options: {
    pluginData?: unknown;
    layoutRaw?: string;
    notifier?: { info: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
  } = {},
): Promise<{ container: Container; app: FakeApp }> {
  const app = new FakeApp();
  if (options.layoutRaw !== undefined) {
    app.vault.setFile("99. Meta/home/layout.json", options.layoutRaw);
  }
  const plugin = new FakePlugin(options.pluginData ?? {}) as FakePlugin & { app: App };
  (plugin as any).app = app.asApp();

  let counter = 0;
  const container = await compose({
    plugin: plugin as unknown as Plugin,
    app: app.asApp(),
    catalog: widgetCatalog,
    ids: { next: () => `widget-${(counter += 1)}` },
    ...(options.notifier ? { notifier: options.notifier } : {}),
  });
  return { container, app };
}

function fakeRepository(): LayoutRepository {
  let layout = JSON.parse(JSON.stringify(EMPTY_LAYOUT)) as typeof EMPTY_LAYOUT;
  return {
    get: () => layout,
    load: async () => ({ ok: true, layout }),
    update: async (mutator) => {
      layout = mutator(layout);
      return layout;
    },
    subscribe: () => () => {},
    dispose: () => {},
  };
}

describe("integration: catálogo y composición real", () => {
  it("los 10 WIDGETS tienen tipos únicos y create función", () => {
    expect(WIDGETS).toHaveLength(10);
    const types = WIDGETS.map((widget) => widget.type);
    expect(new Set(types).size).toBe(types.length);
    for (const widget of WIDGETS) {
      expect(typeof widget.create).toBe("function");
    }
  });

  it("el Container compuesto expone las claves requeridas y dispose", async () => {
    const { container } = await makeComposed();
    for (const key of [
      "layout",
      "device",
      "canvas",
      "canvases",
      "pages",
      "recents",
      "daily",
      "ramos",
      "projects",
      "tasks",
      "workspace",
      "clock",
      "vault",
      "notifier",
      "dispose",
    ]) {
      expect(container).toHaveProperty(key);
    }
    expect(typeof container.dispose).toBe("function");
    expect(() => container.dispose()).not.toThrow();
  });

  it("el canvas del container lee el layout real y carga sin archivo", async () => {
    const { container } = await makeComposed();
    const loaded = await container.layout.load();
    expect(loaded.ok).toBe(true);
    expect(container.canvas.layout()).toEqual(EMPTY_LAYOUT);
    container.dispose();
  });

  it("el libro del container lee el book cargado y selecciona sobre el mismo repositorio", async () => {
    const { container } = await makeComposed();
    await container.layout.load();
    expect(container.canvases.list()).toHaveLength(1);
    const [first] = container.canvases.list();
    expect(first?.id).toBe("home");
    expect(container.canvases.activeId()).toBe("home");
    const created = await container.canvases.create();
    expect(container.canvases.activeId()).toBe(created);
    expect(container.canvases.list()).toHaveLength(2);
    container.dispose();
  });

  it("compose carga el layout y reconcilia lastCanvasId antes de devolver el container", async () => {
    const otherLayout = JSON.parse(JSON.stringify(EMPTY_LAYOUT)) as typeof EMPTY_LAYOUT;
    otherLayout.paths.daily = "Diarias/Otro";
    const rawBook = JSON.stringify({
      version: 2,
      canvases: [
        { id: "home", name: "Home", layout: EMPTY_LAYOUT },
        { id: "otro", name: "Otro", layout: otherLayout },
      ],
    });

    const { container } = await makeComposed({
      layoutRaw: rawBook,
      pluginData: { lastCanvasId: "otro" },
    });

    // El layout ya está cargado (sin llamar load otra vez) y la vista activa
    // corresponde al lastCanvasId persistido en device.
    expect(container.canvases.list().map((canvas) => canvas.id)).toEqual([
      "home",
      "otro",
    ]);
    expect(container.canvases.activeId()).toBe("otro");
    expect(container.canvas.layout().paths.daily).toBe("Diarias/Otro");
    container.dispose();
  });

  it("un layout corrupto no hace fallar compose y bloquea escrituras", async () => {
    const { container } = await makeComposed({ layoutRaw: "{ esto no es json" });

    expect(container.canvases.activeId()).toBe("home");
    expect(container.canvas.layout()).toEqual(EMPTY_LAYOUT);
    await expect(container.layout.update((layout) => layout)).rejects.toThrow();
    container.dispose();
  });

  it("un layout corrupto notifica en el arranque sin impedir que compose devuelva el container", async () => {
    const notifier = { info: vi.fn(), error: vi.fn() };
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    const { container } = await makeComposed({
      layoutRaw: "{ esto no es json",
      notifier,
    });

    expect(notifier.error).toHaveBeenCalledTimes(1);
    expect(notifier.error).toHaveBeenCalledWith(expect.stringContaining("no es JSON válido"));
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining("[better-home]"),
      expect.stringContaining("no es JSON válido"),
    );
    expect(container.layout.corruptRaw?.()).toBe("{ esto no es json");
    container.dispose();
    consoleError.mockRestore();
  });

  it("CanvasService con repositorio fake acepta EMPTY_LAYOUT y agrega el primer widget", async () => {
    const repository = fakeRepository();
    const canvas = new CanvasService(repository, widgetCatalog, {
      next: () => "widget-1",
    });

    expect(canvas.layout()).toEqual(EMPTY_LAYOUT);
    const added = await canvas.add("today");
    expect(added).toMatchObject({
      id: "widget-1",
      type: "today",
      x: 0,
      y: 0,
      w: 4,
      h: 3,
    });
    expect(canvas.layout().widgets).toHaveLength(1);
    canvas.dispose();
  });

  it("no queda 'En construcción' en src/presentation/widgets", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const widgetsDir = resolve(here, "..", "src", "presentation", "widgets");
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile() && entry.name.endsWith(".ts")) files.push(full);
      }
    };
    walk(widgetsDir);

    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      expect(readFileSync(file, "utf8")).not.toContain("En construcción");
    }
  });
});
