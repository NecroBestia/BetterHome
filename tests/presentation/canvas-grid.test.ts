import { describe, expect, it, vi } from "vitest";
import type { WorkspaceLeaf } from "obsidian";
import type {
  CanvasController,
  GridResult,
  HomeContext,
  WidgetServices,
} from "../../src/application/ports";
import { EMPTY_LAYOUT } from "../../src/domain/layout";
import type { HomeLayout, WidgetInstance } from "../../src/domain/layout";
import { CanvasGrid } from "../../src/presentation/canvas/canvas-grid";
import { HomeView } from "../../src/presentation/home-view";
import type { WidgetContext, WidgetDefinition, WidgetHandle } from "../../src/presentation/types";

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function widget(overrides: Partial<WidgetInstance> = {}): WidgetInstance {
  return {
    id: "w1",
    type: "tasks",
    x: 0,
    y: 0,
    w: 2,
    h: 2,
    config: {},
    ...overrides,
  };
}

interface CanvasMock extends CanvasController {
  moveCalls: [string, number, number][];
  resizeCalls: [string, number, number][];
}

function makeCanvas(widgets: WidgetInstance[] = []): CanvasMock {
  const layout: HomeLayout = { ...clone(EMPTY_LAYOUT), widgets };
  const mock: CanvasMock = {
    moveCalls: [],
    resizeCalls: [],
    layout: () => layout,
    add: async () => widget(),
    remove: async () => {},
    move: async (id, x, y) => {
      mock.moveCalls.push([id, x, y]);
      return { ok: true } satisfies GridResult;
    },
    resize: async (id, w, h) => {
      mock.resizeCalls.push([id, w, h]);
      return { ok: true } satisfies GridResult;
    },
    configure: async () => {},
    duplicate: async () => widget(),
    subscribe: () => () => {},
    dispose: () => {},
  };
  return mock;
}

function makeDefinition(type: string, fail = false): WidgetDefinition {
  return {
    type,
    name: type,
    description: "",
    icon: "box",
    defaultSize: { w: 2, h: 2 },
    configSchema: [],
    create: (): WidgetHandle => {
      if (fail) throw new Error("boom");
      const element = document.createElement("div");
      element.className = "nv-test-widget";
      element.textContent = `widget ${type}`;
      return { element, dispose: () => element.remove() };
    },
  };
}

function setup(options: {
  widgets?: WidgetInstance[];
  definitions?: WidgetDefinition[];
  width?: number;
  onAddWidget?: () => void;
  notifier?: { info: ReturnType<typeof vi.fn>; error: ReturnType<typeof vi.fn> };
}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const canvas = makeCanvas(options.widgets ?? []);
  const onAddWidget = options.onAddWidget ?? vi.fn();
  const notifier = options.notifier ?? { info: vi.fn(), error: vi.fn() };
  const grid = new CanvasGrid({
    container,
    canvas,
    services: { notifier } as unknown as WidgetServices,
    definitions: options.definitions ?? [makeDefinition("tasks")],
    getWidth: () => options.width ?? 1220,
    onAddWidget,
  });
  grid.render();
  return { container, canvas, grid, onAddWidget, notifier };
}

function pointer(type: string, x: number, y: number): MouseEvent {
  return new MouseEvent(type, { bubbles: true, clientX: x, clientY: y });
}

