// M3: CanvasBookService — aplicación pura, sin Obsidian/DOM/infraestructura.
// Los dobles son fakes en memoria de los puertos del dominio.

import { describe, expect, it } from "vitest";
import {
  CanvasBookService,
  type CanvasBookBackupDeps,
} from "../../src/application/canvas-book-service";
import type { CanvasBook } from "../../src/application/ports";
import { EMPTY_BOOK, createEmptyCanvas } from "../../src/domain/layout";
import type { CanvasDocument, HomeBook, WidgetInstance } from "../../src/domain/layout";
import type {
  CanvasBookStore,
  IdGenerator,
  VaultFiles,
} from "../../src/domain/ports";
import {
  FakeClock,
  FakeDeviceSettingsRepository,
  FakeNotifier,
} from "./fakes";

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function widget(id: string, overrides: Partial<WidgetInstance> = {}): WidgetInstance {
  return {
    id,
    type: "stats",
    x: 0,
    y: 0,
    w: 2,
    h: 2,
    config: {},
    ...overrides,
  };
}

function canvas(id: string, name: string, widgets: WidgetInstance[] = []): CanvasDocument {
  const doc = createEmptyCanvas(id, name);
  doc.layout.widgets = widgets.map((w) => ({ ...w, config: clone(w.config) }));
  return doc;
}

function bookWith(...canvases: CanvasDocument[]): HomeBook {
  return { version: 2, canvases };
}

/** Store en memoria con las mismas semánticas que el repo v2 de M2:
 *  `getBook` copia profundo, `updateBook` notifica y reasigna el activo al
 *  primero si su id desaparece, `selectCanvas` solo cambia la vista. */
class FakeCanvasBookStore implements CanvasBookStore {
  private book: HomeBook;
  private active: string;
  private readonly listeners = new Set<(book: HomeBook) => void>();
  bookUpdates = 0;
  selectCalls = 0;
  unsubscribed = 0;

  constructor(
    initial: HomeBook = clone(EMPTY_BOOK),
    activeId = "home",
    private readonly events?: string[],
    private readonly deferMutate = false,
  ) {
    this.book = clone(initial);
    this.active = activeId;
  }

  getBook(): HomeBook {
    return clone(this.book);
  }

  async updateBook(mutator: (book: HomeBook) => HomeBook): Promise<HomeBook> {
    this.events?.push("updateBook");
    if (this.deferMutate) await Promise.resolve();
    this.book = mutator(clone(this.book));
    this.bookUpdates += 1;
    if (!this.book.canvases.some((candidate) => candidate.id === this.active)) {
      this.active = this.book.canvases[0]!.id;
    }
    this.notify();
    return this.getBook();
  }

  subscribeBook(listener: (book: HomeBook) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      this.unsubscribed += 1;
    };
  }

  selectCanvas(id: string): boolean {
    this.selectCalls += 1;
    if (!this.book.canvases.some((candidate) => candidate.id === id)) return false;
    this.active = id;
    return true;
  }

  activeCanvasId(): string {
    return this.active;
  }

  externalUpdate(mutator: (book: HomeBook) => HomeBook): void {
    this.book = mutator(clone(this.book));
    this.notify();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener(this.getBook());
  }
}

/** Device que falla al persistir: la selección debe quedar aplicada igual. */
class FailingDevice extends FakeDeviceSettingsRepository {
  override async update(): Promise<ReturnType<FakeDeviceSettingsRepository["get"]>> {
    throw new Error("disco de solo lectura");
  }
}

class FakeIds implements IdGenerator {
  private counter = 0;

  next(): string {
    this.counter += 1;
    return `id-${this.counter}`;
  }
}

class BackupVaultFiles implements VaultFiles {
  readonly files = new Map<string, string>();
  readonly createdFolders: string[] = [];

  constructor(private readonly events: string[] = []) {}

  exists(path: string): boolean {
    return this.files.has(path);
  }

  async read(path: string): Promise<string | null> {
    return this.files.get(path) ?? null;
  }

  async createFolder(path: string): Promise<void> {
    this.createdFolders.push(path);
    this.events.push(`createFolder:${path}`);
  }

  async create(path: string, content: string): Promise<void> {
    this.files.set(path, content);
    this.events.push(`create:${path}`);
  }

  async process(): Promise<void> {}
  async processFrontMatter(): Promise<void> {}
}

