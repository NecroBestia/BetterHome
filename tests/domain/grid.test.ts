import { describe, expect, it } from "vitest";
import {
  addInstance,
  canPlace,
  duplicateInstance,
  findFreeSpot,
  moveInstance,
  overlaps,
  removeInstance,
  resizeInstance,
  type GridEdit,
  type Rect,
} from "../../src/domain/policies/grid";
import {
  DEFAULT_GRID,
  EMPTY_LAYOUT,
  type GridSpec,
  type HomeLayout,
  type WidgetInstance,
} from "../../src/domain/layout";

function widget(
  id: string,
  x: number,
  y: number,
  w: number,
  h: number,
  extra: Partial<WidgetInstance> = {},
): WidgetInstance {
  return { id, type: "stats", x, y, w, h, config: {}, ...extra };
}

function layoutWith(widgets: WidgetInstance[], grid: GridSpec = DEFAULT_GRID): HomeLayout {
  return { ...EMPTY_LAYOUT, grid: { ...grid }, widgets };
}

function expectOk(result: GridEdit): HomeLayout {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.error);
  return result.layout;
}

describe("overlaps", () => {
  it("detecta rectángulos iguales y parcialmente solapados", () => {
    const a: Rect = { x: 0, y: 0, w: 6, h: 4 };
    expect(overlaps(a, { ...a })).toBe(true);
    expect(overlaps(a, { x: 5, y: 3, w: 4, h: 3 })).toBe(true);
    expect(overlaps(a, { x: 1, y: 1, w: 2, h: 2 })).toBe(true);
  });

  it("no considera solape el contacto por bordes ni rectángulos separados", () => {
    const a: Rect = { x: 0, y: 0, w: 6, h: 4 };
    expect(overlaps(a, { x: 6, y: 0, w: 6, h: 4 })).toBe(false);
    expect(overlaps(a, { x: 0, y: 4, w: 6, h: 4 })).toBe(false);
    expect(overlaps(a, { x: 7, y: 5, w: 1, h: 1 })).toBe(false);
  });
});

describe("canPlace", () => {
  it("acepta una posición libre y rechaza un solape", () => {
    const widgets = [widget("a", 0, 0, 6, 4)];
    expect(canPlace({ x: 6, y: 0, w: 6, h: 4 }, widgets, DEFAULT_GRID)).toBe(true);
    expect(canPlace({ x: 5, y: 1, w: 6, h: 4 }, widgets, DEFAULT_GRID)).toBe(false);
  });

  it("rechaza coordenadas y tamaños fuera de la grilla", () => {
    const empty: WidgetInstance[] = [];
    expect(canPlace({ x: 0, y: 0, w: 6, h: 4 }, empty, DEFAULT_GRID)).toBe(true);
    expect(canPlace({ x: 7, y: 0, w: 6, h: 4 }, empty, DEFAULT_GRID)).toBe(false);
    expect(canPlace({ x: -1, y: 0, w: 6, h: 4 }, empty, DEFAULT_GRID)).toBe(false);
    expect(canPlace({ x: 0, y: -1, w: 6, h: 4 }, empty, DEFAULT_GRID)).toBe(false);
    expect(canPlace({ x: 0, y: 0, w: 0, h: 4 }, empty, DEFAULT_GRID)).toBe(false);
    expect(canPlace({ x: 0, y: 0, w: 6, h: 0 }, empty, DEFAULT_GRID)).toBe(false);
  });

  it("excludeId ignora el propio widget al validar", () => {
    const self = widget("a", 0, 0, 6, 4);
    expect(canPlace(self, [self], DEFAULT_GRID)).toBe(false);
    expect(canPlace(self, [self], DEFAULT_GRID, "a")).toBe(true);
  });

  it("usa el número de columnas de la grilla recibida", () => {
    const small: GridSpec = { ...DEFAULT_GRID, columns: 6 };
    expect(canPlace({ x: 0, y: 0, w: 6, h: 1 }, [], small)).toBe(true);
    expect(canPlace({ x: 6, y: 0, w: 6, h: 1 }, [], small)).toBe(false);
  });
});

describe("findFreeSpot", () => {
  it("devuelve (0,0) con la grilla vacía", () => {
    expect(findFreeSpot({ w: 6, h: 4 }, [], DEFAULT_GRID)).toEqual({ x: 0, y: 0 });
  });

  it("coloca a la derecha de un widget en (0,0)", () => {
    const widgets = [widget("a", 0, 0, 6, 4)];
    expect(findFreeSpot({ w: 6, h: 4 }, widgets, DEFAULT_GRID)).toEqual({ x: 6, y: 0 });
  });

  it("busca la siguiente fila cuando la primera está ocupada", () => {
    const widgets = [widget("a", 0, 0, 6, 1), widget("b", 6, 0, 6, 1)];
    expect(findFreeSpot({ w: 6, h: 4 }, widgets, DEFAULT_GRID)).toEqual({ x: 0, y: 1 });
  });

  it("agrega al final cuando no queda hueco", () => {
    const widgets = [widget("a", 0, 0, 12, 3), widget("b", 0, 3, 12, 2)];
    expect(findFreeSpot({ w: 12, h: 2 }, widgets, DEFAULT_GRID)).toEqual({ x: 0, y: 5 });
  });

  it("no muta la lista de widgets", () => {
    const widgets = [widget("a", 0, 0, 6, 4)];
    const before = JSON.stringify(widgets);
    findFreeSpot({ w: 6, h: 4 }, widgets, DEFAULT_GRID);
    expect(JSON.stringify(widgets)).toBe(before);
  });
});

