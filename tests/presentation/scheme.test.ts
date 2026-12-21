import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeContext } from "../../src/application/ports";
import { DEFAULT_DEVICE_SETTINGS } from "../../src/domain/device-settings";
import { EMPTY_BOOK, type HomeBook } from "../../src/domain/layout";
import { renderScheme } from "../../src/presentation/settings/sections/scheme";

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function host(): HTMLElement {
  const node = document.createElement("div");
  node.className = "nv-settings";
  document.body.appendChild(node);
  return node;
}

function makeContext(initialBook: HomeBook = clone(EMPTY_BOOK)) {
  let book = clone(initialBook);
  let activeId = "home";
  const createdFiles = new Set<string>();
  const vault = {
    exists: vi.fn(
      (path: string) => path === "99. Meta/home" || createdFiles.has(path),
    ),
    createFolder: vi.fn(async () => {}),
    create: vi.fn(async (path: string) => {
      createdFiles.add(path);
    }),
  };
  const deviceState = {
    ...DEFAULT_DEVICE_SETTINGS,
    lastCanvasId: "home" as string | null,
  };
  const device = {
    get: vi.fn(() => deviceState),
    update: vi.fn(async (patch: { lastCanvasId?: string }) => {
      if (patch.lastCanvasId !== undefined) deviceState.lastCanvasId = patch.lastCanvasId;
      return deviceState;
    }),
  };
  const canvases = {
    activeId: vi.fn(() => activeId),
    snapshot: vi.fn(() => clone(book)),
    importBook: vi.fn(async (next: HomeBook, target?: string) => {
      book = clone(next);
      activeId =
        target && next.canvases.some((canvas) => canvas.id === target)
          ? target
          : next.canvases[0]!.id;
    }),
  };
  const context = {
    vault,
    layout: { get: vi.fn(() => ({})) },
    device,
    clock: {
      today: vi.fn(() => "2026-12-20"),
      now: vi.fn(() => new Date(2026, 11, 20, 10, 30, 0)),
    },
    notifier: { info: vi.fn(), error: vi.fn() },
    canvases,
  } as unknown as HomeContext;
  return { context, bookRef: () => book, device, vault, canvases, deviceState };
}

beforeEach(() => {
  if (typeof URL.createObjectURL !== "function") {
    Object.defineProperty(URL, "createObjectURL", {
      value: () => "",
      writable: true,
      configurable: true,
    });
  }
  if (typeof URL.revokeObjectURL !== "function") {
    Object.defineProperty(URL, "revokeObjectURL", {
      value: () => {},
      writable: true,
      configurable: true,
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

function action(scope: HTMLElement, name: string): HTMLButtonElement {
  const node = scope.querySelector<HTMLButtonElement>(`[data-nv-action="${name}"]`);
  if (!node) throw new Error(`falta acción ${name}`);
  return node;
}

describe("renderScheme", () => {
  it("distingue el esquema portable del respaldo completo de Avanzado", () => {
    const { context } = makeContext();
    const root = host();
    renderScheme(root, context);

    expect(action(root, "scheme-export").textContent).toContain("sin preferencias");
    expect(action(root, "scheme-import").textContent).toContain("todos los lienzos");
    expect(action(root, "scheme-new").textContent).toContain("todos los lienzos");
    expect(root.textContent).toContain("respaldo completo");
  });

  it("exporta el esquema como JSON descargable", async () => {
    const { context } = makeContext();
    const root = host();
    const url = "blob:http://localhost/esquema";
    vi.spyOn(URL, "createObjectURL").mockReturnValue(url);
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    let downloaded: HTMLAnchorElement | null = null;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloaded = this;
    });

    renderScheme(root, context);
    action(root, "scheme-export").click();

    expect(downloaded).not.toBeNull();
    expect(downloaded!.download).toBe("better-home-scheme-2026-12-20.json");
    expect(root.querySelector('[role="status"]')?.textContent).toBe("Esquema exportado como JSON.");
  });

  it("importa un esquema desde archivo y crea uno desde cero con confirmación", async () => {
    const { context, bookRef, canvases, deviceState } = makeContext();
    const root = host();
    renderScheme(root, context);

    const custom = clone(EMPTY_BOOK);
    custom.canvases[0]!.name = "Importado";
    const payload = JSON.stringify({
      kind: "better-home-scheme",
      version: 1,
      activeCanvasId: "home",
      book: custom,
    });
    const input = root.querySelector<HTMLInputElement>("[data-nv-scheme-import-input]")!;
    const file = { text: async () => payload } as unknown as File;
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    input.dispatchEvent(new Event("change"));
    await vi.waitFor(() => expect(canvases.importBook).toHaveBeenCalledTimes(1));
    expect(bookRef().canvases[0]!.name).toBe("Importado");
    expect(deviceState.lastCanvasId).toBe("home");
    expect(canvases.importBook).toHaveBeenCalledWith(expect.anything(), "home");

    vi.spyOn(window, "confirm").mockReturnValue(true);
    action(root, "scheme-new").click();
    await vi.waitFor(() => expect(canvases.importBook).toHaveBeenCalledTimes(2));
    expect(bookRef().canvases[0]!.name).toBe("Home");
    expect(canvases.importBook).toHaveBeenLastCalledWith(expect.anything(), "home");
  });
});
