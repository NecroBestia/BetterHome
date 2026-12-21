// Adaptador de la API v2 de Vikunja (REST/Huma, desde Vikunja 2.4).
// También sirve para versiones futuras que conserven este mismo dialecto.

import {
  parseVikunjaBuckets,
  parseVikunjaProjects,
  parseVikunjaTasks,
  type VikunjaBucket,
  type VikunjaProject,
  type VikunjaTask,
} from "../../domain/policies/vikunja";
import type { VikunjaTaskDraft, VikunjaTaskPatch } from "../../domain/ports";
import {
  extractItems,
  isRecord,
  isRecoverableBoardError,
  sortBuckets,
  toApiHexColor,
  type VikunjaApi,
  type VikunjaBoardSnapshot,
  type VikunjaBucketsSnapshot,
} from "./api";
import type { VikunjaHttpSession } from "./http";

const PAGINATION_PER_PAGE = 100;
const PAGINATION_MAX_PAGES = 50;
const MERGE_PATCH_HEADERS = { "Content-Type": "application/merge-patch+json" };

interface VikunjaView {
  id: number;
  view_kind: string;
  position: number;
}

export class VikunjaV2Api implements VikunjaApi {
  constructor(
    private readonly http: VikunjaHttpSession,
    private readonly baseUrl: string,
  ) {}

  async testConnection(): Promise<boolean> {
    try {
      // `/projects` exige JSON real: un 200 con HTML de Cloudflare Access no
      // cuenta como conexión válida. En v2 la lista viene en `{ items }`.
      const projects = await this.http.request(
        this.baseUrl,
        "GET",
        "/projects?page=1&per_page=1",
      );
      return Array.isArray(projects) || (isRecord(projects) && Array.isArray(projects.items));
    } catch {
      return false;
    }
  }

  async listProjects(): Promise<VikunjaProject[]> {
    return parseVikunjaProjects(await this.paginatedItems("/projects"));
  }

  async createProject(input: {
    title: string;
    description?: string;
    hexColor?: string | null;
  }): Promise<VikunjaProject> {
    const hexColor = toApiHexColor(input.hexColor);
    const json = await this.http.request(this.baseUrl, "POST", "/projects", {
      body: {
        title: input.title,
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(hexColor !== null ? { hex_color: hexColor } : {}),
      },
    });
    const [project] = parseVikunjaProjects([json]);
    if (!project) throw new Error("Vikunja devolvió un proyecto inválido al crearlo.");
    return project;
  }

  async listBuckets(projectId: string): Promise<VikunjaBucketsSnapshot> {
    const encoded = encodeURIComponent(projectId);
    const views = await this.paginatedItems(`/projects/${encoded}/views`);
    const viewId = this.kanbanViewId(views);
    if (viewId === null) return { viewId: null, buckets: [] };
    const raw = await this.paginatedItems(`/projects/${encoded}/views/${viewId}/buckets`);
    return {
      viewId,
      buckets: sortBuckets(parseVikunjaBuckets(raw)),
    };
  }

  async listBoard(projectId: string): Promise<VikunjaBoardSnapshot> {
    const encoded = encodeURIComponent(projectId);
    const views = await this.paginatedItems(`/projects/${encoded}/views`);
    const viewId = this.kanbanViewId(views);
    if (viewId !== null) {
      // Camino preferido v2: buckets (incluidos los vacíos) con sus tareas.
      const withBuckets = await this.boardFromBuckets(encoded, viewId);
      if (withBuckets) return withBuckets;
      // Fallback para tokens sin permiso de `buckets/tasks`: tareas con
      // `expand=buckets` + catálogo de buckets si el permiso está disponible.
      return this.boardFromProjectTasks(encoded, projectId, viewId);
    }
    // Sin vista Kanban: tareas del proyecto; caen en "Sin columna".
    const tasks = await this.paginatedItems(`/projects/${encoded}/tasks`);
    return { viewId, buckets: [], tasks: parseVikunjaTasks(tasks) };
  }

  async moveTask(input: {
    projectId: string;
    viewId: number;
    taskId: string;
    bucketId: number;
  }): Promise<void> {
    // En v2 la vista y el bucket salen de la URL; el body solo lleva task_id.
    await this.http.request(
      this.baseUrl,
      "PUT",
      `/projects/${encodeURIComponent(input.projectId)}/views/${input.viewId}/buckets/${input.bucketId}/tasks`,
      { body: { task_id: Number(input.taskId) } },
    );
  }

