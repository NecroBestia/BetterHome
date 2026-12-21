// Accesorio "Ramos académicos": tarjetas activas y subsecciones por estado.
// Solo conoce `context.services`; nunca toca app.vault ni metadataCache.

import type { PageRef, RamoCard, RamoStatus } from "../../domain/model";
import { normalizeRamoSeparations } from "../../domain/policies/ramos";
import type { WidgetContext, WidgetHandle } from "../types";

export const DEFAULT_SCOPE = "reciente" as const;
export const DEFAULT_LIMIT = 5;

const SECTION_STATUSES: readonly RamoStatus[] = ["pausado", "completado", "archivado"];
const EMPTY_MESSAGE = "Sin ramos para mostrar.";
const CARD_EMPTY_MESSAGE = "Sin páginas.";
const STATUS_LABELS: Record<RamoStatus, string> = {
  activo: "Activo",
  pausado: "Pausado",
  completado: "Completado",
  archivado: "Archivado",
};

interface RamosHandlers {
  open(path: string): void;
  pin(name: string): void;
  cycle(name: string): void;
  setClosed(status: RamoStatus, closed: boolean): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `reciente` salvo que el config pida explícitamente `todos`. */
export function parseScope(value: unknown): "reciente" | "todos" {
  return value === "todos" ? "todos" : DEFAULT_SCOPE;
}

/** Entero positivo, o el límite por defecto. */
export function parseLimit(value: unknown): number {
  return typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : DEFAULT_LIMIT;
}

function sectionKey(status: RamoStatus): string {
  return `ramos:${status}`;
}

function makeLink(
  ref: PageRef,
  handlers: RamosHandlers,
  cleanups: Array<() => void>,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "nv-ramos__link";
  button.dataset.path = ref.path;
  button.title = ref.path;
  button.textContent = ref.name;
  const onClick = (): void => handlers.open(ref.path);
  button.addEventListener("click", onClick);
  cleanups.push(() => button.removeEventListener("click", onClick));
  return button;
}

function makeColumn(
  title: string,
  pages: readonly PageRef[],
  handlers: RamosHandlers,
  cleanups: Array<() => void>,
  tags: readonly string[] = [],
): HTMLElement {
  const column = document.createElement("div");
  column.className = "nv-ramos__column";
  column.dataset.nvRamosGroup = title;

  const heading = document.createElement("h5");
  heading.className = "nv-ramos__column-title";
  const label = document.createElement("span");
  label.className = "nv-ramos__column-label";
  label.textContent = title;
  heading.appendChild(label);
  if (tags.length > 0) {
    const tagText = tags.map((tag) => `#${tag}`).join(" ");
    const suffix = document.createElement("span");
    suffix.className = "nv-ramos__column-tags";
    suffix.textContent = tagText;
    heading.appendChild(suffix);
    heading.title = `Tags: ${tagText}`;
  }
  column.appendChild(heading);

  if (pages.length > 0) {
    const list = document.createElement("ul");
    list.className = "nv-ramos__pages";
    for (const ref of pages) {
      const item = document.createElement("li");
      item.className = "nv-ramos__page";
      item.appendChild(makeLink(ref, handlers, cleanups));
      list.appendChild(item);
    }
    column.appendChild(list);
  }
  return column;
}

interface RamosColumn {
  label: string;
  tags: string[];
  pages: PageRef[];
}

/** Columnas del ramo: grupos con páginas; si no hay, `pages` como «Notas». */
function resolveColumns(info: RamoCard): RamosColumn[] | null {
  const groups = Array.isArray(info.groups) ? info.groups : [];
  const filled = groups.filter((group) => group.pages.length > 0);
  if (filled.length > 0) {
    return filled.map((group) => ({
      label: group.label,
      tags: group.tags ?? [],
      pages: group.pages,
    }));
  }
  if (info.pages.length > 0) return [{ label: "Notas", tags: [], pages: info.pages }];
  return null;
}

interface RamosDisplayOptions {
  showColors: boolean;
}

function makeCard(
  info: RamoCard,
  handlers: RamosHandlers,
  cleanups: Array<() => void>,
  display: RamosDisplayOptions,
): HTMLElement {
  const card = document.createElement("article");
  card.className = `nv-ramos__card nv-ramos__card--${info.status}`;
  card.dataset.status = info.status;
  card.dataset.ramo = info.ramo;

  const header = document.createElement("div");
  header.className = "nv-ramos__card-header";

  const identity = document.createElement("div");
  identity.className = "nv-ramos__identity";

  const nameRow = document.createElement("div");
  nameRow.className = "nv-ramos__name-row";
  if (display.showColors && info.color) {
    const dot = document.createElement("span");
    dot.className = "nv-ramos__color-dot";
    dot.style.background = info.color;
    dot.dataset.nvRamoColor = info.color;
    dot.setAttribute("aria-hidden", "true");
    nameRow.appendChild(dot);
  }

  const name = document.createElement("h4");
  name.className = "nv-ramos__card-name";
  name.textContent = info.ramo;
  nameRow.appendChild(name);
  identity.appendChild(nameRow);

  const semester = document.createElement("span");
  semester.className = "nv-ramos__semester";
  semester.textContent = info.semestre;
  identity.appendChild(semester);
  header.appendChild(identity);

  const actions = document.createElement("div");
  actions.className = "nv-ramos__card-actions";

  const pin = document.createElement("button");
  pin.type = "button";
  pin.className = "nv-ramos__pin";
  pin.dataset.pinned = String(info.pinned);
  pin.setAttribute("aria-label", "Fijar ramo");
  pin.setAttribute("aria-pressed", String(info.pinned));
  pin.textContent = info.pinned ? "★" : "☆";
  const onPin = (): void => handlers.pin(info.ramo);
  pin.addEventListener("click", onPin);
  cleanups.push(() => pin.removeEventListener("click", onPin));
  actions.appendChild(pin);

  const status = document.createElement("button");
  status.type = "button";
  status.className = "nv-ramos__status";
  status.dataset.status = info.status;
  status.setAttribute("aria-label", `Cambiar estado del ramo: ${STATUS_LABELS[info.status]}`);
  status.title = "Cambiar estado del ramo";
  status.textContent = STATUS_LABELS[info.status];
  const onStatus = (): void => handlers.cycle(info.ramo);
  status.addEventListener("click", onStatus);
  cleanups.push(() => status.removeEventListener("click", onStatus));
  actions.appendChild(status);

  header.appendChild(actions);
  card.appendChild(header);

  const columnsData = resolveColumns(info);

  if (!columnsData) {
    const empty = document.createElement("p");
    empty.className = "nv-ramos__card-empty";
    empty.textContent = CARD_EMPTY_MESSAGE;
    card.appendChild(empty);
  } else {
    const columns = document.createElement("div");
    columns.className =
      columnsData.length === 1
        ? "nv-ramos__columns nv-ramos__columns--single"
        : "nv-ramos__columns";
    columns.dataset.nvRamosColumns = String(columnsData.length);
    for (const column of columnsData) {
      columns.appendChild(
        makeColumn(column.label, column.pages, handlers, cleanups, column.tags),
      );
    }
    card.appendChild(columns);
  }

  return card;
}

function makeSection(
  status: RamoStatus,
  cards: readonly RamoCard[],
  initiallyClosed: boolean,
  handlers: RamosHandlers,
  cleanups: Array<() => void>,
  display: RamosDisplayOptions,
): HTMLElement {
  const section = document.createElement("section");
  section.className = "nv-ramos__section";
  section.dataset.status = status;
  section.dataset.closed = String(initiallyClosed);

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "nv-ramos__section-toggle";
  toggle.setAttribute("aria-expanded", String(!initiallyClosed));

  const title = document.createElement("span");
  title.className = "nv-ramos__section-title";
  title.textContent = STATUS_LABELS[status];
  const count = document.createElement("span");
  count.className = "nv-ramos__section-count";
  count.textContent = String(cards.length);
  toggle.append(title, count);
  section.appendChild(toggle);

  const body = document.createElement("div");
  body.className = "nv-ramos__section-body";
  if (initiallyClosed) body.setAttribute("hidden", "");
  section.appendChild(body);

  let closed = initiallyClosed;
  const onToggle = (): void => {
    closed = !closed;
    section.dataset.closed = String(closed);
    toggle.setAttribute("aria-expanded", String(!closed));
    if (closed) body.setAttribute("hidden", "");
    else body.removeAttribute("hidden");
    handlers.setClosed(status, closed);
  };
  toggle.addEventListener("click", onToggle);
  cleanups.push(() => toggle.removeEventListener("click", onToggle));

  for (const info of cards) body.appendChild(makeCard(info, handlers, cleanups, display));
  return section;
}

export function createRamosWidget(context: WidgetContext): WidgetHandle {
  const config = isRecord(context.instance.config) ? context.instance.config : {};
  const scope = parseScope(config.scope);
  const limit = parseLimit(config.limit);
  const separations = normalizeRamoSeparations(config.separations);
  const academicBase = typeof config.base === "string" ? config.base.trim() : "";
  const semester = typeof config.semester === "string" ? config.semester.trim() : "";
  const rawStatus = config.statusFilter;
  const statusFilter: RamoStatus | "all" =
    rawStatus === "activo" ||
    rawStatus === "pausado" ||
    rawStatus === "completado" ||
    rawStatus === "archivado"
      ? rawStatus
      : "all";
  const display: RamosDisplayOptions = {
    showColors: config.showColors !== false,
  };

  const cleanups: Array<() => void> = [];
  const unsubscribes: Array<() => void> = [];
  let disposed = false;

  const notifyError = (message: string, error: unknown): void => {
    if (disposed) return;
    context.services.notifier?.error?.(
      `${message}: ${error instanceof Error ? error.message : String(error)}`,
    );
  };

  const handlers: RamosHandlers = {
    open: (path) => {
      if (disposed) return;
      void context.services.workspace
        .openFile(path)
        .catch((error: unknown) => notifyError("No se pudo abrir la nota", error));
    },
    pin: (name) => {
      if (disposed) return;
      void context.services.ramos
        .togglePin(name)
        .catch((error: unknown) => notifyError("No se pudo fijar el ramo", error));
    },
    cycle: (name) => {
      if (disposed) return;
      const pending =
        academicBase === ""
          ? context.services.ramos.cycleStatus(name)
          : context.services.ramos.cycleStatus(name, academicBase);
      void pending.catch((error: unknown) =>
        notifyError("No se pudo cambiar el estado del ramo", error),
      );
    },
    setClosed: (status, closed) => {
      if (disposed) return;
      const current = context.services.device.get().closedSections;
      void context.services.device
        .update({
          closedSections: { ...current, [sectionKey(status)]: closed },
        })
        .catch((error: unknown) =>
          notifyError("No se pudo guardar el estado de la sección", error),
        );
    },
  };

  const root = document.createElement("div");
  root.className = "nv-ramos";

  const render = (): void => {
    if (disposed) return;
    for (const cleanup of cleanups) cleanup();
    cleanups.length = 0;
    root.replaceChildren();
    let cards = context.services.ramos.list(
      scope,
      limit,
      academicBase === "" ? undefined : academicBase,
      separations,
    );
    if (semester !== "") cards = cards.filter((card) => card.semestre === semester);
    if (statusFilter !== "all") cards = cards.filter((card) => card.status === statusFilter);
    if (cards.length === 0) {
    const empty = document.createElement("p");
    empty.className = "nv-ramos__empty";
    empty.textContent = EMPTY_MESSAGE;
    root.appendChild(empty);
  } else {
    const active = cards.filter((info) => info.status === "activo");
    if (active.length > 0) {
      const grid = document.createElement("div");
      grid.className = "nv-ramos__active";
      for (const info of active) grid.appendChild(makeCard(info, handlers, cleanups, display));
      root.appendChild(grid);
    }
    const closedSections = context.services.device.get().closedSections;
    const sectionsEl = document.createElement("div");
    sectionsEl.className = "nv-ramos__sections";
    for (const status of SECTION_STATUSES) {
      const group = cards.filter((info) => info.status === status);
      if (group.length === 0) continue;
      sectionsEl.appendChild(
        makeSection(
          status,
          group,
          closedSections[sectionKey(status)] === true,
          handlers,
          cleanups,
          display,
        ),
      );
    }
    if (sectionsEl.childElementCount > 0) root.appendChild(sectionsEl);
    }
  };

  render();
  unsubscribes.push(
    context.services.pages?.subscribe?.(render) ?? (() => {}),
    context.services.ramos?.subscribe?.(render) ?? (() => {}),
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
