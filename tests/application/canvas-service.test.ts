// Task 9: CanvasService — aplicación pura, sin Obsidian/DOM/infraestructura.
// Los dobles son fakes en memoria de los puertos del dominio.

import { describe, expect, it } from "vitest";
import { CanvasService } from "../../src/application/canvas-service";
import type { WidgetCatalog } from "../../src/application/ports";
import { EMPTY_LAYOUT } from "../../src/domain/layout";
import type { HomeLayout, WidgetInstance } from "../../src/domain/layout";
import type { WidgetSpec } from "../../src/domain/model";
import type { IdGenerator, LayoutRepository } from "../../src/domain/ports";

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function spec(type: string, w: number, h: number): WidgetSpec {
  return {
    type,
    name: type,
    description: "",
    icon: "",
    defaultSize: { w, h },
    configSchema: [],
  };
}

function widget(overrides: Partial<WidgetInstance> = {}): WidgetInstance {
  return {
    id: "w1",
    type: "stats",
    x: 0,
    y: 0,
    w: 2,
    h: 2,
    config: {},
    ...overrides,
  };
}

function layoutWith(...widgets: WidgetInstance[]): HomeLayout {
  const base = clone(EMPTY_LAYOUT);
  base.widgets = widgets.map((w) => ({ ...w, config: { ...w.config } }));
  return base;
}

class FakeLayoutRepository implements LayoutRepository {
  readonly listeners = new Set<(layout: HomeLayout) => void>();
  updates = 0;
  disposes = 0;
  protected current: HomeLayout;

  constructor(initial: HomeLayout = clone(EMPTY_LAYOUT)) {
    this.current = initial;
  }

  protected setCurrent(layout: HomeLayout): void {
    this.current = layout;
  }

  get(): HomeLayout {
    return this.current;
  }

  async load() {
    return { ok: true, layout: this.current } as const;
  }

  async update(mutator: (layout: HomeLayout) => HomeLayout): Promise<HomeLayout> {
    this.current = mutator(this.current);
    this.updates += 1;
    for (const listener of this.listeners) listener(this.current);
    return this.current;
  }

  subscribe(listener: (layout: HomeLayout) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.disposes += 1;
    this.listeners.clear();
  }
}

class FakeWidgetCatalog implements WidgetCatalog {
  constructor(private readonly specs: WidgetSpec[]) {}

  list(): readonly WidgetSpec[] {
    return this.specs;
  }

  get(type: string): WidgetSpec | undefined {
    return this.specs.find((candidate) => candidate.type === type);
  }
}

class FakeIds implements IdGenerator {
  private counter = 0;

  next(): string {
    this.counter += 1;
    return `id-${this.counter}`;
  }
}

function makeService(initial: HomeLayout = clone(EMPTY_LAYOUT)) {
  const repository = new FakeLayoutRepository(initial);
  const catalog = new FakeWidgetCatalog([spec("stats", 4, 3), spec("clock", 2, 2)]);
  const ids = new FakeIds();
  const service = new CanvasService(repository, catalog, ids);
  return { service, repository, catalog, ids };
}

/** Inyecta un cambio externo justo antes de ejecutar el mutador de `update`. */
class RacingRepository extends FakeLayoutRepository {
  constructor(
    private readonly external: WidgetInstance,
    initial: HomeLayout,
  ) {
    super(initial);
  }

  async update(mutator: (layout: HomeLayout) => HomeLayout): Promise<HomeLayout> {
    this.setCurrent({ ...this.get(), widgets: [...this.get().widgets, this.external] });
    return super.update(mutator);
  }
}

/** Simula un repositorio que reintenta: corre el mutador dos veces, con un
 * layout nuevo (objeto distinto) entre ambas invocaciones. */
class RetryRepository extends FakeLayoutRepository {
  constructor(
    private readonly external: WidgetInstance,
    initial: HomeLayout,
  ) {
    super(initial);
  }

  async update(mutator: (layout: HomeLayout) => HomeLayout): Promise<HomeLayout> {
    const first = await super.update(mutator);
    this.setCurrent({ ...first, widgets: [...first.widgets, this.external] });
    return super.update(mutator);
  }
}

function serviceWith(repository: LayoutRepository) {
  const catalog = new FakeWidgetCatalog([spec("stats", 2, 2), spec("clock", 2, 2)]);
  return new CanvasService(repository, catalog, new FakeIds());
}

