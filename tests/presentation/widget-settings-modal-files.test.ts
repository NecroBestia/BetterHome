import { describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import type { WidgetInstance } from "../../src/domain/layout";
import type { WidgetSpec } from "../../src/domain/model";
import type { ProjectRegistry, VaultEntry } from "../../src/domain/ports";
import { WidgetSettingsModal } from "../../src/presentation/canvas/widget-settings-modal";
import { widgetCatalog } from "../../src/presentation/widgets/registry";

const SPEC = {
  type: "demo",
  name: "Demo",
  description: "",
  icon: "file",
  defaultSize: { w: 4, h: 4 },
  configSchema: [
    { key: "folder", label: "Carpeta", type: "folder", default: "", hint: "Ayuda carpeta" },
    {
      key: "note",
      label: "Nota",
      type: "file",
      default: "",
      extensions: ["md"],
      hint: "Ayuda archivo",
    },
    {
      key: "notes",
      label: "Notas",
      type: "files",
      default: [],
      extensions: ["md"],
    },
  ],
} as unknown as WidgetSpec;

const ENTRIES: VaultEntry[] = [
  { path: "Carpeta", kind: "folder" },
  { path: "Carpeta/Vacia", kind: "folder" },
  { path: "Carpeta/Nota.md", kind: "file", extension: "md" },
  { path: "Carpeta/Otra.md", kind: "file", extension: "md" },
  { path: "Carpeta/foto.png", kind: "file", extension: "png" },
];

function openModal(
  config: Record<string, unknown> = {},
  choices: readonly (VaultEntry | string)[] = ENTRIES,
) {
  const instance: WidgetInstance = {
    id: "demo-1",
    type: "demo",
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
    SPEC,
    projects,
    onSave,
    vi.fn(),
    choices,
  );
  const content = document.createElement("div");
  (content as unknown as { empty(): void }).empty = () => content.replaceChildren();
  (modal as unknown as { contentEl: HTMLElement }).contentEl = content;
  modal.onOpen();
  return { content, onSave, modal };
}

function hintTexts(content: HTMLElement): string[] {
  return Array.from(content.querySelectorAll(".nv-settings-form__hint")).map(
    (node) => node.textContent ?? "",
  );
}

describe("WidgetSettingsModal (campos file/files/hints)", () => {
  it("renderiza folder, file y files con inputs editables y muestra los hints", () => {
    const { content, modal } = openModal({ folder: "Carpeta", note: "Carpeta/Nota.md" });
    expect(
      (content.querySelector('[data-nv-folder-field="folder"]') as HTMLInputElement).value,
    ).toBe("Carpeta");
    expect(
      (content.querySelector('[data-nv-file-field="note"]') as HTMLInputElement).value,
    ).toBe("Carpeta/Nota.md");
    expect(content.querySelector('[data-nv-files-pick="notes"]')).not.toBeNull();
    const hints = hintTexts(content);
    expect(hints).toContain("Ayuda carpeta");
    expect(hints).toContain("Ayuda archivo");
    modal.close();
  });

  it("el picker de folder muestra carpetas reales, incluidas vacías", () => {
    const { content, modal } = openModal();
    content.querySelector('[data-nv-folder-change="folder"]')!.dispatchEvent(
      new Event("click", { bubbles: true }),
    );
    const picker = content.querySelector("[data-nv-folder-picker]")!;
    expect(picker.hasAttribute("hidden")).toBe(false);
    const vacia = Array.from(
      picker.querySelectorAll<HTMLElement>("[data-nv-folder]"),
    ).find((row) => row.dataset.nvFolder === "Carpeta/Vacia");
    expect(vacia).not.toBeNull();
    expect(picker.querySelector('[data-nv-file="Carpeta/Nota.md"]')).toBeNull();
    modal.close();
  });

  it("elegir un archivo en el picker actualiza el input y Guardar lo persiste", () => {
    const { content, onSave, modal } = openModal({ folder: "Carpeta" });
    content.querySelector('[data-nv-file-change="note"]')!.dispatchEvent(
      new Event("click", { bubbles: true }),
    );
    const picker = content.querySelector("[data-nv-folder-picker]")!;
    expect(picker.hasAttribute("hidden")).toBe(false);
    const file = picker.querySelector<HTMLElement>('[data-nv-file="Carpeta/Nota.md"]')!;
    file.click();
    expect(
      (content.querySelector('[data-nv-file-field="note"]') as HTMLInputElement).value,
    ).toBe("Carpeta/Nota.md");
    content.querySelector(".nv-settings-form__save")!.dispatchEvent(new Event("click"));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({
          folder: "Carpeta",
          note: "Carpeta/Nota.md",
          notes: [],
        }),
      }),
    );
    modal.close();
  });

  it("files lista los paths elegidos, permite agregar y quitar, y guarda el array", () => {
    const { content, onSave, modal } = openModal({ notes: ["Carpeta/Nota.md"] });
    expect(
      content.querySelector('[data-nv-selected-file="Carpeta/Nota.md"]'),
    ).not.toBeNull();
    content.querySelector('[data-nv-files-pick="notes"]')!.dispatchEvent(
      new Event("click", { bubbles: true }),
    );
    const picker = content.querySelector("[data-nv-folder-picker]")!;
    expect(picker.hasAttribute("hidden")).toBe(false);
    picker.querySelector<HTMLElement>('[data-nv-file="Carpeta/Otra.md"]')!.click();
    expect(
      content.querySelector('[data-nv-selected-file="Carpeta/Otra.md"]'),
    ).not.toBeNull();

    content
      .querySelector('[data-nv-file-remove="Carpeta/Nota.md"]')!
      .dispatchEvent(new Event("click", { bubbles: true }));
    expect(
      content.querySelector('[data-nv-selected-file="Carpeta/Nota.md"]'),
    ).toBeNull();
    content.querySelector(".nv-settings-form__save")!.dispatchEvent(new Event("click"));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({ notes: ["Carpeta/Otra.md"] }),
      }),
    );
    modal.close();
  });

  it("acepta strings como entradas (compatibilidad) para campos folder", () => {
    const { content, modal } = openModal({}, ["X", "Y"]);
    content.querySelector('[data-nv-folder-change="folder"]')!.dispatchEvent(
      new Event("click", { bubbles: true }),
    );
    expect(content.querySelector('[data-nv-folder="Y"]')).not.toBeNull();
    modal.close();
  });

  it("el schema real de photo usa picker de carpeta y lista de imágenes del vault", () => {
    const entries: VaultEntry[] = [
      { path: "Fotos", kind: "folder" },
      { path: "Fotos/a.png", kind: "file", extension: "png" },
      { path: "Fotos/b.jpg", kind: "file", extension: "jpg" },
      { path: "Notas/Nota.md", kind: "file", extension: "md" },
    ];
    const instance: WidgetInstance = {
      id: "photo-1",
      type: "photo",
      x: 0,
      y: 0,
      w: 4,
      h: 4,
      config: { folder: "Fotos", paths: ["Fotos/a.png"] },
    };
    const onSave = vi.fn();
    const modal = new WidgetSettingsModal(
      {} as App,
      instance,
      widgetCatalog.get("photo")!,
      { list: vi.fn(() => []) } as unknown as ProjectRegistry,
      onSave,
      vi.fn(),
      entries,
    );
    const content = document.createElement("div");
    (content as unknown as { empty(): void }).empty = () => content.replaceChildren();
    (modal as unknown as { contentEl: HTMLElement }).contentEl = content;
    modal.onOpen();

    expect(
      (content.querySelector('[data-nv-folder-field="folder"]') as HTMLInputElement).value,
    ).toBe("Fotos");
    expect(
      content.querySelector('[data-nv-selected-file="Fotos/a.png"]'),
    ).not.toBeNull();
    content.querySelector('[data-nv-files-pick="paths"]')!.dispatchEvent(
      new Event("click", { bubbles: true }),
    );
    const picker = content.querySelector("[data-nv-folder-picker]")!;
    expect(picker.querySelector('[data-nv-file="Fotos/b.jpg"]')).not.toBeNull();
    expect(picker.querySelector('[data-nv-file="Notas/Nota.md"]')).toBeNull();
    content.querySelector(".nv-settings-form__save")!.dispatchEvent(new Event("click"));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({ folder: "Fotos", paths: ["Fotos/a.png"] }),
      }),
    );
    modal.close();
  });

  it("el schema real de pinned declara paths (archivos .md) y permite guardarlos", () => {
    const entries: VaultEntry[] = [
      { path: "Notas", kind: "folder" },
      { path: "Notas/Nota.md", kind: "file", extension: "md" },
      { path: "Notas/foto.png", kind: "file", extension: "png" },
    ];
    const instance: WidgetInstance = {
      id: "pinned-1",
      type: "pinned",
      x: 0,
      y: 0,
      w: 4,
      h: 4,
      config: { paths: ["Notas/Nota.md"] },
    };
    const onSave = vi.fn();
    const modal = new WidgetSettingsModal(
      {} as App,
      instance,
      widgetCatalog.get("pinned")!,
      { list: vi.fn(() => []) } as unknown as ProjectRegistry,
      onSave,
      vi.fn(),
      entries,
    );
    const content = document.createElement("div");
    (content as unknown as { empty(): void }).empty = () => content.replaceChildren();
    (modal as unknown as { contentEl: HTMLElement }).contentEl = content;
    modal.onOpen();

    expect(
      content.querySelector('[data-nv-selected-file="Notas/Nota.md"]'),
    ).not.toBeNull();
    content.querySelector('[data-nv-files-pick="paths"]')!.dispatchEvent(
      new Event("click", { bubbles: true }),
    );
    const picker = content.querySelector("[data-nv-folder-picker]")!;
    expect(picker.querySelector('[data-nv-file="Notas/foto.png"]')).toBeNull();
    content.querySelector(".nv-settings-form__save")!.dispatchEvent(new Event("click"));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({ paths: ["Notas/Nota.md"] }),
      }),
    );
    modal.close();
  });
});
