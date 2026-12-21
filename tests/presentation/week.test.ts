import { describe, expect, it, vi } from "vitest";
import { MarkdownRenderer } from "obsidian";
import type { CanvasController, WidgetServices } from "../../src/application/ports";
import { EMPTY_LAYOUT } from "../../src/domain/layout";
import type { VaultPage } from "../../src/domain/model";
import type { Clock, PageCatalog, VaultFiles } from "../../src/domain/ports";
import type { WidgetContext } from "../../src/presentation/types";
import { createWeekWidget, parseIncludeOverdue } from "../../src/presentation/widgets/week";

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

const DAILY_FOLDER = "00. Diarias";

function dailyPage(day: string): VaultPage {
  return {
    path: `${DAILY_FOLDER}/${day}.md`,
    basename: day,
    name: `${day}.md`,
    folder: DAILY_FOLDER,
    mtime: 1,
    tags: [],
    frontmatter: { date: day, type: "daily" },
    day,
  };
}

function notePage(path: string): VaultPage {
  const name = path.split("/").pop()!;
  return {
    path,
    basename: name.replace(/\.md$/, ""),
    name,
    folder: "Notas",
    mtime: 1,
    tags: [],
    frontmatter: {},
    day: "2026-12-10",
  };
}

// Orden deliberadamente revuelto: el widget debe ordenar los grupos por día.
const FIXTURE_PAGES: VaultPage[] = [
  dailyPage("2026-12-13"), // domingo: solo tarea hecha
  dailyPage("2026-12-14"), // futuro fuera de semana
  dailyPage("2026-12-09"), // miércoles: pendiente
  dailyPage("no-es-fecha"), // fecha inválida en carpeta de diarias
  dailyPage("2026-12-07"), // lunes: dos pendientes + una hecha
  dailyPage("2026-12-08"), // martes: sin tareas
  dailyPage("2026-12-06"), // vencido fuera de semana
  notePage("Notas/2026-12-10.md"), // fecha válida pero no es diaria
];

const FIXTURE_CONTENTS: Record<string, string> = {
  "00. Diarias/2026-12-07.md": "- [ ] Lunes A\n- [x] Lunes hecha\n- [ ] Lunes B",
  "00. Diarias/2026-12-08.md": "",
  "00. Diarias/2026-12-09.md": "- [ ] Miércoles",
  "00. Diarias/2026-12-13.md": "- [x] Domingo hecha",
  "00. Diarias/2026-12-06.md": "- [ ] Domingo anterior",
  "00. Diarias/2026-12-14.md": "- [ ] Lunes siguiente",
  "00. Diarias/no-es-fecha.md": "- [ ] Inválida",
  "Notas/2026-12-10.md": "- [ ] Fuera de diarias",
};

type Fixture = {
  context: WidgetContext;
  today: ReturnType<typeof vi.fn>;
  all: ReturnType<typeof vi.fn>;
  layout: ReturnType<typeof vi.fn>;
  read: ReturnType<typeof vi.fn>;
};

function makeContext(
  options: {
    pages?: readonly VaultPage[];
    contents?: Record<string, string>;
    config?: Record<string, unknown>;
    today?: string;
    readError?: Error;
  } = {},
): Fixture {
  const today = vi.fn(() => options.today ?? "2026-12-13");
  const all = vi.fn(() => options.pages ?? FIXTURE_PAGES);
  const layout = vi.fn(() => ({
    ...EMPTY_LAYOUT,
    paths: { ...EMPTY_LAYOUT.paths, daily: DAILY_FOLDER },
  }));
  const contents = options.contents ?? FIXTURE_CONTENTS;
  const read = vi.fn(async (path: string) => {
    if (options.readError) throw options.readError;
    return Object.prototype.hasOwnProperty.call(contents, path) ? contents[path]! : null;
  });
  const services = {
    clock: { today } as unknown as Clock,
    pages: { all } as unknown as PageCatalog,
    vault: { read } as unknown as VaultFiles,
    canvas: { layout } as unknown as CanvasController,
  } as unknown as WidgetServices;
  const context: WidgetContext = {
    services,
    instance: {
      id: "week-1",
      type: "week",
      x: 0,
      y: 0,
      w: 4,
      h: 4,
      config: options.config ?? {},
    },
    saveConfig: vi.fn(async () => {}),
  };
  return { context, today, all, layout, read };
}

function groupDays(element: HTMLElement): string[] {
  return Array.from(element.querySelectorAll(".nv-week__day")).map(
    (node) => node.textContent ?? "",
  );
}

