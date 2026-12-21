// Predicados de filtro del tablero Vikunja (pura lógica de dominio, sin DOM).
// Extraídos de `presentation/widgets/tasks-vikunja.ts` (issue 015).

import type { VikunjaTask } from "./vikunja";

/** Fecha válida de vencimiento (YYYY-MM-DD) o null si es nula/centinela `0001-`. */
function dueDay(task: VikunjaTask): string | null {
  if (task.due_date === null || task.due_date.startsWith("0001-")) return null;
  return task.due_date.slice(0, 10);
}

/** Atrasada: pendiente y con vencimiento anterior a `today` (YYYY-MM-DD). */
export function isVikunjaTaskOverdue(task: VikunjaTask, today: string): boolean {
  if (task.done) return false;
  const due = dueDay(task);
  return due !== null && due < today;
}

/** Urgente: pendiente y con prioridad Vikunja >= 3. */
export function isVikunjaTaskUrgent(task: VikunjaTask): boolean {
  return !task.done && task.priority >= 3;
}

/** Cumple los filtros activos (urgente y/o atrasada); sin filtros, todo pasa. */
export function matchesVikunjaFilters(
  task: VikunjaTask,
  filters: { urgent?: boolean; overdue?: boolean },
  today: string,
): boolean {
  if (filters.urgent && !isVikunjaTaskUrgent(task)) return false;
  if (filters.overdue && !isVikunjaTaskOverdue(task, today)) return false;
  return true;
}
