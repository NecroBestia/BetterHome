// Accesorio "Tareas de la semana": pendientes de las diarias, lunes a domingo.
// Solo conoce `context.services`; nunca toca app.vault ni metadataCache.

import { Component, MarkdownRenderer } from "obsidian";
import type { VaultPage } from "../../domain/model";
import {
  selectWeekGroups,
  weekDaysFor,
  type DailyPage,
  type WeekGroup,
  type WeekOptions,
  type WeekStart,
} from "../../domain/policies/week";
import type { WidgetContext, WidgetHandle } from "../types";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MS_PER_DAY = 86_400_000;
const LOADING_MESSAGE = "Cargando tareas…";
const EMPTY_MESSAGE = "Sin tareas pendientes esta semana.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `includeOverdue` por defecto false: solo un `true` explícito lo activa. */
export function parseIncludeOverdue(config: unknown): boolean {
  if (!isRecord(config)) return false;
  return config.includeOverdue === true;
}

export function parseWeekStart(config: unknown): WeekStart {
  return isRecord(config) && config.weekStart === "sunday" ? "sunday" : "monday";
}

export function parseIncludeWeekend(config: unknown): boolean {
  return !(isRecord(config) && config.includeWeekend === false);
}

/** Fecha YYYY-MM-DD válida, o null. Igual critério que la política de dominio. */
function validDay(value: unknown): string | null {
  if (typeof value !== "string" || !DAY.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day!));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month! - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return value;
}

function normalize(path: string | undefined | null): string {
  return (path ?? "").replace(/^\/+|\/+$/g, "");
}

function inDailyFolder(page: VaultPage, dailyRoot: string): boolean {
  if (dailyRoot === "") return true;
  const folder = normalize(page.folder);
  const path = normalize(page.path);
  return (
    folder === dailyRoot ||
    folder.startsWith(`${dailyRoot}/`) ||
    path === dailyRoot ||
    path.startsWith(`${dailyRoot}/`)
  );
}

/** Lunes y domingo (YYYY-MM-DD) de la semana de `today`, o null si es inválida. */
function weekBounds(today: string, options: WeekOptions): { monday: string; sunday: string } | null {
  const week = weekDaysFor(today, options);
  if (week.length === 0) return null;
  return { monday: week[0]!, sunday: week[week.length - 1]! };
}

/**
 * Diarias candidatas a lectura. Con `includeOverdue=false` se limita a la semana
 * actual para no leer todo el vault; con `true` se incluyen las vencidas
 * (hasta el domingo de la semana, fecha tope que la política respeta).
 */
export function dailyCandidates(
  pages: readonly VaultPage[],
  today: string,
  dailyFolder: string,
  includeOverdue: boolean,
  options: WeekOptions = {},
): Array<{ page: VaultPage; day: string }> {
  const bounds = weekBounds(today, options);
  if (!bounds) return [];
  const dailyRoot = normalize(dailyFolder);
  const week = new Set(weekDaysFor(today, options));
  const todayDay = validDay(today);
  const candidates: Array<{ page: VaultPage; day: string }> = [];

  for (const page of pages) {
    if (!inDailyFolder(page, dailyRoot)) continue;
    const day = validDay(page.day) ?? validDay(page.basename);
    if (!day) continue;
    if (includeOverdue) {
      if (!week.has(day) && !(todayDay !== null && day < todayDay)) continue;
    } else if (!week.has(day)) {
      continue;
    }
    candidates.push({ page, day });
  }
  return candidates;
}

async function renderTaskText(
  host: HTMLElement,
  text: string,
  component: Component,
  isStale: () => boolean,
): Promise<void> {
  host.replaceChildren();
  try {
    // El render completo de Obsidian (render) exige el App como primer
    // argumento; el wrapper de 4 argumentos mantiene el widget desacoplado.
    await MarkdownRenderer.renderMarkdown(text, host, "", component);
  } catch {
    if (!isStale()) host.textContent = text;
    return;
  }
  if (isStale()) return;
  // Si no se agregaron nodos (p. ej. mock no-op), conservar el texto crudo.
  if (host.childNodes.length === 0) host.textContent = text;
}