function tasksOf(element: HTMLElement): string[] {
  return Array.from(element.querySelectorAll(".nv-week__task")).map(
    (node) => node.textContent ?? "",
  );
}

describe("parseIncludeOverdue", () => {
  it("default es false; solo true explícito lo activa", () => {
    expect(parseIncludeOverdue(undefined)).toBe(false);
    expect(parseIncludeOverdue({})).toBe(false);
    expect(parseIncludeOverdue({ includeOverdue: "true" })).toBe(false);
    expect(parseIncludeOverdue({ includeOverdue: true })).toBe(true);
    expect(parseIncludeOverdue("no-es-objeto")).toBe(false);
  });
});

describe("createWeekWidget", () => {
  it("usa dailyBase del config en vez de layout.paths.daily", async () => {
    const { context, read } = makeContext({
      pages: [
        {
          ...dailyPage("2026-12-09"),
          path: "Diarias/2026-12-09.md",
          folder: "Diarias",
        },
      ],
      contents: { "Diarias/2026-12-09.md": "- [ ] Miércoles" },
      config: { dailyBase: "Diarias" },
    });
    const handle = createWeekWidget(context);
    await vi.waitFor(() => {
      expect(tasksOf(handle.element)).toEqual(["Miércoles"]);
    });
    expect(read).toHaveBeenCalledWith("Diarias/2026-12-09.md");
    handle.dispose();
  });

  it("carga inmediata: arranca las lecturas al montar y muestra carga hasta resolver", () => {
    const { context, today, all, layout, read } = makeContext();
    const handle = createWeekWidget(context);

    expect(handle.element.classList.contains("nv-week")).toBe(true);
    expect(handle.element.querySelector(".nv-week__loading")).not.toBeNull();
    expect(today).toHaveBeenCalledTimes(1);
    expect(all).toHaveBeenCalledTimes(1);
    expect(layout).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalled();
    handle.dispose();
  });

  it("muestra grupos ordenados, solo pendientes, sin días vacíos ni fechas inválidas", async () => {
    const { context } = makeContext();
    const handle = createWeekWidget(context);
    await flush();

    expect(groupDays(handle.element)).toEqual(["2026-12-07", "2026-12-09"]);
    expect(tasksOf(handle.element)).toEqual(["Lunes A", "Lunes B", "Miércoles"]);
    expect(handle.element.querySelectorAll(".nv-week__group")).toHaveLength(2);
    expect(handle.element.querySelector(".nv-week__loading")).toBeNull();
    expect(handle.element.querySelector(".nv-week__empty")).toBeNull();
    handle.dispose();
  });

  it("con includeOverdue=false solo lee las diarias de la semana actual", async () => {
    const { context, read, today, all, layout } = makeContext();
    const handle = createWeekWidget(context);
    await flush();

    expect(today).toHaveBeenCalledTimes(1);
    expect(all).toHaveBeenCalledTimes(1);
    expect(layout).toHaveBeenCalledTimes(1);
    expect(read.mock.calls.map((call) => call[0]).sort()).toEqual([
      "00. Diarias/2026-12-07.md",
      "00. Diarias/2026-12-08.md",
      "00. Diarias/2026-12-09.md",
      "00. Diarias/2026-12-13.md",
    ]);
    handle.dispose();
  });

  it("con includeOverdue=true lee vencidas y las muestra, pero no futuros", async () => {
    const { context, read } = makeContext({ config: { includeOverdue: true } });
    const handle = createWeekWidget(context);
    await flush();

    expect(groupDays(handle.element)).toEqual([
      "2026-12-06",
      "2026-12-07",
      "2026-12-09",
    ]);
    const paths = read.mock.calls.map((call) => call[0]);
    expect(paths).toContain("00. Diarias/2026-12-06.md");
    expect(paths).not.toContain("00. Diarias/2026-12-14.md");
    expect(paths).not.toContain("Notas/2026-12-10.md");
    handle.dispose();
  });

  it("muestra estado vacío cuando no hay pendientes", async () => {
    const { context } = makeContext({
      contents: {
        "00. Diarias/2026-12-07.md": "- [x] Hecha",
      },
    });
    const handle = createWeekWidget(context);
    await flush();

    expect(handle.element.querySelector(".nv-week__empty")).not.toBeNull();
    expect(handle.element.querySelectorAll(".nv-week__group")).toHaveLength(0);
    handle.dispose();
  });

  it("un today inválido no lee nada y deja el estado vacío", async () => {
    const { context, read } = makeContext({ today: "fecha-invalida" });
    const handle = createWeekWidget(context);
    await flush();

    expect(read).not.toHaveBeenCalled();
    expect(handle.element.querySelector(".nv-week__empty")).not.toBeNull();
    handle.dispose();
  });

  it("renderiza cada tarea con MarkdownRenderer usando el texto crudo de la tarea", async () => {
    const spy = vi.spyOn(MarkdownRenderer, "renderMarkdown");
    try {
      const { context } = makeContext();
      const handle = createWeekWidget(context);
      await flush();

      expect(spy.mock.calls.map((call) => call[0])).toEqual([
        "Lunes A",
        "Lunes B",
        "Miércoles",
      ]);
      expect(spy).toHaveBeenCalledWith("Lunes A", expect.any(HTMLElement), "", expect.anything());
      // El mock no agrega nodos: el widget conserva el texto como fallback.
      expect(tasksOf(handle.element)).toEqual(["Lunes A", "Lunes B", "Miércoles"]);
      handle.dispose();
    } finally {
      spy.mockRestore();
    }
  });

  it("muestra el HTML de MarkdownRenderer sin duplicar el texto crudo", async () => {
    const spy = vi
      .spyOn(MarkdownRenderer, "renderMarkdown")
      .mockImplementation(async (markdown: string, el: unknown) => {
        const strong = document.createElement("strong");
        strong.textContent = markdown.replace(/\*\*/g, "");
        (el as HTMLElement).appendChild(strong);
      });
    try {
      const { context } = makeContext({
        contents: { "00. Diarias/2026-12-07.md": "- [ ] **Importante** con [[Link]]" },
      });
      const handle = createWeekWidget(context);
      await flush();

      const task = handle.element.querySelector(".nv-week__task") as HTMLElement;
      expect(task.querySelector("strong")?.textContent).toBe("Importante con [[Link]]");
      expect(task.textContent).toBe("Importante con [[Link]]");
      expect(spy).toHaveBeenCalledWith(
        "**Importante** con [[Link]]",
        task,
        "",
        expect.anything(),
      );
      handle.dispose();
    } finally {
      spy.mockRestore();
    }
  });

  it("cae al texto crudo si MarkdownRenderer rechaza", async () => {
    const spy = vi
      .spyOn(MarkdownRenderer, "renderMarkdown")
      .mockRejectedValue(new Error("render falló"));
    try {
      const { context } = makeContext({
        contents: { "00. Diarias/2026-12-07.md": "- [ ] **Importante**" },
      });
      const handle = createWeekWidget(context);
      await flush();

      expect(tasksOf(handle.element)).toEqual(["**Importante**"]);
      handle.dispose();
    } finally {
      spy.mockRestore();
    }
  });

  it("semana con inicio en domingo incluye el lunes siguiente según config", async () => {
    const { context } = makeContext({ config: { weekStart: "sunday" } });
    const handle = createWeekWidget(context);
    await flush();

    expect(
      Array.from(handle.element.querySelectorAll(".nv-week__day")).map((n) => n.textContent),
    ).toContain("2026-12-14");
    expect(tasksOf(handle.element)).toContain("Lunes siguiente");
    handle.dispose();
  });

  it("dispose antes de resolver limpia el DOM y desactiva el widget", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const { context } = makeContext();
    const handle = createWeekWidget(context);
    host.appendChild(handle.element);

    handle.dispose();
    expect(host.contains(handle.element)).toBe(false);
    expect(() => handle.dispose()).not.toThrow();
    host.remove();
  });

  it("dispose durante la carga asíncrona ignora los resultados", async () => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    const { context, read } = makeContext();
    const handle = createWeekWidget(context);
    host.appendChild(handle.element);

    expect(read).toHaveBeenCalled();
    handle.dispose();
    await flush();

    expect(host.contains(handle.element)).toBe(false);
    expect(handle.element.querySelectorAll(".nv-week__group")).toHaveLength(0);
    expect(handle.element.textContent).toBe("");
    host.remove();
  });

  it("muestra error inline si falla una lectura", async () => {
    const { context } = makeContext({ readError: new Error("No se pudo leer") });
    const handle = createWeekWidget(context);
    await flush();

    const error = handle.element.querySelector(".nv-week__error");
    expect(error).not.toBeNull();
    expect(error?.textContent).toContain("No se pudo leer");
    handle.dispose();
  });
});
