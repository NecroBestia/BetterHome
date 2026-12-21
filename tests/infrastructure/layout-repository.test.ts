import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyCanvas, EMPTY_BOOK, EMPTY_LAYOUT } from "../../src/domain/layout";
import type {
  CanvasDocument,
  HomeBook,
  HomeLayout,
  WidgetInstance,
} from "../../src/domain/layout";
import {
  LAYOUT_PATH,
  ObsidianLayoutRepository,
} from "../../src/infrastructure/obsidian/layout-repository";
import { FakeApp, flush } from "./fake-app";

function clone(layout: HomeLayout): HomeLayout {
  return JSON.parse(JSON.stringify(layout)) as HomeLayout;
}

function cloneBook(book: HomeBook): HomeBook {
  return JSON.parse(JSON.stringify(book)) as HomeBook;
}

function widget(id: string): WidgetInstance {
  return { id, type: "tasks", x: 0, y: 0, w: 4, h: 4, config: {} };
}

function canvas(id: string, ...widgets: WidgetInstance[]): CanvasDocument {
  const layout = clone(EMPTY_LAYOUT);
  layout.widgets = widgets.map((w) => ({ ...w, config: { ...w.config } }));
  return { id, name: id === "home" ? "Home" : id, layout };
}

function bookOf(...canvases: CanvasDocument[]): HomeBook {
  return { version: 2, canvases };
}

function backupPaths(app: FakeApp): string[] {
  return [...app.vault.files.keys()].filter((path) => path.includes(".backup-"));
}