  async createTask(projectId: string, draft: VikunjaTaskDraft): Promise<VikunjaTask> {
    const json = await this.http.request(
      this.baseUrl,
      "POST",
      `/projects/${encodeURIComponent(projectId)}/tasks`,
      {
        body: {
          title: draft.title,
          project_id: Number(projectId),
          bucket_id: draft.bucketId,
          ...this.taskPayload(draft),
        },
      },
    );
    const [task] = parseVikunjaTasks([json]);
    if (!task) throw new Error("Vikunja devolvió una tarea inválida al crearla.");
    return task;
  }

  async updateTask(taskId: string, patch: VikunjaTaskPatch): Promise<void> {
    // v2 permite PATCH parcial (merge-patch): solo se envían los campos
    // presentes en el parche, sin leer ni reescribir el resto de la tarea.
    const body: Record<string, unknown> = {};
    if (patch.title !== undefined) body.title = patch.title;
    if (patch.description !== undefined) body.description = patch.description;
    if (patch.priority !== undefined) body.priority = patch.priority;
    if (patch.done !== undefined) body.done = patch.done;
    if (patch.dueDate !== undefined) {
      body.due_date =
        patch.dueDate === null
          ? "0001-01-01T00:00:00Z"
          : `${patch.dueDate}T12:00:00Z`;
    }
    if (Object.keys(body).length === 0) return;
    await this.http.request(this.baseUrl, "PATCH", `/tasks/${encodeURIComponent(taskId)}`, {
      body,
      headers: MERGE_PATCH_HEADERS,
    });
  }

  async deleteTask(taskId: string): Promise<void> {
    await this.http.request(this.baseUrl, "DELETE", `/tasks/${encodeURIComponent(taskId)}`);
  }

  async createBucket(
    projectId: string,
    viewId: number,
    title: string,
    position?: number,
  ): Promise<VikunjaBucket> {
    const json = await this.http.request(
      this.baseUrl,
      "POST",
      `/projects/${encodeURIComponent(projectId)}/views/${viewId}/buckets`,
      {
        body: {
          title,
          ...(position !== undefined ? { position } : {}),
        },
      },
    );
    const [bucket] = parseVikunjaBuckets([json]);
    if (!bucket) throw new Error("Vikunja devolvió un bucket inválido al crearlo.");
    return bucket;
  }

  /**
   * Traduce el parche de creación a los campos JSON de Vikunja. Mediodía UTC
   * evita que la fecha YYYY-MM-DD se corra un día en zonas UTC-negativas.
   */
  private taskPayload(patch: VikunjaTaskPatch): Record<string, unknown> {
    const payload: Record<string, unknown> = {};
    if (patch.title !== undefined) payload.title = patch.title;
    if (patch.description !== undefined) payload.description = patch.description;
    if (patch.priority !== undefined) payload.priority = patch.priority;
    if (patch.done !== undefined) payload.done = patch.done;
    // En create, dueDate null/undefined omite la fecha (no se limpia nada).
    if (patch.dueDate !== undefined && patch.dueDate !== null) {
      payload.due_date = `${patch.dueDate}T12:00:00Z`;
    }
    return payload;
  }

  /** Tablero desde `…/views/{view}/buckets/tasks` (incluye buckets vacíos). */
  private async boardFromBuckets(
    encoded: string,
    viewId: number,
  ): Promise<VikunjaBoardSnapshot | null> {
    const base = `/projects/${encoded}/views/${viewId}/buckets/tasks`;
    const buckets = new Map<number, VikunjaBucket>();
    const tasks = new Map<number, VikunjaTask>();
    try {
      for (let page = 1; page <= PAGINATION_MAX_PAGES; page += 1) {
        const { json } = await this.http.requestRaw(
          this.baseUrl,
          "GET",
          `${base}?page=${page}&per_page=${PAGINATION_PER_PAGE}`,
        );
        const items = extractItems(json);
        if (!items) return null;
        for (const entry of items) {
          if (!isRecord(entry)) continue;
          const [bucket] = parseVikunjaBuckets([entry]);
          if (!bucket) continue;
          if (!buckets.has(bucket.id)) buckets.set(bucket.id, bucket);
          if (!Array.isArray(entry.tasks)) continue;
          for (const task of parseVikunjaTasks(entry.tasks)) {
            if (!tasks.has(task.id)) tasks.set(task.id, { ...task, bucket_id: bucket.id });
          }
        }
        if (items.length === 0 || items.length < PAGINATION_PER_PAGE) break;
      }
    } catch (error) {
      if (isRecoverableBoardError(error)) return null;
      throw error;
    }
    return {
      viewId,
      buckets: sortBuckets([...buckets.values()]),
      tasks: [...tasks.values()],
    };
  }

