// Parser de tareas locales (`Tasks.md`, formato necros-tasks / Dataview inline)
// y traducción a los campos de Vikunja. Dominio puro, sin Obsidian ni HTTP.

import type { TaskRow, TaskStatus } from "../model";

export interface LocalTask {
  taskId: string;
  title: string;
  status: TaskStatus;
  priority: TaskRow["priority"];
  scheduled: string | null;
  deadline: string | null;
  completed: string | null;
  done: boolean;
}

const STATUSES: readonly TaskStatus[] = ["To do", "Doing", "Ready", "Done"];
const FIELD_RE = /\[([a-z_]+)::\s*([^\]]*)\]/gi;
const TASK_LINE_RE = /^\s*[-*]\s+\[([ xX])\]\s*(.*)$/;

function fieldValue(fields: Map<string, string>, key: string): string | null {
  const value = fields.get(key);
  if (value === undefined) return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/**
 * Extrae las tareas de un `Tasks.md` local. Cada línea `- [ ]`/`- [x]` es una
 * tarea; los campos `[clave:: valor]` se quitan del título (que conserva el
 * orden del resto del texto) y se mapean a status/prioridad/fechas.
 */
export function parseLocalTasks(content: string, projectId?: string): LocalTask[] {
  const tasks: LocalTask[] = [];
  const lines = content.split(/\r?\n/);
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const match = TASK_LINE_RE.exec(line);
    if (!match) continue;
    const checked = match[1]!.toLowerCase() === "x";
    const body = match[2] ?? "";

    const fields = new Map<string, string>();
    let title = body.replace(FIELD_RE, (_all, key: string, value: string) => {
      fields.set(key.toLowerCase(), value);
      return " ";
    });
    title = title.replace(/\s+/g, " ").trim();
    if (title === "") continue;

    if (projectId !== undefined) {
      const declared = fieldValue(fields, "project_id");
      if (declared !== null && declared !== projectId) continue;
    }

    const rawStatus = fieldValue(fields, "task_status");
    // Un checkbox marcado siempre manda: evita `done: true` con status "Doing".
    const status: TaskStatus = checked
      ? "Done"
      : STATUSES.includes(rawStatus as TaskStatus)
        ? (rawStatus as TaskStatus)
        : "To do";
    const rawPriority = fieldValue(fields, "priority");
    const priority: TaskRow["priority"] =
      rawPriority === "low" || rawPriority === "high" || rawPriority === "medium"
        ? rawPriority
        : "medium";

    tasks.push({
      // Número de línea real (1-based) en el archivo, estable ante filtros.
      taskId: fieldValue(fields, "task_id") ?? `line-${index + 1}`,
      title,
      status,
      priority,
      scheduled: fieldValue(fields, "scheduled"),
      deadline: fieldValue(fields, "deadline"),
      completed: fieldValue(fields, "completed"),
      done: checked || status === "Done",
    });
  }
  return tasks;
}

/** Bucket de Vikunja destino para un estado local. */
export function vikunjaBucketForStatus(status: TaskStatus): string {
  if (status === "To do") return "Backlog";
  return status;
}

/** Prioridad local (low/medium/high) → prioridad numérica de Vikunja. */
export function vikunjaPriority(priority: TaskRow["priority"]): number {
  if (priority === "high") return 3;
  if (priority === "medium") return 2;
  return 1;
}

/** Fecha local (YYYY-MM-DD o ISO) → YYYY-MM-DD, o null si no es válida. */
export function localDateToIso(value: string | null): string | null {
  if (value === null) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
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
  return `${match[1]}-${match[2]}-${match[3]}`;
}
