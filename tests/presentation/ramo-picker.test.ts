import { describe, expect, it, vi } from "vitest";
import { createRamoPicker } from "../../src/presentation/ui/ramo-picker";

function host(): HTMLElement {
  const node = document.createElement("div");
  document.body.appendChild(node);
  return node;
}

function row(root: HTMLElement, ramo: string, semestre: string): HTMLElement {
  const node = Array.from(root.querySelectorAll<HTMLElement>("[data-nv-ramo]")).find(
    (candidate) => candidate.dataset.nvRamo === ramo && candidate.dataset.nvSemestre === semestre,
  );
  if (!node) throw new Error(`falta ramo ${semestre} · ${ramo}`);
  return node;
}

describe("createRamoPicker", () => {
  it("agrupa por semestre ordenado y deduplica", () => {
    const container = host();
    const picker = createRamoPicker({
      ramos: [
        { ramo: "Física II", semestre: "Semestre 2" },
        { ramo: "Cálculo I", semestre: "Semestre 1" },
        { ramo: "Cálculo I", semestre: "Semestre 1" },
        { ramo: "Algebra I", semestre: "Semestre 1" },
      ],
      onPick: vi.fn(),
    });
    container.appendChild(picker.el);
    picker.open();

    const titles = Array.from(picker.el.querySelectorAll(".nv-ramo-picker__group-title")).map(
      (node) => node.textContent,
    );
    expect(titles).toEqual(["Semestre 1", "Semestre 2"]);
    expect(picker.el.querySelectorAll("[data-nv-ramo]")).toHaveLength(3);
  });

  it("elegir un ramo dispara onPick con nombre y semestre y cierra", () => {
    const onPick = vi.fn();
    const container = host();
    const picker = createRamoPicker({
      ramos: [{ ramo: "Física II", semestre: "Semestre 2" }],
      onPick,
    });
    container.appendChild(picker.el);
    picker.open();

    row(picker.el, "Física II", "Semestre 2").dispatchEvent(new Event("click", { bubbles: true }));

    expect(onPick).toHaveBeenCalledWith({ ramo: "Física II", semestre: "Semestre 2" });
    expect(picker.el.hasAttribute("hidden")).toBe(true);
  });

  it("el buscador filtra por ramo o semestre", () => {
    const container = host();
    const picker = createRamoPicker({
      ramos: [
        { ramo: "Cálculo I", semestre: "Semestre 1" },
        { ramo: "Física II", semestre: "Semestre 2" },
      ],
      onPick: vi.fn(),
    });
    container.appendChild(picker.el);
    picker.open();

    const search = picker.el.querySelector("[data-nv-ramo-search]") as HTMLInputElement;
    search.value = "semestre 2";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(() => row(picker.el, "Cálculo I", "Semestre 1")).toThrow();
    expect(row(picker.el, "Física II", "Semestre 2").textContent).toBe("Física II");

    search.value = "zzz";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(picker.el.textContent).toContain("Sin ramos que coincidan");
  });

  it("Enter en el buscador no dispara el submit del formulario padre", () => {
    const form = document.createElement("form");
    const onSubmit = vi.fn((event: Event) => event.preventDefault());
    const onKeydown = vi.fn();
    form.addEventListener("submit", onSubmit);
    form.addEventListener("keydown", onKeydown);
    const picker = createRamoPicker({
      ramos: [{ ramo: "Física II", semestre: "Semestre 2" }],
      onPick: vi.fn(),
    });
    form.appendChild(picker.el);
    document.body.appendChild(form);
    const search = picker.el.querySelector("[data-nv-ramo-search]") as HTMLInputElement;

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

  it("sin ramos detectados muestra el estado vacío", () => {
    const container = host();
    const picker = createRamoPicker({ ramos: [], onPick: vi.fn() });
    container.appendChild(picker.el);
    picker.open();
    expect(picker.el.textContent).toContain("Sin ramos detectados.");
  });
});
