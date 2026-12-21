// Mapeo Vikunja → modelos del tablero. Dominio puro: sin HTTP ni Obsidian.
// La API de Vikunja (v1) expone proyectos, tareas y buckets (columnas
// Kanban). Aquí solo se traducen sus DTOs a `TaskColumn`/`TaskRow` y se
// parsean defensivamente las respuestas.

import type { TaskColumn, TaskRow, TaskStatus } from "../model";
import type { VikunjaTaskDraft, VikunjaTaskPatch } from "../ports";

export interface VikunjaProject {
  id: number;
  title: string;
  /** Color del proyecto en Vikunja (`#rrggbb`) o null si no tiene/válido. */
  hexColor: string | null;
}

export interface VikunjaBucket {
  id: number;
  title: string;
  position: number;
}

export interface VikunjaTask {
  id: number;
  project_id: number;
  bucket_id: number | null;
  title: string;
  description: string;
  done: boolean;
  priority: number;
  due_date: string | null;
  created: string;
  updated: string;
  position: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function stringOr(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

/**
 * Normaliza `hex_color` de Vikunja a `#rrggbb` minúsculas. Acepta 3 o 6
 * dígitos hexadecimales con `#` opcional; cualquier otra cosa (incluidas
 * cadenas CSS arbitrarias) devuelve null para evitar inyección en estilos.
 */
export function normalizeVikunjaColor(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const hex = trimmed.startsWith("#") ? trimmed.slice(1) : trimmed;
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    const [r, g, b] = hex.toLowerCase();
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(hex)) return `#${hex.toLowerCase()}`;
  return null;
}

export function parseVikunjaProjects(raw: unknown): VikunjaProject[] {
  if (!Array.isArray(raw)) return [];
  const projects: VikunjaProject[] = [];
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.id !== "number") continue;
    const title = stringOr(entry.title).trim();
    if (title !== "") {
      projects.push({
        id: entry.id,
        title,
        hexColor: normalizeVikunjaColor(entry.hex_color),
      });
    }
  }
  return projects;
}

export function parseVikunjaBuckets(raw: unknown): VikunjaBucket[] {
  if (!Array.isArray(raw)) return [];
  const buckets: VikunjaBucket[] = [];
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.id !== "number") continue;
    const title = stringOr(entry.title).trim();
    if (title !== "") {
      buckets.push({ id: entry.id, title, position: numberOr(entry.position, 0) });
    }
  }
  return buckets.sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
}

export function parseVikunjaTasks(raw: unknown): VikunjaTask[] {
  if (!Array.isArray(raw)) return [];
  const tasks: VikunjaTask[] = [];
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.id !== "number") continue;
    tasks.push({
      id: entry.id,
      project_id: numberOr(entry.project_id, 0),
      bucket_id: typeof entry.bucket_id === "number" ? entry.bucket_id : null,
      title: stringOr(entry.title),
      description: stringOr(entry.description),
      done: entry.done === true,
      priority: numberOr(entry.priority, 0),
      // Vikunja usa "0001-01-01T00:00:00Z" como "sin fecha".
      due_date:
        typeof entry.due_date === "string" &&
        entry.due_date !== "" &&
        !entry.due_date.startsWith("0001-")
          ? entry.due_date
          : null,
      created: stringOr(entry.created),
      updated: stringOr(entry.updated),
      position: numberOr(entry.position, 0),
    });
  }
  return tasks;
}

const NEGATED_DONE =
  /\b(not|no|sin|por|para)\s+(done|complet\w*|terminad\w*|hech[oa]s?|realizad\w*|finished|terminar|finalizar|hacer)\b/;
const INCOMPLETE_TITLE =
  /\b(incomplete|incompleto|incompleta|incompletos|incompletas|undone|unfinished)\b/;
const DONE_TITLE =
  /\b(done|complete|completed|finished|terminated|complet(?:ad[oa]s?|[oa]s?)|termin(?:ad[oa]s?|ated)|hech[oa]s?|realizad[oa]s?)\b/;

