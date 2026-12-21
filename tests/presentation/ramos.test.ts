import { describe, expect, it, vi } from "vitest";
import type { WidgetServices } from "../../src/application/ports";
import {
  DEFAULT_DEVICE_SETTINGS,
  type DeviceSettings,
} from "../../src/domain/device-settings";
import type { PageRef, RamoCard, RamoStatus } from "../../src/domain/model";
import type { WidgetContext } from "../../src/presentation/types";
import { createRamosWidget } from "../../src/presentation/widgets/ramos";

function refs(entries: Array<[string, string]>): PageRef[] {
  return entries.map(([path, name]) => ({ path, name }));
}

const DEFAULT_SEPARATIONS = [
  { label: "Clases", tags: ["clase"] },
  { label: "Contenido", tags: [] },
];

function card(
  ramo: string,
  status: RamoStatus = "activo",
  options: {
    pinned?: boolean;
    pages?: Array<[string, string]>;
    groups?: Array<{ label: string; tags?: string[]; pages: Array<[string, string]> }>;
  } = {},
): RamoCard {
  const entries = options.pages ?? [[`Notas/${ramo}/Clase 1.md`, "Clase 1"]];
  const pages = refs(entries);
  const groups = options.groups
    ? options.groups.map((group) => ({
        label: group.label,
        tags: group.tags ?? [],
        pages: refs(group.pages),
      }))
    : [{ label: "Clases", tags: ["clase"], pages }];
  return {
    ramo,
    semestre: "2026-1",
    status,
    pinned: options.pinned ?? false,
    groups,
    pages,
    mtime: 1,
  };
}

function makeContext(
  cards: RamoCard[] = [],
  config: Record<string, unknown> = {},
  closedSections: Record<string, boolean> = {},
) {
  const list = vi.fn(() => cards);
  const togglePin = vi.fn(async (_name: string) => {});
  const cycleStatus = vi.fn(async (_name: string) => {});
  const subscribe = vi.fn(() => () => {});

  const openFile = vi.fn(async (_path: string) => {});
  const notifierError = vi.fn();

  const settings: DeviceSettings = {
    ...DEFAULT_DEVICE_SETTINGS,
    closedSections: { ...closedSections },
  };
  const get = vi.fn(() => settings);
  const update = vi.fn(async (patch: Partial<DeviceSettings>) => {
    if (patch.closedSections) {
      settings.closedSections = { ...settings.closedSections, ...patch.closedSections };
    }
    return settings;
  });
  const deviceSubscribe = vi.fn(() => () => {});

  const services = {
    ramos: { list, togglePin, cycleStatus, subscribe },
    device: { get, update, subscribe: deviceSubscribe },
    workspace: { openFile },
    notifier: { error: notifierError, info: vi.fn() },
  } as unknown as WidgetServices;

  const context: WidgetContext = {
    services,
    instance: {
      id: "ramos-1",
      type: "ramos",
      x: 0,
      y: 0,
      w: 6,
      h: 4,
      config,
    },
    saveConfig: vi.fn(async () => {}),
  };

  return {
    context,
    list,
    togglePin,
    cycleStatus,
    openFile,
    notifierError,
    get,
    update,
    settings,
  };
}