describe("CanvasGrid", () => {
  it("muestra el estado vacío y abre el catálogo al hacer click", () => {
    const { container, onAddWidget, grid } = setup({});
    expect(container.textContent).toContain("Agregá tu primer accesorio");
    const button = container.querySelector(".nv-canvas__empty-button") as HTMLButtonElement;
    expect(button).not.toBeNull();
    button.click();
    expect(onAddWidget).toHaveBeenCalledTimes(1);
    grid.destroy();
  });

  it("muestra la cantidad real de accesorios en el toolbar", () => {
    const { container, grid } = setup({
      widgets: [widget({ id: "a" }), widget({ id: "b", x: 2 })],
    });
    expect(container.querySelector(".nv-canvas__label")?.textContent).toBe("Accesorios · 2");
    grid.destroy();
  });

  it("renderiza dos frames en las celdas correctas", () => {
    const widgets = [
      widget({ id: "a", x: 1, y: 2, w: 2, h: 3 }),
      widget({ id: "b", x: 5, y: 0, w: 3, h: 2 }),
    ];
    const { container, grid } = setup({ widgets });
    const frames = container.querySelectorAll(".nv-widget-frame");
    expect(frames).toHaveLength(2);
    // cellWidth = (1220 - 11*16) / 12 = 87; rowStep = 80 + 16 = 96.
    const first = frames[0] as HTMLElement;
    expect(first.style.left).toBe("103px");
    expect(first.style.top).toBe("192px");
    expect(first.style.width).toBe("190px");
    expect(first.style.height).toBe("272px");
    const second = frames[1] as HTMLElement;
    expect(second.style.left).toBe("515px");
    expect(second.style.top).toBe("0px");
    grid.destroy();
  });

  it("whenReady se resuelve tras el primer render con frames montados", async () => {
    const { container, grid } = setup({ widgets: [widget({ id: "a" })] });
    await grid.whenReady();
    expect(container.querySelector(".nv-test-widget")).not.toBeNull();
    // Segunda llamada: ya resuelto, no cuelga.
    await grid.whenReady();
    grid.destroy();
  });

  it("whenReady se resuelve también con el canvas vacío", async () => {
    const { container, grid } = setup({});
    await grid.whenReady();
    expect(container.querySelector(".nv-canvas__empty")).not.toBeNull();
    grid.destroy();
  });

  it("agrega la clase stacked por debajo de 720px", () => {
    const { container, grid } = setup({ width: 640 });
    expect(container.classList.contains("nv-canvas--stacked")).toBe(true);
    grid.destroy();
  });

  it("el error de un accesorio no tumba a los demás", () => {
    const widgets = [
      widget({ id: "bad", type: "broken" }),
      widget({ id: "good", type: "tasks" }),
    ];
    const { container, grid } = setup({
      widgets,
      definitions: [makeDefinition("broken", true), makeDefinition("tasks")],
    });
    expect(container.querySelectorAll(".nv-widget-frame")).toHaveLength(2);
    expect(container.querySelectorAll(".nv-widget-error")).toHaveLength(1);
    expect(container.querySelector(".nv-test-widget")?.textContent).toBe("widget tasks");
    grid.destroy();
  });

  it("llama a canvas.move al soltar un drag desde el header", async () => {
    const { container, canvas, grid } = setup({ widgets: [widget()] });
    const header = container.querySelector(".nv-widget-frame__header") as HTMLElement;
    header.dispatchEvent(pointer("pointerdown", 0, 0));
    header.dispatchEvent(pointer("pointermove", 103, 96));
    header.dispatchEvent(pointer("pointerup", 103, 96));
    await Promise.resolve();
    expect(canvas.moveCalls).toHaveLength(1);
    expect(canvas.moveCalls[0]![0]).toBe("w1");
    grid.destroy();
  });

  it("llama a canvas.resize al soltar el handle de resize", async () => {
    const { container, canvas, grid } = setup({ widgets: [widget()] });
    const handle = container.querySelector(".nv-widget-frame__resize") as HTMLElement;
    handle.dispatchEvent(pointer("pointerdown", 0, 0));
    handle.dispatchEvent(pointer("pointermove", 103, 96));
    handle.dispatchEvent(pointer("pointerup", 103, 96));
    await Promise.resolve();
    expect(canvas.resizeCalls).toHaveLength(1);
    expect(canvas.resizeCalls[0]![0]).toBe("w1");
    grid.destroy();
  });

  it("no remonta el accesorio cuando su propio saveConfig persiste un patch", async () => {
    const layout: HomeLayout = {
      ...clone(EMPTY_LAYOUT),
      widgets: [widget({ config: { source: "vikunja", projectId: "7", view: "today" } })],
    };
    const listeners = new Set<(value: HomeLayout) => void>();
    const canvas = makeCanvas();
    canvas.layout = () => layout;
    canvas.subscribe = (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    };
    canvas.configure = async (id, patch) => {
      layout.widgets = layout.widgets.map((item) =>
        item.id === id
          ? { ...item, config: { ...item.config, ...(patch.config ?? {}) } }
          : item,
      );
      for (const listener of [...listeners]) listener(layout);
    };
    const container = document.createElement("div");
    document.body.appendChild(container);
    let saveConfig!: WidgetContext["saveConfig"];
    const create = vi.fn((context: WidgetContext) => {
      saveConfig = context.saveConfig;
      const element = document.createElement("div");
      element.textContent = `widget ${JSON.stringify(context.instance.config)}`;
      return { element, dispose: () => element.remove() };
    });
    const definition: WidgetDefinition = { ...makeDefinition("tasks"), create };
    const grid = new CanvasGrid({
      container,
      canvas,
      services: {} as WidgetServices,
      definitions: [definition],
      getWidth: () => 1220,
    });
    grid.render();
    expect(create).toHaveBeenCalledTimes(1);

    await saveConfig({ projectId: "9" });
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(create).toHaveBeenCalledTimes(1);
    grid.destroy();
  });

  it("remonta el accesorio cuando cambia su config (p. ej. cambiar de vista)", async () => {
    const layout: HomeLayout = { ...clone(EMPTY_LAYOUT), widgets: [widget({ config: { source: "local" } })] };
    const listeners = new Set<(value: HomeLayout) => void>();
    const canvas = makeCanvas();
    canvas.layout = () => layout;
    canvas.subscribe = (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const create = vi.fn(() => {
      const element = document.createElement("div");
      const current = layout.widgets[0]!.config.source;
      element.textContent = `widget ${current}`;
      return { element, dispose: () => element.remove() };
    });
    const definition: WidgetDefinition = {
      ...makeDefinition("tasks"),
      create,
    };
    const grid = new CanvasGrid({
      container,
      canvas,
      services: {} as WidgetServices,
      definitions: [definition],
      getWidth: () => 1220,
    });
    grid.render();
    expect(create).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("widget local");

    layout.widgets = [widget({ config: { source: "vikunja" } })];
    for (const listener of listeners) listener(layout);
    await new Promise((resolve) => setTimeout(resolve, 300));

    expect(create).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("widget vikunja");
    grid.destroy();
  });

  it("intenta una posición cercana cuando move falla", async () => {
    const widgets = [widget({ id: "w1" })];
    const { container, canvas, grid } = setup({ widgets });
    canvas.move = async (id, x, y) => {
      canvas.moveCalls.push([id, x, y]);
      if (canvas.moveCalls.length === 1) return { ok: false, error: "ocupado" };
      return { ok: true };
    };
    const header = container.querySelector(".nv-widget-frame__header") as HTMLElement;
    header.dispatchEvent(pointer("pointerdown", 0, 0));
    header.dispatchEvent(pointer("pointermove", 103, 0));
    header.dispatchEvent(pointer("pointerup", 103, 0));
    await Promise.resolve();
    await Promise.resolve();
    expect(canvas.moveCalls.length).toBeGreaterThanOrEqual(2);
    grid.destroy();
  });

  it("notifica y revierte si canvas.move rechaza la promesa", async () => {
    const { container, canvas, grid, notifier } = setup({ widgets: [widget({ id: "w1" })] });
    canvas.move = async () => {
      throw new Error("boom");
    };
    const frame = container.querySelector(".nv-widget-frame") as HTMLElement;
    const header = frame.querySelector(".nv-widget-frame__header") as HTMLElement;
    header.dispatchEvent(pointer("pointerdown", 0, 0));
    header.dispatchEvent(pointer("pointermove", 103, 96));
    header.dispatchEvent(pointer("pointerup", 103, 96));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(notifier.error).toHaveBeenCalledWith(expect.stringContaining("No se pudo mover el accesorio"));
    expect(notifier.error).toHaveBeenCalledWith(expect.stringContaining("boom"));
    expect(frame.style.left).toBe("0px");
    expect(frame.style.top).toBe("0px");
    grid.destroy();
  });

  it("notifica y revierte si canvas.resize rechaza la promesa", async () => {
    const { container, canvas, grid, notifier } = setup({ widgets: [widget({ id: "w1" })] });
    canvas.resize = async () => {
      throw new Error("resize boom");
    };
    const frame = container.querySelector(".nv-widget-frame") as HTMLElement;
    const originalWidth = frame.style.width;
    const originalHeight = frame.style.height;
    const handle = frame.querySelector(".nv-widget-frame__resize") as HTMLElement;
    handle.dispatchEvent(pointer("pointerdown", 0, 0));
    handle.dispatchEvent(pointer("pointermove", 103, 96));
    handle.dispatchEvent(pointer("pointerup", 103, 96));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(notifier.error).toHaveBeenCalledWith(
      expect.stringContaining("No se pudo redimensionar el accesorio"),
    );
    expect(notifier.error).toHaveBeenCalledWith(expect.stringContaining("resize boom"));
    expect(frame.style.width).toBe(originalWidth);
    expect(frame.style.height).toBe(originalHeight);
    grid.destroy();
  });

  it("notifica si canvas.duplicate rechaza al duplicar desde el menú", async () => {
    const { container, canvas, grid, notifier } = setup({ widgets: [widget({ id: "w1" })] });
    canvas.duplicate = async () => {
      throw new Error("dup boom");
    };
    const frame = container.querySelector(".nv-widget-frame") as HTMLElement;
    (frame.querySelector(".nv-widget-frame__menu-button") as HTMLButtonElement).click();
    const duplicate = Array.from(
      frame.querySelectorAll<HTMLButtonElement>(".nv-widget-frame__menu-item"),
    ).find((item) => item.textContent === "Duplicar")!;
    duplicate.click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(notifier.error).toHaveBeenCalledWith(
      expect.stringContaining("No se pudo duplicar el accesorio"),
    );
    expect(notifier.error).toHaveBeenCalledWith(expect.stringContaining("dup boom"));
    grid.destroy();
  });

  it("notifica si canvas.remove rechaza al quitar sin callback", async () => {
    const { container, canvas, grid, notifier } = setup({ widgets: [widget({ id: "w1" })] });
    canvas.remove = async () => {
      throw new Error("remove boom");
    };
    const frame = container.querySelector(".nv-widget-frame") as HTMLElement;
    (frame.querySelector(".nv-widget-frame__menu-button") as HTMLButtonElement).click();
    const remove = Array.from(
      frame.querySelectorAll<HTMLButtonElement>(".nv-widget-frame__menu-item"),
    ).find((item) => item.textContent === "Quitar")!;
    remove.click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(notifier.error).toHaveBeenCalledWith(
      expect.stringContaining("No se pudo quitar el accesorio"),
    );
    expect(notifier.error).toHaveBeenCalledWith(expect.stringContaining("remove boom"));
    grid.destroy();
  });
});

function homeContent(): HTMLElement {
  const content = document.createElement("div");
  (content as unknown as { empty(): void }).empty = () => content.replaceChildren();
  return content;
}

describe("HomeView (cierre durante la apertura)", () => {
  it("si se cierra durante layout.load no inicializa ni monta el shell", async () => {
    let resolveLoad!: (value: { ok: true; layout: HomeLayout }) => void;
    const load = vi.fn(
      () =>
        new Promise<{ ok: true; layout: HomeLayout }>((resolve) => {
          resolveLoad = resolve;
        }),
    );
    const initialize = vi.fn(async () => {});
    const context = {
      layout: { load },
      canvases: { initialize },
      notifier: { info: vi.fn(), error: vi.fn() },
      pages: { all: () => [] },
      projects: { list: () => [] },
    } as unknown as HomeContext;
    const view = new HomeView({} as WorkspaceLeaf, context);
    const content = homeContent();
    (view as unknown as { contentEl: HTMLElement }).contentEl = content;

    const opening = view.onOpen();
    expect(content.querySelector(".nv-veil")).not.toBeNull();
    await view.onClose();
    resolveLoad({ ok: true, layout: clone(EMPTY_LAYOUT) });
    await opening;

    expect(initialize).not.toHaveBeenCalled();
    expect(content.querySelector(".nv-home")).toBeNull();
    expect(content.querySelector(".nv-veil")).toBeNull();
  });

  it("si se cierra durante canvases.initialize no crea tabs ni grilla", async () => {
    let resolveInit!: () => void;
    const initialize = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveInit = resolve;
        }),
    );
    const context = {
      layout: { load: vi.fn(async () => ({ ok: true, layout: clone(EMPTY_LAYOUT) })) },
      canvases: { initialize },
      notifier: { info: vi.fn(), error: vi.fn() },
      pages: { all: () => [] },
      projects: { list: () => [] },
    } as unknown as HomeContext;
    const view = new HomeView({} as WorkspaceLeaf, context);
    const content = homeContent();
    (view as unknown as { contentEl: HTMLElement }).contentEl = content;

    const opening = view.onOpen();
    await Promise.resolve();
    await Promise.resolve();
    expect(initialize).toHaveBeenCalledTimes(1);
    await view.onClose();
    resolveInit();
    await opening;

    expect(content.querySelector(".nv-home")).toBeNull();
    expect(content.querySelector(".nv-tabs")).toBeNull();
    expect(content.querySelector(".nv-canvas")).toBeNull();
  });
});

