// Caché offline-first de Vikunja en el vault (`99. Meta/home/vikunja/`).
//
// - `projects.json`      → último listado de proyectos
// - `boards/<id>.json`   → último tablero conocido (buckets + tareas del server)
// - `pending.json`       → cola de cambios locales sin sincronizar
//
// Lectura: `listBoard` devuelve la caché + pending aplicado al instante y
// refresca en segundo plano (con cooldown para no spamear la API). Escritura:
// se aplica optimista en la cola, se persiste en el vault y se intenta enviar;
// si falla (sin red, 5xx) queda pendiente y se reintenta en el próximo sync.

import type { VaultFiles } from "../../domain/ports";
import type {
  VikunjaGateway,
  VikunjaSyncStatus,
  VikunjaTaskDraft,
  VikunjaTaskPatch,
} from "../../domain/ports";
import {
  applyPendingOps,
  enqueuePendingOp,
  type VikunjaBucket,
  type VikunjaPendingOp,
  type VikunjaProject,
  type VikunjaTask,
} from "../../domain/policies/vikunja";

export const VIKUNJA_CACHE_DIR = "99. Meta/home/vikunja";
/** Ventana para no relanzar un refresh de tablero al re-renderizar. */
const BOARD_COOLDOWN_MS = 1500;

interface CachedProjects {
  syncedAt: string;
  projects: VikunjaProject[];
}

interface CachedBoard {
  syncedAt: string;
  viewId: number | null;
  buckets: VikunjaBucket[];
  tasks: VikunjaTask[];
}

