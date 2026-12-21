import { describe, expect, it, vi } from "vitest";
import { createFolderPicker } from "../../../src/presentation/widgets/pickers/folder-picker";

function host(): HTMLElement {
  const node = document.createElement("div");
  document.body.appendChild(node);
  return node;
}

function row(root: HTMLElement, path: string): HTMLElement {
  const node = Array.from(root.querySelectorAll<HTMLElement>("[data-nv-folder]")).find(
    (candidate) => candidate.dataset.nvFolder === path,
  );
  if (!node) throw new Error(`falta fila ${path}`);
  return node as HTMLElement;
}

function setSearch(root: HTMLElement, value: string): void {
  const input = root.querySelector("[data-nv-folder-search]") as HTMLInputElement;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("createFolderPicker", () => {
  it("muestra el árbol anidado y expande el primer nivel", () => {
    const container = host();
    const picker = createFolderPicker({
      folders: ["02. Areas/Fisica/Clases", "02. Areas/Fisica", "Notas"],
    });
    container.appendChild(picker.el);
    picker.open();

    expect(picker.el.hasAttribute("hidden")).toBe(false);
    expect(row(picker.el, "02. Areas").textContent).toContain("Areas");
    expect(row(picker.el, "02. Areas/Fisica").textContent).toContain("Fisica");
    expect(row(picker.el, "Notas").textContent).toContain("Notas");
    // El segundo nivel está colapsado hasta expandirlo.
    expect(() => row(picker.el, "02. Areas/Fisica/Clases")).toThrow();
    picker.el
      .querySelector('[data-nv-folder-toggle="02. Areas/Fisica"]')!
      .dispatchEvent(new Event("click", { bubbles: true }));
    expect(row(picker.el, "02. Areas/Fisica/Clases").textContent).toContain("Clases");
  });

  it("colapsa y expande una carpeta con el toggle sin elegirla", () => {
    const onPick = vi.fn();
    const container = host();
    const picker = createFolderPicker({
      folders: ["A/B", "A/C", "D"],
      onPick,
    });
    container.appendChild(picker.el);
    picker.open();

    const toggle = picker.el.querySelector('[data-nv-folder-toggle="A"]') as HTMLElement;
    toggle.dispatchEvent(new Event("click", { bubbles: true }));
    expect(onPick).not.toHaveBeenCalled();
    expect(() => row(picker.el, "A/B")).toThrow();

    picker.el.querySelector('[data-nv-folder-toggle="A"]')!.dispatchEvent(
      new Event("click", { bubbles: true }),
    );
    expect(row(picker.el, "A/B").textContent).toContain("B");
  });

  it("modo único: elegir una carpeta dispara onPick y cierra", () => {
    const onPick = vi.fn();
    const container = host();
    const picker = createFolderPicker({ folders: ["A/B", "C"], onPick });
    container.appendChild(picker.el);
    picker.open();

    row(picker.el, "C").dispatchEvent(new Event("click", { bubbles: true }));

    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith("C");
    expect(picker.el.hasAttribute("hidden")).toBe(true);
  });

  it("modo múltiple: alterna la selección y notifica cada cambio", () => {
    const onSelectionChange = vi.fn();
    const container = host();
    const picker = createFolderPicker({
      folders: ["A", "A/B", "C"],
      multiple: true,
      initiallySelected: ["A"],
      onSelectionChange,
    });
    container.appendChild(picker.el);
    picker.open();

    expect(picker.selected()).toEqual(["A"]);
    expect(row(picker.el, "A").getAttribute("aria-pressed")).toBe("true");

    row(picker.el, "A/B").dispatchEvent(new Event("click", { bubbles: true }));
    expect(picker.selected()).toEqual(["A", "A/B"]);
    expect(onSelectionChange).toHaveBeenLastCalledWith(["A", "A/B"]);

    row(picker.el, "A").dispatchEvent(new Event("click", { bubbles: true }));
    expect(picker.selected()).toEqual(["A/B"]);
    expect(onSelectionChange).toHaveBeenLastCalledWith(["A/B"]);
  });

  it("el buscador filtra por ruta completa y permite elegir", () => {
    const onPick = vi.fn();
    const container = host();
    const picker = createFolderPicker({
      folders: ["02. Areas/Fisica", "02. Areas/Matematica", "Notas/Fisica"],
      onPick,
    });
    container.appendChild(picker.el);
    picker.open();

    setSearch(picker.el, "fisica");
    expect(() => row(picker.el, "02. Areas/Matematica")).toThrow();
    row(picker.el, "Notas/Fisica").dispatchEvent(new Event("click", { bubbles: true }));
    expect(onPick).toHaveBeenCalledWith("Notas/Fisica");

    setSearch(picker.el, "inexistente");
    expect(picker.el.textContent).toContain("Sin carpetas que coincidan");
  });

  it("setSelected reemplaza la selección y refresca las marcas", () => {
    const container = host();
    const picker = createFolderPicker({
      folders: ["A", "B", "C"],
      multiple: true,
      initiallySelected: ["A"],
    });
    container.appendChild(picker.el);
    picker.open();

    picker.setSelected(["B", "C"]);

    expect(picker.selected()).toEqual(["B", "C"]);
    expect(row(picker.el, "A").getAttribute("aria-pressed")).toBe("false");
    expect(row(picker.el, "B").getAttribute("aria-pressed")).toBe("true");
  });

  it("Enter en el buscador no dispara el submit del formulario padre", () => {
    const form = document.createElement("form");
    const onSubmit = vi.fn((event: Event) => event.preventDefault());
    const onKeydown = vi.fn();
    form.addEventListener("submit", onSubmit);
    form.addEventListener("keydown", onKeydown);
    const picker = createFolderPicker({ folders: ["A/B"] });
    form.appendChild(picker.el);
    document.body.appendChild(form);
    const search = picker.el.querySelector("[data-nv-folder-search]") as HTMLInputElement;

    const enter = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });
    search.dispatchEvent(enter);

    expect(enter.defaultPrevented).toBe(true);
    expect(onKeydown).not.toHaveBeenCalled();
    expect(onSubmit).not.toHaveBeenCalled();

    const letter = new KeyboardEvent("keydown", {
      key: "a",
      bubbles: true,
      cancelable: true,
    });
    search.dispatchEvent(letter);
    expect(letter.defaultPrevented).toBe(false);
    form.remove();
  });

  it("el chevron refleja el estado: ▾ expandido, ▸ colapsado, sin glifo en hojas", () => {
    const container = host();
    const picker = createFolderPicker({
      folders: ["A/B", "A/C", "D"],
    });
    container.appendChild(picker.el);
    picker.open();

    const toggleOf = (path: string): HTMLElement =>
      picker.el.querySelector(`[data-nv-folder-toggle="${path}"]`) as HTMLElement;
    // Primer nivel expandido por defecto.
    expect(toggleOf("A").textContent).toBe("▾");
    expect(row(picker.el, "A").getAttribute("aria-expanded")).toBe("true");
    // Hoja: sin toggle navegable ni glifo; la distingue el icono de carpeta.
    expect(picker.el.querySelector('[data-nv-folder-toggle="D"]')).toBeNull();
    expect(row(picker.el, "D").querySelector(".nv-folder-picker__toggle")!.textContent).toBe("");
    expect(row(picker.el, "D").querySelector(".nv-folder-picker__icon svg")).not.toBeNull();
    // El buscador lleva su lupa y el árbol, iconos de carpeta en cada fila.
    expect(picker.el.querySelector(".nv-folder-picker__search-icon svg")).not.toBeNull();
    // A expandido: A, B, C y D visibles.
    expect(picker.el.querySelectorAll(".nv-folder-picker__icon")).toHaveLength(4);

    toggleOf("A").dispatchEvent(new Event("click", { bubbles: true }));

    expect(toggleOf("A").textContent).toBe("▸");
    expect(row(picker.el, "A").getAttribute("aria-expanded")).toBe("false");
    picker.destroy();
  });

  it("toggle abre y cierra el panel; destroy lo desmonta", () => {
    const container = host();
    const picker = createFolderPicker({ folders: ["A"] });
    container.appendChild(picker.el);

    expect(picker.el.hasAttribute("hidden")).toBe(true);
    picker.toggle();
    expect(picker.el.hasAttribute("hidden")).toBe(false);
    picker.toggle();
    expect(picker.el.hasAttribute("hidden")).toBe(true);

    picker.destroy();
    expect(container.contains(picker.el)).toBe(false);
  });
});