describe("addInstance", () => {
  it("respeta la posición pedida cuando está libre", () => {
    const layout = layoutWith([]);
    const result = expectOk(addInstance(layout, widget("a", 6, 2, 6, 4)));
    expect(result.widgets).toHaveLength(1);
    expect(result.widgets[0]).toMatchObject({ id: "a", x: 6, y: 2, w: 6, h: 4 });
  });

  it("busca un hueco cuando la posición pedida está ocupada", () => {
    const layout = layoutWith([widget("a", 0, 0, 6, 4)]);
    const result = expectOk(addInstance(layout, widget("b", 0, 0, 6, 4)));
    expect(result.widgets[1]).toMatchObject({ id: "b", x: 6, y: 0 });
    expect(overlaps(result.widgets[0]!, result.widgets[1]!)).toBe(false);
  });

  it("rechaza ids duplicados", () => {
    const layout = layoutWith([widget("a", 0, 0, 6, 4)]);
    const result = addInstance(layout, widget("a", 6, 0, 6, 4));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/id/i);
  });

  it("rechaza tamaños que no caben en la grilla", () => {
    const result = addInstance(layoutWith([]), widget("a", 0, 0, 13, 4));
    expect(result.ok).toBe(false);
  });

  it("no muta el layout original", () => {
    const original = [widget("a", 0, 0, 6, 4)];
    const layout = layoutWith(original);
    const before = JSON.stringify(original);
    expectOk(addInstance(layout, widget("b", 6, 0, 6, 4)));
    expect(layout.widgets).toBe(original);
    expect(JSON.stringify(layout.widgets)).toBe(before);
  });

  it("clona profundo la config para no compartir objetos anidados", () => {
    const config = {
      blocks: { sections: [{ title: "Clases", bases: ["02. Areas"], limit: 8 }] },
    };
    const instance = widget("a", 0, 0, 6, 4, { config });
    const result = expectOk(addInstance(layoutWith([]), instance));
    const created = result.widgets[0]!.config as typeof config;
    expect(created).toEqual(config);
    expect(created.blocks).not.toBe(config.blocks);
    expect(created.blocks.sections).not.toBe(config.blocks.sections);
    expect(created.blocks.sections[0]).not.toBe(config.blocks.sections[0]);

    created.blocks.sections[0]!.title = "MUTADO";
    created.blocks.sections.push({ title: "Otra", bases: [], limit: 1 });
    expect(config.blocks.sections).toHaveLength(1);
    expect(config.blocks.sections[0]!.title).toBe("Clases");
  });
});

describe("removeInstance", () => {
  it("quita el widget por id y conserva los demás", () => {
    const layout = layoutWith([
      widget("a", 0, 0, 6, 4),
      widget("b", 6, 0, 6, 4),
    ]);
    const result = removeInstance(layout, "a");
    expect(result.widgets.map((w) => w.id)).toEqual(["b"]);
    expect(result.widgets.some((w) => w.id === "a")).toBe(false);
  });

  it("no deja referencias al widget quitado ni muta el original", () => {
    const original = [widget("a", 0, 0, 6, 4), widget("b", 6, 0, 6, 4)];
    const layout = layoutWith(original);
    const result = removeInstance(layout, "a");
    expect(result).not.toBe(layout);
    expect(result.widgets).not.toBe(layout.widgets);
    expect(original).toHaveLength(2);
    expect(layout.widgets).toHaveLength(2);
  });

  it("con un id desconocido devuelve un layout equivalente", () => {
    const layout = layoutWith([widget("a", 0, 0, 6, 4)]);
    const result = removeInstance(layout, "no-existe");
    expect(result.widgets.map((w) => w.id)).toEqual(["a"]);
  });
});

