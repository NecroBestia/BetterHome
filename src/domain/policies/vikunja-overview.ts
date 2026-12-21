// Filas de las vistas "hoy" y "global" del tablero Vikunja (dominio puro).
// Extraído de `presentation/widgets/tasks-vikunja.ts` (issue 015).

import type { VikunjaBucket, VikunjaProject, VikunjaTask } from "./vikunja";
import { matchesVikunjaFilters } from "./vikunja-filters";

export interface VikunjaOverviewRow {
  project: VikunjaProject;
  task: VikunjaTask;
  bucketTitle: string;
}

export type VikunjaOverviewViewMode = "today" | "global";

function dueDay(task: VikunjaTask): string | null {
  if (task.due_date === null || task.due_date.startsWith("0001-")) return null;
  return task.due_date.slice(0, 10);
}

/** Aplana los tableros de todos los proyectos en filas con el título de la columna. */
export function buildVikunjaOverviewRows(
  boards: readonly {
    project: VikunjaProject;
    board: { buckets: readonly VikunjaBucket[]; tasks: readonly VikunjaTask[] };
  }[],
): VikunjaOverviewRow[] {
  const rows: VikunjaOverviewRow[] = [];
  for (const { project, board } of boards) {
    const bucketTitles = new Map(board.buckets.map((bucket) => [bucket.id, bucket.title]));
    for (const task of board.tasks) {
      rows.push({
        project,
        task,
        bucketTitle: task.bucket_id === null ? "" : bucketTitles.get(task.bucket_id) ?? "",
      });
    }
  }
  return rows;
}

/**
 * Filtra (completadas, vista de hoy, filtros urgente/atrasada) y ordena por
 * vencimiento (sin fecha al final), proyecto y título.
 */
export function selectVikunjaOverviewRows(
  rows: readonly VikunjaOverviewRow[],
  options: {
    hideCompleted: boolean;
    viewMode: VikunjaOverviewViewMode;
    filters?: { urgent?: boolean; overdue?: boolean };
    today: string;
  },
): VikunjaOverviewRow[] {
  return rows
    .filter(({ task }) => {
      if (options.hideCompleted && task.done) return false;
      if (options.viewMode === "global") return true;
      const due = dueDay(task);
      return !task.done && due !== null && due <= options.today;
    })
    .filter(({ task }) => matchesVikunjaFilters(task, options.filters ?? {}, options.today))
    .sort((a, b) => {
      const dueA = dueDay(a.task) ?? "9999";
      const dueB = dueDay(b.task) ?? "9999";
      return (
        dueA.localeCompare(dueB) ||
        a.project.title.localeCompare(b.project.title) ||
        a.task.title.localeCompare(b.task.title)
      );
    });
}