describe("HomeView (layout corrupto)", () => {
  it("muestra un banner accionable y notifica cuando layout.load falla", async () => {
    const notifier = { info: vi.fn(), error: vi.fn() };
    const context = {
      layout: {
        load: vi.fn(async () => ({ ok: false, error: "99. Meta/home/layout.json no es JSON válido" })),
      },
      canvases: {
        initialize: vi.fn(async () => {}),
        subscribe: () => () => {},
        list: () => [],
        activeId: () => "home",
      },
      canvas: makeCanvas(),
      notifier,
      pages: { all: () => [] },
      projects: { list: () => [] },
    } as unknown as HomeContext;
    const view = new HomeView({} as WorkspaceLeaf, context);
    const content = homeContent();
    (view as unknown as { contentEl: HTMLElement }).contentEl = content;

    await view.onOpen();

    expect(notifier.error).toHaveBeenCalledWith(
      expect.stringContaining("no es JSON válido"),
    );
    const banner = content.querySelector(".nv-layout-error");
    expect(banner).not.toBeNull();
    expect(banner?.getAttribute("role")).toBe("alert");
    expect(banner?.textContent).toContain("layout.json");
    expect(banner?.textContent).toContain("Ajustes");
    await view.onClose();
  });
});

describe("HomeView (sugerencias de carpetas al abrir settings)", () => {
  function viewWithPages(pagesAll: () => readonly never[]): HomeView {
    const context = {
      layout: { load: vi.fn(async () => ({ ok: true, layout: clone(EMPTY_LAYOUT) })) },
      canvases: { initialize: vi.fn(async () => {}) },
      notifier: { info: vi.fn(), error: vi.fn() },
      pages: { all: pagesAll },
      projects: { list: () => [] },
      canvas: { configure: vi.fn(async () => {}), remove: vi.fn(async () => {}) },
    } as unknown as HomeContext;
    const view = new HomeView({} as WorkspaceLeaf, context);
    const content = homeContent();
    (view as unknown as { contentEl: HTMLElement }).contentEl = content;
    return view;
  }

  function openSettings(view: HomeView, instance: WidgetInstance): void {
    (view as unknown as { openSettings(instance: WidgetInstance): void }).openSettings(
      instance,
    );
  }

  it("no consulta pages.all si el widget no tiene campos folder ni blocks", () => {
    const pagesAll = vi.fn(() => []);
    const view = viewWithPages(pagesAll);

    openSettings(view, {
      id: "w1",
      type: "today",
      x: 0,
      y: 0,
      w: 4,
      h: 3,
      config: {},
    });

    expect(pagesAll).not.toHaveBeenCalled();
  });

  it("consulta pages.all si el widget tiene un campo blocks", () => {
    const pagesAll = vi.fn(() => []);
    const view = viewWithPages(pagesAll);

    openSettings(view, {
      id: "w2",
      type: "blocks",
      x: 0,
      y: 0,
      w: 6,
      h: 4,
      config: {},
    });

    expect(pagesAll).toHaveBeenCalledTimes(1);
  });
});
