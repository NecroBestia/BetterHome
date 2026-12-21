import { afterEach, describe, expect, it, vi } from "vitest";
import type { HomeContext } from "../../src/application/ports";
import type { ManualRamo, RamoCard, RamoStatus } from "../../src/domain/model";
import { renderRamos } from "../../src/presentation/settings/sections/ramos";

function host(): HTMLElement {
  const node = document.createElement("div");
  node.className = "nv-settings";
  document.body.appendChild(node);
  return node;
}

/** Dos ticks cubren el `.then` de los handlers asíncronos de los settings. */
async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function ramoCard(name: string, status: RamoStatus = "activo"): RamoCard {
  const pages = [{ path: `Notas/${name}/Clase 1.md`, name: "Clase 1" }];
  return {
    ramo: name,
    semestre: "2026-1",
    status,
    pinned: false,
    groups: [{ label: "Clases", tags: ["clase"], pages }],
    pages,
    mtime: 1,
  };
}

function ramosContext(options: { cards?: RamoCard[] } = {}) {
  const cards = [...(options.cards ?? [])];
  let manualRamos: ManualRamo[] = [];

  const list = vi.fn((_scope: "reciente" | "todos") => cards);
  const togglePin = vi.fn(async (_name: string) => {});
  const cycleStatus = vi.fn(async (_name: string) => {});
  const manual = vi.fn(() => manualRamos);
  const addManualRamo = vi.fn(
    async (input: { ramo: string; semestre: string; folders?: string[] }) => {
      manualRamos = [
        ...manualRamos,
        {
          ramo: input.ramo,
          semestre: input.semestre,
          folders: input.folders ?? [],
        },
      ];
    },
  );
  const removeManualRamo = vi.fn(async (ramo: string, semestre: string) => {
    manualRamos = manualRamos.filter(
      (entry) => entry.ramo !== ramo || entry.semestre !== semestre,
    );
  });
  const setColor = vi.fn(async (_ramo: string, _color: string | null) => {});

  const pages = [
    { path: "Notas/Fisica/Clase 1.md", folder: "Notas/Fisica" },
    { path: "Notas/Otro/Nota.md", folder: "Notas/Otro" },
  ];
  const context = {
    ramos: { list, togglePin, cycleStatus, manual, addManualRamo, removeManualRamo, setColor },
    pages: { all: vi.fn(() => pages) },
    layout: { get: vi.fn(() => ({ paths: { academic: "02. Areas/Academico" } })) },
    device: {
      get: vi.fn(() => ({ closedSections: {} })),
      update: vi.fn(async () => ({ closedSections: {} })),
    },
  } as unknown as HomeContext;

  return { context, cards, list, addManualRamo, removeManualRamo, setColor };
}

function field(scope: HTMLElement, name: string): HTMLInputElement {
  const node = scope.querySelector(`[data-nv-field="${name}"]`);
  if (!node) throw new Error(`falta field ${name}`);
  return node as HTMLInputElement;
}

function action(scope: HTMLElement, name: string): HTMLButtonElement {
  const node = scope.querySelector(`[data-nv-action="${name}"]`);
  if (!node) throw new Error(`falta action ${name}`);
  return node as HTMLButtonElement;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("renderRamos: ramos manuales", () => {
  it("renderRamos permite cambiar y quitar el color de un ramo", async () => {
    const card = ramoCard("Física");
    card.color = "#112233";
    const { context, setColor } = ramosContext({ cards: [card] });
    const root = host();
    renderRamos(root, context);

    const colorInput = root.querySelector<HTMLInputElement>('[data-nv-action="color"]');
    expect(colorInput).not.toBeNull();
    expect(colorInput?.value).toBe("#112233");
    colorInput!.value = "#aabbcc";
    colorInput!.dispatchEvent(new Event("change", { bubbles: true }));
    await flush();
    expect(setColor).toHaveBeenCalledWith("Física", "#aabbcc");

    const clear = root.querySelector<HTMLButtonElement>('[data-nv-action="clear-color"]');
    expect(clear).not.toBeNull();
    clear!.click();
    await flush();
    expect(setColor).toHaveBeenLastCalledWith("Física", null);
  });

  it("limpia la selección de carpetas tras agregar para que el próximo manual no herede carpetas", async () => {
    const { context, addManualRamo } = ramosContext();
    const root = host();
    renderRamos(root, context);

    field(root, "manual-ramo").value = "Física II";
    field(root, "manual-semestre").value = "Semestre 2";
    action(root, "pick-manual-folders").click();
    root
      .querySelector('[data-nv-folder="Notas/Fisica"]')!
      .dispatchEvent(new Event("click", { bubbles: true }));
    action(root, "add-manual").click();
    await flush();

    field(root, "manual-ramo").value = "Química";
    field(root, "manual-semestre").value = "Semestre 2";
    action(root, "add-manual").click();
    await flush();

    expect(addManualRamo).toHaveBeenNthCalledWith(1, {
      ramo: "Física II",
      semestre: "Semestre 2",
      folders: ["Notas/Fisica"],
    });
    expect(addManualRamo).toHaveBeenNthCalledWith(2, {
      ramo: "Química",
      semestre: "Semestre 2",
      folders: [],
    });
  });

  it("también limpia la selección tras agregar un ramo elegido de los detectados", async () => {
    const { context, addManualRamo } = ramosContext({ cards: [ramoCard("Cálculo")] });
    const root = host();
    renderRamos(root, context);

    action(root, "pick-detected-ramo").click();
    root
      .querySelector('[data-nv-ramo="Cálculo"]')!
      .dispatchEvent(new Event("click", { bubbles: true }));
    action(root, "add-manual").click();
    await flush();

    field(root, "manual-ramo").value = "Otro manual";
    field(root, "manual-semestre").value = "Semestre 3";
    action(root, "add-manual").click();
    await flush();

    expect(addManualRamo).toHaveBeenNthCalledWith(1, {
      ramo: "Cálculo",
      semestre: "2026-1",
      folders: ["02. Areas/Academico/2026-1/Cálculo"],
    });
    expect(addManualRamo).toHaveBeenNthCalledWith(2, {
      ramo: "Otro manual",
      semestre: "Semestre 3",
      folders: [],
    });
  });

  it("refresca la lista de ramos detectados tras agregar y quitar un ramo manual", async () => {
    const { context, cards, list } = ramosContext();
    const root = host();
    renderRamos(root, context);
    // Lista inicial + opciones del selector de detectados.
    expect(list).toHaveBeenCalledTimes(2);
    expect(root.querySelector('.nv-settings__group [data-ramo="Nuevo"]')).toBeNull();

    cards.push(ramoCard("Nuevo"));
    field(root, "manual-ramo").value = "Física II";
    field(root, "manual-semestre").value = "Semestre 2";
    action(root, "add-manual").click();
    await flush();

    expect(list).toHaveBeenCalledTimes(3);
    expect(root.querySelector('.nv-settings__group [data-ramo="Nuevo"]')).not.toBeNull();

    cards.splice(0, cards.length);
    root
      .querySelector('.nv-settings__item[data-ramo="Física II"] [data-nv-action="remove-manual"]')!
      .dispatchEvent(new Event("click", { bubbles: true }));
    await flush();

    expect(list).toHaveBeenCalledTimes(4);
    expect(root.querySelector('.nv-settings__group [data-ramo="Nuevo"]')).toBeNull();
  });
});
