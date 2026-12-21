// Accesorio "Archivos recientes": sólo presentación, sin Obsidian ni DOM global.
// La selección/orden vive en la política pura `selectRecent`.

import type { PageRef } from "../../domain/model";
import { selectRecent } from "../../domain/policies/recent";
import type { WidgetContext, WidgetHandle } from "../types";

export const DEFAULT_RECENT_LIMIT = 8;

const EMPTY_MESSAGE = "Sin archivos recientes.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** String no vacío, normalizado; `undefined` cuando el config no lo define. */
function configString(config: Record<string, unknown>, key: string): string | undefined {
  const value = config[key];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/** `base` manda; `folder` queda como alias de compatibilidad. Sin base, todo el vault. */
function resolveBase(config: Record<string, unknown>): string {
  return configString(config, "base") ?? configString(config, "folder") ?? "";
}

function resolveLimit(config: Record<string, unknown>): number {
  const value = config.limit;
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : DEFAULT_RECENT_LIMIT;
}

function makeItem(
  ref: PageRef,
  isOpen: boolean,
  showPath: boolean,
  open: (path: string) => void,
  cleanups: Array<() => void>,
): HTMLLIElement {
  const item = document.createElement("li");
  item.className = "nv-recent__item";
  item.dataset.path = ref.path;

  const link = document.createElement("button");
  link.type = "button";
  link.className = "nv-recent__link";
  link.dataset.path = ref.path;
  link.title = ref.path;

  const dot = document.createElement("span");
  dot.className = "nv-recent__dot";
  dot.dataset.open = String(isOpen);
  if (isOpen) dot.classList.add("nv-recent__dot--open");
  dot.setAttribute("aria-hidden", "true");

  const name = document.createElement("span");
  name.className = "nv-recent__name";
  name.textContent = ref.name;

  link.append(dot, name);
  if (showPath) {
    const slash = ref.path.lastIndexOf("/");
    const folder = slash > 0 ? ref.path.slice(0, slash) : "";
    if (folder !== "") {
      const path = document.createElement("span");
      path.className = "nv-recent__path";
      path.textContent = folder;
      link.append(path);
    }
  }
  const onClick = (): void => open(ref.path);
  link.addEventListener("click", onClick);
  cleanups.push(() => link.removeEventListener("click", onClick));
  item.appendChild(link);
  return item;
}

export function createRecentWidget(context: WidgetContext): WidgetHandle {
  const config = isRecord(context.instance.config) ? context.instance.config : {};
  const base = resolveBase(config);
  const limit = resolveLimit(config);
  const showPath = config.showPath === true;

  const cleanups: Array<() => void> = [];
  const unsubscribes: Array<() => void> = [];
  let disposed = false;
  const open = (path: string): void => {
    if (disposed) return;
    void context.services.workspace.openFile(path).catch((error: unknown) => {
      if (disposed) return;
      context.services.notifier?.error?.(
        `No se pudo abrir la nota: ${error instanceof Error ? error.message : String(error)}`,
      );
    });
  };

  const root = document.createElement("div");
  root.className = "nv-recent";

  const render = (): void => {
    if (disposed) return;
    for (const cleanup of cleanups) cleanup();
    cleanups.length = 0;
    root.replaceChildren();
    const refs = selectRecent(
      context.services.pages.all(),
      context.services.recents.list(),
      base,
      limit,
    );
    if (refs.length === 0) {
      const empty = document.createElement("p");
      empty.className = "nv-recent__empty";
      empty.textContent = EMPTY_MESSAGE;
      root.appendChild(empty);
      return;
    }
    const list = document.createElement("ul");
    list.className = "nv-recent__list";
    for (const ref of refs) {
      list.appendChild(
        makeItem(ref, context.services.recents.isOpen(ref.path), showPath, open, cleanups),
      );
    }
    root.appendChild(list);
  };

  render();
  // Refresco en vivo: antes la lista quedaba congelada hasta salir del viewport.
  unsubscribes.push(
    context.services.pages?.subscribe?.(render) ?? (() => {}),
    context.services.recents?.subscribe?.(render) ?? (() => {}),
  );

  return {
    element: root,
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      for (const unsubscribe of unsubscribes) unsubscribe();
      for (const cleanup of cleanups) cleanup();
      cleanups.length = 0;
      root.replaceChildren();
      root.remove();
    },
  };
}