function makeService(
  options: {
    book?: HomeBook;
    activeId?: string;
    lastCanvasId?: string | null;
    device?: FakeDeviceSettingsRepository;
    events?: string[];
    deferMutate?: boolean;
    backup?: Partial<CanvasBookBackupDeps>;
  } = {},
) {
  const store = new FakeCanvasBookStore(
    options.book ?? clone(EMPTY_BOOK),
    options.activeId ?? "home",
    options.events,
    options.deferMutate ?? false,
  );
  const device =
    options.device ??
    new FakeDeviceSettingsRepository({ lastCanvasId: options.lastCanvasId ?? null });
  const ids = new FakeIds();
  const backup: CanvasBookBackupDeps | undefined =
    options.backup?.vault && options.backup.clock
      ? {
          vault: options.backup.vault,
          clock: options.backup.clock,
          notifier: options.backup.notifier,
        }
      : undefined;
  const service = new CanvasBookService(store, device, ids, backup);
  return { service, store, device, ids };
}

/** Captura el `activeId()` vigente en cada evento, para detectar eventos que
 *  llegan antes de que la vista haya cambiado de pestaña. */
function trackActive(service: CanvasBookService): string[] {
  const seen: string[] = [];
  service.subscribe(() => seen.push(service.activeId()));
  return seen;
}