/** Estado del tablero a partir del título del bucket; `done` manda. */
export function statusFromBucket(title: string, done: boolean): TaskStatus {
  if (done) return "Done";
  const normalized = title
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (NEGATED_DONE.test(normalized) || INCOMPLETE_TITLE.test(normalized)) {
    return "To do";
  }
  if (DONE_TITLE.test(normalized)) return "Done";
  if (/doing|progress|en curso|en progreso|progreso|haciendo/.test(normalized)) return "Doing";
  if (/ready|listo|preparad|review|revis/.test(normalized)) return "Ready";
  return "To do";
}

/** Vikunja: 0 sin prioridad, 1 baja, 2 media, 3 alta, 4 urgente, 5 inmediata. */
export function priorityFromVikunja(priority: number): TaskRow["priority"] {
  if (priority >= 3) return "high";
  if (priority >= 2) return "medium";
  return "low";
}

function dateOnly(iso: string | null): string | null {
  return iso ? iso.slice(0, 10) : null;
}

export function taskRowFromVikunja(task: VikunjaTask, bucketTitle: string): TaskRow {
  return {
    task_id: String(task.id),
    project_id: String(task.project_id),
    title: task.title,
    task_status: statusFromBucket(bucketTitle, task.done),
    priority: priorityFromVikunja(task.priority),
    scheduled: null,
    deadline: dateOnly(task.due_date),
    completed: task.done ? dateOnly(task.updated) : null,
  };
}

/**
 * Columnas por bucket (orden de `position`); las tareas sin bucket válido
 * caen en una columna final "Sin columna". Filas ordenadas por `position`.
 */
export function boardFromVikunja(
  buckets: readonly VikunjaBucket[],
  tasks: readonly VikunjaTask[],
): TaskColumn[] {
  const columns: TaskColumn[] = buckets.map((bucket) => ({
    status: statusFromBucket(bucket.title, false),
    label: bucket.title,
    rows: [],
  }));
  const byBucket = new Map(buckets.map((bucket, index) => [bucket.id, index]));
  const orphan: TaskRow[] = [];
  const sorted = [...tasks].sort((a, b) => a.position - b.position || a.id - b.id);
  for (const task of sorted) {
    const index = task.bucket_id === null ? undefined : byBucket.get(task.bucket_id);
    if (index === undefined) {
      orphan.push(taskRowFromVikunja(task, ""));
    } else {
      columns[index]!.rows.push(taskRowFromVikunja(task, buckets[index]!.title));
    }
  }
  if (orphan.length > 0) {
    columns.push({ status: "To do", label: "Sin columna", rows: orphan });
  }
  return columns;
}

/** Cambio local pendiente de sincronizar con Vikunja (cola offline). */
export type VikunjaPendingOp =
  | {
      id: string;
      projectId: number;
      type: "create";
      tempId: number;
      draft: VikunjaTaskDraft;
    }
  | {
      id: string;
      projectId: number;
      type: "update";
      taskId: number;
      patch: VikunjaTaskPatch;
    }
  | {
      id: string;
      projectId: number;
      type: "move";
      taskId: number;
      viewId: number;
      bucketId: number;
    }
  | { id: string; projectId: number; type: "delete"; taskId: number };

function dueIso(date: string | null | undefined): string | null {
  // Mediodía UTC: evita que la fecha se corra un día en zonas UTC-negativas
  // (Vikunja interpreta la fecha en la zona del usuario).
  return date ? `${date}T12:00:00Z` : null;
}

/** Aplica un parche local sobre una tarea (misma semántica que el cliente). */
export function applyTaskPatch(task: VikunjaTask, patch: VikunjaTaskPatch): VikunjaTask {
  return {
    ...task,
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
    ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
    ...(patch.done !== undefined ? { done: patch.done } : {}),
    ...(patch.dueDate !== undefined ? { due_date: dueIso(patch.dueDate) } : {}),
  };
}

/**
 * Reemplaza los cambios pendientes de un mismo recurso (coalescing): así la
 * cola no crece con cada edición y el orden de aplicación es predecible.
 */
