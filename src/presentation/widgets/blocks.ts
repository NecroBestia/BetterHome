// Accesorio de bloques de carpetas: sólo presentación, sin Obsidian ni DOM global.

import type { BlockSection, PageRef } from "../../domain/model";
import { groupBlocks } from "../../domain/policies/blocks";
import type { BlockSectionGroup } from "../../domain/policies/blocks";
import type { WidgetContext, WidgetHandle } from "../types";

/** Límite superior de bloques por sección. */
export const DEFAULT_BLOCKS_LIMIT = 5;
const DEFAULT_SECTION_LIMIT = 5;
const EMPTY_MESSAGE = "Sin notas en esta sección.";
const NO_SECTIONS_MESSAGE =
  "Sin secciones. Configurá el widget para elegir las carpetas a mostrar.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function positiveLimit(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : fallback;
}

/**
 * Parsea `config.sections`. Sin config válida devuelve `[]` (estado guiado):
 * los defaults personales ya no se inyectan; la paridad legacy pasa sus
 * secciones explícitas.
 */
export function parseBlockSections(value: unknown): BlockSection[] {
  if (!Array.isArray(value)) return [];
  const sections: BlockSection[] = [];
  for (const raw of value) {
    if (!isRecord(raw) || typeof raw.title !== "string" || raw.title.length === 0) {
      continue;
    }
    const bases = Array.isArray(raw.bases)
      ? raw.bases.filter((base): base is string => typeof base === "string" && base.length > 0)
      : [];
    sections.push({
      title: raw.title,
      bases,
      limit: positiveLimit(raw.limit, DEFAULT_SECTION_LIMIT),
    });
  }
  return sections;
}

function makeLink(
  ref: PageRef,
  open: (path: string) => void,
  cleanups: Array<() => void>,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "nv-blocks__link";
  button.dataset.path = ref.path;
  button.textContent = ref.name;
  const onClick = (): void => open(ref.path);
  button.addEventListener("click", onClick);
  cleanups.push(() => button.removeEventListener("click", onClick));
  return button;
}

export function createBlocksWidget(context: WidgetContext): WidgetHandle {
  const config = isRecord(context.instance.config) ? context.instance.config : {};
  const sections = parseBlockSections(config.sections);
  const limit = positiveLimit(config.limit, DEFAULT_BLOCKS_LIMIT);
  const hideEmpty = config.hideEmpty !== false;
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
  root.className = "nv-blocks";

  const render = (): void => {
    if (disposed) return;
    for (const cleanup of cleanups) cleanup();
    cleanups.length = 0;
    root.replaceChildren();
    if (sections.length === 0) {
      const empty = document.createElement("p");
      empty.className = "nv-blocks__empty";
      empty.textContent = NO_SECTIONS_MESSAGE;
      root.appendChild(empty);
      return;
    }
    const grouped = groupBlocks(
      context.services.pages.all(),
      sections,
      context.services.recents.list(),
      limit,
    );
    // `groupBlocks` devuelve una entrada por sección no vacía, en el mismo
    // orden que `sections`. Una cola por título permite renderizar secciones
    // duplicadas (configs viejas) sin perder la segunda.
    const groupsByTitle = new Map<string, BlockSectionGroup[]>();
    for (const groupedSection of grouped) {
      const queue = groupsByTitle.get(groupedSection.title);
      if (queue) queue.push(groupedSection);
      else groupsByTitle.set(groupedSection.title, [groupedSection]);
    }
    let rendered = 0;
    for (const section of sections) {
    const sectionEl = document.createElement("section");
    sectionEl.className = "nv-blocks__section";

    const group = groupsByTitle.get(section.title)?.shift();

    // Una sección vacía no ocupa una franja de la home: se omite. Si todo está
    // vacío, queda un único mensaje al pie del widget.
    if (!group || group.groups.length === 0) {
      if (hideEmpty) continue;
      const sectionTitle = document.createElement("h3");
      sectionTitle.className = "nv-blocks__section-title";
      sectionTitle.textContent = section.title;
      sectionEl.appendChild(sectionTitle);
      const emptySection = document.createElement("p");
      emptySection.className = "nv-blocks__empty-section";
      emptySection.textContent = EMPTY_MESSAGE;
      sectionEl.appendChild(emptySection);
      root.appendChild(sectionEl);
      rendered += 1;
      continue;
    }

    const sectionTitle = document.createElement("h3");
    sectionTitle.className = "nv-blocks__section-title";
    sectionTitle.textContent = section.title;
    sectionEl.appendChild(sectionTitle);

    for (const block of group.groups) {
      const blockEl = document.createElement("div");
      blockEl.className = "nv-blocks__block";

      const blockTitle = document.createElement("h4");
      blockTitle.className = "nv-blocks__block-title";
      blockTitle.textContent = block.title;
      blockEl.appendChild(blockTitle);

      const list = document.createElement("ul");
      list.className = "nv-blocks__pages";
      for (const ref of block.pages) {
        const item = document.createElement("li");
        item.className = "nv-blocks__page";
        item.appendChild(makeLink(ref, open, cleanups));
        list.appendChild(item);
      }
      blockEl.appendChild(list);
      sectionEl.appendChild(blockEl);
    }
    root.appendChild(sectionEl);
    rendered += 1;
  }

    if (rendered === 0) {
      const empty = document.createElement("p");
      empty.className = "nv-blocks__empty";
      empty.textContent = EMPTY_MESSAGE;
      root.appendChild(empty);
    }
  };

  render();
  unsubscribes.push(
    context.services.pages?.subscribe?.(render) ?? (() => {}),
    context.services.recents?.subscribe?.(render) ?? (() => {}),
  );

  return {
    element: root,
    dispose: () => {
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
