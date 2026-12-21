import { describe, expect, it, vi } from "vitest";
import type { PageCatalog, RecentHistory, WorkspaceGateway } from "../../src/domain/ports";
import type { VaultPage } from "../../src/domain/model";
import type { WidgetContext } from "../../src/presentation/types";
import { createRecentWidget } from "../../src/presentation/widgets/recent";

const BASE = "07. Notas Permanentes";

function page(path: string, mtime: number): VaultPage {
  const name = path.split("/").pop()!;
  const folder = path.split("/").slice(0, -1).join("/");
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

interface MakeOptions {
  pages?: VaultPage[];
  recents?: string[];
  openPaths?: string[];
  config?: Record<string, unknown>;
}

function makeContext(options: MakeOptions = {}) {
  const pages = options.pages ?? [];
  const recents = options.recents ?? [];
  const openPaths = new Set(options.openPaths ?? []);

  const pageListeners: Array<() => void> = [];
  const recentListeners: Array<() => void> = [];
  const pageCatalog: PageCatalog = {
    all: () => pages,
    byPath: (path) => pages.find((item) => item.path === path),
    inFolder: (base) => pages.filter((item) => item.folder === base),
    groupByFirstSegment: () => new Map(),
    subscribe: (listener) => {
      pageListeners.push(listener);
      return () => {
        const index = pageListeners.indexOf(listener);
        if (index >= 0) pageListeners.splice(index, 1);
      };
    },
    dispose: () => {},
  };
  const history: RecentHistory = {
    list: () => [...recents],
    record: () => {},
    isOpen: (path) => openPaths.has(path),
    seed: () => {},
    subscribe: (listener) => {
      recentListeners.push(listener);
      return () => {
        const index = recentListeners.indexOf(listener);
        if (index >= 0) recentListeners.splice(index, 1);
      };
    },
  };
  const openFile = vi.fn(async (_path: string): Promise<void> => {});
  const notifierError = vi.fn();
  const workspace: WorkspaceGateway = {
    openFile,
    openPaths: () => [...openPaths],
    onFileOpen: () => () => {},
  };
  const saveConfig = vi.fn(async (): Promise<void> => {});

  const context: WidgetContext = {
    services: {
      pages: pageCatalog,
      recents: history,
      workspace,
      notifier: { error: notifierError, info: vi.fn() },
    } as unknown as WidgetContext["services"],
    instance: {
      id: "recent-1",
      type: "recent",
      x: 0,
      y: 0,
      w: 4,
      h: 4,
      config: options.config ?? {},
    },
    saveConfig,
  };
  return {
    context,
    openFile,
    notifierError,
    saveConfig,
    pages,
    pageListeners,
    recentListeners,
  };
}

function paths(handle: { element: HTMLElement }): string[] {
  return Array.from(handle.element.querySelectorAll<HTMLElement>(".nv-recent__item")).map(
    (item) => item.dataset.path ?? "",
  );
}

describe("RecentWidget", () => {
  it("sin config usa todo el vault y límite 8 (sin carpeta personal)", () => {
    const pages = Array.from({ length: 10 }, (_, index) =>
      page(`${BASE}/Nota-${index}.md`, 100 + index),
    );
    pages.push(page("05. Notas Fugaces/Fuera.md", 999));
    const { context, saveConfig } = makeContext({ pages });
    const handle = createRecentWidget(context);

    expect(paths(handle)).toEqual(
      pages
        .slice()
        .sort((a, b) => b.mtime - a.mtime)
        .slice(0, 8)
        .map((item) => item.path),
    );
    expect(saveConfig).not.toHaveBeenCalled();
    handle.dispose();
  });

  it("acepta folder como alias de base", () => {
    const pages = [page(`${BASE}/A.md`, 100), page("Otra/B.md", 200)];
    const { context } = makeContext({ pages, config: { folder: "Otra" } });
    const handle = createRecentWidget(context);

    expect(paths(handle)).toEqual(["Otra/B.md"]);
    handle.dispose();
  });

  it("respeta base y límite explícitos", () => {
    const pages = [page("Otra/A.md", 100), page("Otra/B.md", 200), page(`${BASE}/C.md`, 300)];
    const { context } = makeContext({ pages, config: { base: "Otra", limit: 1 } });
    const handle = createRecentWidget(context);

    expect(paths(handle)).toEqual(["Otra/B.md"]);
    handle.dispose();
  });

  it("ordena por el orden de recents y completa por mtime", () => {
    const pages = [page(`${BASE}/A.md`, 100), page(`${BASE}/B.md`, 200), page(`${BASE}/C.md`, 300)];
    const { context } = makeContext({
      pages,
      recents: [`${BASE}/B.md`, `no/existe.md`, `${BASE}/A.md`, `${BASE}/B.md`],
    });
    const handle = createRecentWidget(context);

    expect(paths(handle)).toEqual([
      `${BASE}/B.md`,
      `${BASE}/A.md`,
      `${BASE}/C.md`,
    ]);
    handle.dispose();
  });

  it("marca con punto los archivos abiertos", () => {
    const pages = [page(`${BASE}/A.md`, 100), page(`${BASE}/B.md`, 200)];
    const { context } = makeContext({
      pages,
      openPaths: [`${BASE}/B.md`],
    });
    const handle = createRecentWidget(context);

    const items = Array.from(handle.element.querySelectorAll<HTMLElement>(".nv-recent__item"));
    const dot = (path: string): HTMLElement | null =>
      items.find((item) => item.dataset.path === path)?.querySelector<HTMLElement>(".nv-recent__dot") ?? null;

    expect(dot(`${BASE}/A.md`)?.dataset.open).toBe("false");
    expect(dot(`${BASE}/B.md`)?.dataset.open).toBe("true");
    expect(dot(`${BASE}/B.md`)?.classList.contains("nv-recent__dot--open")).toBe(true);
    handle.dispose();
  });

  it("click en un archivo llama a openFile con su path", () => {
    const { context, openFile } = makeContext({ pages: [page(`${BASE}/A.md`, 100)] });
    const handle = createRecentWidget(context);

    const link = handle.element.querySelector<HTMLButtonElement>("button.nv-recent__link");
    expect(link).not.toBeNull();
    link!.click();
    expect(openFile).toHaveBeenCalledTimes(1);
    expect(openFile).toHaveBeenCalledWith(`${BASE}/A.md`);
    handle.dispose();
  });

  it("notifica si openFile falla en vez de dejar el rechazo sin manejar", async () => {
    const { context, openFile, notifierError } = makeContext({
      pages: [page(`${BASE}/A.md`, 100)],
    });
    openFile.mockRejectedValueOnce(new Error("sin editor"));
    const handle = createRecentWidget(context);

    const link = handle.element.querySelector<HTMLButtonElement>("button.nv-recent__link")!;
    link.click();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(notifierError).toHaveBeenCalledWith(expect.stringContaining("sin editor"));
    handle.dispose();
  });

  it("no notifica si el widget se desmontó antes de que rechace openFile", async () => {
    let rejectOpen!: (error: Error) => void;
    const pending = new Promise<void>((_resolve, reject) => {
      rejectOpen = reject;
    });
    const { context, openFile, notifierError } = makeContext({
      pages: [page(`${BASE}/A.md`, 100)],
    });
    openFile.mockReturnValueOnce(pending);
    const handle = createRecentWidget(context);

    const link = handle.element.querySelector<HTMLButtonElement>("button.nv-recent__link")!;
    link.click();
    handle.dispose();
    rejectOpen(new Error("tarde"));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(notifierError).not.toHaveBeenCalled();
  });

  it("muestra la carpeta del archivo si showPath está activo", () => {
    const { context } = makeContext({
      pages: [page(`${BASE}/Nota.md`, 100)],
      recents: [`${BASE}/Nota.md`],
      config: { base: BASE, showPath: true },
    });
    const handle = createRecentWidget(context);
    expect(handle.element.querySelector(".nv-recent__path")?.textContent).toBe(BASE);
    handle.dispose();
  });

  it("muestra estado vacío cuando no hay páginas en la base", () => {
    const { context, openFile } = makeContext({
      pages: [page("05. Notas Fugaces/D.md", 100)],
      config: { base: BASE },
    });
    const handle = createRecentWidget(context);

    const empty = handle.element.querySelector(".nv-recent__empty");
    expect(empty).not.toBeNull();
    expect(empty?.textContent).toContain("Sin archivos recientes");
    expect(handle.element.querySelector(".nv-recent__item")).toBeNull();
    expect(openFile).not.toHaveBeenCalled();
    handle.dispose();
  });

  it("se refresca cuando el catálogo notifica una nueva página", () => {
    const { context, pages, pageListeners } = makeContext({
      pages: [page(`${BASE}/A.md`, 100)],
    });
    const handle = createRecentWidget(context);
    expect(paths(handle)).toEqual([`${BASE}/A.md`]);

    pages.push(page(`${BASE}/B.md`, 200));
    for (const listener of [...pageListeners]) listener();
    expect(paths(handle)).toEqual([`${BASE}/B.md`, `${BASE}/A.md`]);

    handle.dispose();
    expect(pageListeners).toEqual([]);
  });

  it("dispose quita el DOM y desvincula el listener", () => {
    const { context, openFile } = makeContext({ pages: [page(`${BASE}/A.md`, 100)] });
    const host = document.createElement("div");
    document.body.appendChild(host);
    const handle = createRecentWidget(context);
    host.appendChild(handle.element);
    const link = handle.element.querySelector<HTMLButtonElement>("button.nv-recent__link")!;

    handle.dispose();
    expect(host.contains(handle.element)).toBe(false);
    link.click();
    expect(openFile).not.toHaveBeenCalled();
    expect(() => handle.dispose()).not.toThrow();
    host.remove();
  });

  it("no accede a app.vault ni a metadataCache", () => {
    const previous = (globalThis as { app?: unknown }).app;
    (globalThis as { app?: unknown }).app = {
      vault: {
        getMarkdownFiles: () => {
          throw new Error("se accedió a app.vault");
        },
      },
      metadataCache: {
        getFirstLinkpathDest: () => {
          throw new Error("se accedió a metadataCache");
        },
      },
    };
    try {
      const { context } = makeContext({ pages: [page(`${BASE}/A.md`, 100)] });
      const handle = createRecentWidget(context);
      expect(handle.element.querySelector(".nv-recent__item")).not.toBeNull();
      handle.dispose();
    } finally {
      (globalThis as { app?: unknown }).app = previous;
    }
  });
});
