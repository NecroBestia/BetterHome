// Opciones del accesorio Kanban compartidas por todas las fuentes (local y
// Vikunja). El tablero no debe comportarse distinto según de dónde salgan las
// tareas: estas políticas leen la config de forma uniforme.

import type { TaskInitialFilter } from "../model";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const DEFAULT_TASK_REFRESH_SECONDS = 30;
export const MIN_TASK_REFRESH_SECONDS = 5;
export const MAX_TASK_REFRESH_SECONDS = 3600;

export interface TaskWidgetOptions {
  initialFilter: TaskInitialFilter;
  hideCompleted: boolean;
  refreshSeconds: number;
  hiddenColumns: string[];
}

export function parseInitialFilter(value: unknown): TaskInitialFilter {
  return value === "urgent" || value === "overdue" ? value : "all";
}

export function parseTaskRefreshSeconds(value: unknown): number {
  const seconds =
    typeof value === "number" && Number.isFinite(value)
      ? value
      : DEFAULT_TASK_REFRESH_SECONDS;
  return Math.min(
    MAX_TASK_REFRESH_SECONDS,
    Math.max(MIN_TASK_REFRESH_SECONDS, Math.round(seconds)),
  );
}

export function parseHiddenColumns(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const titles: string[] = [];
  for (const raw of value) {
    if (typeof raw !== "string") continue;
    const title = raw.trim();
    if (title === "" || seen.has(title)) continue;
    seen.add(title);
    titles.push(title);
  }
  return titles;
}

export function parseTaskWidgetOptions(config: unknown): TaskWidgetOptions {
  const raw = isRecord(config) ? config : {};
  return {
    initialFilter: parseInitialFilter(raw.initialFilter),
    hideCompleted: raw.hideCompleted === true,
    refreshSeconds: parseTaskRefreshSeconds(raw.refreshSeconds),
    hiddenColumns: parseHiddenColumns(raw.hiddenColumns),
  };
}
