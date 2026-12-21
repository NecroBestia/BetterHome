// Política de tareas de la semana: dominio puro, sin Obsidian ni DOM.
import type { VaultPage } from "../model";

/** Una tarea leída de una diaria. */
export interface DailyTask {
  text: string;
  done: boolean;
}

/** Día de la semana con sus tareas pendientes. */
export interface WeekGroup {
  day: string;
  tasks: DailyTask[];
}

/**
 * Página de diaria. El catálogo aporta los campos de `VaultPage`; el contenido
 * de la nota puede viajar ya cargado en `content` (o en `frontmatter.content`).
 */
export type DailyPage = VaultPage & { content?: string };

const CHECKBOX = /^\s*-\s+\[([ xX])\]\s*(.*?)\s*$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/** Parsea `- [ ]` / `- [x]` preservando el texto (links y formato inclusive). */
export function parseDailyTasks(content: string): DailyTask[] {
  const tasks: DailyTask[] = [];
  if (typeof content !== "string") return tasks;
  for (const line of content.split(/\r?\n/)) {
    const match = CHECKBOX.exec(line);
    if (!match) continue;
    tasks.push({ text: match[2]!, done: match[1]!.toLowerCase() === "x" });
  }
  return tasks;
}

/** Fecha YYYY-MM-DD válida en UTC, o null. Rechaza 2026-13-99 y derivados. */
function parseDay(value: string | null | undefined): Date | null {
  if (typeof value !== "string") return null;
  const match = DAY.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

function toDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function readContent(page: DailyPage): string | null {
  if (typeof page.content === "string" && page.content.length > 0) return page.content;
  const frontmatter = page.frontmatter;
  if (frontmatter) {
    for (const key of ["content", "tasks", "body", "text"]) {
      const value = frontmatter[key];
      if (typeof value === "string" && value.length > 0) return value;
    }
  }
  return null;
}

function dayOf(page: DailyPage): string | null {
  if (typeof page.day === "string" && DAY.test(page.day)) return page.day;
  if (typeof page.basename === "string" && DAY.test(page.basename)) return page.basename;
  return null;
}

/** Día en que empieza la semana para la vista semanal. */
export type WeekStart = "monday" | "sunday";

export interface WeekOptions {
  weekStart?: WeekStart;
  includeWeekend?: boolean;
}

/** Días YYYY-MM-DD de la semana de `today` según inicio y fin de semana. */
export function weekDaysFor(today: string, options: WeekOptions = {}): string[] {
  const todayDate = parseDay(today);
  if (!todayDate) return [];
  // getUTCDay: 0=domingo, 1=lunes.
  const startDay = options.weekStart === "sunday" ? 0 : 1;
  const daysSinceStart = (todayDate.getUTCDay() - startDay + 7) % 7;
  const start = todayDate.getTime() - daysSinceStart * MS_PER_DAY;
  const count = options.includeWeekend === false ? 5 : 7;
  return Array.from({ length: count }, (_, offset) =>
    toDay(new Date(start + offset * MS_PER_DAY)),
  );
}

/**
 * Tareas pendientes de las diarias de la semana de `today`, agrupadas por día.
 * Los días sin pendientes y las fechas inválidas se omiten.
 */
export function selectWeekGroups(
  pages: readonly DailyPage[],
  today: string,
  includeOverdue = false,
  options: WeekOptions = {},
): WeekGroup[] {
  const week = weekDaysFor(today, options);
  if (week.length === 0) return [];
  const inWeek = new Set(week);
  const tasksByDay = new Map<string, DailyTask[]>();

  for (const page of pages) {
    const day = dayOf(page);
    if (!day || !parseDay(day)) continue;
    const overdue = includeOverdue && day < today;
    if (!inWeek.has(day) && !overdue) continue;
    const content = readContent(page);
    if (content === null) continue;
    const pending = parseDailyTasks(content).filter((task) => !task.done);
    if (pending.length === 0) continue;
    const accumulated = tasksByDay.get(day);
    if (accumulated) accumulated.push(...pending);
    else tasksByDay.set(day, pending);
  }

  const overdueDays = includeOverdue
    ? [...tasksByDay.keys()].filter((day) => day < today)
    : [];
  const days = [...new Set([...week, ...overdueDays])].sort();

  return days
    .filter((day) => tasksByDay.has(day))
    .map((day) => ({ day, tasks: tasksByDay.get(day)! }));
}