describe("ObsidianLayoutRepository", () => {
  let app: FakeApp;
  let repo: ObsidianLayoutRepository;

  beforeEach(() => {
    app = new FakeApp();
    repo = new ObsidianLayoutRepository(app.asApp());
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("load devuelve ok con un book vacío si el archivo falta", async () => {
    const result = await repo.load();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.layout.widgets).toEqual([]);
      expect(result.layout.grid).toEqual(EMPTY_LAYOUT.grid);
    }
    expect(app.vault.creates).toBe(0);
    expect(app.vault.processes).toBe(0);
    expect(backupPaths(app)).toEqual([]);
    expect(repo.get().widgets).toEqual([]);
    expect(repo.getBook()).toEqual(EMPTY_BOOK);
    expect(repo.activeCanvasId()).toBe("home");
  });

  it("load devuelve ok:false y no escribe si el JSON está corrupto", async () => {
    app.vault.setFile(LAYOUT_PATH, "{ esto no es json");
    const result = await repo.load();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeTruthy();
    expect(app.vault.processes).toBe(0);
    expect(app.vault.creates).toBe(0);
    expect(backupPaths(app)).toEqual([]);
    expect(repo.get().widgets).toEqual([]);
  });

  it("load devuelve ok:false y no escribe si el v2 es inválido", async () => {
    app.vault.setFile(LAYOUT_PATH, JSON.stringify({ version: 2, canvases: [] }));
    const result = await repo.load();
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/canvas/i);
    expect(app.vault.processes).toBe(0);
    expect(app.vault.creates).toBe(0);
    expect(backupPaths(app)).toEqual([]);
  });

  it("load parsea, cachea y notifica", async () => {
    const layout = clone(EMPTY_LAYOUT);
    layout.widgets.push(widget("w1"));
    app.vault.setFile(LAYOUT_PATH, JSON.stringify(layout));
    const listener = vi.fn();
    repo.subscribe(listener);

    const result = await repo.load();

    expect(result.ok).toBe(true);
    expect(repo.get().widgets.map((w) => w.id)).toEqual(["w1"]);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]![0].widgets[0].id).toBe("w1");
  });

  it("load repetido con estado loaded usa la caché sin releer disco ni notificar", async () => {
    const layout = clone(EMPTY_LAYOUT);
    layout.widgets.push(widget("cacheada"));
    app.vault.setFile(LAYOUT_PATH, JSON.stringify(layout));
    expect((await repo.load()).ok).toBe(true);
    const reads = app.vault.reads;
    const listener = vi.fn();
    repo.subscribe(listener);

    const again = await repo.load();

    expect(again.ok).toBe(true);
    expect(app.vault.reads).toBe(reads);
    expect(listener).not.toHaveBeenCalled();
    expect(repo.get().widgets.map((w) => w.id)).toEqual(["cacheada"]);
  });

  it("un evento externo fuerza releer disco aunque el estado sea loaded", async () => {
    const initial = clone(EMPTY_LAYOUT);
    initial.widgets.push(widget("antes"));
    app.vault.setFile(LAYOUT_PATH, JSON.stringify(initial));
    expect((await repo.load()).ok).toBe(true);
    const reads = app.vault.reads;

    const next = clone(EMPTY_LAYOUT);
    next.widgets.push(widget("despues"));
    app.vault.setContent(LAYOUT_PATH, JSON.stringify(next));
    app.vault.trigger("modify", app.vault.getFileByPath(LAYOUT_PATH)!);
    await vi.waitFor(() => expect(repo.get().widgets.map((w) => w.id)).toEqual(["despues"]));
    expect(app.vault.reads).toBe(reads + 1);

    await repo.load();
    expect(app.vault.reads).toBe(reads + 1);
  });

  it("load de un v2 con dos canvases elige el primero como activo y no escribe", async () => {
    const initial = bookOf(canvas("home", widget("a")), canvas("segundo", widget("b")));
    app.vault.setFile(LAYOUT_PATH, JSON.stringify(initial));

    const result = await repo.load();

    expect(result.ok).toBe(true);
    expect(repo.activeCanvasId()).toBe("home");
    expect(repo.get().widgets.map((w) => w.id)).toEqual(["a"]);
    expect(repo.getBook().canvases.map((c) => c.id)).toEqual(["home", "segundo"]);
    expect(app.vault.creates + app.vault.processes).toBe(0);
    expect(backupPaths(app)).toEqual([]);
  });

  it("selectCanvas cambia la vista, notifica solo a layout y no escribe", async () => {
    app.vault.setFile(
      LAYOUT_PATH,
      JSON.stringify(bookOf(canvas("home", widget("a")), canvas("segundo", widget("b")))),
    );
    await repo.load();
    const layoutListener = vi.fn();
    const bookListener = vi.fn();
    repo.subscribe(layoutListener);
    repo.subscribeBook(bookListener);

    expect(repo.selectCanvas("segundo")).toBe(true);
    expect(repo.activeCanvasId()).toBe("segundo");
    expect(repo.get().widgets.map((w) => w.id)).toEqual(["b"]);
    expect(layoutListener).toHaveBeenCalledTimes(1);
    expect(bookListener).not.toHaveBeenCalled();
    expect(app.vault.creates + app.vault.processes).toBe(0);

    expect(repo.selectCanvas("no-existe")).toBe(false);
    expect(repo.activeCanvasId()).toBe("segundo");
    expect(layoutListener).toHaveBeenCalledTimes(1);
  });

  it("update valida, escribe el book v2 pretty y notifica", async () => {
    const listener = vi.fn();
    repo.subscribe(listener);

    const next = await repo.update((current) => ({
      ...clone(current),
      grid: { ...current.grid, columns: 10 },
    }));

    expect(next.grid.columns).toBe(10);
    expect(repo.get().grid.columns).toBe(10);
    // Auto-load desde `unloaded` notifica una vez y el update otra.
    expect(listener).toHaveBeenCalledTimes(2);
    expect(listener.mock.calls[1]![0].grid.columns).toBe(10);
    expect(app.vault.creates).toBe(1);
    const written = app.vault.files.get(LAYOUT_PATH)!.content;
    expect(written).toContain("\n  ");
    const parsed = JSON.parse(written) as HomeBook;
    expect(parsed.version).toBe(2);
    expect(parsed.canvases[0]!.layout.grid.columns).toBe(10);
    expect(backupPaths(app)).toEqual([]);
  });

  it("update rechaza un mutador que produce un layout inválido", async () => {
    await expect(
      repo.update(() => ({ version: 1, grid: { columns: 0, rowHeight: 80, gap: 16 } }) as unknown as HomeLayout),
    ).rejects.toThrow();
    expect(app.vault.creates).toBe(0);
    expect(repo.get().grid.columns).toBe(EMPTY_LAYOUT.grid.columns);
  });

  it("update solo reemplaza el layout del canvas activo y preserva los demás", async () => {
    const first = canvas("home", widget("a"));
    const second = canvas("segundo", widget("b"));
    const initial = bookOf(first, second);
    const initialSnapshot = cloneBook(initial);
    app.vault.setFile(LAYOUT_PATH, JSON.stringify(initial));
    await repo.load();
    repo.selectCanvas("segundo");

    await repo.update((current) => ({
      ...clone(current),
      grid: { ...current.grid, columns: 7 },
    }));

    expect(app.vault.creates + app.vault.processes).toBe(1);
    const written = JSON.parse(app.vault.files.get(LAYOUT_PATH)!.content) as HomeBook;
    expect(written.canvases).toHaveLength(2);
    expect(written.canvases[0]).toEqual(initialSnapshot.canvases[0]);
    expect(written.canvases[1]!.id).toBe("segundo");
    expect(written.canvases[1]!.layout.grid.columns).toBe(7);
    expect(written.canvases[1]!.layout.widgets.map((w) => w.id)).toEqual(["b"]);
    expect(repo.get().grid.columns).toBe(7);
    expect(repo.activeCanvasId()).toBe("segundo");
    expect(backupPaths(app)).toEqual([]);
  });

  it("v1 migra en memoria sin escribir y el primer update hace backup del raw", async () => {
    const v1 = clone(EMPTY_LAYOUT);
    v1.widgets.push(widget("viejo"));
    const raw = JSON.stringify(v1);
    app.vault.setFile(LAYOUT_PATH, raw);

    const result = await repo.load();

    expect(result.ok).toBe(true);
    expect(repo.get().widgets.map((w) => w.id)).toEqual(["viejo"]);
    expect(repo.getBook().canvases.map((c) => c.id)).toEqual(["home"]);
    expect(app.vault.creates + app.vault.processes).toBe(0);
    expect(backupPaths(app)).toEqual([]);
    expect(app.vault.files.get(LAYOUT_PATH)!.content).toBe(raw);

    await repo.update((current) => ({
      ...clone(current),
      grid: { ...current.grid, columns: 9 },
    }));

    const backups = backupPaths(app);
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatch(/^99\. Meta\/home\/layout\.backup-\d{8}-\d{6}\.json$/);
    expect(app.vault.files.get(backups[0]!)!.content).toBe(raw);
    expect(app.vault.processes).toBe(1);
    const written = JSON.parse(app.vault.files.get(LAYOUT_PATH)!.content) as HomeBook;
    expect(written.version).toBe(2);
    expect(written.canvases[0]!.layout.widgets.map((w) => w.id)).toEqual(["viejo"]);
    expect(written.canvases[0]!.layout.grid.columns).toBe(9);
  });

  it("el backup agrega sufijo -1/-2 si el nombre ya existe", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(2026, 11, 13, 14, 30, 0));
      const raw = JSON.stringify(clone(EMPTY_LAYOUT));
      app.vault.setFile(LAYOUT_PATH, raw);
      const base = "99. Meta/home/layout.backup-20261213-143000";
      app.vault.setFile(`${base}.json`, "ocupado");
      app.vault.setFile(`${base}-1.json`, "ocupado-1");

      await repo.load();
      await repo.update((current) => ({ ...clone(current) }));

      expect(app.vault.files.get(`${base}-2.json`)!.content).toBe(raw);
      const written = JSON.parse(app.vault.files.get(LAYOUT_PATH)!.content) as HomeBook;
      expect(written.version).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("si el backup falla, aborta la escritura v2", async () => {
    const raw = JSON.stringify(clone(EMPTY_LAYOUT));
    app.vault.setFile(LAYOUT_PATH, raw);
    await repo.load();
    const failure = new Error("vault lleno");
    vi.spyOn(app.vault, "create").mockRejectedValueOnce(failure);

    await expect(repo.update((current) => ({ ...clone(current) }))).rejects.toThrow("vault lleno");

    expect(app.vault.files.get(LAYOUT_PATH)!.content).toBe(raw);
    expect(app.vault.processes).toBe(0);
    expect(repo.getBook().version).toBe(2);
  });

  it("updateBook crea, renombra y elimina canvases; al borrar el activo cae al primero", async () => {
    app.vault.setFile(
      LAYOUT_PATH,
      JSON.stringify(bookOf(canvas("home", widget("a")), canvas("segundo", widget("b")))),
    );
    await repo.load();
    repo.selectCanvas("segundo");
    const bookListener = vi.fn();
    const layoutListener = vi.fn();
    repo.subscribeBook(bookListener);
    repo.subscribe(layoutListener);

    const next = await repo.updateBook((book) => {
      const updated = cloneBook(book);
      updated.canvases[0]!.name = "Inicio";
      updated.canvases.push(createEmptyCanvas("tercero", "Tercero"));
      return updated;
    });

    expect(next.canvases.map((c) => c.id)).toEqual(["home", "segundo", "tercero"]);
    expect(next.canvases[0]!.name).toBe("Inicio");
    expect(repo.activeCanvasId()).toBe("segundo");
    expect(bookListener).toHaveBeenCalledTimes(1);
    expect(layoutListener).toHaveBeenCalledTimes(1);

    const afterRemove = await repo.updateBook((book) => ({
      ...cloneBook(book),
      canvases: book.canvases.filter((c) => c.id !== "segundo"),
    }));

    expect(afterRemove.canvases.map((c) => c.id)).toEqual(["home", "tercero"]);
    expect(repo.activeCanvasId()).toBe("home");
    expect(repo.get().widgets.map((w) => w.id)).toEqual(["a"]);
    expect(app.vault.processes).toBe(2);
    const written = JSON.parse(app.vault.files.get(LAYOUT_PATH)!.content) as HomeBook;
    expect(written.canvases.map((c) => c.id)).toEqual(["home", "tercero"]);
  });

  it("updateBook inválido rechaza y no escribe", async () => {
    app.vault.setFile(LAYOUT_PATH, JSON.stringify(EMPTY_BOOK));
    await repo.load();

    await expect(repo.updateBook(() => ({ version: 2, canvases: [] }))).rejects.toThrow();

    expect(app.vault.processes).toBe(0);
    expect(app.vault.creates).toBe(0);
    expect(repo.getBook().canvases.map((c) => c.id)).toEqual(["home"]);
  });

  it("serializa actualizaciones concurrentes", async () => {
    const first = repo.update((current) => ({
      ...clone(current),
      widgets: [...current.widgets, widget("a")],
    }));
    const second = repo.update((current) => ({
      ...clone(current),
      widgets: [...current.widgets, widget("b")],
    }));

    await Promise.all([first, second]);

    expect(repo.get().widgets.map((w) => w.id)).toEqual(["a", "b"]);
    expect(app.vault.creates + app.vault.processes).toBe(2);
  });

  it("preserva widgets de tipos desconocidos", async () => {
    const layout = clone(EMPTY_LAYOUT);
    layout.widgets.push({
      id: "mystery-1",
      type: "tipo-que-no-existe",
      x: 1,
      y: 1,
      w: 2,
      h: 2,
      config: { arbitrary: { deep: true } },
    });
    app.vault.setFile(LAYOUT_PATH, JSON.stringify(layout));

    await repo.load();
    await repo.update((current) => clone(current));

    const persisted = JSON.parse(app.vault.files.get(LAYOUT_PATH)!.content) as HomeBook;
    const widget0 = persisted.canvases[0]!.layout.widgets[0]!;
    expect(widget0.type).toBe("tipo-que-no-existe");
    expect(widget0.config).toEqual({ arbitrary: { deep: true } });
  });

  it("get y getBook devuelven copias profundas e inmutables", async () => {
    app.vault.setFile(
      LAYOUT_PATH,
      JSON.stringify(bookOf(canvas("home", widget("a")), canvas("segundo", widget("b")))),
    );
    await repo.load();

    const layout = repo.get();
    layout.widgets[0]!.id = "hackeado";
    layout.grid.columns = 1;
    const book = repo.getBook();
    book.canvases[0]!.id = "hackeado";
    book.canvases[1]!.layout.widgets[0]!.id = "hackeado";

    expect(repo.get().widgets.map((w) => w.id)).toEqual(["a"]);
    expect(repo.get().grid.columns).toBe(12);
    expect(repo.getBook().canvases.map((c) => c.id)).toEqual(["home", "segundo"]);
    expect(repo.getBook().canvases[1]!.layout.widgets[0]!.id).toBe("b");
  });

  it("recarga y notifica ante modify externo", async () => {
    const listener = vi.fn();
    repo.subscribe(listener);
    const layout = clone(EMPTY_LAYOUT);
    layout.widgets.push(widget("external"));
    const file = app.vault.setFile(LAYOUT_PATH, JSON.stringify(layout));

    app.vault.trigger("modify", file);
    await vi.waitFor(() => expect(repo.get().widgets).toHaveLength(1));

    expect(repo.get().widgets[0]!.id).toBe("external");
    expect(listener).toHaveBeenCalled();
  });

  it("un reload externo preserva el canvas activo", async () => {
    const initial = bookOf(canvas("home", widget("a")), canvas("segundo", widget("b")));
    app.vault.setFile(LAYOUT_PATH, JSON.stringify(initial));
    await repo.load();
    repo.selectCanvas("segundo");
    const listener = vi.fn();
    repo.subscribe(listener);

    // Syncthing reescribe el libro con un cambio en el canvas activo.
    const reloaded = cloneBook(initial);
    reloaded.canvases[1]!.layout.widgets.push(widget("sync"));
    app.vault.setContent(LAYOUT_PATH, JSON.stringify(reloaded));
    app.vault.trigger("modify", app.vault.getFileByPath(LAYOUT_PATH)!);
    await vi.waitFor(() =>
      expect(repo.get().widgets.map((w) => w.id)).toEqual(["b", "sync"]),
    );

    expect(repo.activeCanvasId()).toBe("segundo");
    expect(listener).toHaveBeenCalled();
  });

  it("un reload sin el canvas activo cae al primero", async () => {
    const initial = bookOf(canvas("home", widget("a")), canvas("segundo", widget("b")));
    app.vault.setFile(LAYOUT_PATH, JSON.stringify(initial));
    await repo.load();
    repo.selectCanvas("segundo");

    const reloaded = bookOf(canvas("home", widget("solo-home")));
    app.vault.setContent(LAYOUT_PATH, JSON.stringify(reloaded));
    app.vault.trigger("modify", app.vault.getFileByPath(LAYOUT_PATH)!);
    await vi.waitFor(() =>
      expect(repo.get().widgets.map((w) => w.id)).toEqual(["solo-home"]),
    );

    expect(repo.activeCanvasId()).toBe("home");
  });

  it("un rename externo del layout sigue el archivo a su nueva ruta", async () => {
    const layout = clone(EMPTY_LAYOUT);
    layout.widgets.push(widget("renamed"));
    app.vault.setFile(LAYOUT_PATH, JSON.stringify(layout));
    await repo.load();
    const listener = vi.fn();
    repo.subscribe(listener);

    const newPath = "otro/layout.json";
    const moved = app.vault.setFile(newPath, app.vault.files.get(LAYOUT_PATH)!.content);
    app.vault.files.delete(LAYOUT_PATH);
    app.vault.trigger("rename", moved, LAYOUT_PATH);
    await vi.waitFor(() => expect(listener).toHaveBeenCalled());

    expect(repo.get().widgets.map((w) => w.id)).toEqual(["renamed"]);

    await repo.update((current) => ({
      ...clone(current),
      grid: { ...current.grid, columns: 4 },
    }));

    expect(app.vault.files.has(LAYOUT_PATH)).toBe(false);
    const written = JSON.parse(app.vault.files.get(newPath)!.content) as HomeBook;
    expect(written.canvases[0]!.layout.grid.columns).toBe(4);
    expect(written.canvases[0]!.layout.widgets.map((w) => w.id)).toEqual(["renamed"]);
  });

  it("un update sin load previo auto-carga el v2 existente y no lo pisa", async () => {
    const initial = bookOf(canvas("home", widget("a")), canvas("segundo", widget("b")));
    app.vault.setFile(LAYOUT_PATH, JSON.stringify(initial));

    const next = await repo.update((current) => ({
      ...clone(current),
      grid: { ...current.grid, columns: 8 },
    }));

    expect(next.widgets.map((w) => w.id)).toEqual(["a"]);
    const written = JSON.parse(app.vault.files.get(LAYOUT_PATH)!.content) as HomeBook;
    expect(written.canvases.map((c) => c.id)).toEqual(["home", "segundo"]);
    expect(written.canvases[0]!.layout.grid.columns).toBe(8);
    expect(written.canvases[1]!.layout.widgets.map((w) => w.id)).toEqual(["b"]);
    expect(backupPaths(app)).toEqual([]);
  });

  it("un update sin load previo migra un v1 y hace backup del raw", async () => {
    const v1 = clone(EMPTY_LAYOUT);
    v1.widgets.push(widget("viejo"));
    const raw = JSON.stringify(v1);
    app.vault.setFile(LAYOUT_PATH, raw);

    await repo.update((current) => ({
      ...clone(current),
      grid: { ...current.grid, columns: 9 },
    }));

    const backups = backupPaths(app);
    expect(backups).toHaveLength(1);
    expect(app.vault.files.get(backups[0]!)!.content).toBe(raw);
    const written = JSON.parse(app.vault.files.get(LAYOUT_PATH)!.content) as HomeBook;
    expect(written.version).toBe(2);
    expect(written.canvases[0]!.layout.widgets.map((w) => w.id)).toEqual(["viejo"]);
    expect(written.canvases[0]!.layout.grid.columns).toBe(9);
  });

  it("update y updateBook rechazan si la última carga falló y no tocan el archivo", async () => {
    const corrupt = "{ esto no es json";
    app.vault.setFile(LAYOUT_PATH, corrupt);
    expect((await repo.load()).ok).toBe(false);

    await expect(repo.update((current) => clone(current))).rejects.toThrow(/JSON/i);
    await expect(repo.updateBook((book) => cloneBook(book))).rejects.toThrow(/JSON/i);

    expect(app.vault.files.get(LAYOUT_PATH)!.content).toBe(corrupt);
    expect(app.vault.processes).toBe(0);
    expect(app.vault.creates).toBe(0);
    expect(backupPaths(app)).toEqual([]);
  });

  it("update rechaza si el v2 cargado es inválido", async () => {
    app.vault.setFile(LAYOUT_PATH, JSON.stringify({ version: 2, canvases: [] }));
    expect((await repo.load()).ok).toBe(false);

    await expect(repo.update((current) => clone(current))).rejects.toThrow(/canvas/i);
    expect(app.vault.processes).toBe(0);
    expect(app.vault.creates).toBe(0);
    expect(backupPaths(app)).toEqual([]);
  });

  it("tras una carga fallida, un load válido recupera y permite escribir", async () => {
    app.vault.setFile(LAYOUT_PATH, "{ roto");
    expect((await repo.load()).ok).toBe(false);
    await expect(repo.update((current) => clone(current))).rejects.toThrow();

    const layout = clone(EMPTY_LAYOUT);
    layout.widgets.push(widget("recuperado"));
    app.vault.setFile(LAYOUT_PATH, JSON.stringify(layout));

    const recovered = await repo.load();
    expect(recovered.ok).toBe(true);
    expect(repo.get().widgets.map((w) => w.id)).toEqual(["recuperado"]);

    await repo.update((current) => ({
      ...clone(current),
      grid: { ...current.grid, columns: 6 },
    }));
    const written = JSON.parse(app.vault.files.get(LAYOUT_PATH)!.content) as HomeBook;
    expect(written.canvases[0]!.layout.grid.columns).toBe(6);
    expect(written.canvases[0]!.layout.widgets.map((w) => w.id)).toEqual(["recuperado"]);
  });

  it("corruptRaw expone el raw exacto si el JSON es inválido", async () => {
    const corrupt = "{ esto no es json";
    app.vault.setFile(LAYOUT_PATH, corrupt);
    expect(repo.corruptRaw()).toBeNull();

    expect((await repo.load()).ok).toBe(false);
    expect(repo.corruptRaw()).toBe(corrupt);
  });

  it("corruptRaw expone el raw cuando el v2 es inválido", async () => {
    const raw = JSON.stringify({ version: 2, canvases: [] });
    app.vault.setFile(LAYOUT_PATH, raw);

    expect((await repo.load()).ok).toBe(false);
    expect(repo.corruptRaw()).toBe(raw);
  });

  it("una carga válida limpia corruptRaw", async () => {
    app.vault.setFile(LAYOUT_PATH, JSON.stringify(clone(EMPTY_LAYOUT)));
    expect((await repo.load()).ok).toBe(true);
    expect(repo.corruptRaw()).toBeNull();

    app.vault.setFile(LAYOUT_PATH, "{ roto");
    expect((await repo.load()).ok).toBe(false);
    expect(repo.corruptRaw()).toBe("{ roto");

    app.vault.setFile(LAYOUT_PATH, JSON.stringify(clone(EMPTY_LAYOUT)));
    expect((await repo.load()).ok).toBe(true);
    expect(repo.corruptRaw()).toBeNull();
  });

  it("tras un fallo, la carga de recuperación limpia corruptRaw", async () => {
    app.vault.setFile(LAYOUT_PATH, "{ roto");
    expect((await repo.load()).ok).toBe(false);
    expect(repo.corruptRaw()).toBe("{ roto");
    await expect(repo.update((current) => clone(current))).rejects.toThrow();

    const layout = clone(EMPTY_LAYOUT);
    layout.widgets.push(widget("recuperado"));
    app.vault.setFile(LAYOUT_PATH, JSON.stringify(layout));

    expect((await repo.load()).ok).toBe(true);
    expect(repo.corruptRaw()).toBeNull();
    await repo.update((current) => ({ ...clone(current), grid: { ...current.grid, columns: 6 } }));
    const written = JSON.parse(app.vault.files.get(LAYOUT_PATH)!.content) as HomeBook;
    expect(written.canvases[0]!.layout.widgets.map((w) => w.id)).toEqual(["recuperado"]);
  });

  it("un fallo de lectura deja corruptRaw en null", async () => {
    app.vault.setFile(LAYOUT_PATH, "{ roto");
    expect((await repo.load()).ok).toBe(false);
    expect(repo.corruptRaw()).toBe("{ roto");

    vi.spyOn(app.vault, "read").mockRejectedValueOnce(new Error("sin permisos"));
    expect((await repo.load()).ok).toBe(false);
    expect(repo.corruptRaw()).toBeNull();
  });

  it("un reload externo fallido actualiza corruptRaw con el raw más reciente", async () => {
    app.vault.setFile(LAYOUT_PATH, JSON.stringify(clone(EMPTY_LAYOUT)));
    expect((await repo.load()).ok).toBe(true);
    expect(repo.corruptRaw()).toBeNull();

    const broken = "{ ahora roto";
    app.vault.setContent(LAYOUT_PATH, broken);
    app.vault.trigger("modify", app.vault.getFileByPath(LAYOUT_PATH)!);
    await vi.waitFor(() => expect(repo.corruptRaw()).toBe(broken));

    expect(app.vault.processes).toBe(0);
    expect(app.vault.files.get(LAYOUT_PATH)!.content).toBe(broken);
  });

  it("selectCanvas durante la escritura no se revierte al terminar update", async () => {
    app.vault.setFile(
      LAYOUT_PATH,
      JSON.stringify(bookOf(canvas("home", widget("a")), canvas("segundo", widget("b")))),
    );
    await repo.load();

    const original = app.vault.process.bind(app.vault);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const spy = vi.spyOn(app.vault, "process").mockImplementation(async (file, fn) => {
      await gate;
      return original(file, fn);
    });

    const pending = repo.update((current) => ({
      ...clone(current),
      grid: { ...current.grid, columns: 5 },
    }));
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    expect(repo.selectCanvas("segundo")).toBe(true);
    release();
    await pending;

    expect(repo.activeCanvasId()).toBe("segundo");
    expect(repo.get().widgets.map((w) => w.id)).toEqual(["b"]);
    const written = JSON.parse(app.vault.files.get(LAYOUT_PATH)!.content) as HomeBook;
    expect(written.canvases[0]!.layout.grid.columns).toBe(5);
  });

  it("selectCanvas durante la escritura no se revierte al terminar updateBook", async () => {
    app.vault.setFile(
      LAYOUT_PATH,
      JSON.stringify(bookOf(canvas("home", widget("a")), canvas("segundo", widget("b")))),
    );
    await repo.load();

    const original = app.vault.process.bind(app.vault);
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const spy = vi.spyOn(app.vault, "process").mockImplementation(async (file, fn) => {
      await gate;
      return original(file, fn);
    });

    const pending = repo.updateBook((book) => {
      const updated = cloneBook(book);
      updated.canvases[0]!.name = "Inicio";
      return updated;
    });
    await vi.waitFor(() => expect(spy).toHaveBeenCalled());
    expect(repo.selectCanvas("segundo")).toBe(true);
    release();
    await pending;

    expect(repo.activeCanvasId()).toBe("segundo");
    expect(repo.getBook().canvases[0]!.name).toBe("Inicio");
  });

  it("un reload fallido descarta el backup de migración pendiente", async () => {
    const raw = JSON.stringify(clone(EMPTY_LAYOUT));
    app.vault.setFile(LAYOUT_PATH, raw);
    expect((await repo.load()).ok).toBe(true);
    const internals = repo as unknown as {
      pendingMigrationBackup: string | null;
      loadState: string;
    };
    expect(internals.pendingMigrationBackup).toBe(raw);

    app.vault.setContent(LAYOUT_PATH, "{ roto");
    app.vault.trigger("modify", app.vault.getFileByPath(LAYOUT_PATH)!);
    await vi.waitFor(() => expect(internals.loadState).toBe("failed"));

    expect(internals.pendingMigrationBackup).toBeNull();
    await expect(repo.update((current) => clone(current))).rejects.toThrow();
  });

  it("preserva campos desconocidos en load→update", async () => {
    const base = bookOf(canvas("home", widget("a")));
    const raw = {
      ...base,
      legacyBookFlag: "keep-book",
      canvases: base.canvases.map((doc) => ({
        ...doc,
        legacyCanvasField: { nested: true },
        layout: {
          ...doc.layout,
          legacyLayoutField: "keep-layout",
          widgets: doc.layout.widgets.map((w) => ({ ...w, legacyWidgetField: 7 })),
        },
      })),
    };
    app.vault.setFile(LAYOUT_PATH, JSON.stringify(raw));

    await repo.load();
    await repo.update((current) => clone(current));

    const written = JSON.parse(app.vault.files.get(LAYOUT_PATH)!.content) as Record<
      string,
      unknown
    >;
    expect(written.legacyBookFlag).toBe("keep-book");
    const writtenCanvas = (written.canvases as Record<string, unknown>[])[0]!;
    expect(writtenCanvas.legacyCanvasField).toEqual({ nested: true });
    const writtenLayout = writtenCanvas.layout as Record<string, unknown>;
    expect(writtenLayout.legacyLayoutField).toBe("keep-layout");
    const writtenWidget = (writtenLayout.widgets as Record<string, unknown>[])[0]!;
    expect(writtenWidget.legacyWidgetField).toBe(7);
  });

  it("recarga y notifica ante delete externo del archivo", async () => {
    const layout = clone(EMPTY_LAYOUT);
    layout.widgets.push(widget("before"));
    const file = app.vault.setFile(LAYOUT_PATH, JSON.stringify(layout));
    await repo.load();
    expect(repo.get().widgets).toHaveLength(1);

    const listener = vi.fn();
    repo.subscribe(listener);
    app.vault.files.delete(LAYOUT_PATH);
    app.vault.trigger("delete", file);
    await vi.waitFor(() => expect(repo.get().widgets).toHaveLength(0));

    expect(listener).toHaveBeenCalled();
  });

  it("dispose desuscribe los eventos del vault", async () => {
    const listener = vi.fn();
    repo.subscribe(listener);
    expect(app.vault.count()).toBe(3);

    repo.dispose();
    expect(app.vault.count()).toBe(0);

    const layout = clone(EMPTY_LAYOUT);
    layout.widgets.push(widget("after-dispose"));
    app.vault.setFile(LAYOUT_PATH, JSON.stringify(layout));
    app.vault.trigger("modify", app.vault.getFileByPath(LAYOUT_PATH)!);
    await flush();

    expect(repo.get().widgets).toEqual([]);
    expect(listener).not.toHaveBeenCalled();
  });
});
