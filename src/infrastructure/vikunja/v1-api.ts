// Adaptador de la API v1 de Vikunja (legacy): arrays planos, paginación por
// headers y verbos invertidos (PUT crea, POST actualiza). Traduce todo al
// contrato canónico `VikunjaApi` para que el plugin no dependa del dialecto.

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
  sortBuckets,
  toApiHexColor,
  type VikunjaApi,
  type VikunjaBoardSnapshot,
  type VikunjaBucketsSnapshot,
} from "./api";
import type { VikunjaHttpSession } from "./http";

const PAGINATION_PER_PAGE = 100;
const PAGINATION_MAX_PAGES = 50;

interface VikunjaView {
  id: number;
  view_kind: string;
  position: number;
}

export class VikunjaV1Api implements VikunjaApi {
  constructor(
    private readonly http: VikunjaHttpSession,
    private readonly baseUrl: string,
  ) {}

  async testConnection(): Promise<boolean> {
    try {
      const projects = await this.http.request(this.baseUrl, "GET", "/projects");
      return Array.isArray(projects);
    } catch {
      return false;
    }
  }

  async listProjects(): Promise<VikunjaProject[]> {
    return parseVikunjaProjects(await this.paginatedArray("/projects"));
  }

  async createProject(input: {
    title: string;
    description?: string;
    hexColor?: string | null;
  }): Promise<VikunjaProject> {
    const hexColor = toApiHexColor(input.hexColor);
    const json = await this.http.request(this.baseUrl, "PUT", "/projects", {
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
    const views = await this.http.request(this.baseUrl, "GET", `/projects/${encoded}/views`);
    const viewId = this.kanbanViewId(extractItems(views) ?? views);
    if (viewId === null) return { viewId: null, buckets: [] };
    const raw = await this.paginatedArray(`/projects/${encoded}/views/${viewId}/buckets`);
    return { viewId, buckets: sortBuckets(parseVikunjaBuckets(raw)) };
  }

  async listBoard(projectId: string): Promise<VikunjaBoardSnapshot> {
    const encoded = encodeURIComponent(projectId);
    const views = await this.http.request(this.baseUrl, "GET", `/projects/${encoded}/views`);
    const viewId = this.kanbanViewId(extractItems(views) ?? views);
    if (viewId !== null) {
      // En v1 el endpoint de tareas de la vista Kanban devuelve los buckets
      // con sus tareas anidadas.
      const base = `/projects/${encoded}/views/${viewId}/tasks`;
      const first = await this.http.requestRaw(
        this.baseUrl,
        "GET",
        `${base}?page=1&per_page=${PAGINATION_PER_PAGE}`,
      );
      if (Array.isArray(first.json)) {
        const total = this.totalPages(first.headers);
        const pages: unknown[][] = [first.json];
        if (total !== null && total > 1) {
          for (let page = 2; page <= Math.min(total, PAGINATION_MAX_PAGES); page += 1) {
            const next = await this.http.request(
              this.baseUrl,
              "GET",
              `${base}?page=${page}&per_page=${PAGINATION_PER_PAGE}`,
            );
            if (!Array.isArray(next) || next.length === 0) break;
            pages.push(next);
          }
        }
        const buckets = new Map<number, VikunjaBucket>();
        const tasks = new Map<number, VikunjaTask>();
        for (const raw of pages) {
          for (const bucket of parseVikunjaBuckets(raw)) {
            if (!buckets.has(bucket.id)) buckets.set(bucket.id, bucket);
          }
          for (const entry of raw) {
            if (!isRecord(entry)) continue;
            const nested = entry.tasks;
            if (!Array.isArray(nested)) continue;
            for (const task of parseVikunjaTasks(nested)) {
              if (!tasks.has(task.id)) tasks.set(task.id, task);
            }
          }
        }
        // Enriquece con buckets vacíos si el catálogo está disponible.
        try {
          const catalog = await this.listBuckets(projectId);
          for (const bucket of catalog.buckets) {
            if (!buckets.has(bucket.id)) buckets.set(bucket.id, bucket);
          }
        } catch {
          // El endpoint de buckets puede no estar permitido; seguimos.
        }
        return {
          viewId,
          buckets: sortBuckets([...buckets.values()]),
          tasks: [...tasks.values()],
        };
      }
    }
    const tasks = await this.paginatedArray(`/projects/${encoded}/tasks`);
    return { viewId, buckets: [], tasks: parseVikunjaTasks(tasks) };
  }

  async moveTask(input: {
    projectId: string;
    viewId: number;
    taskId: string;
    bucketId: number;
  }): Promise<void> {
    await this.http.request(
      this.baseUrl,
      "POST",
      `/projects/${encodeURIComponent(input.projectId)}/views/${input.viewId}/buckets/${input.bucketId}/tasks`,
      {
        body: {
          task_id: Number(input.taskId),
          bucket_id: input.bucketId,
          project_view_id: input.viewId,
        },
      },
    );
  }

  async createTask(projectId: string, draft: VikunjaTaskDraft): Promise<VikunjaTask> {
    const json = await this.http.request(
      this.baseUrl,
      "PUT",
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
    // v1 no tiene PATCH parcial: se lee la tarea, se fusiona el parche y se
    // reemplaza el recurso completo con POST.
    const encoded = encodeURIComponent(taskId);
    const existing = await this.http.request(this.baseUrl, "GET", `/tasks/${encoded}`);
    if (!isRecord(existing)) {
      throw new Error("Vikunja devolvió una tarea inválida al actualizarla.");
    }
    const body: Record<string, unknown> = { ...existing };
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
    await this.http.request(this.baseUrl, "POST", `/tasks/${encoded}`, { body });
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
      "PUT",
      `/projects/${encodeURIComponent(projectId)}/views/${viewId}/buckets`,
      {
        body: {
          title,
          project_view_id: viewId,
          ...(position !== undefined ? { position } : {}),
        },
      },
    );
    const [bucket] = parseVikunjaBuckets([json]);
    if (!bucket) throw new Error("Vikunja devolvió un bucket inválido al crearlo.");
    return bucket;
  }

  private taskPayload(patch: VikunjaTaskPatch): Record<string, unknown> {
    const payload: Record<string, unknown> = {};
    if (patch.title !== undefined) payload.title = patch.title;
    if (patch.description !== undefined) payload.description = patch.description;
    if (patch.priority !== undefined) payload.priority = patch.priority;
    if (patch.done !== undefined) payload.done = patch.done;
    if (patch.dueDate !== undefined && patch.dueDate !== null) {
      payload.due_date = `${patch.dueDate}T12:00:00Z`;
    }
    return payload;
  }

  /** GET paginado v1: array JSON + header `x-pagination-total-pages`. */
  private async paginatedArray(path: string): Promise<unknown[]> {
    const results: unknown[] = [];
    const separator = path.includes("?") ? "&" : "?";
    let total: number | null = null;
    for (let page = 1; page <= PAGINATION_MAX_PAGES; page += 1) {
      const { json, headers } = await this.http.requestRaw(
        this.baseUrl,
        "GET",
        `${path}${separator}page=${page}&per_page=${PAGINATION_PER_PAGE}`,
      );
      const items = extractItems(json);
      if (!items) {
        if (page === 1) return [];
        break;
      }
      results.push(...items);
      if (total === null) total = this.totalPages(headers);
      if (total !== null) {
        if (page >= total) break;
        continue;
      }
      if (items.length === 0 || items.length < PAGINATION_PER_PAGE) break;
    }
    return results;
  }

  private totalPages(headers: Record<string, string>): number | null {
    for (const [key, value] of Object.entries(headers)) {
      if (key.toLowerCase() !== "x-pagination-total-pages") continue;
      const parsed = Number(value);
      if (!Number.isFinite(parsed) || parsed < 1) return null;
      return Math.floor(parsed);
    }
    return null;
  }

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