export function enqueuePendingOp(
  ops: readonly VikunjaPendingOp[],
  op: VikunjaPendingOp,
  locked?: ReadonlySet<string>,
): VikunjaPendingOp[] {
  const isLocked = (candidate: VikunjaPendingOp): boolean =>
    locked !== undefined && locked.has(candidate.id);

  if (op.type === "create") return [...ops, op];
  if (op.type === "update") {
    const createIndex = ops.findIndex(
      (candidate) =>
        candidate.type === "create" &&
        candidate.tempId === op.taskId &&
        !isLocked(candidate),
    );
    if (createIndex >= 0) {
      const create = ops[createIndex] as Extract<VikunjaPendingOp, { type: "create" }>;
      const merged = { ...create.draft, ...op.patch, title: op.patch.title ?? create.draft.title };
      return ops.map((candidate, index) =>
        index === createIndex ? { ...create, draft: merged } : candidate,
      );
    }
    const existing = ops.find(
      (candidate) =>
        candidate.type === "update" &&
        candidate.taskId === op.taskId &&
        !isLocked(candidate),
    );
    if (existing) {
      return ops.map((candidate) =>
        candidate === existing
          ? { ...(candidate as Extract<VikunjaPendingOp, { type: "update" }>), patch: { ...(candidate as Extract<VikunjaPendingOp, { type: "update" }>).patch, ...op.patch } }
          : candidate,
      );
    }
    return [...ops, op];
  }
  if (op.type === "move") {
    const createIndex = ops.findIndex(
      (candidate) =>
        candidate.type === "create" &&
        candidate.tempId === op.taskId &&
        !isLocked(candidate),
    );
    if (createIndex >= 0) {
      const create = ops[createIndex] as Extract<VikunjaPendingOp, { type: "create" }>;
      return ops.map((candidate, index) =>
        index === createIndex ? { ...create, draft: { ...create.draft, bucketId: op.bucketId } } : candidate,
      );
    }
    const existing = ops.find(
      (candidate) =>
        candidate.type === "move" &&
        candidate.taskId === op.taskId &&
        !isLocked(candidate),
    );
    if (existing) {
      return ops.map((candidate) =>
        candidate === existing ? { ...(candidate as Extract<VikunjaPendingOp, { type: "move" }>), bucketId: op.bucketId } : candidate,
      );
    }
    return [...ops, op];
  }
  // delete: solo se eliminan/filtran operaciones desbloqueadas. Si hay una
  // operación bloqueada que matchea, se conserva y se agrega el delete.
  const matchesCreate = (candidate: VikunjaPendingOp): boolean =>
    candidate.type === "create" && candidate.tempId === op.taskId;
  const matchesUpdateOrMove = (candidate: VikunjaPendingOp): boolean =>
    (candidate.type === "update" || candidate.type === "move") &&
    candidate.taskId === op.taskId;
  const hasLockedMatch = ops.some(
    (candidate) => isLocked(candidate) && (matchesCreate(candidate) || matchesUpdateOrMove(candidate)),
  );
  const hasUnlockedCreate = ops.some(
    (candidate) => !isLocked(candidate) && matchesCreate(candidate),
  );
  const filtered = ops.filter(
    (candidate) =>
      isLocked(candidate) || (!matchesCreate(candidate) && !matchesUpdateOrMove(candidate)),
  );
  if (hasLockedMatch || !hasUnlockedCreate) return [...filtered, op];
  return filtered;
}

