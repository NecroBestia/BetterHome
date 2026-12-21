import { afterEach, describe, expect, it, vi } from "vitest";
import type { WidgetServices } from "../../src/application/ports";
import type { WidgetInstance } from "../../src/domain/layout";
import type { VaultPage } from "../../src/domain/model";
import type { WidgetContext } from "../../src/presentation/types";
import {
  createPinnedNotesWidget,
  parsePinnedPaths,
} from "../../src/presentation/widgets/pinned-notes";

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function page(path: string): VaultPage {
  const name = path.split("/").pop()!;
  const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
  return {
    path,
    basename: name.replace(/\.md$/, ""),
    name,
    folder,
    mtime: 1,
    tags: [],
    frontmatter: {},
    day: null,
  };
}

const PAGES = [
  page("00. Diarias/2026-12-20.md"),
  page("02. Areas/Academico/Clase.md"),
  page("07. Notas Permanentes/Idea.md"),
];

function makeContext(config: Record<string, unknown> = {}) {
  const instance: WidgetInstance = {
    id: "pinned-1",
    type: "pinned",
    x: 0,
    y: 0,
    w: 4,
    h: 4,
    config,
  };
  const openFile = vi.fn(async (_path: string) => {});
  const saveConfig = vi.fn(async (_patch: Record<string, unknown>) => {});
  const notifierError = vi.fn();
  const subscribe = vi.fn(() => () => {});
  const context = {
    services: {
      pages: { all: () => PAGES, subscribe },
      workspace: { openFile },
      notifier: { error: notifierError, info: vi.fn() },
    } as unknown as WidgetServices,
    instance,
    saveConfig,
  } as WidgetContext;
  return { context, openFile, saveConfig, notifierError, subscribe };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe("parsePinnedPaths", () => {
  it("filtra strings, recorta y deduplica", () => {
    expect(parsePinnedPaths([" A.md ", "A.md", "", 42, "B.md"])).toEqual(["A.md", "B.md"]);
    expect(parsePinnedPaths("nope")).toEqual([]);
  });
});

describe("createPinnedNotesWidget", () => {
  it("muestra el estado vacío y el botón de agregar", () => {
    const { context } = makeContext();
    const handle = createPinnedNotesWidget(context);

    expect(handle.element.textContent).toContain("Sin notas fijadas");
    expect(handle.element.querySelector(".nv-pinned__add")?.textContent).toContain("Agregar nota");
    handle.dispose();
  });

  it("lista las notas fijadas con nombre y carpeta y abre al hacer clic", () => {
    const { context, openFile } = makeContext({
      paths: ["07. Notas Permanentes/Idea.md", "Archivo/Suelta.md"],
    });
    const handle = createPinnedNotesWidget(context);
    document.body.appendChild(handle.element);

    const items = Array.from(handle.element.querySelectorAll<HTMLElement>(".nv-pinned__item"));
    expect(items.map((item) => item.dataset.path)).toEqual([
      "07. Notas Permanentes/Idea.md",
      "Archivo/Suelta.md",
    ]);
    expect(items[0]!.textContent).toContain("Idea");
    expect(items[0]!.textContent).toContain("07. Notas Permanentes");
    // Sin página en el catálogo usa el nombre del archivo.
    expect(items[1]!.textContent).toContain("Suelta");

    (items[0]!.querySelector(".nv-pinned__link") as HTMLButtonElement).click();
    expect(openFile).toHaveBeenCalledWith("07. Notas Permanentes/Idea.md");
    handle.dispose();
  });

  it("notifica si abrir una nota fijada falla en vez de dejar el rechazo sin manejar", async () => {
    const { context, openFile, notifierError } = makeContext({
      paths: ["07. Notas Permanentes/Idea.md"],
    });
    openFile.mockRejectedValueOnce(new Error("sin editor"));
    const handle = createPinnedNotesWidget(context);

    (handle.element.querySelector(".nv-pinned__link") as HTMLButtonElement).click();
    await flush();

    expect(notifierError).toHaveBeenCalledWith(expect.stringContaining("sin editor"));
    handle.dispose();
  });

  it("el selector busca, agrega la nota, persiste y oculta las ya fijadas", () => {
    const { context, saveConfig } = makeContext({ paths: ["00. Diarias/2026-12-20.md"] });
    const handle = createPinnedNotesWidget(context);
    document.body.appendChild(handle.element);

    (handle.element.querySelector(".nv-pinned__add") as HTMLButtonElement).click();
    const options = () =>
      Array.from(handle.element.querySelectorAll<HTMLElement>(".nv-pinned__option"));
    expect(options().map((option) => option.dataset.path)).toEqual([
      "02. Areas/Academico/Clase.md",
      "07. Notas Permanentes/Idea.md",
    ]);

    const search = handle.element.querySelector(".nv-pinned__search") as HTMLInputElement;
    search.value = "idea";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(options().map((option) => option.dataset.path)).toEqual([
      "07. Notas Permanentes/Idea.md",
    ]);

    options()[0]!.click();
    expect(saveConfig).toHaveBeenCalledWith({
      paths: ["00. Diarias/2026-12-20.md", "07. Notas Permanentes/Idea.md"],
    });
    expect(handle.element.querySelector(".nv-pinned__picker")).toBeNull();
    expect(
      Array.from(handle.element.querySelectorAll<HTMLElement>(".nv-pinned__item")).map(
        (item) => item.dataset.path,
      ),
    ).toEqual(["00. Diarias/2026-12-20.md", "07. Notas Permanentes/Idea.md"]);
    handle.dispose();
  });

  it("el selector sin coincidencias muestra el vacío", () => {
    const { context } = makeContext();
    const handle = createPinnedNotesWidget(context);
    (handle.element.querySelector(".nv-pinned__add") as HTMLButtonElement).click();
    const search = handle.element.querySelector(".nv-pinned__search") as HTMLInputElement;
    search.value = "zzz";
    search.dispatchEvent(new Event("input", { bubbles: true }));

    expect(handle.element.querySelectorAll(".nv-pinned__option")).toHaveLength(0);
    const empty = handle.element.querySelector(".nv-pinned__picker .nv-pinned__empty") as HTMLElement;
    expect(empty.hasAttribute("hidden")).toBe(false);
    handle.dispose();
  });

  it("quitar un pin persiste la lista sin esa nota", () => {
    const { context, saveConfig } = makeContext({
      paths: ["07. Notas Permanentes/Idea.md", "00. Diarias/2026-12-20.md"],
    });
    const handle = createPinnedNotesWidget(context);

    const remove = handle.element.querySelector(
      '[data-nv-remove-pin="07. Notas Permanentes/Idea.md"]',
    ) as HTMLButtonElement;
    remove.click();

    expect(saveConfig).toHaveBeenCalledWith({ paths: ["00. Diarias/2026-12-20.md"] });
    expect(handle.element.querySelectorAll(".nv-pinned__item")).toHaveLength(1);
    handle.dispose();
  });

  it("respeta showFolder y limit del config", () => {
    const { context } = makeContext({
      paths: ["07. Notas Permanentes/Idea.md", "00. Diarias/2026-12-20.md"],
      showFolder: false,
      limit: 1,
    });
    const handle = createPinnedNotesWidget(context);
    const items = Array.from(handle.element.querySelectorAll<HTMLElement>(".nv-pinned__item"));
    expect(items).toHaveLength(1);
    expect(items[0]!.dataset.path).toBe("07. Notas Permanentes/Idea.md");
    expect(handle.element.querySelector(".nv-pinned__folder")).toBeNull();
    handle.dispose();
  });

  it("dispose limpia el DOM y desuscribe del catálogo", () => {
    const { context } = makeContext({ paths: ["07. Notas Permanentes/Idea.md"] });
    let unsubscribe = vi.fn();
    const subscribe = vi.fn(() => unsubscribe);
    (context.services.pages as unknown as { subscribe: unknown }).subscribe = subscribe;
    const handle = createPinnedNotesWidget(context);
    document.body.appendChild(handle.element);

    handle.dispose();
    expect(unsubscribe).toHaveBeenCalled();
    expect(document.body.contains(handle.element)).toBe(false);
    expect(handle.element.childElementCount).toBe(0);
  });
});