describe("moveInstance", () => {
  it("mueve a una posición libre", () => {
    const layout = layoutWith([widget("a", 0, 0, 6, 4)]);
    const result = expectOk(moveInstance(layout, "a", 6, 3));
    expect(result.widgets[0]).toMatchObject({ id: "a", x: 6, y: 3 });
    expect(layout.widgets[0]).toMatchObject({ x: 0, y: 0 });
  });

  it("rechaza solapamientos", () => {
    const layout = layoutWith([
      widget("a", 0, 0, 6, 4),
      widget("b", 6, 0, 6, 4),
    ]);
    const result = moveInstance(layout, "a", 6, 0);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/solap|ocupad/i);
  });

  it("rechaza coordenadas fuera de rango", () => {
    const layout = layoutWith([widget("a", 0, 0, 6, 4)]);
    for (const [x, y] of [
      [-1, 0],
      [0, -1],
      [7, 0],
      [1.5, 0],
    ]) {
      const result = moveInstance(layout, "a", x, y);
      expect(result.ok, `x=${x} y=${y}`).toBe(false);
    }
  });

  it("permite moverse sobre su propia posición anterior", () => {
    const layout = layoutWith([widget("a", 0, 0, 6, 4)]);
    expect(moveInstance(layout, "a", 0, 0).ok).toBe(true);
  });

  it("rechaza un id desconocido", () => {
    const result = moveInstance(layoutWith([]), "no-existe", 0, 0);
    expect(result.ok).toBe(false);
  });
});

describe("resizeInstance", () => {
  it("redimensiona a un tamaño válido", () => {
    const layout = layoutWith([widget("a", 0, 0, 6, 4)]);
    const result = expectOk(resizeInstance(layout, "a", 4, 3));
    expect(result.widgets[0]).toMatchObject({ w: 4, h: 3 });
    expect(layout.widgets[0]).toMatchObject({ w: 6, h: 4 });
  });

  it("respeta el mínimo 2x2 y el máximo de 12 columnas", () => {
    const layout = layoutWith([widget("a", 0, 0, 6, 4)]);
    for (const [w, h] of [
      [1, 4],
      [6, 1],
      [13, 4],
      [0, 0],
    ]) {
      const result = resizeInstance(layout, "a", w, h);
      expect(result.ok, `w=${w} h=${h}`).toBe(false);
    }
  });

  it("rechaza colisiones con otros widgets", () => {
    const layout = layoutWith([
      widget("a", 0, 0, 6, 4),
      widget("b", 6, 0, 6, 4),
    ]);
    const result = resizeInstance(layout, "a", 8, 4);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/solap|ocupad/i);
  });

  it("respeta el ancho de una grilla personalizada", () => {
    const layout = layoutWith([widget("a", 0, 0, 4, 2)], { ...DEFAULT_GRID, columns: 6 });
    expect(resizeInstance(layout, "a", 7, 2).ok).toBe(false);
    expect(resizeInstance(layout, "a", 6, 2).ok).toBe(true);
  });

  it("rechaza un id desconocido", () => {
    const result = resizeInstance(layoutWith([]), "no-existe", 2, 2);
    expect(result.ok).toBe(false);
  });
});

describe("duplicateInstance", () => {
  it("crea un id nuevo en el primer hueco y copia configuración", () => {
    const source = widget("a", 0, 0, 6, 4, {
      title: "Stats",
      type: "stats",
      config: { foo: "bar" },
    });
    const layout = layoutWith([source]);
    const result = expectOk(duplicateInstance(layout, "a", "b"));
    expect(result.widgets).toHaveLength(2);
    expect(result.widgets[1]).toMatchObject({
      id: "b",
      type: "stats",
      title: "Stats",
      x: 6,
      y: 0,
      w: 6,
      h: 4,
    });
    expect(result.widgets[1]?.config).toEqual({ foo: "bar" });
    expect(result.widgets[1]?.config).not.toBe(source.config);
    expect(layout.widgets).toHaveLength(1);
  });

  it("rechaza ids duplicados y orígenes inexistentes", () => {
    const layout = layoutWith([widget("a", 0, 0, 6, 4)]);
    expect(duplicateInstance(layout, "a", "a").ok).toBe(false);
    expect(duplicateInstance(layout, "no-existe", "b").ok).toBe(false);
  });

  it("clona profundo la config anidada de la copia sin afectar al original", () => {
    const config = {
      blocks: { sections: [{ title: "Clases", bases: ["02. Areas"], limit: 8 }] },
    };
    const source = widget("a", 0, 0, 6, 4, { config });
    const layout = layoutWith([source]);
    const result = expectOk(duplicateInstance(layout, "a", "b"));

    const copyConfig = result.widgets[1]!.config as typeof config;
    expect(copyConfig).toEqual(config);
    expect(copyConfig.blocks).not.toBe(config.blocks);
    expect(copyConfig.blocks.sections).not.toBe(config.blocks.sections);

    copyConfig.blocks.sections[0]!.title = "MUTADO";
    copyConfig.blocks.sections.push({ title: "Nueva", bases: [], limit: 1 });

    const sourceConfig = layout.widgets[0]!.config as typeof config;
    expect(sourceConfig.blocks.sections).toHaveLength(1);
    expect(sourceConfig.blocks.sections[0]!.title).toBe("Clases");
    expect(config.blocks.sections).toHaveLength(1);
  });
});
