import { describe, expect, it } from "vitest";
import {
  EMPTY_BOOK,
  EMPTY_LAYOUT,
  createEmptyCanvas,
  migrateBook,
  validateBook,
} from "../../src/domain/layout";
import type { CanvasDocument, HomeBook } from "../../src/domain/layout";

const WIDGET = {
  id: "w-1",
  type: "stats",
  x: 0,
  y: 0,
  w: 6,
  h: 3,
  config: {},
};

function validBook(): HomeBook {
  return {
    version: 2,
    canvases: [createEmptyCanvas("home", "Home")],
  };
}

describe("EMPTY_BOOK", () => {
  it("arranca con un único canvas home/Home y layout v1", () => {
    expect(EMPTY_BOOK.version).toBe(2);
    expect(EMPTY_BOOK.canvases).toHaveLength(1);
    expect(EMPTY_BOOK.canvases[0]!.id).toBe("home");
    expect(EMPTY_BOOK.canvases[0]!.name).toBe("Home");
    expect(EMPTY_BOOK.canvases[0]!.layout.version).toBe(1);
    expect(EMPTY_BOOK.canvases[0]!.layout).toEqual(EMPTY_LAYOUT);
    expect(EMPTY_BOOK.canvases[0]!.layout.widgets).toEqual([]);
  });

  it("está congelado en profundidad y las copias frescas no lo afectan", () => {
    const layout = EMPTY_BOOK.canvases[0]!.layout;
    expect(layout).not.toBe(EMPTY_LAYOUT);
    expect(layout.grid).not.toBe(EMPTY_LAYOUT.grid);
    expect(layout.widgets).not.toBe(EMPTY_LAYOUT.widgets);
    expect(layout.ramos).not.toBe(EMPTY_LAYOUT.ramos);

    expect(Object.isFrozen(EMPTY_BOOK)).toBe(true);
    expect(Object.isFrozen(EMPTY_BOOK.canvases)).toBe(true);
    expect(Object.isFrozen(EMPTY_BOOK.canvases[0])).toBe(true);
    expect(Object.isFrozen(layout)).toBe(true);
    expect(Object.isFrozen(layout.grid)).toBe(true);
    expect(Object.isFrozen(layout.widgets)).toBe(true);
    expect(Object.isFrozen(layout.ramos)).toBe(true);
    expect(Object.isFrozen(layout.ramos.pinned)).toBe(true);
    expect(Object.isFrozen(layout.ramos.status)).toBe(true);
    expect(Object.isFrozen(layout.projects)).toBe(true);
    expect(Object.isFrozen(EMPTY_LAYOUT)).toBe(true);
    expect(Object.isFrozen(EMPTY_LAYOUT.grid)).toBe(true);
    expect(Object.isFrozen(EMPTY_LAYOUT.exclusions.tags)).toBe(true);

    const fresh = createEmptyCanvas("copia", "Copia");
    expect(Object.isFrozen(fresh.layout)).toBe(false);
    fresh.layout.grid.columns = 99;
    fresh.layout.widgets.push({ ...WIDGET });
    fresh.layout.ramos.pinned.push("MUTADO");
    fresh.layout.ramos.status.MUTADO = "activo";
    fresh.layout.paths.daily = "MUTADO";
    fresh.layout.projects.push({
      project_id: "mutado",
      title: "MUTADO",
      root: "99. Meta/tasks/projects/mutado",
      tasks_path: "99. Meta/tasks/projects/mutado/Tasks.md",
      kanban_path: "99. Meta/tasks/projects/mutado/Kanban.md",
    });
    fresh.layout.exclusions.tags.push("mutado");

    expect(EMPTY_LAYOUT.grid.columns).toBe(12);
    expect(EMPTY_LAYOUT.widgets).toEqual([]);
    expect(EMPTY_LAYOUT.ramos.pinned).not.toContain("MUTADO");
    expect(EMPTY_LAYOUT.ramos.status).toEqual({});
    expect(EMPTY_LAYOUT.paths.daily).toBe("00. Diarias");
    expect(EMPTY_LAYOUT.projects).toEqual([]);
    expect(EMPTY_LAYOUT.exclusions.tags).toEqual(["archive"]);
    expect(layout.grid.columns).toBe(12);
    expect(layout.widgets).toEqual([]);
  });
});