function renderGroups(
  container: HTMLElement,
  groups: readonly WeekGroup[],
  component: Component,
  isStale: () => boolean,
): Promise<void> {
  container.replaceChildren();

  if (groups.length === 0) {
    const empty = document.createElement("p");
    empty.className = "nv-week__empty";
    empty.textContent = EMPTY_MESSAGE;
    container.appendChild(empty);
    return Promise.resolve();
  }

  const pending: Array<Promise<void>> = [];
  for (const group of groups) {
    const section = document.createElement("section");
    section.className = "nv-week__group";

    const heading = document.createElement("h3");
    heading.className = "nv-week__day";
    heading.textContent = group.day;
    section.appendChild(heading);

    const list = document.createElement("ul");
    list.className = "nv-week__tasks";
    for (const task of group.tasks) {
      const item = document.createElement("li");
      item.className = "nv-week__task";
      list.appendChild(item);
      pending.push(renderTaskText(item, task.text, component, isStale));
    }
    section.appendChild(list);
    container.appendChild(section);
  }
  return Promise.all(pending).then(() => undefined);
}

function renderError(container: HTMLElement, reason: unknown): void {
  container.replaceChildren();
  const error = document.createElement("p");
  error.className = "nv-week__error";
  error.setAttribute("role", "alert");
  error.textContent = reason instanceof Error ? reason.message : String(reason);
  container.appendChild(error);
}

export function createWeekWidget(context: WidgetContext): WidgetHandle {
  const element = document.createElement("div");
  element.className = "nv-week";

  const content = document.createElement("div");
  content.className = "nv-week__content";
  const loading = document.createElement("p");
  loading.className = "nv-week__loading";
  loading.textContent = LOADING_MESSAGE;
  content.appendChild(loading);
  element.appendChild(content);

  const includeOverdue = parseIncludeOverdue(context.instance.config);
  const weekStart = parseWeekStart(context.instance.config);
  const includeWeekend = parseIncludeWeekend(context.instance.config);
  const configRecord =
    typeof context.instance.config === "object" &&
    context.instance.config !== null &&
    !Array.isArray(context.instance.config)
      ? (context.instance.config as Record<string, unknown>)
      : {};
  const configDailyBase =
    typeof configRecord.dailyBase === "string" ? configRecord.dailyBase.trim() : "";
  const weekOptions: WeekOptions = { weekStart, includeWeekend };
  const component = new Component();
  const componentLifecycle = component as unknown as {
    load?: () => void;
    unload?: () => void;
  };
  componentLifecycle.load?.();
  let disposed = false;
  let generation = 0;

  // Primera carga inmediata (las lecturas de diarias siguen siendo async);
  // diferirla al idle dejaba el frame en "Cargando…" tras el velo.
  const load = async (): Promise<void> => {
    if (disposed) return;
    const myGeneration = ++generation;

    try {
      const { clock, pages, vault, canvas } = context.services;
      const today = clock.today();
      const dailyFolder =
        configDailyBase !== "" ? configDailyBase : canvas.layout()?.paths?.daily ?? "";
      const candidates = dailyCandidates(
        pages.all(),
        today,
        dailyFolder,
        includeOverdue,
        weekOptions,
      );

      const loaded: DailyPage[] = await Promise.all(
        candidates.map(async ({ page, day }) => ({
          ...page,
          day,
          content: (await vault.read(page.path)) ?? undefined,
        })),
      );
      // Una carga más nueva ya reemplazó esta: no pintar datos obsoletos.
      const isStale = (): boolean => disposed || myGeneration !== generation;
      if (isStale()) return;
      await renderGroups(
        content,
        selectWeekGroups(loaded, today, includeOverdue, weekOptions),
        component,
        isStale,
      );
    } catch (reason) {
      if (!disposed && myGeneration === generation) renderError(content, reason);
    }
  };

  const unsubscribes: Array<() => void> = [
    context.services.pages?.subscribe?.(() => void load()) ?? (() => {}),
  ];

  void load();

  return {
    element,
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      generation += 1;
      for (const unsubscribe of unsubscribes) unsubscribe();
      componentLifecycle.unload?.();
      content.replaceChildren();
      element.remove();
    },
  };
}
