import { describe, expect, it, vi } from "vitest";
import type { WidgetServices } from "../../src/application/ports";
import type { WidgetInstance } from "../../src/domain/layout";
import type { VaultPage } from "../../src/domain/model";
import type { WidgetContext } from "../../src/presentation/types";
import { createBlocksWidget } from "../../src/presentation/widgets/blocks";

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function page(path: string, folder: string, mtime = 1): VaultPage {
  const name = path.split("/").pop()!;
  return {
    path,
    basename: name.replace(/\.md$/, ""),
    name,
    folder,
    mtime,
    tags: [],
    frontmatter: {},
    day: null,
  };
}

function contextFor(
  config: Record<string, unknown> = {},
  pages: VaultPage[] = [],
  recents: string[] = [],
) {
  const all = vi.fn(() => pages);
  const list = vi.fn(() => recents);
  const openFile = vi.fn(async (_path: string) => {});
  const notifierError = vi.fn();
  const instance: WidgetInstance = {
    id: "b1",
    type: "blocks",
    x: 0,
    y: 0,
    w: 6,
    h: 4,
    config,
  };
  const context = {
    services: {
      pages: { all },
      recents: { list },
      workspace: { openFile },
      notifier: { error: notifierError, info: vi.fn() },
    } as unknown as WidgetServices,
    instance,
    saveConfig: vi.fn(async () => {}),
  } as WidgetContext;
  return { context, all, list, openFile, notifierError };
}

function titles(root: HTMLElement, selector: string): string[] {
  return Array.from(root.querySelectorAll(selector)).map((node) => node.textContent!.trim());
}

