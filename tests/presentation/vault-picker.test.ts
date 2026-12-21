import { describe, expect, it, vi } from "vitest";
import type { VaultEntry } from "../../src/domain/ports";
import {
  createFolderPicker,
  createVaultPicker,
} from "../../src/presentation/widgets/pickers/folder-picker";

const ENTRIES: VaultEntry[] = [
  { path: "Proyectos", kind: "folder" },
  { path: "Proyectos/A", kind: "folder" },
  { path: "Proyectos/Vacia", kind: "folder" },
  { path: "Proyectos/A/Tasks.md", kind: "file", extension: "md" },
  { path: "Proyectos/A/foto.png", kind: "file", extension: "png" },
];

function rows(root: HTMLElement, attr: string): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(`[data-nv-${attr}]`));
}

function create(options: Parameters<typeof createVaultPicker>[0]) {
  const picker = createVaultPicker(options);
  document.body.appendChild(picker.el);
  return picker;
}

describe("createVaultPicker", () => {
  it("en modo folder muestra carpetas reales, incluidas vacías, y oculta archivos", () => {
    const onPick = vi.fn();
    const picker = create({ entries: ENTRIES, mode: "folder", onPick });
    expect(picker.el.querySelector('[data-nv-folder="Proyectos/Vacia"]')).not.toBeNull();
    expect(picker.el.querySelector('[data-nv-file]')).toBeNull();

    const folder = rows(picker.el, "folder").find(
      (row) => row.dataset.nvFolder === "Proyectos/Vacia",
    )!;
    folder.click();
    expect(onPick).toHaveBeenCalledWith("Proyectos/Vacia");
    expect(picker.el.hidden).toBe(true);
    picker.destroy();
  });

  it("en modo file filtra por extensión y el buscador filtra por nombre o ruta", () => {
    const onPick = vi.fn();
    const picker = create({
      entries: ENTRIES,
      mode: "file",
      extensions: ["md"],
      onPick,
    });
    picker.open();
    // Proyectos y Proyectos/A están expandidos por defecto (primer nivel).
    const toggleA = picker.el.querySelector<HTMLElement>(
      '[data-nv-folder-toggle="Proyectos/A"]',
    )!;
    toggleA.click();
    const file = picker.el.querySelector<HTMLElement>(
      '[data-nv-file="Proyectos/A/Tasks.md"]',
    );
    expect(file).not.toBeNull();
    expect(picker.el.querySelector('[data-nv-file="Proyectos/A/foto.png"]')).toBeNull();

    // Click en carpeta en modo archivo expande/contrae, no elige.
    const folderRow = picker.el.querySelector<HTMLElement>(
      '[data-nv-folder="Proyectos/A"]',
    )!;
    folderRow.click();
    expect(onPick).not.toHaveBeenCalled();
    expect(picker.el.querySelector('[data-nv-file="Proyectos/A/Tasks.md"]')).toBeNull();
    folderRow.click();
    picker.el
      .querySelector<HTMLElement>('[data-nv-file="Proyectos/A/Tasks.md"]')!
      .click();
    expect(onPick).toHaveBeenCalledWith("Proyectos/A/Tasks.md");
    expect(picker.el.hidden).toBe(true);
    picker.destroy();
  });

  it("el buscador en modo file muestra coincidencias planas y mensaje de vacío", () => {
    const picker = create({ entries: ENTRIES, mode: "file", extensions: ["md"] });
    picker.open();
    const search = picker.el.querySelector<HTMLInputElement>("[data-nv-folder-search]")!;
    search.value = "tasks";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(picker.el.querySelector('[data-nv-file="Proyectos/A/Tasks.md"]')).not.toBeNull();
    expect(picker.el.querySelectorAll("[data-nv-file]")).toHaveLength(1);

    search.value = "zzz";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(picker.el.querySelectorAll("[data-nv-file]")).toHaveLength(0);
    expect(picker.el.querySelector(".nv-folder-picker__empty")?.textContent).toContain(
      "archivos",
    );
    picker.destroy();
  });

  it("en modo files permite selección múltiple y callbacks de selección", () => {
    const onChange = vi.fn();
    const picker = create({
      entries: ENTRIES,
      mode: "files",
      extensions: ["md"],
      initiallySelected: ["Proyectos/A/Tasks.md"],
      onSelectionChange: onChange,
    });
    picker.open();
    expect(picker.selected()).toEqual(["Proyectos/A/Tasks.md"]);
    const toggleA = picker.el.querySelector<HTMLElement>(
      '[data-nv-folder-toggle="Proyectos/A"]',
    )!;
    if (picker.el.querySelector('[data-nv-file="Proyectos/A/Tasks.md"]') === null) {
      toggleA.click();
    }
    const fileRow = picker.el.querySelector<HTMLElement>(
      '[data-nv-file="Proyectos/A/Tasks.md"]',
    )!;
    expect(fileRow.dataset.selected).toBe("");
    expect(fileRow.querySelector(".nv-folder-picker__check")).not.toBeNull();
    fileRow.click();
    expect(picker.selected()).toEqual([]);
    expect(onChange).toHaveBeenLastCalledWith([]);
    fileRow.click();
    expect(picker.selected()).toEqual(["Proyectos/A/Tasks.md"]);
    expect(onChange).toHaveBeenLastCalledWith(["Proyectos/A/Tasks.md"]);
    picker.setSelected(["Proyectos/A/Tasks.md"]);
    expect(picker.selected()).toEqual(["Proyectos/A/Tasks.md"]);
    picker.destroy();
  });

  it("createFolderPicker mantiene la API y el DOM anteriores", () => {
    const onPick = vi.fn();
    const picker = createFolderPicker({
      folders: ["X", "Y"],
      onPick,
    });
    document.body.appendChild(picker.el);
    expect(picker.el.className).toContain("nv-folder-picker");
    expect(picker.el.hasAttribute("data-nv-folder-picker")).toBe(true);
    picker.open();
    const row = picker.el.querySelector<HTMLElement>('[data-nv-folder="Y"]')!;
    row.click();
    expect(onPick).toHaveBeenCalledWith("Y");

    const multi = createFolderPicker({
      folders: ["X", "Y"],
      multiple: true,
      initiallySelected: ["X"],
      onSelectionChange: vi.fn(),
    });
    multi.open();
    expect(multi.selected()).toEqual(["X"]);
    multi.destroy();
    picker.destroy();
  });
});
