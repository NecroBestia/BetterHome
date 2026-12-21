// TDA de comunicación con Vikunja: el plugin habla siempre este contrato
// canónico (modelos del dominio) y cada dialecto de API lo implementa.
// v1 (arrays + verbos invertidos), v2+ (REST/Huma) y futuros adaptadores.

import type { VikunjaTaskDraft, VikunjaTaskPatch } from "../../domain/ports";
import {
  normalizeVikunjaColor,
  type VikunjaBucket,
  type VikunjaProject,
  type VikunjaTask,
} from "../../domain/policies/vikunja";

/** Convierte el color canónico (`#rrggbb`) al `hex_color` de Vikunja (sin `#`). */
export function toApiHexColor(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const normalized = normalizeVikunjaColor(raw);
  return normalized ? normalized.slice(1) : null;
}

export interface VikunjaBoardSnapshot {
  viewId: number | null;
  buckets: VikunjaBucket[];
  tasks: VikunjaTask[];
}

export interface VikunjaBucketsSnapshot {
  viewId: number | null;
  buckets: VikunjaBucket[];
}

/** Dialecto concreto de la API: implementa el TDA sobre una base `/api/vN`. */
export interface VikunjaApi {
  testConnection(): Promise<boolean>;
  listProjects(): Promise<VikunjaProject[]>;
  createProject(input: {
    title: string;
    description?: string;
    hexColor?: string | null;
  }): Promise<VikunjaProject>;
  listBuckets(projectId: string): Promise<VikunjaBucketsSnapshot>;
  listBoard(projectId: string): Promise<VikunjaBoardSnapshot>;
  moveTask(input: {
    projectId: string;
    viewId: number;
    taskId: string;
    bucketId: number;
  }): Promise<void>;
  createTask(projectId: string, draft: VikunjaTaskDraft): Promise<VikunjaTask>;
  updateTask(taskId: string, patch: VikunjaTaskPatch): Promise<void>;
  deleteTask(taskId: string): Promise<void>;
  createBucket(
    projectId: string,
    viewId: number,
    title: string,
    position?: number,
  ): Promise<VikunjaBucket>;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function sortBuckets(buckets: VikunjaBucket[]): VikunjaBucket[] {
  return buckets.sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
}

/** Error de permisos/endpoint no disponible: en v2 un token sin scope da 401. */
export function isRecoverableBoardError(error: unknown): boolean {
  return error instanceof Error && /^Vikunja (400|401|403)\b/.test(error.message);
}

/** Extrae la lista de un envelope v2 (`{ items }`) o de un array v1. */
export function extractItems(json: unknown): unknown[] | null {
  if (Array.isArray(json)) return json;
  if (isRecord(json) && Array.isArray(json.items)) return json.items;
  return null;
}