describe("BlocksWidget", () => {
  it("sin secciones muestra un estado guiado en vez de carpetas personales", () => {
    const { context } = contextFor({}, [
      page("01.Proyectos/Alpha/A.md", "01.Proyectos/Alpha", 10),
    ]);
    const handle = createBlocksWidget(context);
    expect(handle.element.textContent).toContain("Configurá el widget");
    expect(handle.element.querySelector(".nv-blocks__section")).toBeNull();
    handle.dispose();
  });

  it("usa las secciones explícitas de la config y agrupa las tres bases de Escritura", () => {
    const pages = [
      page("01.Proyectos/Alpha/A.md", "01.Proyectos/Alpha", 10),
      page("02. Areas/Personal/Salud/B.md", "02. Areas/Personal/Salud", 10),
      page("05. Notas Fugaces/Idea.md", "05. Notas Fugaces", 30),
      page("06. Notas de Literatura/Libro.md", "06. Notas de Literatura", 20),
      page("07. Notas Permanentes/Permanente.md", "07. Notas Permanentes", 10),
      page("99. Meta/Otro.md", "99. Meta", 10),
    ];
    const { context, all, list } = contextFor(
      {
        sections: [
          { title: "Proyectos", bases: ["01.Proyectos"], limit: 5 },
          { title: "Personal", bases: ["02. Areas/Personal"], limit: 5 },
          {
            title: "Escritura",
            bases: [
              "05. Notas Fugaces",
              "06. Notas de Literatura",
              "07. Notas Permanentes",
            ],
            limit: 6,
          },
        ],
      },
      pages,
    );

    const handle = createBlocksWidget(context);

    expect(all).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledTimes(1);
    expect(titles(handle.element, ".nv-blocks__section-title")).toEqual([
      "Proyectos",
      "Personal",
      "Escritura",
    ]);
    const escritura = Array.from(handle.element.querySelectorAll(".nv-blocks__section"))[2]!;
    expect(titles(escritura as HTMLElement, ".nv-blocks__block-title")).toEqual([
      "Notas Fugaces",
      "Notas de Literatura",
      "Notas Permanentes",
    ]);
    expect(handle.element.textContent).not.toContain("Meta");
    handle.dispose();
  });

  it("respeta sections y limit del config, con orden por recents", () => {
    const config = {
      sections: [{ title: "Custom", bases: ["X"], limit: 2 }],
      limit: 1,
    };
    const pages = [
      page("X/A/a1.md", "X/A", 10),
      page("X/A/a2.md", "X/A", 5),
      page("X/B/b1.md", "X/B", 5),
      page("X/B/b2.md", "X/B", 1),
    ];
    const { context } = contextFor(config, pages, ["X/B/b2.md"]);

    const handle = createBlocksWidget(context);

    expect(titles(handle.element, ".nv-blocks__section-title")).toEqual(["Custom"]);
    expect(handle.element.querySelectorAll(".nv-blocks__block")).toHaveLength(1);
    expect(titles(handle.element, ".nv-blocks__link")).toEqual(["b2", "b1"]);
    handle.dispose();
  });

  it("aplica el límite por defecto de 5 bloques por sección", () => {
    const pages = Array.from({ length: 6 }, (_, index) =>
      page(`01.Proyectos/Bloque${index}/Nota.md`, `01.Proyectos/Bloque${index}`, 10),
    );
    const { context } = contextFor(
      { sections: [{ title: "Proyectos", bases: ["01.Proyectos"], limit: 5 }] },
      pages,
    );

    const handle = createBlocksWidget(context);

    expect(handle.element.querySelectorAll(".nv-blocks__block")).toHaveLength(5);
    handle.dispose();
  });

  it("abre el archivo al hacer click en una tarjeta", () => {
    const { context, openFile } = contextFor(
      { sections: [{ title: "Proyectos", bases: ["01.Proyectos"], limit: 5 }] },
      [page("01.Proyectos/Alpha/A.md", "01.Proyectos/Alpha", 10)],
    );

    const handle = createBlocksWidget(context);
    const link = handle.element.querySelector(".nv-blocks__link") as HTMLButtonElement;
    expect(link.dataset.path).toBe("01.Proyectos/Alpha/A.md");
    link.click();

    expect(openFile).toHaveBeenCalledTimes(1);
    expect(openFile).toHaveBeenCalledWith("01.Proyectos/Alpha/A.md");
    handle.dispose();
  });

  it("renderiza ambas secciones cuando dos comparten título", () => {
    const config = {
      sections: [
        { title: "Duplicada", bases: ["X"], limit: 5 },
        { title: "Duplicada", bases: ["Y"], limit: 5 },
      ],
    };
    const pages = [
      page("X/A/uno.md", "X/A", 10),
      page("Y/B/dos.md", "Y/B", 10),
    ];
    const { context } = contextFor(config, pages);

    const handle = createBlocksWidget(context);

    expect(titles(handle.element, ".nv-blocks__section-title")).toEqual([
      "Duplicada",
      "Duplicada",
    ]);
    expect(titles(handle.element, ".nv-blocks__link")).toEqual(["uno", "dos"]);
    handle.dispose();
  });

  it("notifica si abrir una nota falla en vez de dejar el rechazo sin manejar", async () => {
    const { context, openFile, notifierError } = contextFor(
      { sections: [{ title: "Proyectos", bases: ["01.Proyectos"], limit: 5 }] },
      [page("01.Proyectos/Alpha/A.md", "01.Proyectos/Alpha", 10)],
    );
    openFile.mockRejectedValueOnce(new Error("sin editor"));
    const handle = createBlocksWidget(context);

    (handle.element.querySelector(".nv-blocks__link") as HTMLButtonElement).click();
    await flush();

    expect(notifierError).toHaveBeenCalledWith(expect.stringContaining("sin editor"));
    handle.dispose();
  });

  it("omite las secciones vacías en vez de dejar franjas", () => {
    const pages = [page("01.Proyectos/Alpha/A.md", "01.Proyectos/Alpha", 10)];
    const { context } = contextFor(
      {
        sections: [
          { title: "Proyectos", bases: ["01.Proyectos"], limit: 5 },
          { title: "Personal", bases: ["02. Areas/Personal"], limit: 5 },
        ],
      },
      pages,
    );

    const handle = createBlocksWidget(context);

    expect(handle.element.querySelectorAll(".nv-blocks__section")).toHaveLength(1);
    expect(titles(handle.element, ".nv-blocks__section-title")).toEqual(["Proyectos"]);
    expect(handle.element.querySelectorAll(".nv-blocks__empty")).toHaveLength(0);
    handle.dispose();
  });

  it("muestra un único vacío guiado cuando la config de secciones es inválida", () => {
    const { context } = contextFor({ sections: "nope", limit: -3 }, []);

    const handle = createBlocksWidget(context);

    expect(handle.element.querySelectorAll(".nv-blocks__section")).toHaveLength(0);
    expect(handle.element.querySelectorAll(".nv-blocks__empty")).toHaveLength(1);
    expect(handle.element.querySelector(".nv-blocks__empty")?.textContent).toContain(
      "Configurá el widget",
    );
    handle.dispose();
  });

  it("muestra secciones vacías si hideEmpty es false", () => {
    const { context } = contextFor(
      {
        sections: [{ title: "Vacía", bases: ["Nada"], limit: 2 }],
        hideEmpty: false,
      },
      [],
    );
    const handle = createBlocksWidget(context);
    expect(titles(handle.element, ".nv-blocks__section-title")).toEqual(["Vacía"]);
    expect(handle.element.querySelector(".nv-blocks__empty-section")?.textContent).toBe(
      "Sin notas en esta sección.",
    );
    handle.dispose();
  });

  it("dispose desmonta y desactiva los listeners", () => {
    const { context, openFile } = contextFor(
      { sections: [{ title: "Proyectos", bases: ["01.Proyectos"], limit: 5 }] },
      [page("01.Proyectos/Alpha/A.md", "01.Proyectos/Alpha", 10)],
    );
    const handle = createBlocksWidget(context);
    document.body.appendChild(handle.element);
    const link = handle.element.querySelector(".nv-blocks__link") as HTMLButtonElement;

    handle.dispose();

    expect(document.body.contains(handle.element)).toBe(false);
    expect(handle.element.textContent).toBe("");
    link.click();
    expect(openFile).not.toHaveBeenCalled();
  });
});