describe("createEmptyCanvas", () => {
  it("genera un canvas con id/nombre y un layout limpio", () => {
    const canvas = createEmptyCanvas("segundo", "Segundo");
    expect(canvas.id).toBe("segundo");
    expect(canvas.name).toBe("Segundo");
    expect(canvas.layout).toEqual(EMPTY_LAYOUT);
    expect(canvas.layout.widgets).toEqual([]);
  });

  it("cada canvas tiene su propio layout, sin referencias compartidas", () => {
    const first = createEmptyCanvas("a", "A");
    const second = createEmptyCanvas("b", "B");
    expect(first.layout).not.toBe(second.layout);
    expect(first.layout).not.toBe(EMPTY_LAYOUT);
    expect(first.layout.grid).not.toBe(second.layout.grid);
    expect(first.layout.widgets).not.toBe(second.layout.widgets);
    expect(first.layout.ramos).not.toBe(second.layout.ramos);
    expect(first.layout.paths).not.toBe(second.layout.paths);

    first.layout.widgets.push({ ...WIDGET });
    first.layout.grid.columns = 1;
    first.layout.ramos.pinned.push("MUTADO");
    first.layout.paths.daily = "MUTADO";

    expect(second.layout.widgets).toEqual([]);
    expect(second.layout.grid).toEqual(EMPTY_LAYOUT.grid);
    expect(second.layout.ramos).toEqual(EMPTY_LAYOUT.ramos);
    expect(second.layout.paths).toEqual(EMPTY_LAYOUT.paths);
    expect(EMPTY_LAYOUT.widgets).toEqual([]);
    expect(EMPTY_LAYOUT.grid.columns).toBe(12);
  });
});