describe("CanvasService", () => {
  describe("add", () => {
    it("usa el tamaño default del catálogo y el primer hueco, y persiste", async () => {
      const { service, repository } = makeService();

      const created = await service.add("stats", { source: "test" });

      expect(created).toMatchObject({
        id: "id-1",
        type: "stats",
        x: 0,
        y: 0,
        w: 4,
        h: 3,
        config: { source: "test" },
      });
      expect(repository.updates).toBe(1);
      expect(service.layout().widgets).toEqual([created]);
    });

    it("con el canvas lleno agrega al final", async () => {
      const blocker = widget({ id: "blocker", w: 12, h: 5 });
      const { service } = makeService(layoutWith(blocker));

      const created = await service.add("stats");

      expect({ x: created.x, y: created.y }).toEqual({ x: 0, y: 5 });
      expect(service.layout().widgets).toHaveLength(2);
    });

    it("parte config para no compartir referencia con el caller", async () => {
      const { service } = makeService();
      const config = { nested: { a: 1 } };

      await service.add("stats", config);
      config.nested.a = 2; // el caller muta su propio objeto después de add

      expect((service.layout().widgets[0]!.config.nested as { a: number }).a).toBe(1);
    });

    it("devuelve una copia: mutar el widget devuelto no toca el layout", async () => {
      const { service } = makeService();

      const created = await service.add("stats", { nested: { a: 1 } });
      created.w = 99;
      created.config.nested = { a: 2 };

      expect(service.layout().widgets[0]).toMatchObject({
        w: 4,
        config: { nested: { a: 1 } },
      });
    });

    it("rechaza un tipo desconocido sin persistir", async () => {
      const { service, repository } = makeService();

      await expect(service.add("nope")).rejects.toThrow(/desconocido/);
      expect(repository.updates).toBe(0);
    });
  });

  describe("remove", () => {
    it("elimina la instancia y persiste", async () => {
      const a = widget({ id: "a" });
      const b = widget({ id: "b", x: 4 });
      const { service, repository } = makeService(layoutWith(a, b));

      await service.remove("a");

      expect(service.layout().widgets.map((w) => w.id)).toEqual(["b"]);
      expect(repository.updates).toBe(1);
    });

    it("con id inexistente no toca nada", async () => {
      const a = widget({ id: "a" });
      const { service } = makeService(layoutWith(a));

      await service.remove("ghost");

      expect(service.layout().widgets).toEqual([a]);
    });
  });

  describe("move", () => {
    it("mueve a una posición libre y persiste", async () => {
      const a = widget({ id: "a" });
      const { service, repository } = makeService(layoutWith(a));

      const result = await service.move("a", 3, 2);

      expect(result).toEqual({ ok: true });
      expect(service.layout().widgets[0]).toMatchObject({ x: 3, y: 2 });
      expect(repository.updates).toBe(1);
    });

    it("rechaza solapamiento sin cambiar el layout", async () => {
      const a = widget({ id: "a", w: 4, h: 4 });
      const b = widget({ id: "b", x: 4, w: 4, h: 4 });
      const before = layoutWith(a, b);
      const { service, repository } = makeService(clone(before));

      const result = await service.move("b", 2, 0);

      expect(result.ok).toBe(false);
      expect(result.ok === false && result.error).toMatch(/ocupad/);
      expect(service.layout()).toEqual(before);
      // El cálculo ocurre dentro del mutador: update se llama, pero el
      // mutador devuelve el layout original y no hay cambio que notificar.
      expect(repository.updates).toBe(1);
    });

    it("rechaza coordenadas inválidas sin cambiar el layout", async () => {
      const a = widget({ id: "a", w: 4 });
      const before = layoutWith(a);
      const { service, repository } = makeService(clone(before));

      expect((await service.move("a", -1, 0)).ok).toBe(false);
      expect((await service.move("a", 0, -2)).ok).toBe(false);
      expect((await service.move("a", 9, 0)).ok).toBe(false);
      expect((await service.move("a", 1.5, 0)).ok).toBe(false);
      expect((await service.move("ghost", 0, 0)).ok).toBe(false);
      expect(service.layout()).toEqual(before);
      expect(repository.updates).toBe(5);
    });

    it("no pierde un cambio externo que llega justo antes del mutador", async () => {
      const target = widget({ id: "a", w: 2, h: 2 });
      const external = widget({ id: "external", type: "clock", x: 6, y: 6, w: 2, h: 2 });
      const repository = new RacingRepository(external, layoutWith(target));
      const service = serviceWith(repository);

      expect(await service.move("a", 3, 0)).toEqual({ ok: true });
      expect(service.layout().widgets).toEqual([
        { ...target, x: 3, y: 0 },
        external,
      ]);
    });

    it("recalcula sobre el layout vigente si el mutador se invoca dos veces", async () => {
      const target = widget({ id: "a", w: 2, h: 2 });
      const external = widget({ id: "external", type: "clock", x: 6, y: 6, w: 2, h: 2 });
      const repository = new RetryRepository(external, layoutWith(target));
      const service = serviceWith(repository);

      expect(await service.move("a", 3, 0)).toEqual({ ok: true });
      expect(service.layout().widgets.map((w) => w.id)).toEqual(["a", "external"]);
      expect(service.layout().widgets[0]).toMatchObject({ x: 3, y: 0 });
    });
  });

  describe("resize", () => {
    it("redimensiona dentro de límites y persiste", async () => {
      const a = widget({ id: "a" });
      const { service } = makeService(layoutWith(a));

      const result = await service.resize("a", 6, 4);

      expect(result).toEqual({ ok: true });
      expect(service.layout().widgets[0]).toMatchObject({ w: 6, h: 4 });
    });

    it("respeta mínimo, máximo y ancho de la grilla sin cambiar el layout", async () => {
      const a = widget({ id: "a", x: 8, w: 4 });
      const before = layoutWith(a);
      const { service, repository } = makeService(clone(before));

      expect((await service.resize("a", 1, 3)).ok).toBe(false);
      expect((await service.resize("a", 3, 1)).ok).toBe(false);
      expect((await service.resize("a", 13, 3)).ok).toBe(false);
      expect((await service.resize("a", 5, 3)).ok).toBe(false);
      expect((await service.resize("a", 2.5, 3)).ok).toBe(false);
      expect((await service.resize("ghost", 2, 2)).ok).toBe(false);
      expect(service.layout()).toEqual(before);
      expect(repository.updates).toBe(6);
    });

    it("rechaza un tamaño que colisiona con otra instancia", async () => {
      const a = widget({ id: "a", w: 2, h: 2 });
      const b = widget({ id: "b", x: 2, y: 0, w: 2, h: 2 });
      const before = layoutWith(a, b);
      const { service, repository } = makeService(clone(before));

      const result = await service.resize("a", 4, 2);

      expect(result.ok).toBe(false);
      expect(service.layout()).toEqual(before);
      expect(repository.updates).toBe(1);
    });

    it("no pierde un cambio externo que llega justo antes del mutador", async () => {
      const target = widget({ id: "a", w: 2, h: 2 });
      const external = widget({ id: "external", type: "clock", x: 6, y: 6, w: 2, h: 2 });
      const repository = new RacingRepository(external, layoutWith(target));
      const service = serviceWith(repository);

      expect(await service.resize("a", 4, 3)).toEqual({ ok: true });
      expect(service.layout().widgets).toEqual([
        { ...target, w: 4, h: 3 },
        external,
      ]);
    });
  });

  describe("configure", () => {
    it("actualiza título y config sin tocar otras instancias", async () => {
      const a = widget({ id: "a", title: "Viejo", config: { keep: 1, drop: 2 } });
      const b = widget({ id: "b", x: 4, config: { other: true } });
      const { service, repository } = makeService(layoutWith(a, b));

      await service.configure("a", { title: "Nuevo", config: { keep: 9, add: 3 } });

      const [first, second] = service.layout().widgets;
      expect(first).toMatchObject({ title: "Nuevo", config: { keep: 9, drop: 2, add: 3 } });
      expect(second).toEqual(b);
      expect(repository.updates).toBe(1);
    });

    it("limpia el título propio con title vacío para volver al nombre del catálogo", async () => {
      const a = widget({ id: "a", title: "Viejo", config: { keep: 1 } });
      const { service } = makeService(layoutWith(a));

      await service.configure("a", { title: "" });

      expect(service.layout().widgets[0]).not.toHaveProperty("title");
      expect(service.layout().widgets[0]).toMatchObject({ config: { keep: 1 } });
    });

    it("acepta parches parciales y no toca config si no viene", async () => {
      const a = widget({ id: "a", config: { keep: 1 } });
      const { service } = makeService(layoutWith(a));

      await service.configure("a", { title: "Solo título" });

      expect(service.layout().widgets[0]).toMatchObject({
        title: "Solo título",
        config: { keep: 1 },
      });
    });
  });

  describe("duplicate", () => {
    it("copia config y ubica el clon en el primer hueco", async () => {
      const source = widget({ id: "a", w: 4, h: 4, config: { k: "v" } });
      const { service, repository } = makeService(layoutWith(source));

      const copy = await service.duplicate("a");

      expect(copy).toMatchObject({
        id: "id-1",
        type: "stats",
        x: 4,
        y: 0,
        w: 4,
        h: 4,
        config: { k: "v" },
      });
      expect(copy.config).not.toBe(source.config);
      expect(service.layout().widgets).toHaveLength(2);
      expect(repository.updates).toBe(1);
    });

    it("devuelve una copia: mutar el clon devuelto no toca el layout", async () => {
      const source = widget({ id: "a", w: 4, h: 4, config: { nested: { a: 1 } } });
      const { service } = makeService(layoutWith(source));

      const copy = await service.duplicate("a");
      copy.w = 99;
      copy.config.nested = { a: 2 };

      expect(service.layout().widgets[1]).toMatchObject({
        w: 4,
        config: { nested: { a: 1 } },
      });
    });

    it("rechaza duplicar un id inexistente", async () => {
      const { service, repository } = makeService();

      await expect(service.duplicate("ghost")).rejects.toThrow(/encontrado/);
      expect(repository.updates).toBe(0);
    });
  });

  describe("subscribe / dispose", () => {
    it("notifica en cada cambio y deja de hacerlo tras dispose", async () => {
      const { service } = makeService(layoutWith(widget({ id: "a" })));
      const seen: HomeLayout[] = [];
      const unsubscribe = service.subscribe((layout) => seen.push(layout));

      await service.add("clock");
      await service.remove("a");
      await service.move("id-1", 1, 1);
      await service.configure("id-1", { title: "T" });
      await service.duplicate("id-1");
      const beforeFailed = seen.length;
      await service.move("id-1", -1, 0); // rechazado: no es cambio

      expect(seen.length).toBe(5);
      expect(seen.length).toBe(beforeFailed);
      expect(seen.every((layout) => Array.isArray(layout.widgets))).toBe(true);

      service.dispose();
      await service.add("stats");
      expect(seen.length).toBe(5);
    });

    it("unsubscribe quita solo ese listener", async () => {
      const { service } = makeService();
      let a = 0;
      let b = 0;
      const off = service.subscribe(() => {
        a += 1;
      });
      service.subscribe(() => {
        b += 1;
      });

      off();
      await service.add("clock");

      expect(a).toBe(0);
      expect(b).toBe(1);
    });

    it("dispose no cierra el repositorio compartido", () => {
      const { service, repository } = makeService();
      service.dispose();
      expect(repository.disposes).toBe(0);
    });
  });

  describe("layout", () => {
    it("devuelve una copia profunda e inmutable", async () => {
      const initial = layoutWith(widget({ id: "a", title: "Original" }));
      initial.projects = [
        {
          project_id: "demo",
          title: "Demo",
          root: "Proyectos/demo",
          tasks_path: "Proyectos/demo/Tasks.md",
          kanban_path: "Proyectos/demo/Kanban.md",
        },
      ];
      initial.ramos = { pinned: ["Ramo"], status: { Ramo: "activo" }, manual: [] };
      const { service } = makeService(initial);

      const snapshot = service.layout();
      snapshot.widgets[0]!.title = "Hackeado";
      snapshot.widgets[0]!.config.injected = true;
      snapshot.grid.columns = 1;
      snapshot.projects[0]!.title = "Hackeado";
      snapshot.ramos.pinned.push("Hackeado");
      snapshot.ramos.status.Hackeado = "activo";
      snapshot.paths.daily = "Hackeado";
      snapshot.heuristics.clase_folder_names.push("Hackeado");
      snapshot.exclusions.tags.push("Hackeado");

      const clean = service.layout();
      expect(clean.widgets[0]!.title).toBe("Original");
      expect(clean.widgets[0]!.config).toEqual({});
      expect(clean.grid.columns).toBe(12);
      expect(clean.projects[0]!.title).toBe("Demo");
      expect(clean.ramos.pinned).toEqual(["Ramo"]);
      expect(clean.ramos.status).toEqual({ Ramo: "activo" });
      expect(clean.paths.daily).not.toBe("Hackeado");
      expect(clean.heuristics.clase_folder_names).not.toContain("Hackeado");
      expect(clean.exclusions.tags).not.toContain("Hackeado");
      expect(clean).not.toBe(snapshot);
    });
  });
});