describe("createRamosWidget", () => {
  it("usa scope reciente, límite 5 y separaciones default", () => {
    const { context, list } = makeContext();
    const handle = createRamosWidget(context);

    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith("reciente", 5, undefined, DEFAULT_SEPARATIONS);
    handle.dispose();
  });

  it("pasa la carpeta de ramos configurada al servicio y al cambiar estado", () => {
    const { context, list, cycleStatus } = makeContext(
      [card("Cálculo", "activo")],
      { base: "Otra/Academico" },
    );
    const handle = createRamosWidget(context);

    expect(list).toHaveBeenCalledWith("reciente", 5, "Otra/Academico", DEFAULT_SEPARATIONS);
    (handle.element.querySelector(".nv-ramos__status") as HTMLButtonElement).click();
    expect(cycleStatus).toHaveBeenCalledWith("Cálculo", "Otra/Academico");
    handle.dispose();
  });

  it("respeta scope y limit del config", () => {
    const { context, list } = makeContext([], { scope: "todos", limit: 3 });
    const handle = createRamosWidget(context);

    expect(list).toHaveBeenCalledWith("todos", 3, undefined, DEFAULT_SEPARATIONS);
    handle.dispose();
  });

  it("pasa las separaciones configuradas y normaliza tags", () => {
    const { context, list } = makeContext([], {
      separations: [
        { label: "  Ejercicios ", tags: [" #Ejercicio", "Ejercicio"] },
        { label: "Apuntes", tags: [] },
      ],
    });
    const handle = createRamosWidget(context);

    expect(list).toHaveBeenCalledWith("reciente", 5, undefined, [
      { label: "Ejercicios", tags: ["ejercicio"] },
      { label: "Apuntes", tags: [] },
    ]);
    handle.dispose();
  });

  it("cae a los defaults ante config inválido", () => {
    const { context, list } = makeContext([], {
      scope: "otro",
      limit: -2,
      separations: "no-es-lista",
    });
    const handle = createRamosWidget(context);

    expect(list).toHaveBeenCalledWith("reciente", 5, undefined, DEFAULT_SEPARATIONS);
    handle.dispose();
  });

  it("renderiza tarjetas activas y abre las páginas al hacer click", () => {
    const { context, openFile } = makeContext([
      card("Cálculo", "activo", { pages: [["Notas/Calculo/A.md", "A"]] }),
    ]);
    const handle = createRamosWidget(context);

    const cards = handle.element.querySelectorAll(".nv-ramos__card");
    expect(cards).toHaveLength(1);
    const active = cards[0] as HTMLElement;
    expect(active.querySelector(".nv-ramos__card-name")?.textContent).toContain("Cálculo");
    expect(active.querySelector(".nv-ramos__semester")?.textContent).toBe("2026-1");

    const links = active.querySelectorAll(".nv-ramos__link");
    expect(Array.from(links).map((link) => (link as HTMLElement).dataset.path)).toEqual([
      "Notas/Calculo/A.md",
    ]);
    (links[0] as HTMLButtonElement).click();
    expect(openFile).toHaveBeenCalledTimes(1);
    expect(openFile).toHaveBeenCalledWith("Notas/Calculo/A.md");
    handle.dispose();
  });

  it("notifica si abrir una página del ramo falla en vez de dejar el rechazo sin manejar", async () => {
    const { context, openFile, notifierError } = makeContext([
      card("Cálculo", "activo", { pages: [["Notas/Calculo/A.md", "A"]] }),
    ]);
    openFile.mockRejectedValueOnce(new Error("sin editor"));
    const handle = createRamosWidget(context);

    (handle.element.querySelector(".nv-ramos__link") as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(notifierError).toHaveBeenCalledWith(expect.stringContaining("sin editor"));
    handle.dispose();
  });

  it("notifica si togglePin falla en vez de dejar el rechazo sin manejar", async () => {
    const { context, togglePin, notifierError } = makeContext([card("Cálculo", "activo")]);
    togglePin.mockRejectedValueOnce(new Error("sin red"));
    const handle = createRamosWidget(context);

    (handle.element.querySelector(".nv-ramos__pin") as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(notifierError).toHaveBeenCalledWith(expect.stringContaining("sin red"));
    handle.dispose();
  });

  it("no notifica si el widget se desmontó antes de que rechace togglePin", async () => {
    let rejectPin!: (error: Error) => void;
    const pending = new Promise<void>((_resolve, reject) => {
      rejectPin = reject;
    });
    const { context, togglePin, notifierError } = makeContext([card("Cálculo", "activo")]);
    togglePin.mockReturnValueOnce(pending);
    const handle = createRamosWidget(context);

    (handle.element.querySelector(".nv-ramos__pin") as HTMLButtonElement).click();
    handle.dispose();
    rejectPin(new Error("tarde"));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(notifierError).not.toHaveBeenCalled();
  });

  it("notifica si cycleStatus falla en vez de dejar el rechazo sin manejar", async () => {
    const { context, cycleStatus, notifierError } = makeContext([card("Física", "activo")]);
    cycleStatus.mockRejectedValueOnce(new Error("http 500"));
    const handle = createRamosWidget(context);

    (handle.element.querySelector(".nv-ramos__status") as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(notifierError).toHaveBeenCalledWith(expect.stringContaining("http 500"));
    handle.dispose();
  });

  it("notifica si device.update falla al colapsar una sección", async () => {
    const { context, update, notifierError } = makeContext([card("P1", "pausado")]);
    update.mockRejectedValueOnce(new Error("disco lleno"));
    const handle = createRamosWidget(context);

    (handle.element.querySelector(".nv-ramos__section-toggle") as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(notifierError).toHaveBeenCalledWith(expect.stringContaining("disco lleno"));
    handle.dispose();
  });

  it("muestra Clases y Contenido por separado", () => {
    const ramo = card("Física", "activo", {
      groups: [
        { label: "Clases", tags: ["clase"], pages: [["Academico/Fisica/Clase 1.md", "Clase 1"]] },
        { label: "Contenido", tags: [], pages: [["Academico/Fisica/Resumen.md", "Resumen"]] },
      ],
      pages: [
        ["Academico/Fisica/Clase 1.md", "Clase 1"],
        ["Academico/Fisica/Resumen.md", "Resumen"],
      ],
    });
    const { context } = makeContext([ramo]);
    const handle = createRamosWidget(context);

    const columns = Array.from(handle.element.querySelectorAll(".nv-ramos__column-label")).map(
      (node) => node.textContent,
    );
    expect(columns).toEqual(["Clases", "Contenido"]);
    const links = Array.from(handle.element.querySelectorAll(".nv-ramos__link")).map(
      (node) => (node as HTMLElement).dataset.path,
    );
    expect(links).toEqual([
      "Academico/Fisica/Clase 1.md",
      "Academico/Fisica/Resumen.md",
    ]);
    handle.dispose();
  });

  it("renderiza más de dos separaciones, oculta las vacías y muestra sus tags", () => {
    const ramo = card("Física", "activo", {
      groups: [
        {
          label: "Ejercicios",
          tags: ["ejercicio"],
          pages: [["Academico/Fisica/Ejercicio 1.md", "Ejercicio 1"]],
        },
        {
          label: "Clases",
          tags: ["clase"],
          pages: [["Academico/Fisica/Clase 1.md", "Clase 1"]],
        },
        { label: "Laboratorio", tags: ["lab"], pages: [] },
        {
          label: "Contenido",
          tags: [],
          pages: [["Academico/Fisica/Resumen.md", "Resumen"]],
        },
      ],
      pages: [
        ["Academico/Fisica/Ejercicio 1.md", "Ejercicio 1"],
        ["Academico/Fisica/Clase 1.md", "Clase 1"],
        ["Academico/Fisica/Resumen.md", "Resumen"],
      ],
    });
    const { context } = makeContext([ramo]);
    const handle = createRamosWidget(context);

    const columns = Array.from(handle.element.querySelectorAll<HTMLElement>(".nv-ramos__column"));
    expect(columns.map((column) => column.dataset.nvRamosGroup)).toEqual([
      "Ejercicios",
      "Clases",
      "Contenido",
    ]);
    expect(
      columns.map((column) => column.querySelector(".nv-ramos__column-tags")?.textContent ?? null),
    ).toEqual(["#ejercicio", "#clase", null]);
    expect(
      (handle.element.querySelector(".nv-ramos__columns") as HTMLElement).dataset.nvRamosColumns,
    ).toBe("3");
    handle.dispose();
  });

  it("usa una columna Notas si el ramo no trae grupos pero sí páginas", () => {
    const ramo = card("Física", "activo", {
      groups: [],
      pages: [["Academico/Fisica/Nota.md", "Nota"]],
    });
    const { context } = makeContext([ramo]);
    const handle = createRamosWidget(context);

    expect(handle.element.querySelector(".nv-ramos__column-label")?.textContent).toBe("Notas");
    expect(handle.element.querySelector(".nv-ramos__columns--single")).not.toBeNull();
    expect(
      (handle.element.querySelector(".nv-ramos__link") as HTMLElement).dataset.path,
    ).toBe("Academico/Fisica/Nota.md");
    handle.dispose();
  });

  it("el botón pin llama togglePin con el nombre del ramo", () => {
    const { context, togglePin } = makeContext([card("Cálculo", "activo", { pinned: true })]);
    const handle = createRamosWidget(context);

    const pin = handle.element.querySelector(".nv-ramos__pin") as HTMLButtonElement;
    expect(pin.dataset.pinned).toBe("true");
    pin.click();
    expect(togglePin).toHaveBeenCalledTimes(1);
    expect(togglePin).toHaveBeenCalledWith("Cálculo");
    handle.dispose();
  });

  it("el botón estado llama cycleStatus con el nombre del ramo", () => {
    const { context, cycleStatus } = makeContext([card("Física", "activo")]);
    const handle = createRamosWidget(context);

    const status = handle.element.querySelector(".nv-ramos__status") as HTMLButtonElement;
    expect(status.dataset.status).toBe("activo");
    status.click();
    expect(cycleStatus).toHaveBeenCalledTimes(1);
    expect(cycleStatus).toHaveBeenCalledWith("Física");
    handle.dispose();
  });

  it("agrupa pausado/completado/archivado con su conteo", () => {
    const { context } = makeContext([
      card("Activa", "activo"),
      card("P1", "pausado"),
      card("P2", "pausado"),
      card("C1", "completado"),
      card("A1", "archivado"),
    ]);
    const handle = createRamosWidget(context);

    const sections = Array.from(handle.element.querySelectorAll(".nv-ramos__section"));
    expect(sections.map((section) => (section as HTMLElement).dataset.status)).toEqual([
      "pausado",
      "completado",
      "archivado",
    ]);
    expect(
      sections.map((section) => section.querySelector(".nv-ramos__section-count")?.textContent),
    ).toEqual(["2", "1", "1"]);
    expect(handle.element.querySelectorAll(".nv-ramos__card")).toHaveLength(5);
    handle.dispose();
  });

  it("lee el estado de colapso de device y persiste el cambio al alternar", () => {
    const { context, get, update } = makeContext(
      [card("P1", "pausado"), card("P2", "pausado")],
      {},
      { "ramos:pausado": false },
    );
    const handle = createRamosWidget(context);

    expect(get).toHaveBeenCalled();
    const section = handle.element.querySelector(
      '.nv-ramos__section[data-status="pausado"]',
    ) as HTMLElement;
    expect(section.dataset.closed).toBe("false");
    expect(section.querySelector(".nv-ramos__section-body")?.hasAttribute("hidden")).toBe(false);

    const toggle = section.querySelector(".nv-ramos__section-toggle") as HTMLButtonElement;
    toggle.click();
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith({ closedSections: { "ramos:pausado": true } });
    expect(section.dataset.closed).toBe("true");
    expect(section.querySelector(".nv-ramos__section-body")?.hasAttribute("hidden")).toBe(true);
    handle.dispose();
  });

  it("el colapso por defecto es abierto y conserva otras claves de closedSections", () => {
    const { context, update } = makeContext(
      [card("C1", "completado")],
      {},
      { "otra:seccion": true },
    );
    const handle = createRamosWidget(context);

    const section = handle.element.querySelector(
      '.nv-ramos__section[data-status="completado"]',
    ) as HTMLElement;
    expect(section.dataset.closed).toBe("false");
    (section.querySelector(".nv-ramos__section-toggle") as HTMLButtonElement).click();
    expect(update).toHaveBeenCalledWith({
      closedSections: { "otra:seccion": true, "ramos:completado": true },
    });
    handle.dispose();
  });

  it("muestra tarjeta vacía cuando el servicio no devuelve ramos", () => {
    const { context } = makeContext([]);
    const handle = createRamosWidget(context);

    expect(handle.element.querySelector(".nv-ramos__empty")).not.toBeNull();
    expect(handle.element.querySelectorAll(".nv-ramos__card")).toHaveLength(0);
    handle.dispose();
  });

  it("muestra mensaje dentro de una tarjeta sin páginas", () => {
    const { context } = makeContext([card("Vacío", "activo", { pages: [] })]);
    const handle = createRamosWidget(context);

    expect(handle.element.querySelector(".nv-ramos__card .nv-ramos__card-empty")).not.toBeNull();
    handle.dispose();
  });

  it("filtra por semestre/estado, muestra color y una sola columna queda al ancho completo", () => {
    const a = card("A", "activo");
    a.semestre = "2026-1";
    a.color = "#123456";
    const b = card("B", "pausado");
    b.semestre = "2026-2";
    const { context } = makeContext([a, b], {
      scope: "todos",
      semester: "2026-1",
    });
    const handle = createRamosWidget(context);

    expect(handle.element.textContent).toContain("A");
    expect(handle.element.textContent).not.toContain("B");
    expect(handle.element.querySelector(".nv-ramos__color-dot")?.getAttribute("data-nv-ramo-color")).toBe(
      "#123456",
    );
    expect(
      Array.from(handle.element.querySelectorAll(".nv-ramos__column-label")).map((n) => n.textContent),
    ).toEqual(["Clases"]);
    expect(handle.element.querySelector(".nv-ramos__columns--single")).not.toBeNull();

    const onlyPaused = makeContext([a, b], { scope: "todos", statusFilter: "pausado" });
    const handlePaused = createRamosWidget(onlyPaused.context);
    expect(handlePaused.element.textContent).toContain("B");
    expect(handlePaused.element.textContent).not.toContain("A");
    handlePaused.dispose();
    handle.dispose();
  });

  it("dispose desmonta y desactiva los listeners", () => {
    const { context, openFile, togglePin, cycleStatus, update } = makeContext([
      card("Cálculo", "activo"),
      card("P", "pausado"),
    ]);
    const handle = createRamosWidget(context);
    document.body.appendChild(handle.element);

    const link = handle.element.querySelector(".nv-ramos__link") as HTMLButtonElement;
    const pin = handle.element.querySelector(".nv-ramos__pin") as HTMLButtonElement;
    const status = handle.element.querySelector(".nv-ramos__status") as HTMLButtonElement;
    const toggle = handle.element.querySelector(".nv-ramos__section-toggle") as HTMLButtonElement;

    handle.dispose();
    expect(document.body.contains(handle.element)).toBe(false);
    expect(handle.element.textContent).toBe("");

    link.click();
    pin.click();
    status.click();
    toggle.click();
    expect(openFile).not.toHaveBeenCalled();
    expect(togglePin).not.toHaveBeenCalled();
    expect(cycleStatus).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(() => handle.dispose()).not.toThrow();
  });
});
