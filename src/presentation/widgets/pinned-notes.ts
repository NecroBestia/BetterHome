// Accesorio "Notas fijadas": accesos rápidos a notas del vault. Los pins se
// guardan en `config.paths` del widget; el selector inline busca entre las
// páginas conocidas por el catálogo y abre/quitea sin salir de la home.

import type { VaultPage } from "../../domain/model";
import type { WidgetContext, WidgetHandle } from "../types";
import { el } from "../ui/modal";

const EMPTY_MESSAGE = "Sin notas fijadas. Agregá una con “+ Agregar nota”.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Lista de paths válidos desde la config, sin duplicados. */
export function parsePinnedPaths(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const paths: string[] = [];
  for (const raw of value) {
    if (typeof raw !== "string") continue;
    const path = raw.trim();
    if (path === "" || seen.has(path)) continue;
    seen.add(path);
    paths.push(path);
  }
  return paths;
}

function titleOf(page: VaultPage | undefined, path: string): string {
  if (page) return page.basename;
  const file = path.split("/").pop() ?? path;
  return file.replace(/\.md$/i, "");
}

export function createPinnedNotesWidget(context: WidgetContext): WidgetHandle {
  const { instance, services } = context;
  const config = isRecord(instance.config) ? instance.config : {};
  let paths = parsePinnedPaths(config.paths);
  const showFolder = config.showFolder !== false;
  const limit =
    typeof config.limit === "number" && Number.isFinite(config.limit) && config.limit > 0
      ? Math.floor(config.limit)
      : 0;
  let disposed = false;
  let pickerOpen = false;
  let query = "";

  const root = el("div", "nv-pinned necros-home");
  const header = el("header", "nv-header");
  const heading = el("h2", "nv-heading", "Notas fijadas");
  const actions = el("div", "nv-header-actions");
  const addButton = el("button", "nv-primary nv-pinned__add", "+ Agregar nota");
  addButton.type = "button";
  addButton.setAttribute("aria-expanded", "false");
  actions.appendChild(addButton);
  header.append(heading, actions);
  const body = el("div", "nv-pinned__body");
  root.append(header, body);

  const persist = (): void => {
    void Promise.resolve(context.saveConfig({ paths })).catch((error: unknown) => {
      if (!disposed) {
        services.notifier?.error?.(
          `No se pudieron guardar las notas fijadas: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    });
  };

  const open = (path: string): void => {
    if (disposed) return;
    void services.workspace.openFile(path).catch((error: unknown) => {
      if (disposed) return;
      services.notifier?.error?.(
        `No se pudo abrir la nota: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  };

  const renderPicker = (): HTMLElement => {
    const panel = el("div", "nv-pinned__picker");
    const search = el("input", "nv-pinned__search");
    search.type = "search";
    search.placeholder = "Buscar nota…";
    search.setAttribute("aria-label", "Buscar nota para fijar");
    search.value = query;
    const list = el("div", "nv-pinned__picker-list");
    const empty = el("p", "nv-pinned__empty", "Sin notas que coincidan.");
    empty.hidden = true;
    panel.append(search, list, empty);

    const renderList = (): void => {
      const needle = query.trim().toLowerCase();
      const candidates = services.pages
        .all()
        .filter((page) => !paths.includes(page.path))
        .filter(
          (page) =>
            needle === "" ||
            page.path.toLowerCase().includes(needle) ||
            page.basename.toLowerCase().includes(needle),
        )
        .sort((a, b) => a.path.localeCompare(b.path))
        .slice(0, 50);
      list.replaceChildren();
      empty.hidden = candidates.length > 0;
      for (const page of candidates) {
        const item = el("button", "nv-pinned__option");
        item.type = "button";
        item.dataset.path = page.path;
        item.appendChild(el("span", "nv-pinned__option-name", page.basename));
        item.appendChild(el("span", "nv-pinned__option-path", page.folder || page.path));
        item.addEventListener("click", () => {
          if (disposed || paths.includes(page.path)) return;
          paths = [...paths, page.path];
          pickerOpen = false;
          query = "";
          persist();
          render();
        });
        list.appendChild(item);
      }
    };

    search.addEventListener("input", () => {
      query = search.value;
      renderList();
    });
    renderList();
    return panel;
  };

  const render = (): void => {
    if (disposed) return;
    body.replaceChildren();
    addButton.setAttribute("aria-expanded", String(pickerOpen));
    addButton.textContent = pickerOpen ? "Cerrar selector" : "+ Agregar nota";

    if (paths.length === 0) {
      body.appendChild(el("p", "nv-pinned__empty", EMPTY_MESSAGE));
    } else {
      const byPath = new Map(services.pages.all().map((page) => [page.path, page]));
      const list = el("div", "nv-pinned__list");
      const visiblePaths = limit > 0 ? paths.slice(0, limit) : paths;
      for (const path of visiblePaths) {
        const page = byPath.get(path);
        const row = el("div", "nv-pinned__item");
        row.dataset.path = path;

        const link = el("button", "nv-pinned__link");
        link.type = "button";
        link.title = path;
        link.appendChild(el("span", "nv-pinned__name", titleOf(page, path)));
        const folder = page?.folder ?? (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
        if (showFolder && folder !== "") link.appendChild(el("span", "nv-pinned__folder", folder));
        link.addEventListener("click", () => open(path));
        row.appendChild(link);

        const remove = el("button", "nv-pinned__remove", "×");
        remove.type = "button";
        remove.dataset.nvRemovePin = path;
        remove.setAttribute("aria-label", `Quitar ${titleOf(page, path)}`);
        remove.title = "Quitar de fijadas";
        remove.addEventListener("click", (event) => {
          event.stopPropagation();
          paths = paths.filter((candidate) => candidate !== path);
          persist();
          render();
        });
        row.appendChild(remove);
        list.appendChild(row);
      }
      body.appendChild(list);
    }

    if (pickerOpen) body.appendChild(renderPicker());
  };

  addButton.addEventListener("click", () => {
    if (disposed) return;
    pickerOpen = !pickerOpen;
    query = "";
    render();
    if (pickerOpen) {
      body.querySelector<HTMLInputElement>(".nv-pinned__search")?.focus();
    }
  });

  render();
  // Refresca nombres/carpetas si cambia el catálogo de páginas.
  const unsubscribePages = services.pages?.subscribe?.(() => {
    if (!disposed) render();
  });

  return {
    element: root,
    dispose: () => {
      disposed = true;
      unsubscribePages?.();
      root.replaceChildren();
      root.remove();
    },
  };
}