  /** Fallback con `expand=buckets` + catálogo de columnas (incluye vacías). */
  private async boardFromProjectTasks(
    encoded: string,
    projectId: string,
    viewId: number,
  ): Promise<VikunjaBoardSnapshot> {
    const rawTasks = await this.paginatedItems(`/projects/${encoded}/tasks?expand=buckets`);
    const buckets = new Map<number, VikunjaBucket>();
    const bucketByTask = new Map<number, number>();
    for (const raw of rawTasks) {
      if (!isRecord(raw) || typeof raw.id !== "number") continue;
      if (!Array.isArray(raw.buckets)) continue;
      for (const entry of raw.buckets) {
        if (!isRecord(entry) || typeof entry.id !== "number") continue;
        if (typeof entry.project_view_id === "number" && entry.project_view_id !== viewId) {
          continue;
        }
        const [bucket] = parseVikunjaBuckets([entry]);
        if (!bucket) continue;
        if (!buckets.has(bucket.id)) buckets.set(bucket.id, bucket);
        bucketByTask.set(raw.id, bucket.id);
      }
    }
    try {
      const catalog = await this.listBuckets(projectId);
      for (const bucket of catalog.buckets) {
        if (!buckets.has(bucket.id)) buckets.set(bucket.id, bucket);
      }
    } catch (error) {
      if (!isRecoverableBoardError(error)) throw error;
    }
    const tasks = parseVikunjaTasks(rawTasks).map((task) => ({
      ...task,
      bucket_id: bucketByTask.get(task.id) ?? null,
    }));
    return {
      viewId,
      buckets: sortBuckets([...buckets.values()]),
      tasks,
    };
  }

  /**
   * GET paginado de listados v2 (`{ items, total, total_pages }`). También
   * acepta arrays planos por compatibilidad con transportes de prueba.
   */
  private async paginatedItems(path: string): Promise<unknown[]> {
    const results: unknown[] = [];
    const separator = path.includes("?") ? "&" : "?";
    for (let page = 1; page <= PAGINATION_MAX_PAGES; page += 1) {
      const { json } = await this.http.requestRaw(
        this.baseUrl,
        "GET",
        `${path}${separator}page=${page}&per_page=${PAGINATION_PER_PAGE}`,
      );
      const record = isRecord(json) ? json : null;
      const items = extractItems(json);
      if (!items) {
        if (page === 1) return [];
        break;
      }
      results.push(...items);
      const totalPages =
        record && typeof record.total_pages === "number" && Number.isFinite(record.total_pages)
          ? Math.floor(record.total_pages)
          : null;
      if (totalPages !== null) {
        if (page >= totalPages || items.length === 0) break;
        continue;
      }
      const total =
        record && typeof record.total === "number" && Number.isFinite(record.total)
          ? Math.floor(record.total)
          : null;
      if (total !== null) {
        if (results.length >= total || items.length === 0) break;
        continue;
      }
      if (items.length === 0 || items.length < PAGINATION_PER_PAGE) break;
    }
    return results;
  }

  /** Vista Kanban del proyecto (la de menor `position` si hay varias). */
  private kanbanViewId(raw: unknown): number | null {
    if (!Array.isArray(raw)) return null;
    const views: VikunjaView[] = [];
    for (const entry of raw) {
      if (!isRecord(entry)) continue;
      if (typeof entry.id !== "number" || entry.view_kind !== "kanban") continue;
      views.push({
        id: entry.id,
        view_kind: entry.view_kind,
        position: typeof entry.position === "number" ? entry.position : 0,
      });
    }
    views.sort((a, b) => a.position - b.position);
    return views[0]?.id ?? null;
  }
}