interface PendingFile {
  ops: VikunjaPendingOp[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export class VikunjaCacheStore {
  constructor(
    private readonly vault: VaultFiles,
    private readonly dir: string = VIKUNJA_CACHE_DIR,
  ) {}

  private async readJson<T>(path: string): Promise<T | null> {
    try {
      const raw = await this.vault.read(path);
      if (raw === null) return null;
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  private async writeJson(path: string, data: unknown): Promise<void> {
    const text = JSON.stringify(data, null, 2);
    if (this.vault.exists(path)) {
      await this.vault.process(path, () => text);
      return;
    }
    const slash = path.lastIndexOf("/");
    if (slash > 0) await this.vault.createFolder(path.slice(0, slash));
    await this.vault.create(path, text);
  }

  readProjects(): Promise<CachedProjects | null> {
    return this.readJson<CachedProjects>(`${this.dir}/projects.json`);
  }

  writeProjects(projects: VikunjaProject[], syncedAt: string): Promise<void> {
    return this.writeJson(`${this.dir}/projects.json`, { syncedAt, projects });
  }

  readBoard(projectId: string): Promise<CachedBoard | null> {
    return this.readJson<CachedBoard>(`${this.dir}/boards/${projectId}.json`);
  }

  writeBoard(projectId: string, board: CachedBoard): Promise<void> {
    return this.writeJson(`${this.dir}/boards/${projectId}.json`, board);
  }

  async readPending(): Promise<VikunjaPendingOp[]> {
    // No se usa readJson: un pending.json corrupto no debe convertirse en una
    // cola vacía silenciosa que se pise en la próxima escritura.
    const path = `${this.dir}/pending.json`;
    let raw: string | null;
    try {
      raw = await this.vault.read(path);
    } catch {
      return [];
    }
    if (raw === null) return [];
    try {
      const parsed: unknown = JSON.parse(raw);
      if (
        isRecord(parsed) &&
        Array.isArray(parsed.ops) &&
        parsed.ops.every(
          (op) => isRecord(op) && typeof op.id === "string" && typeof op.type === "string",
        )
      ) {
        return parsed.ops as VikunjaPendingOp[];
      }
    } catch {
      // cae al backup del raw
    }
    try {
      await this.preserveCorruptPending(raw);
    } catch {
      // si tampoco se puede respaldar, la cola arranca vacía igual
    }
    return [];
  }

  private async preserveCorruptPending(raw: string): Promise<void> {
    await this.vault.createFolder(this.dir);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const base = `${this.dir}/pending.corrupt-${stamp}`;
    let candidate = `${base}.json`;
    let suffix = 0;
    while (this.vault.exists(candidate)) {
      suffix += 1;
      candidate = `${base}-${suffix}.json`;
    }
    await this.vault.create(candidate, raw);
  }

  writePending(ops: readonly VikunjaPendingOp[]): Promise<void> {
    return this.writeJson(`${this.dir}/pending.json`, { ops });
  }
}

/** Errores 4xx definitivos (no reintentar); red/5xx/401/403/408/429 sí. */
function isPermanentError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  const match = /^Vikunja (\d{3})\b/.exec(message);
  if (!match) return false;
  const status = Number(match[1]);
  // 401/403 son problemas de credenciales: se conservan para reintentar
  // cuando el usuario arregle el token/sesión, no se descartan.
  if (status === 401 || status === 403 || status === 408 || status === 429) return false;
  return status >= 400 && status < 500;
}

function tempTaskFromDraft(op: Extract<VikunjaPendingOp, { type: "create" }>): VikunjaTask {
  return {
    id: op.tempId,
    project_id: op.projectId,
    bucket_id: op.draft.bucketId,
    title: op.draft.title,
    description: op.draft.description ?? "",
    done: op.draft.done ?? false,
    priority: op.draft.priority ?? 0,
    due_date: op.draft.dueDate ? `${op.draft.dueDate}T12:00:00Z` : null,
    created: "",
    updated: "",
    position: Number.MAX_SAFE_INTEGER,
  };
}

export class CachedVikunjaGateway implements VikunjaGateway {
  private readonly store: VikunjaCacheStore;
  private readonly listeners = new Set<() => void>();
  private readonly boardInFlight = new Map<number, Promise<void>>();
  private readonly boardLastAttempt = new Map<number, number>();
  private readonly taskProject = new Map<number, number>();
  /** IDs temporales de creates ya resueltos → id real en Vikunja. */
  private readonly resolved = new Map<number, number>();
  private projectsInFlight: Promise<void> | null = null;
  private ops: VikunjaPendingOp[] = [];
  private opsLoaded = false;
  /** Op que el flush está enviando ahora: no se debe fusionar ni mutar. */
  private inflightOpId: string | null = null;
  /** Cola de escrituras de pending.json para evitar carreras de CAS. */
  private saveQueue: Promise<void> = Promise.resolve();
  private syncing = false;
  private online = true;
  private lastSyncAt: string | null = null;
  private initialized: Promise<void>;

  constructor(
    private readonly remote: VikunjaGateway,
    deps: {
      vault: VaultFiles;
      dir?: string;
      now?: () => Date;
      /** Rastro de un flush en segundo plano que rechazó; sin romper el flujo offline. */
      onFlushError?: (error: unknown) => void;
      /** Opt-out de la caché en el vault: todo delega en el remoto sin tocar disco. */
      cacheEnabled?: () => boolean;
      /** Diagnóstico de arranque: registra cache-hit vs red con tiempos. */
      debug?: () => boolean;
    },
  ) {
    this.store = new VikunjaCacheStore(deps.vault, deps.dir);
    this.now = deps.now ?? (() => new Date());
    this.onFlushError = deps.onFlushError;
    this.cacheEnabledFn = deps.cacheEnabled;
    this.debugFn = deps.debug;
    this.initialized = this.init();
  }

  private readonly cacheEnabledFn: (() => boolean) | undefined;
  private readonly debugFn: (() => boolean) | undefined;

  private cacheEnabled(): boolean {
    return this.cacheEnabledFn?.() ?? true;
  }

  private readonly onFlushError: ((error: unknown) => void) | undefined;

  /** Flush en segundo plano: el rechazo no se propaga, solo deja rastro. */
  private runFlushInBackground(): void {
    void this.flushPending().catch((error: unknown) => {
      this.onFlushError?.(error);
    });
  }

  private readonly now: () => Date;

  private async init(): Promise<void> {
    if (!this.cacheEnabled()) {
      // Sin caché no se lee pending.json: queda intacto hasta reactivar.
      this.opsLoaded = true;
      return;
    }
    try {
      const [projects, pending] = await Promise.all([
        this.store.readProjects(),
        this.store.readPending(),
      ]);
      if (projects) this.lastSyncAt = projects.syncedAt;
      this.ops = pending;
      this.opsLoaded = true;
    } catch {
      this.opsLoaded = true;
    }
  }

  configured(): boolean {
    return this.remote.configured();
  }

  testConnection(): Promise<boolean> {
    return this.remote.testConnection();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  status(): VikunjaSyncStatus {
    return {
      online: this.online,
      pending: this.cacheEnabled() ? this.ops.length : 0,
      syncing: this.syncing,
      lastSyncAt: this.lastSyncAt,
    };
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        // un listener roto no corta a los demás
      }
    }
  }

  private async ensureOps(): Promise<void> {
    if (!this.opsLoaded) await this.initialized;
  }

  private saveOps(): Promise<void> {
    // Snapshot al encolar: el orden de la cola refleja el orden de mutación.
    const snapshot = this.ops.slice();
    const run = async (): Promise<void> => {
      await this.store.writePending(snapshot);
    };
    const result = this.saveQueue.then(run, run);
    this.saveQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private markOnline(value: boolean): void {
    if (this.online !== value) {
      this.online = value;
      this.notify();
    }
  }

  private stamp(): string {
    return this.now().toISOString();
  }

  // --- Lectura cache-first ---------------------------------------------------

  async listProjects(): Promise<VikunjaProject[]> {
    if (!this.cacheEnabled()) return this.remote.listProjects();
    const started = performance.now();
    await this.ensureOps();
    const cached = await this.store.readProjects();
    if (cached) {
      if (this.debugFn?.()) {
        console.info(
          `[better-home:perf] vikunja.listProjects cache: ${Math.round(performance.now() - started)}ms`,
        );
      }
      void this.refreshProjects(false);
      return cached.projects;
    }
    if (this.debugFn?.()) {
      console.info("[better-home:perf] vikunja.listProjects sin caché: red");
    }
    const projects = await this.remote.listProjects();
    const syncedAt = this.stamp();
    await this.store.writeProjects(projects, syncedAt);
    this.lastSyncAt = syncedAt;
    this.online = true;
    return projects;
  }

  private refreshProjects(force: boolean): Promise<void> {
    if (this.projectsInFlight) return this.projectsInFlight;
    if (!force) {
      // Si recién sincronizamos, el siguiente render no vuelve a pegarle a la API.
      const age = this.lastSyncAt ? this.now().getTime() - Date.parse(this.lastSyncAt) : Infinity;
      if (age < BOARD_COOLDOWN_MS) return Promise.resolve();
    }
    const run = (async () => {
      try {
        const projects = await this.remote.listProjects();
        const syncedAt = this.stamp();
        await this.store.writeProjects(projects, syncedAt);
        this.lastSyncAt = syncedAt;
        this.online = true;
        this.notify();
      } catch (error) {
        this.markOnline(false);
        // Un refresh forzado (p. ej. `await syncNow()`) debe poder fallar:
        // el llamador no puede seguir como si la caché estuviera fresca.
        if (force) throw error;
      } finally {
        this.projectsInFlight = null;
      }
    })();
    this.projectsInFlight = run;
    return run;
  }

  async listBoard(projectId: string): Promise<{
    viewId: number | null;
    buckets: VikunjaBucket[];
    tasks: VikunjaTask[];
  }> {
    if (!this.cacheEnabled()) return this.remote.listBoard(projectId);
    const started = performance.now();
    await this.ensureOps();
    const cached = await this.store.readBoard(projectId);
    if (cached) {
      if (this.debugFn?.()) {
        console.info(
          `[better-home:perf] vikunja.listBoard(${projectId}) cache: ${Math.round(performance.now() - started)}ms`,
        );
      }
      for (const task of cached.tasks) this.taskProject.set(task.id, Number(projectId));
      void this.refreshBoard(projectId, false).catch(() => {});
      const projectOps = this.ops.filter((op) => String(op.projectId) === projectId);
      return {
        viewId: cached.viewId,
        buckets: cached.buckets,
        tasks: applyPendingOps(cached.tasks, projectOps),
      };
    }
    // Sin caché: primera carga, se pide a la API (y si falla, el widget avisa).
    await this.refreshBoard(projectId, true);
    const fresh = await this.store.readBoard(projectId);
    if (!fresh) {
      return { viewId: null, buckets: [], tasks: [] };
    }
    for (const task of fresh.tasks) this.taskProject.set(task.id, Number(projectId));
    const projectOps = this.ops.filter((op) => String(op.projectId) === projectId);
    return {
      viewId: fresh.viewId,
      buckets: fresh.buckets,
      tasks: applyPendingOps(fresh.tasks, projectOps),
    };
  }

  private refreshBoard(projectId: string, force: boolean): Promise<void> {
    const id = Number(projectId);
    const inFlight = this.boardInFlight.get(id);
    if (inFlight) return inFlight;
    if (!force) {
      const last = this.boardLastAttempt.get(id) ?? 0;
      if (this.now().getTime() - last < BOARD_COOLDOWN_MS) return Promise.resolve();
    }
    const run = (async () => {
      this.boardLastAttempt.set(id, this.now().getTime());
      try {
        await this.ensureOps();
        // Primero se vacía la cola pendiente del proyecto: así el refresh trae
        // el estado canónico ya con los cambios locales aplicados.
        if (this.ops.some((op) => op.projectId === id)) {
          await this.flushPending();
        }
        const board = await this.remote.listBoard(projectId);
        await this.store.writeBoard(projectId, {
          syncedAt: this.stamp(),
          viewId: board.viewId,
          buckets: board.buckets,
          tasks: board.tasks,
        });
        for (const task of board.tasks) this.taskProject.set(task.id, id);
        this.lastSyncAt = this.stamp();
        this.online = true;
        this.notify();
      } catch (error) {
        this.markOnline(false);
        if (force) throw error;
      } finally {
        this.boardInFlight.delete(id);
      }
    })();
    this.boardInFlight.set(id, run);
    return run;
  }

  // --- Escritura optimista + cola -------------------------------------------------

  private nextTempId(): number {
    let min = 0;
    for (const op of this.ops) {
      if (op.type === "create" && op.tempId < min) min = op.tempId;
    }
    return min - 1;
  }

  private newOpId(): string {
    return `op-${this.now().getTime()}-${Math.floor(Math.random() * 1_000_000)}`;
  }

  private async enqueue(op: VikunjaPendingOp): Promise<void> {
    await this.ensureOps();
    const inflight = this.inflightOpId;
    this.ops = enqueuePendingOp(
      this.ops,
      op,
      inflight ? new Set([inflight]) : undefined,
    );
    await this.saveOps();
    this.notify();
    // Intento inmediato; si no hay red el cambio queda en la cola.
    this.runFlushInBackground();
  }

  /** Traduce un id temporal ya resuelto a su id real del servidor. */
  private resolveTaskId(taskId: number): number {
    return this.resolved.get(taskId) ?? taskId;
  }

  async createTask(projectId: string, draft: VikunjaTaskDraft): Promise<VikunjaTask> {
    if (!this.cacheEnabled()) return this.remote.createTask(projectId, draft);
    const id = Number(projectId);
    const op: Extract<VikunjaPendingOp, { type: "create" }> = {
      id: this.newOpId(),
      projectId: id,
      type: "create",
      tempId: this.nextTempId(),
      draft,
    };
    await this.enqueue(op);
    this.taskProject.set(op.tempId, id);
    return tempTaskFromDraft(op);
  }

  async updateTask(taskId: string, patch: VikunjaTaskPatch): Promise<void> {
    if (!this.cacheEnabled()) {
      await this.remote.updateTask(taskId, patch);
      return;
    }
    const id = this.resolveTaskId(Number(taskId));
    const projectId = await this.projectOfTask(id);
    await this.enqueue({ id: this.newOpId(), projectId, type: "update", taskId: id, patch });
  }

  async moveTask(input: {
    projectId: string;
    viewId: number;
    taskId: string;
    bucketId: number;
  }): Promise<void> {
    if (!this.cacheEnabled()) {
      await this.remote.moveTask(input);
      return;
    }
    await this.enqueue({
      id: this.newOpId(),
      projectId: Number(input.projectId),
      type: "move",
      taskId: this.resolveTaskId(Number(input.taskId)),
      viewId: input.viewId,
      bucketId: input.bucketId,
    });
  }

  async deleteTask(taskId: string): Promise<void> {
    if (!this.cacheEnabled()) {
      await this.remote.deleteTask(taskId);
      return;
    }
    const id = this.resolveTaskId(Number(taskId));
    const projectId = await this.projectOfTask(id);
    await this.enqueue({ id: this.newOpId(), projectId, type: "delete", taskId: id });
  }

  async createBucket(
    projectId: string,
    viewId: number,
    title: string,
    position?: number,
  ): Promise<VikunjaBucket> {
    if (typeof this.remote.createBucket !== "function") {
      throw new Error("El gateway de Vikunja no soporta crear buckets.");
    }
    const bucket = await this.remote.createBucket(projectId, viewId, title, position);
    if (!this.cacheEnabled()) {
      this.notify();
      return bucket;
    }
    const cached = await this.store.readBoard(projectId);
    if (cached) {
      await this.store.writeBoard(projectId, {
        ...cached,
        buckets: [...cached.buckets, bucket].sort(
          (a, b) => a.position - b.position || a.title.localeCompare(b.title),
        ),
      });
    }
    this.notify();
    return bucket;
  }

  async listBuckets(
    projectId: string,
  ): Promise<{ viewId: number | null; buckets: VikunjaBucket[] }> {
    if (typeof this.remote.listBuckets === "function") {
      return this.remote.listBuckets(projectId);
    }
    if (!this.cacheEnabled()) {
      const board = await this.remote.listBoard(projectId);
      return { viewId: board.viewId, buckets: board.buckets };
    }
    const cached = await this.store.readBoard(projectId);
    return { viewId: cached?.viewId ?? null, buckets: cached?.buckets ?? [] };
  }

  async prefetchBuckets(projectIds?: readonly string[]): Promise<void> {
    await this.remote.prefetchBuckets?.(projectIds);
  }

  async createProject(input: {
    title: string;
    description?: string;
    hexColor?: string | null;
  }): Promise<VikunjaProject> {
    const project = await this.remote.createProject(input);
    if (!this.cacheEnabled()) {
      this.notify();
      return project;
    }
    const cached = await this.store.readProjects();
    const projects = [...(cached?.projects ?? []), project];
    await this.store.writeProjects(projects, this.stamp());
    this.notify();
    return project;
  }

  private async projectOfTask(taskId: number): Promise<number> {
    await this.ensureOps();
    const create = this.ops.find((op) => op.type === "create" && op.tempId === taskId);
    if (create) return create.projectId;
    const lookupId = this.resolveTaskId(taskId);
    const known = this.taskProject.get(lookupId) ?? this.taskProject.get(taskId);
    if (known !== undefined) return known;
    const projects = (await this.store.readProjects())?.projects ?? [];
    for (const project of projects) {
      const board = await this.store.readBoard(String(project.id));
      if (!board) continue;
      for (const task of board.tasks) this.taskProject.set(task.id, project.id);
      if (board.tasks.some((task) => task.id === lookupId)) return project.id;
    }
    throw new Error(`No se encontró la tarea ${taskId} en la caché de Vikunja.`);
  }

  // --- Sincronización ---------------------------------------------------------

  async syncNow(projectId?: string): Promise<void> {
    if (!this.cacheEnabled()) {
      if (projectId !== undefined) await this.remote.listBoard(projectId);
      else await this.remote.listProjects();
      return;
    }
    await this.ensureOps();
    await this.flushPending();
    if (projectId !== undefined) {
      await this.refreshBoard(projectId, true);
    } else {
      await this.refreshProjects(true);
    }
  }

  private flushPromise: Promise<void> | null = null;

  private flushPending(): Promise<void> {
    if (this.flushPromise) return this.flushPromise;
    const run = (async () => {
      await this.ensureOps();
      if (this.ops.length === 0) return;
      this.syncing = true;
      this.notify();
      const touched = new Set<number>();
      let stoppedOffline = false;
      try {
        while (this.ops.length > 0) {
          const op = this.ops[0]!;
          // Bloquea coalescing sobre la op en vuelo: una edición mientras el
          // create viaja no debe mutar el draft que ya se envió.
          this.inflightOpId = op.id;
          try {
            if (op.type === "create") {
              const created = await this.remote.createTask(String(op.projectId), op.draft);
              this.resolved.set(op.tempId, created.id);
              this.taskProject.set(created.id, op.projectId);
              this.taskProject.delete(op.tempId);
              // Las ops encoladas mientras el create viajaba referencian el
              // id temporal: se reescriben al id real antes de enviarlas.
              this.ops = this.ops
                .filter((candidate) => candidate.id !== op.id)
                .map((candidate) => {
                  if (
                    (candidate.type === "update" ||
                      candidate.type === "move" ||
                      candidate.type === "delete") &&
                    candidate.taskId === op.tempId
                  ) {
                    return { ...candidate, taskId: created.id };
                  }
                  return candidate;
                });
              touched.add(op.projectId);
            } else if (op.type === "update") {
              await this.remote.updateTask(String(op.taskId), op.patch);
              this.ops = this.ops.filter((candidate) => candidate.id !== op.id);
              touched.add(op.projectId);
            } else if (op.type === "move") {
              await this.remote.moveTask({
                projectId: String(op.projectId),
                viewId: op.viewId,
                taskId: String(op.taskId),
                bucketId: op.bucketId,
              });
              this.ops = this.ops.filter((candidate) => candidate.id !== op.id);
              touched.add(op.projectId);
            } else {
              await this.remote.deleteTask(String(op.taskId));
              this.ops = this.ops.filter((candidate) => candidate.id !== op.id);
              touched.add(op.projectId);
            }
            this.inflightOpId = null;
            await this.saveOps();
            this.online = true;
          } catch (error) {
            this.inflightOpId = null;
            if (isPermanentError(error)) {
              // El servidor rechazó el cambio (p. ej. la tarea ya no existe):
              // se descarta para no bloquear la cola y se sigue con el resto.
              if (op.type === "create") {
                // Sin la tarea creada, sus ediciones/movimientos/borrado
                // dependientes tampoco tienen destino.
                this.ops = this.ops.filter(
                  (candidate) =>
                    candidate.id !== op.id &&
                    !(
                      (candidate.type === "update" ||
                        candidate.type === "move" ||
                        candidate.type === "delete") &&
                      candidate.taskId === op.tempId
                    ),
                );
                this.taskProject.delete(op.tempId);
              } else {
                this.ops = this.ops.filter((candidate) => candidate.id !== op.id);
              }
              await this.saveOps();
              continue;
            }
            this.online = false;
            stoppedOffline = true;
            break;
          }
        }
      } finally {
        this.inflightOpId = null;
        this.syncing = false;
        this.flushPromise = null;
        this.notify();
      }
      if (!stoppedOffline && this.ops.length > 0) {
        // Llegó una operación mientras terminaba el flush anterior.
        this.runFlushInBackground();
      }
      // Con la cola vacía, los tableros tocados se refrescan para quedar
      // canónicos (ids reales, posición, done_at, etc.).
      for (const projectId of touched) {
        this.boardLastAttempt.delete(projectId);
        void this.refreshBoard(String(projectId), true).catch(() => {});
      }
    })();
    this.flushPromise = run;
    return run;
  }
}
