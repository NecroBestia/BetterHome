import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import type { ProjectRegistry } from "../../src/domain/ports";
import type { WidgetInstance } from "../../src/domain/layout";
import { WidgetSettingsModal } from "../../src/presentation/canvas/widget-settings-modal";
import { widgetCatalog } from "../../src/presentation/widgets/registry";

function openFolderModal(config: Record<string, unknown>) {
  const spec = widgetCatalog.get("recent")!;
  const instance: WidgetInstance = {
    id: "recent-1",
    type: "recent",
    x: 0,
    y: 0,
    w: 4,
    h: 4,
    config,
  };
  const projects = { list: vi.fn(() => []) } as unknown as ProjectRegistry;
  const onSave = vi.fn();
  const modal = new WidgetSettingsModal(
    {} as App,
    instance,
    spec,
    projects,
    onSave,
    vi.fn(),
    ["X", "Y", "Z"],
  );
  const content = document.createElement("div");
  (content as unknown as { empty(): void }).empty = () => content.replaceChildren();
  (modal as unknown as { contentEl: HTMLElement }).contentEl = content;
  modal.onOpen();
  return { content, onSave, modal };
}

function pickFolder(content: HTMLElement, path: string): void {
  const node = Array.from(content.querySelectorAll<HTMLElement>("[data-nv-folder]")).find(
    (candidate) => candidate.dataset.nvFolder === path,
  );
  if (!node) throw new Error(`falta carpeta ${path} en el picker`);
  node.dispatchEvent(new Event("click", { bubbles: true }));
}

describe("WidgetSettingsModal (campo folder genérico)", () => {
  it("muestra el valor actual y lo edita a mano", () => {
    const { content, onSave, modal } = openFolderModal({ base: "X", limit: 8 });

    const input = content.querySelector(
      '[data-nv-folder-field="base"]',
    ) as HTMLInputElement;
    expect(input.value).toBe("X");
    input.value = "Y";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    content.querySelector(".nv-settings-form__save")!.dispatchEvent(new Event("click"));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ config: expect.objectContaining({ base: "Y" }) }),
    );
    modal.close();
  });

  it("elegir en el buscador de carpetas actualiza el input y guarda", () => {
    const { content, onSave, modal } = openFolderModal({ base: "X", limit: 8 });

    content.querySelector('[data-nv-folder-change="base"]')!.dispatchEvent(
      new Event("click", { bubbles: true }),
    );
    expect(content.querySelector("[data-nv-folder-picker]")!.hasAttribute("hidden")).toBe(false);
    // El picker va debajo del control, no al lado.
    const field = content.querySelector(".nv-settings-form__folder-field")!;
    expect(
      field.querySelector(".nv-settings-form__folder-field .nv-folder-picker"),
    ).not.toBeNull();

    pickFolder(content, "Z");
    expect((content.querySelector('[data-nv-folder-field="base"]') as HTMLInputElement).value).toBe("Z");
    content.querySelector(".nv-settings-form__save")!.dispatchEvent(new Event("click"));

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ config: expect.objectContaining({ base: "Z" }) }),
    );
    modal.close();
  });
});

describe("estilos del buscador de carpetas y del editor de bloques", () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  const pickerCss = readFileSync(
    join(root, "src/styles/widgets/folder-picker.css"),
    "utf8",
  );
  const baseCss = readFileSync(join(root, "src/styles/base.css"), "utf8");

  it("el picker vive en su propio archivo y no en base.css", () => {
    expect(pickerCss).toContain(".nv-folder-picker__row");
    expect(baseCss).not.toContain(".nv-folder-picker__row");
  });

  it("las filas del árbol resetean el estilo de botón del tema", () => {
    expect(pickerCss).toContain(':is(.nv-modal, .nv-settings, .nv-dialog) .nv-folder-picker__row');
    expect(pickerCss).toContain("appearance: none");
    expect(pickerCss).toContain("box-shadow: none");
    // Guía de indentación para los niveles anidados.
    expect(pickerCss).toContain("border-left: 1px solid var(--nv-border-soft)");
    // Sin ruido: buscador con lupa y sin contador.
    expect(pickerCss).toContain(".nv-folder-picker__search-icon");
    expect(pickerCss).not.toContain("__count");
    expect(pickerCss).not.toContain("border: 1px dashed");
  });

  it("el picker va debajo de los controles de cada base, a ancho completo", () => {
    expect(baseCss).toMatch(
      /\.nv-settings-form__blocks-base-row[\s\S]*?flex-direction: column/,
    );
    expect(baseCss).toMatch(
      /\.nv-settings-form__blocks-add[\s\S]*?flex-direction: column/,
    );
    // Sin píldoras ni punteados: breadcrumb plano y botones uniformes.
    expect(baseCss).toContain(".nv-settings-form__blocks-base-seg");
    expect(baseCss).not.toContain("border-radius: 999px");
    expect(baseCss).not.toContain("border: 1px dashed");
  });
});
