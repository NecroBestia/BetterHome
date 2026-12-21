// Fachada de Vikunja: implementa el gateway canónico del dominio detectando
// el dialecto de API del servidor (v1, v2 o futuro compatible) y delegando en
// el adaptador correspondiente. La URL se respeta tal como se ingresó.

import type { DeviceSettings } from "../../domain/device-settings";
import {
  parseVikunjaServerAddress,
  vikunjaApiBase,
  type VikunjaBucket,
  type VikunjaProject,
  type VikunjaTask,
} from "../../domain/policies/vikunja";
import type {
  VikunjaGateway,
  VikunjaTaskDraft,
  VikunjaTaskPatch,
} from "../../domain/ports";
import { sortBuckets, type VikunjaApi, type VikunjaBucketsSnapshot } from "./api";
import { probeVikunjaApiFormat } from "./detect";
import {
  ObsidianRequestUrlTransport,
  VikunjaHttpSession,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
} from "./http";
import { VikunjaV1Api } from "./v1-api";
import { VikunjaV2Api } from "./v2-api";

export { ObsidianRequestUrlTransport };
export type { HttpRequest, HttpResponse, HttpTransport };

const BUCKET_CACHE_TTL_MS = 60_000;
/** Proyectos cuyos buckets se prefetchean a la vez (no saturar la red). */
const PREFETCH_CONCURRENCY = 2;

export class VikunjaClient implements VikunjaGateway {
  private readonly session: VikunjaHttpSession;
  private resolved: { key: string; promise: Promise<VikunjaApi> } | null = null;
  private readonly bucketCache = new Map<
    string,
    { at: number; promise: Promise<VikunjaBucketsSnapshot> }
  >();

  constructor(deps: {
    /** Preferencias frescas en cada llamada (el token puede cambiar). */
    settings: () => Pick<DeviceSettings, "vikunja">;
    transport?: HttpTransport;
  }) {
    this.session = new VikunjaHttpSession(deps);
  }

  configured(): boolean {
    return this.session.hasCredentials();
  }

  async testConnection(): Promise<boolean> {
    try {
      return await (await this.api()).testConnection();
    } catch {
      return false;
    }
  }

  async listProjects(): Promise<VikunjaProject[]> {
    return (await this.api()).listProjects();
  }

  async createProject(input: {
    title: string;
    description?: string;
    hexColor?: string | null;
  }): Promise<VikunjaProject> {
    return (await this.api()).createProject(input);
  }

  async listBuckets(projectId: string): Promise<VikunjaBucketsSnapshot> {
    return this.bucketSnapshot(projectId);
  }

  async prefetchBuckets(projectIds?: readonly string[]): Promise<void> {
    let ids = projectIds;
    if (!ids) {
      const projects = await this.listProjects();
      ids = projects.map((project) => String(project.id));
    }
    if (ids.length === 0) return;
    // Pool acotado: mejor esfuerzo, cada fallo se traga sin frenar al resto.
    const queue = [...ids];
    const worker = async (): Promise<void> => {
      for (;;) {
        const projectId = queue.shift();
        if (projectId === undefined) return;
        await Promise.allSettled([this.bucketSnapshot(projectId)]);
      }
    };
    const workers = Math.min(PREFETCH_CONCURRENCY, queue.length);
    await Promise.all(Array.from({ length: workers }, () => worker()));
  }

  async listBoard(projectId: string): Promise<{
    viewId: number | null;
    buckets: VikunjaBucket[];
    tasks: VikunjaTask[];
  }> {
    const api = await this.api();
    // Si hay un prefetch de buckets en curso/terminado para este proyecto,
    // esperarlo y fusionar sus columnas (incluye las vacías).
    const pendingCatalog = this.bucketCache.get(projectId);
    const board = await api.listBoard(projectId);
    if (!pendingCatalog) return board;
    const catalog = await pendingCatalog.promise.catch(() => null);
    if (!catalog) return board;
    const byId = new Map(board.buckets.map((bucket) => [bucket.id, bucket]));
    for (const bucket of catalog.buckets) {
      if (!byId.has(bucket.id)) byId.set(bucket.id, bucket);
    }
    return { ...board, buckets: sortBuckets([...byId.values()]) };
  }