describe("CanvasBookService", () => {
  describe("contrato", () => {
    it("cumple la interfaz CanvasBook", () => {
      const { service } = makeService();
      const contract: CanvasBook = service;
      expect(contract).toBe(service);
    });
  });

  describe("initialize", () => {
    it("selecciona el canvas persistido si existe en el libro", async () => {
      const { service, store, device } = makeService({
        book: bookWith(canvas("home", "Home"), canvas("segundo", "Segundo")),
        lastCanvasId: "segundo",
      });

      await service.initialize();

      expect(service.activeId()).toBe("segundo");
      expect(store.selectCalls).toBe(1);
      expect(device.updates).toEqual([]);
    });

    it("deja el activo del store si lastCanvasId es inválido o null", async () => {
      for (const lastCanvasId of ["fantasma", null]) {
        const { service, store, device } = makeService({
          book: bookWith(canvas("home", "Home"), canvas("segundo", "Segundo")),
          activeId: "segundo",
          lastCanvasId,
        });

        await service.initialize();

        expect(service.activeId()).toBe("segundo");
        expect(store.selectCalls).toBe(0);
        expect(device.updates).toEqual([]);
      }
    });

    it("emite con el canvas persistido cuando cambia el activo", async () => {
      const { service, device } = makeService({
        book: bookWith(canvas("home", "Home"), canvas("segundo", "Segundo")),
        activeId: "home",
        lastCanvasId: "segundo",
      });
      const seen = trackActive(service);

      await service.initialize();

      expect(seen).toEqual(["segundo"]);
      expect(service.activeId()).toBe("segundo");
      expect(device.updates).toEqual([]);
    });

    it("no emite si la preferencia ya coincide o es inválida", async () => {
      for (const lastCanvasId of ["home", "fantasma"]) {
        const { service } = makeService({
          book: bookWith(canvas("home", "Home"), canvas("segundo", "Segundo")),
          activeId: "home",
          lastCanvasId,
        });
        const seen = trackActive(service);

        await service.initialize();

        expect(seen, String(lastCanvasId)).toEqual([]);
        expect(service.activeId()).toBe("home");
      }
    });
  });

  describe("list / activeId / snapshot", () => {
    it("lista resúmenes en orden y expone el activo del store", () => {
      const { service } = makeService({
        book: bookWith(canvas("home", "Home"), canvas("b", "Beta")),
        activeId: "b",
      });

      expect(service.list()).toEqual([
        { id: "home", name: "Home" },
        { id: "b", name: "Beta" },
      ]);
      expect(service.activeId()).toBe("b");
    });

    it("list y snapshot devuelven copias: mutarlas no toca el store", () => {
      const { service, store } = makeService({
        book: bookWith(canvas("home", "Home", [widget("w-1")])),
      });

      const list = [...service.list()];
      list[0]!.name = "Hackeado";
      const snapshot = service.snapshot();
      snapshot.canvases[0]!.name = "Hackeado";
      snapshot.canvases[0]!.layout.widgets[0]!.id = "hackeado";

      expect(service.list()).toEqual([{ id: "home", name: "Home" }]);
      expect(store.getBook().canvases[0]!.layout.widgets[0]!.id).toBe("w-1");
    });
  });

  describe("select", () => {
    it("selecciona, persiste y notifica una vez sin cambio estructural", () => {
      const { service, store, device } = makeService({
        book: bookWith(canvas("home", "Home"), canvas("b", "Beta")),
      });
      let notifications = 0;
      service.subscribe(() => {
        notifications += 1;
      });

      expect(service.select("b")).toBe(true);

      expect(service.activeId()).toBe("b");
      expect(device.updates).toHaveLength(1);
      expect(device.get().lastCanvasId).toBe("b");
      expect(notifications).toBe(1);
      expect(store.bookUpdates).toBe(0);
    });

    it("id inexistente devuelve false sin persistir ni notificar", () => {
      const { service, store, device } = makeService();
      let notifications = 0;
      service.subscribe(() => {
        notifications += 1;
      });

      expect(service.select("ghost")).toBe(false);

      expect(service.activeId()).toBe("home");
      expect(device.updates).toEqual([]);
      expect(notifications).toBe(0);
      expect(store.selectCalls).toBe(0);
    });

    it("un fallo de persistencia no rompe la selección", () => {
      const { service } = makeService({
        book: bookWith(canvas("home", "Home"), canvas("b", "Beta")),
        device: new FailingDevice(),
      });

      expect(service.select("b")).toBe(true);
      expect(service.activeId()).toBe("b");
    });
  });

  describe("create", () => {
    it("agrega un canvas vacío Lienzo N, lo selecciona y persiste", async () => {
      const { service, store, device, ids } = makeService({
        book: bookWith(canvas("home", "Home")),
      });

      const id = await service.create();

      expect(id).toBe("id-1");
      expect(ids).toBeDefined();
      expect(service.list()).toEqual([
        { id: "home", name: "Home" },
        { id: "id-1", name: "Lienzo 2" },
      ]);
      expect(service.snapshot().canvases[1]!.layout.widgets).toEqual([]);
      expect(service.activeId()).toBe("id-1");
      expect(device.get().lastCanvasId).toBe("id-1");
      expect(store.bookUpdates).toBe(1);
    });

    it("incrementa N ante colisiones case-insensitive", async () => {
      const { service } = makeService({
        book: bookWith(
          canvas("home", "Home"),
          canvas("x", "Lienzo 2"),
          canvas("z", "LIENZO 4"),
        ),
      });

      const id = await service.create();

      expect(service.list()[3]).toEqual({ id, name: "Lienzo 5" });
    });
  });

  describe("rename", () => {
    it("cambia solo el name con trim, notifica y no toca device", async () => {
      const { service, store, device } = makeService({
        book: bookWith(canvas("home", "Home"), canvas("b", "Beta")),
      });
      let notifications = 0;
      service.subscribe(() => {
        notifications += 1;
      });

      await service.rename("b", "  Beta Nueva  ");

      expect(service.list()).toEqual([
        { id: "home", name: "Home" },
        { id: "b", name: "Beta Nueva" },
      ]);
      expect(store.bookUpdates).toBe(1);
      expect(notifications).toBe(1);
      expect(device.updates).toEqual([]);
    });

    it("rechaza nombre vacío o solo espacios sin persistir", async () => {
      const { service, store } = makeService();

      for (const name of ["", "   "]) {
        await expect(service.rename("home", name)).rejects.toThrow(/vacío/i);
      }
      expect(store.bookUpdates).toBe(0);
      expect(service.list()[0]!.name).toBe("Home");
    });

    it("rechaza duplicado case-insensitive pero permite el propio nombre", async () => {
      const { service, store } = makeService({
        book: bookWith(canvas("home", "Home"), canvas("b", "Beta")),
      });

      await expect(service.rename("home", "  bEtA  ")).rejects.toThrow(/existe/i);
      await service.rename("home", "  hOmE  ");

      expect(service.list()[0]!.name).toBe("hOmE");
      expect(store.bookUpdates).toBe(1);
    });
  });

  describe("duplicate", () => {
    it("clona profundo, regenera ids de widgets, selecciona y persiste", async () => {
      const source = canvas("home", "Home", [
        widget("w-1", { x: 2, config: { deep: { a: 1 } } }),
        widget("w-2", { x: 4 }),
      ]);
      const { service, store, device } = makeService({ book: bookWith(source) });

      const newId = await service.duplicate("home");
      expect(newId).toBe("id-1");

      const [original, copy] = service.snapshot().canvases;
      expect(original!.layout.widgets.map((w) => w.id)).toEqual(["w-1", "w-2"]);
      expect(copy!.id).toBe("id-1");
      expect(copy!.name).toBe("Home copia");
      expect(copy!.layout).not.toBe(original!.layout);
      expect(copy!.layout.widgets.map((w) => w.id)).toEqual(["id-2", "id-3"]);
      expect(copy!.layout.widgets[0]).toMatchObject({ x: 2, config: { deep: { a: 1 } } });
      expect(copy!.layout.widgets[0]!.config).not.toBe(original!.layout.widgets[0]!.config);
      expect(service.activeId()).toBe("id-1");
      expect(device.get().lastCanvasId).toBe("id-1");
      expect(store.bookUpdates).toBe(1);
    });

    it("usa sufijo numérico si el nombre copia ya existe", async () => {
      const { service } = makeService({
        book: bookWith(
          canvas("home", "Home"),
          canvas("c1", "Home copia"),
          canvas("c2", "HOME COPIA 2"),
        ),
      });

      const id = await service.duplicate("home");

      expect(service.list()[3]).toEqual({ id, name: "Home copia 3" });
    });

    it("rechaza duplicar un id inexistente sin persistir", async () => {
      const { service, store, device } = makeService();

      await expect(service.duplicate("ghost")).rejects.toThrow(/encontrado/i);
      expect(store.bookUpdates).toBe(0);
      expect(device.updates).toEqual([]);
    });
  });

  describe("remove", () => {
    it("rechaza eliminar el único canvas con el mensaje exacto", async () => {
      const { service, store, device } = makeService();

      await expect(service.remove("home")).rejects.toThrow(
        "No se puede eliminar el último canvas",
      );
      expect(store.bookUpdates).toBe(0);
      expect(device.updates).toEqual([]);
    });

    it("id inexistente es no-op", async () => {
      const { service, store, device } = makeService({
        book: bookWith(canvas("home", "Home"), canvas("b", "Beta")),
      });

      await service.remove("ghost");

      expect(service.list()).toHaveLength(2);
      expect(store.bookUpdates).toBe(0);
      expect(device.updates).toEqual([]);
    });

    it("al eliminar el activo cae al anterior y persiste", async () => {
      const { service, device } = makeService({
        book: bookWith(
          canvas("home", "Home"),
          canvas("b", "Beta"),
          canvas("c", "Gamma"),
        ),
        activeId: "c",
      });

      await service.remove("c");

      expect(service.list().map((c) => c.id)).toEqual(["home", "b"]);
      expect(service.activeId()).toBe("b");
      expect(device.get().lastCanvasId).toBe("b");
    });

    it("al eliminar el activo primero cae al nuevo primero", async () => {
      const { service, device } = makeService({
        book: bookWith(canvas("home", "Home"), canvas("b", "Beta")),
        activeId: "home",
      });

      await service.remove("home");

      expect(service.list().map((c) => c.id)).toEqual(["b"]);
      expect(service.activeId()).toBe("b");
      expect(device.get().lastCanvasId).toBe("b");
    });

    it("eliminar un no-activo no cambia la selección ni persiste", async () => {
      const { service, device } = makeService({
        book: bookWith(
          canvas("home", "Home"),
          canvas("b", "Beta"),
          canvas("c", "Gamma"),
        ),
        activeId: "c",
      });

      await service.remove("b");

      expect(service.list().map((c) => c.id)).toEqual(["home", "c"]);
      expect(service.activeId()).toBe("c");
      expect(device.updates).toEqual([]);
    });
  });

  describe("remove con backup", () => {
    function backupHarness() {
      const events: string[] = [];
      const vault = new BackupVaultFiles(events);
      const date = new Date(2026, 11, 13, 14, 5, 9);
      const clock = new FakeClock("2026-12-13", date);
      const notifier = new FakeNotifier();
      const book = bookWith(
        canvas("home", "Home", [widget("w-1")]),
        canvas("b", "Beta", [widget("w-2")]),
        canvas("c", "Gamma", [widget("w-3")]),
      );
      const harness = makeService({
        book,
        activeId: "b",
        events,
        backup: { vault, clock, notifier },
      });
      return { ...harness, events, vault, notifier, date };
    }

    it("escribe un backup completo antes de mutar y contiene el canvas eliminado", async () => {
      const { service, events, vault, notifier, device, date } = backupHarness();

      await service.remove("b");

      const backupEvent = events.find((event) =>
        event.startsWith("create:99. Meta/home/layout.backup-"),
      );
      expect(backupEvent).toBeDefined();
      expect(events.indexOf(backupEvent!)).toBeLessThan(events.indexOf("updateBook"));
      expect(vault.createdFolders).toContain("99. Meta/home");

      const path = backupEvent!.slice("create:".length);
      expect(path).toBe(
        "99. Meta/home/layout.backup-20261213-140509.json",
      );
      const payload = JSON.parse(vault.files.get(path)!);
      expect(payload.exportedAt).toBe(date.toISOString());
      expect(payload.activeCanvasId).toBe("b");
      expect(payload.book.version).toBe(2);
      expect(payload.book.canvases.map((c: CanvasDocument) => c.id)).toEqual([
        "home",
        "b",
        "c",
      ]);
      const removed = payload.book.canvases.find((c: CanvasDocument) => c.id === "b");
      expect(removed.layout.widgets.map((w: WidgetInstance) => w.id)).toEqual(["w-2"]);

      // El estado mutado ya no tiene "b" y el activo cae al vecino anterior.
      expect(service.list().map((c) => c.id)).toEqual(["home", "c"]);
      expect(service.activeId()).toBe("home");
      expect(device.get().lastCanvasId).toBe("home");
      expect(notifier.infos.join("\n")).toMatch(/backup/i);
    });

    it("colisiona sin sobrescribir: sufijo -1 y contenido previo intacto", async () => {
      const { service, vault } = backupHarness();

      await service.remove("c");
      await service.remove("b");

      const first = "99. Meta/home/layout.backup-20261213-140509.json";
      const second = "99. Meta/home/layout.backup-20261213-140509-1.json";
      expect([...vault.files.keys()].sort()).toEqual([second, first].sort());
      const firstPayload = JSON.parse(vault.files.get(first)!);
      expect(firstPayload.book.canvases.map((c: CanvasDocument) => c.id)).toEqual([
        "home",
        "b",
        "c",
      ]);
      const secondPayload = JSON.parse(vault.files.get(second)!);
      expect(secondPayload.book.canvases.map((c: CanvasDocument) => c.id)).toEqual([
        "home",
        "b",
      ]);
    });
  });

  describe("concurrencia", () => {
    it("dos create concurrentes generan nombres únicos y ambos canvases", async () => {
      const { service, store } = makeService({
        book: bookWith(canvas("home", "Home")),
        deferMutate: true,
      });

      const [first, second] = await Promise.all([service.create(), service.create()]);

      expect(first).not.toBe(second);
      const names = service.list().map((c) => c.name);
      expect(names).toHaveLength(3);
      expect(new Set(names).size).toBe(3);
      expect(names).toEqual(expect.arrayContaining(["Lienzo 2", "Lienzo 3"]));
      expect(store.bookUpdates).toBe(2);
    });

    it("dos duplicate concurrentes no repiten nombre ni ids de widgets", async () => {
      const { service } = makeService({
        book: bookWith(canvas("home", "Home", [widget("w-1")])),
        deferMutate: true,
      });

      const [first, second] = await Promise.all([
        service.duplicate("home"),
        service.duplicate("home"),
      ]);

      expect(first).not.toBe(second);
      expect(service.list().map((c) => c.name)).toEqual([
        "Home",
        "Home copia",
        "Home copia 2",
      ]);
      const snapshot = service.snapshot();
      const copied = snapshot.canvases.slice(1);
      const widgetIds = copied.flatMap((c) => c.layout.widgets.map((w) => w.id));
      expect(widgetIds).toHaveLength(2);
      expect(new Set(widgetIds).size).toBe(2);
      expect(snapshot.canvases[0]!.layout.widgets.map((w) => w.id)).toEqual(["w-1"]);
    });

    it("dos remove concurrentes con el activo eliminado caen a un canvas existente", async () => {
      const { service, device } = makeService({
        book: bookWith(
          canvas("home", "Home"),
          canvas("b", "Beta"),
          canvas("c", "Gamma"),
        ),
        activeId: "c",
        deferMutate: true,
      });

      await Promise.all([service.remove("c"), service.remove("b")]);

      expect(service.list().map((c) => c.id)).toEqual(["home"]);
      expect(service.activeId()).toBe("home");
      expect(device.get().lastCanvasId).toBe("home");
    });

    it("dos rename concurrentes al mismo nombre: uno gana y el otro rechaza", async () => {
      const { service } = makeService({
        book: bookWith(canvas("home", "Home"), canvas("b", "Beta")),
        deferMutate: true,
      });

      const results = await Promise.allSettled([
        service.rename("home", "Nuevo"),
        service.rename("b", "nuevo"),
      ]);

      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
      const names = service.list().map((c) => c.name.toLowerCase());
      expect(new Set(names).size).toBe(2);
      expect(names).toContain("nuevo");
    });
  });

  describe("resetAll", () => {
    it("deja un único canvas home vacío, lo selecciona y persiste", async () => {
      const { service, store, device } = makeService({
        book: bookWith(canvas("home", "Home", [widget("w-1")]), canvas("b", "Beta")),
        activeId: "b",
      });
      const seen = trackActive(service);

      await service.resetAll();

      expect(service.list()).toEqual([{ id: "home", name: "Home" }]);
      expect(service.snapshot().canvases[0]!.layout.widgets).toEqual([]);
      expect(service.activeId()).toBe("home");
      expect(device.get().lastCanvasId).toBe("home");
      expect(store.bookUpdates).toBe(1);
      expect(seen.at(-1)).toBe("home");
    });

    it("no comparte referencias con EMPTY_BOOK", async () => {
      const { service } = makeService();

      await service.resetAll();

      expect(service.snapshot().canvases).not.toBe(EMPTY_BOOK.canvases);
      expect(service.snapshot().canvases[0]!.layout).not.toBe(
        EMPTY_BOOK.canvases[0]!.layout,
      );
    });
  });

  describe("notificación con el activo ya aplicado", () => {
    it("create emite con el canvas nuevo activo", async () => {
      const { service } = makeService({ book: bookWith(canvas("home", "Home")) });
      const seen = trackActive(service);

      const id = await service.create();

      expect(seen.at(-1)).toBe(id);
      expect(seen).toContain("home"); // evento estructural previo del store
      expect(service.activeId()).toBe(id);
    });

    it("duplicate emite con el clon activo", async () => {
      const { service } = makeService({
        book: bookWith(canvas("home", "Home"), canvas("b", "Beta")),
      });
      const seen = trackActive(service);

      const id = await service.duplicate("home");

      expect(seen.at(-1)).toBe(id);
      expect(service.activeId()).toBe(id);
    });

    it("remove del activo emite con el vecino anterior activo", async () => {
      const { service } = makeService({
        book: bookWith(
          canvas("home", "Home"),
          canvas("b", "Beta"),
          canvas("c", "Gamma"),
        ),
        activeId: "c",
      });
      const seen = trackActive(service);

      await service.remove("c");

      expect(seen.at(-1)).toBe("b");
      expect(service.activeId()).toBe("b");
    });

    it("resetAll emite con home activo", async () => {
      const { service } = makeService({
        book: bookWith(canvas("home", "Home"), canvas("b", "Beta")),
        activeId: "b",
      });
      const seen = trackActive(service);

      await service.resetAll();

      expect(seen.at(-1)).toBe("home");
      expect(service.activeId()).toBe("home");
    });

    it("rename emite una sola vez y sin cambiar el activo", async () => {
      const { service } = makeService({
        book: bookWith(canvas("home", "Home"), canvas("b", "Beta")),
        activeId: "b",
      });
      const seen = trackActive(service);

      await service.rename("home", "Nuevo");

      expect(seen).toEqual(["b"]);
    });
  });

  describe("subscribe / dispose", () => {
    it("notifica cambios estructurales externos del store", () => {
      const { service, store } = makeService();
      let notifications = 0;
      service.subscribe(() => {
        notifications += 1;
      });

      store.externalUpdate((book) => ({
        ...book,
        canvases: [...book.canvases, canvas("x", "Externo")],
      }));

      expect(notifications).toBe(1);
      expect(service.list()).toHaveLength(2);
    });

    it("unsubscribe quita solo ese listener y dispose desuscribe del store", async () => {
      const { service, store } = makeService({
        book: bookWith(canvas("home", "Home"), canvas("b", "Beta")),
      });
      let a = 0;
      let b = 0;
      const off = service.subscribe(() => {
        a += 1;
      });
      service.subscribe(() => {
        b += 1;
      });

      off();
      service.select("b");
      expect(a).toBe(0);
      expect(b).toBe(1);

      service.dispose();
      service.select("home");
      await service.create();
      expect(b).toBe(1);
      expect(store.unsubscribed).toBe(1);
    });
  });
});