describe("validateBook", () => {
  it("acepta un v2 válido y devuelve los layouts normalizados", () => {
    const raw = {
      version: 2,
      canvases: [
        {
          id: "home",
          name: "Home",
          layout: { version: 1, widgets: [{ ...WIDGET }] },
        },
        { id: "segundo", name: "Segundo", layout: {} },
      ],
    };
    const result = validateBook(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.book.version).toBe(2);
    expect(result.book.canvases).toHaveLength(2);
    expect(result.book.canvases[0]!.id).toBe("home");
    expect(result.book.canvases[0]!.name).toBe("Home");
    expect(result.book.canvases[0]!.layout.widgets[0]!.type).toBe("stats");
    expect(result.book.canvases[0]!.layout.paths).toEqual(EMPTY_LAYOUT.paths);
    expect(result.book.canvases[0]!.layout.grid).toEqual(EMPTY_LAYOUT.grid);
    expect(result.book.canvases[1]!.layout.widgets).toEqual([]);
    expect(result.book.canvases[1]!.layout.grid).toEqual(EMPTY_LAYOUT.grid);
  });

  it("no muta el raw y no comparte referencias entre validaciones", () => {
    const raw = validBook();
    const first = validateBook(raw);
    const second = validateBook(raw);
    if (!first.ok || !second.ok) throw new Error("libro inválido");

    first.book.canvases[0]!.layout.widgets.push({ ...WIDGET });
    first.book.canvases[0]!.layout.grid.columns = 1;

    expect(raw.canvases[0]!.layout.widgets).toEqual([]);
    expect(raw.canvases[0]!.layout.grid.columns).toBe(12);
    expect(second.book.canvases[0]!.layout.widgets).toEqual([]);
    expect(second.book.canvases[0]!.layout.grid.columns).toBe(12);
  });

  it("rechaza una versión distinta de 2", () => {
    for (const raw of [
      { version: 1, canvases: [] },
      { version: 3, canvases: [] },
      { canvases: [] },
    ]) {
      const result = validateBook(raw);
      expect(result.ok, JSON.stringify(raw)).toBe(false);
      if (result.ok) return;
      expect(result.error).toMatch(/version/i);
    }
  });

  it("rechaza canvases vacío o que no sea un array", () => {
    for (const raw of [
      { version: 2, canvases: [] },
      { version: 2, canvases: undefined },
      { version: 2, canvases: {} },
    ]) {
      const result = validateBook(raw);
      expect(result.ok, JSON.stringify(raw)).toBe(false);
      if (result.ok) return;
      expect(result.error).toMatch(/canvas/i);
    }
  });

  it("rechaza canvas sin id/name o con strings vacíos", () => {
    const layout = { version: 1 };
    const cases = [
      { layout },
      { id: "home", layout },
      { name: "Home", layout },
      { id: "", name: "Home", layout },
      { id: "home", name: "", layout },
      { id: 1, name: "Home", layout },
    ];
    for (const canvas of cases) {
      const result = validateBook({ version: 2, canvases: [canvas] });
      expect(result.ok, JSON.stringify(canvas)).toBe(false);
      if (result.ok) return;
      expect(result.error).toMatch(/canvas/i);
    }
  });

  it("rechaza ids duplicados", () => {
    const result = validateBook({
      version: 2,
      canvases: [
        createEmptyCanvas("home", "Home"),
        createEmptyCanvas("home", "Otro"),
      ],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/duplicad/i);
  });

  it("preserva campos desconocidos del libro y de cada canvas", () => {
    const raw = {
      version: 2,
      bookExtra: { nested: [1, 2, 3] },
      canvases: [
        {
          id: "home",
          name: "Home",
          canvasExtra: "conservar",
          layout: { version: 1, layoutExtra: { a: 1 } },
        },
      ],
    };
    const result = validateBook(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const book = result.book as unknown as Record<string, unknown>;
    expect(book.bookExtra).toEqual({ nested: [1, 2, 3] });
    expect(book.bookExtra).not.toBe(raw.bookExtra);
    const canvas = result.book.canvases[0] as unknown as Record<string, unknown>;
    expect(canvas.canvasExtra).toBe("conservar");
    const layout = result.book.canvases[0]!.layout as unknown as Record<string, unknown>;
    expect(layout.layoutExtra).toEqual({ a: 1 });
  });

  it("rechaza un layout inválido dentro de un canvas", () => {
    for (const layout of [{ version: 2 }, { widgets: {} }]) {
      const result = validateBook({
        version: 2,
        canvases: [{ id: "home", name: "Home", layout }],
      });
      expect(result.ok, JSON.stringify(layout)).toBe(false);
      if (result.ok) return;
      expect(result.error).toMatch(/canvas.*layout|layout/i);
    }
  });

  it("rechaza un raw que no es un objeto", () => {
    for (const raw of [null, "libro", 42, []]) {
      const result = validateBook(raw);
      expect(result.ok, JSON.stringify(raw)).toBe(false);
      if (result.ok) return;
      expect(result.error).toMatch(/libro|objeto/i);
    }
  });
});

describe("migrateBook", () => {
  it("migra un v1 con widgets preservándolos", () => {
    const v1 = {
      version: 1,
      widgets: [{ ...WIDGET }],
      grid: { columns: 12, rowHeight: 80, gap: 16 },
    };
    const before = JSON.stringify(v1);
    const result = migrateBook(v1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.book.version).toBe(2);
    expect(result.book.canvases).toHaveLength(1);
    expect(result.book.canvases[0]!.id).toBe("home");
    expect(result.book.canvases[0]!.name).toBe("Home");
    expect(result.book.canvases[0]!.layout.widgets).toEqual(v1.widgets);
    expect(result.book.canvases[0]!.layout.grid).toEqual(v1.grid);
    expect(JSON.stringify(v1)).toBe(before);
  });

  it("migra un v1 sin widgets usando los defaults", () => {
    const v1 = { grid: { columns: 12, rowHeight: 80, gap: 16 } };
    const result = migrateBook(v1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.book.version).toBe(2);
    expect(result.book.canvases).toHaveLength(1);
    expect(result.book.canvases[0]!.layout.widgets).toEqual([]);
    expect(result.book.canvases[0]!.layout.grid).toEqual(EMPTY_LAYOUT.grid);
    expect(result.book.canvases[0]!.layout.paths).toEqual(EMPTY_LAYOUT.paths);
  });

  it("migra un v1 con version explícita aunque no tenga widgets ni grid", () => {
    const project = {
      project_id: "demo",
      title: "Demo",
      root: "99. Meta/tasks/projects/Demo",
      tasks_path: "99. Meta/tasks/projects/Demo/Tasks.md",
      kanban_path: "99. Meta/tasks/projects/Demo/Kanban.md",
    };
    const v1 = { version: 1, projects: [project], extra: "conservar" };
    const result = migrateBook(v1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.book.version).toBe(2);
    expect(result.book.canvases[0]!.id).toBe("home");
    expect(result.book.canvases[0]!.layout.projects).toEqual([project]);
    expect(result.book.canvases[0]!.layout.widgets).toEqual([]);
    expect(result.book.canvases[0]!.layout.grid).toEqual(EMPTY_LAYOUT.grid);
    expect(
      (result.book.canvases[0]!.layout as unknown as Record<string, unknown>).extra,
    ).toBe("conservar");
  });

  it("acepta un v2 válido igual que validateBook", () => {
    const raw = validBook();
    expect(migrateBook(raw)).toEqual(validateBook(raw));
  });

  it("rechaza basura con un error claro", () => {
    for (const raw of [
      null,
      "texto",
      42,
      {},
      [],
      { version: 3, canvases: [] },
      { version: 2, canvases: [] },
    ]) {
      const result = migrateBook(raw);
      expect(result.ok, JSON.stringify(raw)).toBe(false);
      if (result.ok) return;
      expect(result.error.length).toBeGreaterThan(0);
    }
  });

  it("rechaza un v1 malformado con error de migración", () => {
    const result = migrateBook({ version: 1, widgets: [{ id: "sin-tipo" }] });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/layout|migrar/i);
  });
});