/** Aplica la cola pendiente sobre las tareas (estado optimista local). */
export function applyPendingOps(
  tasks: readonly VikunjaTask[],
  ops: readonly VikunjaPendingOp[],
): VikunjaTask[] {
  let next = tasks.map((task) => ({ ...task }));
  let createdSeq = 0;
  for (const op of ops) {
    if (op.type === "create") {
      next.push({
        id: op.tempId,
        project_id: op.projectId,
        bucket_id: op.draft.bucketId,
        title: op.draft.title,
        description: op.draft.description ?? "",
        done: op.draft.done ?? false,
        priority: op.draft.priority ?? 0,
        due_date: dueIso(op.draft.dueDate),
        created: "",
        updated: "",
        // Posiciones crecientes tras las tareas reales: conserva el orden de
        // creación aunque los tempId sean negativos y decrecientes.
        position: Number.MAX_SAFE_INTEGER - 1_000_000 + createdSeq++,
      });
    } else if (op.type === "update") {
      next = next.map((task) => (task.id === op.taskId ? applyTaskPatch(task, op.patch) : task));
    } else if (op.type === "move") {
      next = next.map((task) =>
        task.id === op.taskId ? { ...task, bucket_id: op.bucketId } : task,
      );
    } else {
      next = next.filter((task) => task.id !== op.taskId);
    }
  }
  return next;
}

export interface ProjectProgress {
  total: number;
  done: number;
  /** Porcentaje entero 0-100. */
  percent: number;
  /** Tareas abiertas con vencimiento anterior a hoy. */
  overdue: number;
  /** Próximo vencimiento (YYYY-MM-DD) entre tareas abiertas, o null. */
  nextDue: string | null;
}

function validDue(task: VikunjaTask): string | null {
  if (task.done || task.due_date === null || task.due_date.startsWith("0001-")) return null;
  return task.due_date.slice(0, 10);
}

/** Fecha YYYY-MM-DD del calendario local (mismos getters que SystemClock.today). */
function localToday(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Avance de un proyecto a partir de sus tareas; `today` es YYYY-MM-DD. */
export function projectProgress(
  tasks: readonly VikunjaTask[],
  today: string = localToday(),
): ProjectProgress {
  const total = tasks.length;
  const done = tasks.filter((task) => task.done).length;
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  let overdue = 0;
  let nextDue: string | null = null;
  for (const task of tasks) {
    const due = validDue(task);
    if (due === null) continue;
    if (due < today) overdue += 1;
    if (nextDue === null || due < nextDue) nextDue = due;
  }
  return { total, done, percent, overdue, nextDue };
}

/** Quita espacios y slashes finales; respeta la URL tal como se ingresó. */
export function normalizeVikunjaBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "");
}

export interface VikunjaServerAddress {
  /** Origen + subpath sin el sufijo `/api/vN`. */
  originPath: string;
  /** Versión explícita en el path (`/api/vN`), o null si no se indicó. */
  version: number | null;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Esquema seguro para enviar credenciales: `https://` en cualquier host, o
 * `http://` solo en loopback (self-hosted local). `http://` en cualquier otro
 * host —incluidas redes privadas— enviaría el token en claro, y una URL sin
 * esquema no es absoluta. La comparación es por hostname exacto: `localhost.evil.com`
 * no es loopback.
 */
function hasSecureScheme(base: string): boolean {
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    return false;
  }
  if (url.protocol === "https:") return url.hostname !== "";
  if (url.protocol === "http:") return LOOPBACK_HOSTS.has(url.hostname);
  return false;
}

/**
 * Separa la URL ingresada en origen y versión explícita de API. No reescribe
 * la versión: el cliente prueba la indicada y detecta el formato por `/info`.
 * Devuelve `null` si la URL no es absoluta o no tiene esquema seguro
 * (ver `hasSecureScheme`).
 */
export function parseVikunjaServerAddress(raw: string): VikunjaServerAddress | null {
  const base = normalizeVikunjaBaseUrl(raw);
  if (base === "" || !hasSecureScheme(base)) return null;
  const match = /^(.*?)\/api\/v(\d+)$/i.exec(base);
  if (!match) return { originPath: base, version: null };
  const originPath = (match[1] ?? "").replace(/\/+$/, "");
  if (originPath === "") return null;
  const version = Number(match[2]);
  if (!Number.isInteger(version) || version <= 0) return null;
  return { originPath, version };
}

/** Construye la base concreta de una versión de API sobre el origen. */
export function vikunjaApiBase(originPath: string, version: number): string {
  return `${originPath.replace(/\/+$/, "")}/api/v${version}`;
}