  async moveTask(input: {
    projectId: string;
    viewId: number;
    taskId: string;
    bucketId: number;
  }): Promise<void> {
    await (await this.api()).moveTask(input);
  }

  async createTask(projectId: string, draft: VikunjaTaskDraft): Promise<VikunjaTask> {
    return (await this.api()).createTask(projectId, draft);
  }

  async updateTask(taskId: string, patch: VikunjaTaskPatch): Promise<void> {
    await (await this.api()).updateTask(taskId, patch);
  }

  async deleteTask(taskId: string): Promise<void> {
    await (await this.api()).deleteTask(taskId);
  }

  async createBucket(
    projectId: string,
    viewId: number,
    title: string,
    position?: number,
  ): Promise<VikunjaBucket> {
    const api = await this.api();
    const bucket = await api.createBucket(projectId, viewId, title, position);
    const cached = this.bucketCache.get(projectId);
    if (cached) {
      try {
        const snapshot = await cached.promise;
        const buckets = sortBuckets([
          ...snapshot.buckets.filter((item) => item.id !== bucket.id),
          bucket,
        ]);
        this.bucketCache.set(projectId, {
          at: Date.now(),
          promise: Promise.resolve({ ...snapshot, buckets }),
        });
      } catch {
        this.bucketCache.delete(projectId);
      }
    }
    return bucket;
  }

  private bucketSnapshot(projectId: string): Promise<VikunjaBucketsSnapshot> {
    const cached = this.bucketCache.get(projectId);
    if (cached && Date.now() - cached.at < BUCKET_CACHE_TTL_MS) return cached.promise;
    const promise = this.api().then((api) => api.listBuckets(projectId));
    const entry = { at: Date.now(), promise };
    this.bucketCache.set(projectId, entry);
    void promise.catch(() => {
      if (this.bucketCache.get(projectId) === entry) this.bucketCache.delete(projectId);
    });
    return promise;
  }

  private settingsKey(): string {
    const vikunja = this.session.settings();
    return JSON.stringify([
      vikunja.baseUrl,
      vikunja.apiToken,
      vikunja.cfAccessClientId,
      vikunja.cfAccessClientSecret,
    ]);
  }

  private api(): Promise<VikunjaApi> {
    const key = this.settingsKey();
    if (!this.resolved || this.resolved.key !== key) {
      this.bucketCache.clear();
      const promise = this.detectApi();
      const entry = { key, promise };
      this.resolved = entry;
      void promise.catch(() => {
        if (this.resolved === entry) this.resolved = null;
      });
    }
    return this.resolved.promise;
  }

  private async detectApi(): Promise<VikunjaApi> {
    const vikunja = this.session.settings();
    const address = parseVikunjaServerAddress(vikunja.baseUrl);
    if (!address || vikunja.apiToken.trim() === "") {
      throw new Error("Vikunja no configurado: falta la URL o el token de API.");
    }
    const versions: number[] = [];
    if (address.version !== null) versions.push(address.version);
    // Descubrimiento: si no hay versión explícita (o la indicada no responde),
    // prueba las versiones conocidas, la más nueva primero.
    for (const candidate of [2, 1]) {
      if (!versions.includes(candidate)) versions.push(candidate);
    }
    const tried: string[] = [];
    for (const version of versions) {
      const baseUrl = vikunjaApiBase(address.originPath, version);
      tried.push(baseUrl);
      const format = await probeVikunjaApiFormat(this.session, baseUrl);
      if (format === "v1") return new VikunjaV1Api(this.session, baseUrl);
      if (format === "v2") return new VikunjaV2Api(this.session, baseUrl);
    }
    throw new Error(
      `No se pudo detectar la API de Vikunja en ${address.originPath}. Probé: ${tried.join(", ")}. Revisá la URL y el token.`,
    );
  }
}
