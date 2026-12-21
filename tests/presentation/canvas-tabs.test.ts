// Tab bar de lienzos: DOM puro, sin Obsidian. El book es un fake en memoria.

import { describe, expect, it, vi } from "vitest";
import type { CanvasBook, CanvasSummary } from "../../src/application/ports";
import { CanvasTabs } from "../../src/presentation/canvas/canvas-tabs";

function canvas(id: string, name: string): CanvasSummary {
  return { id, name };
}

interface FakeBook extends CanvasBook {
  readonly selected: string[];
  readonly listeners: Set<() => void>;
  created: number;
  failSelectFor: string | null;
  emit(): void;
}

function makeBook(
  initial: CanvasSummary[] = [canvas("home", "Inicio"), canvas("segundo", "Segundo")],
): FakeBook {
  let canvases = [...initial];
  let active = canvases[0]?.id ?? "home";
  const listeners = new Set<() => void>();

  const book: FakeBook = {
    selected: [],
    listeners,
    created: 0,
    failSelectFor: null,
    emit: () => {
      for (const listener of [...listeners]) listener();
    },
    async initialize() {},
    list: () => canvases,
    activeId: () => active,
    select: (id) => {
      if (book.failSelectFor === id || !canvases.some((item) => item.id === id)) return false;
      active = id;
      book.selected.push(id);
      book.emit();
      return true;
    },
    create: async () => {
      book.created += 1;
      const id = `nuevo-${book.created}`;
      canvases = [...canvases, canvas(id, `Lienzo ${book.created + 1}`)];
      active = id;
      book.emit();
      return id;
    },
    rename: async (id, name) => {
      canvases = canvases.map((item) => (item.id === id ? { ...item, name } : item));
      book.emit();
    },
    duplicate: async (id) => {
      const idCopy = `copia-${id}`;
      canvases = [...canvases, canvas(idCopy, "Copia")];
      active = idCopy;
      book.emit();
      return idCopy;
    },
    remove: async (id) => {
      canvases = canvases.filter((item) => item.id !== id);
      if (active === id) active = canvases[0]?.id ?? "home";
      book.emit();
    },
    resetAll: async () => {
      canvases = [canvas("home", "Inicio")];
      active = "home";
      book.emit();
    },
    snapshot: () => ({ version: 2, canvases: [] }),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    dispose: () => {
      listeners.clear();
    },
  };
  return book;
}

function setup(options: { onCreate?: () => void; book?: FakeBook } = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const book = options.book ?? makeBook();
  const onMenu = vi.fn();
  const tabs = new CanvasTabs({
    container,
    book,
    onMenu,
    onCreate: options.onCreate,
  });
  const tabButtons = () =>
    Array.from(container.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const menuButton = (name: string) =>
    container.querySelector<HTMLButtonElement>(`[aria-label="Acciones de ${name}"]`);
  return { container, book, onMenu, tabs, tabButtons, menuButton };
}

describe("CanvasTabs", () => {
  it("renderiza una tab por canvas y marca la activa con aria-selected", () => {
    const { container, tabButtons } = setup();
    const list = container.querySelector('[role="tablist"]');
    expect(list).not.toBeNull();
    expect(list!.getAttribute("aria-label")).toBe("Lienzos");
    // El + es una acción, no una pestaña: queda fuera del tablist.
    expect(list!.querySelector(".nv-tabs__add")).toBeNull();
    expect(container.querySelector(".nv-tabs__add")).not.toBeNull();

    const tabs = tabButtons();
    expect(tabs).toHaveLength(2);
    expect(tabs.map((tab) => tab.textContent)).toEqual(["Inicio", "Segundo"]);
    expect(tabs.map((tab) => tab.getAttribute("aria-selected"))).toEqual(["true", "false"]);
  });

  it("click en una tab selecciona el canvas; si select falla no cambia la activa", () => {
    const { book, tabButtons } = setup();
    tabButtons()[1]!.click();
    expect(book.selected).toEqual(["segundo"]);
    expect(tabButtons().map((tab) => tab.getAttribute("aria-selected"))).toEqual([
      "false",
      "true",
    ]);

    book.failSelectFor = "home";
    tabButtons()[0]!.click();
    expect(book.selected).toEqual(["segundo"]);
    expect(tabButtons()[0]!.getAttribute("aria-selected")).toBe("false");
  });

  it("el botón + usa onCreate cuando existe, sin crear en el book", () => {
    const onCreate = vi.fn();
    const { container, book } = setup({ onCreate });
    container.querySelector<HTMLButtonElement>(".nv-tabs__add")!.click();
    expect(onCreate).toHaveBeenCalledTimes(1);
    expect(book.created).toBe(0);
  });

  it("el botón + crea directamente en el book si no hay callback", async () => {
    const { container, book, tabButtons } = setup();
    container.querySelector<HTMLButtonElement>(".nv-tabs__add")!.click();
    await Promise.resolve();
    expect(book.created).toBe(1);
    expect(tabButtons()).toHaveLength(3);
    expect(tabButtons()[2]!.getAttribute("aria-selected")).toBe("true");
  });

  it("el menú invoca onMenu con el canvas correcto", () => {
    const { onMenu, menuButton } = setup();
    menuButton("Segundo")!.click();
    expect(onMenu).toHaveBeenCalledTimes(1);
    expect(onMenu.mock.calls[0]![0]).toEqual(canvas("segundo", "Segundo"));
    expect(onMenu.mock.calls[0]![1]).toBeInstanceOf(MouseEvent);
  });

  it("re-renderiza cuando el book emite un cambio", async () => {
    const { book, tabButtons } = setup();
    await book.rename("segundo", "Proyectos");
    expect(tabButtons()[1]!.textContent).toBe("Proyectos");
    expect(book.listeners.size).toBe(1);
  });

  it("mantiene visible la tab activa nueva tras render, y omite scroll si no existe", () => {
    const scroll = vi.fn();
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scroll,
    });
    try {
      const { tabButtons } = setup();
      // El render inicial ya centró la activa, sobre el nodo actual.
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(scroll.mock.instances[0]).toBe(tabButtons()[0]!);
      expect(scroll).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });

      // Tras seleccionar, el scroll va sobre la tab recién creada.
      tabButtons()[1]!.click();
      expect(scroll).toHaveBeenCalledTimes(2);
      expect(scroll.mock.instances[1]).toBe(tabButtons()[1]!);
    } finally {
      delete (HTMLElement.prototype as unknown as { scrollIntoView?: unknown }).scrollIntoView;
    }

    // Sin el método (jsdom) renderiza igual, sin lanzar.
    expect(() => setup()).not.toThrow();
  });

  it("destroy desuscribe, elimina el nodo y deja de reaccionar", () => {
    const { container, book, tabs } = setup();
    tabs.destroy();
    expect(container.querySelector(".nv-tabs")).toBeNull();
    expect(book.listeners.size).toBe(0);
    book.emit();
    expect(container.querySelector(".nv-tabs")).toBeNull();
  });
});
