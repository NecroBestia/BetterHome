import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HomeContext } from "../../src/application/ports";
import { renderAdvanced } from "../../src/presentation/settings/sections/advanced";

function host(): HTMLElement {
  const node = document.createElement("div");
  node.className = "nv-settings";
  document.body.appendChild(node);
  return node;
}

function advancedContext(corruptRaw: string | null | undefined): HomeContext {
  const layout: Record<string, unknown> = {
    get: vi.fn(() => ({})),
  };
  if (corruptRaw !== undefined) {
    layout.corruptRaw = vi.fn(() => corruptRaw);
  }
  return {
    layout,
    vault: { exists: vi.fn(), read: vi.fn(async () => null) },
    device: {
      get: vi.fn(() => ({ legacyImportedAt: null })),
      update: vi.fn(async () => ({})),
    },
    clock: {
      today: vi.fn(() => "2026-12-20"),
      now: vi.fn(() => new Date(2026, 11, 20)),
    },
    notifier: { info: vi.fn(), error: vi.fn() },
    canvases: {},
  } as unknown as HomeContext;
}

function findButton(scope: HTMLElement, label: string): HTMLButtonElement | undefined {
  const buttons = Array.from(scope.querySelectorAll("button"));
  return buttons.find((button) => button.textContent === label) as
    | HTMLButtonElement
    | undefined;
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error("no se pudo leer el blob"));
    reader.readAsText(blob);
  });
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

describe("renderAdvanced", () => {
  it("distingue respaldo completo y resets por alcance, sin confundir con Esquema", () => {
    const root = host();
    renderAdvanced(root, advancedContext(null));

    expect(root.textContent).toContain("sección Esquema");
    const labels = Array.from(root.querySelectorAll("button")).map((b) => b.textContent ?? "");
    expect(labels.some((l) => l.startsWith("Exportar JSON de respaldo"))).toBe(true);
    expect(labels.some((l) => l.startsWith("Restablecer canvas activo"))).toBe(true);
    expect(labels.some((l) => l.startsWith("Resetear todo"))).toBe(true);
    expect(labels.join(" ")).not.toContain("Exportar esquema");
  });
  it("muestra la exportación cruda y descarga el contenido corrupto exacto", async () => {
    const raw = '{ "version": 2, "canvases": [ roto';
    const context = advancedContext(raw);
    const root = host();
    const url = "blob:http://localhost/corrupto";
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue(url);
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    let downloaded: HTMLAnchorElement | null = null;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloaded = this;
    });

    renderAdvanced(root, context);

    expect(root.textContent).toContain("no se sobrescribirá");
    const button = findButton(root, "Exportar copia cruda de layout.json");
    expect(button).toBeDefined();

    button!.click();

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    const blob = createObjectURL.mock.calls[0]![0] as Blob;
    expect(blob.type).toBe("application/json");
    expect(await readBlob(blob)).toBe(raw);
    expect(downloaded).not.toBeNull();
    expect(downloaded!.getAttribute("href")).toBe(url);
    expect(downloaded!.download).toBe("better-home-layout-corrupto-2026-12-20.json");
    expect(revokeObjectURL).toHaveBeenCalledWith(url);
    expect(root.querySelector('[role="status"]')?.textContent).toBe(
      "Copia cruda exportada.",
    );
  });

  it("no muestra el botón crudo si corruptRaw devuelve null", () => {
    const root = host();

    renderAdvanced(root, advancedContext(null));

    expect(findButton(root, "Exportar copia cruda de layout.json")).toBeUndefined();
    expect(root.textContent).not.toContain("no se sobrescribirá");
  });

  it("no muestra el botón crudo si el repositorio no expone corruptRaw", () => {
    const root = host();

    renderAdvanced(root, advancedContext(undefined));

    expect(findButton(root, "Exportar copia cruda de layout.json")).toBeUndefined();
  });

  it("muestra error si falla la exportación cruda", () => {
    const context = advancedContext("{ roto");
    const root = host();
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
      throw new Error("blob falló");
    });

    renderAdvanced(root, context);
    findButton(root, "Exportar copia cruda de layout.json")!.click();

    expect(context.notifier.error).toHaveBeenCalledWith("blob falló");
    expect(root.querySelector('[role="status"]')?.textContent).toBe(
      "Error al exportar: blob falló",
    );
  });
});
