import { describe, expect, it, vi } from "vitest";
import type { VaultFiles } from "../../src/domain/ports";
import type { VikunjaGateway } from "../../src/domain/ports";
import type { VikunjaTask } from "../../src/domain/policies/vikunja";
import { CachedVikunjaGateway } from "../../src/infrastructure/vikunja/offline-gateway";

class MemoryVault implements VaultFiles {
  readonly files = new Map<string, string>();
  exists(path: string): boolean {
    return this.files.has(path);
  }
  async read(path: string): Promise<string | null> {
    return this.files.get(path) ?? null;
  }
  async createFolder(): Promise<void> {}
  async create(path: string, content: string): Promise<void> {
    this.files.set(path, content);
  }
  async process(path: string, mutate: (content: string) => string | Promise<string>): Promise<void> {
    const before = this.files.get(path);
    if (before === undefined) throw new Error(`no existe ${path}`);
    this.files.set(path, await mutate(before));
  }
  async processFrontMatter(): Promise<void> {}
}

function task(overrides: Partial<VikunjaTask> = {}): VikunjaTask {
  return {
    id: 5,
    project_id: 7,
    bucket_id: 10,
    title: "Original",
    description: "",
    done: false,
    priority: 2,
    due_date: null,
    created: "2026-01-01T00:00:00Z",
    updated: "2026-01-01T00:00:00Z",
    position: 0,
    ...overrides,
  };
}

function board(tasks: VikunjaTask[]) {
  return {
    viewId: 8,
    buckets: [
      { id: 10, title: "Backlog", position: 0 },
      { id: 11, title: "Doing", position: 1 },
    ],
    tasks,
  };
}

function makeRemote(overrides: Partial<VikunjaGateway> = {}): VikunjaGateway {
  return {
    configured: vi.fn(() => true),
    testConnection: vi.fn(async () => true),
    listProjects: vi.fn(async () => [{ id: 7, title: "PAIEP", hexColor: "#4a90d9" }]),
    createProject: vi.fn(async (input: { title: string }) => ({
      id: 9,
      title: input.title,
      hexColor: null,
    })),
    listBoard: vi.fn(async () => board([task()])),
    moveTask: vi.fn(async () => {}),
    createTask: vi.fn(async (_projectId: string, draft: { title: string; bucketId: number }) =>
      task({ id: 100, title: draft.title, bucket_id: draft.bucketId }),
    ),
    updateTask: vi.fn(async () => {}),
    deleteTask: vi.fn(async () => {}),
    ...overrides,
  };
}

const flush = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
};

function setup(
  remote: VikunjaGateway,
  options: {
    vault?: MemoryVault;
    clock?: { value: number };
    onFlushError?: (error: unknown) => void;
    cacheEnabled?: () => boolean;
  } = {},
) {
  const vault = options.vault ?? new MemoryVault();
  const clock = options.clock ?? { value: 1_700_000_000_000 };
  const gateway = new CachedVikunjaGateway(remote, {
    vault,
    now: () => new Date(clock.value),
    ...(options.onFlushError ? { onFlushError: options.onFlushError } : {}),
    ...(options.cacheEnabled ? { cacheEnabled: options.cacheEnabled } : {}),
  });
  return { gateway, vault, clock };
}

describe("CachedVikunjaGateway", () => {
  it("escribe la caché en el vault y sirve el tablero al instante sin red", async () => {
    const vault = new MemoryVault();
    const remote = makeRemote();
    const { gateway } = setup(remote, { vault });

    const first = await gateway.listBoard("7");
    expect(first.tasks[0]!.title).toBe("Original");
    expect(vault.files.has("99. Meta/home/vikunja/boards/7.json")).toBe(true);

    // Red caída: la lectura sigue respondiendo desde la caché.
    const offline = makeRemote({
      listBoard: vi.fn(() => new Promise<never>(() => {})), // nunca responde
    });
    const { gateway: gateway2 } = setup(offline, { vault });
    const cached = await gateway2.listBoard("7");
    expect(cached.tasks[0]!.title).toBe("Original");
    expect(cached.viewId).toBe(8);
  });

  it("init lee projects y pending en paralelo", async () => {
    const paths: string[] = [];
    const resolvers = new Map<string, (value: string | null) => void>();
    const vault: VaultFiles = {
      exists: () => false,
      read: (path) => {
        paths.push(path);
        return new Promise<string | null>((resolve) => resolvers.set(path, resolve));
      },
      createFolder: async () => {},
      create: async () => {},
      process: async () => {},
      processFrontMatter: async () => {},
    };
    const gateway = new CachedVikunjaGateway(makeRemote(), { vault });

    // Ambas lecturas deben quedar en vuelo antes de resolver ninguna.
    await vi.waitFor(() => expect(paths).toHaveLength(2));
    const projectsPath = "99. Meta/home/vikunja/projects.json";
    const pendingPath = "99. Meta/home/vikunja/pending.json";
    expect(paths).toEqual(expect.arrayContaining([projectsPath, pendingPath]));
    resolvers.get(projectsPath)!(
      JSON.stringify({ syncedAt: "2026-01-02T03:04:05.000Z", projects: [] }),
    );
    resolvers.get(pendingPath)!(JSON.stringify({ ops: [] }));

    await vi.waitFor(() =>
      expect(gateway.status().lastSyncAt).toBe("2026-01-02T03:04:05.000Z"),
    );
  });

  it("refresca en segundo plano, actualiza la caché y notifica a los listeners", async () => {
    const clock = { value: 1_700_000_000_000 };
    const vault = new MemoryVault();
    const remote = makeRemote();
    const { gateway } = setup(remote, { vault, clock });
    const listener = vi.fn();
    gateway.subscribe(listener);

    await gateway.listBoard("7");
    await flush();
    listener.mockClear();

    // Pasa el cooldown y el server ahora tiene una tarea nueva.
    clock.value += 5000;
    remote.listBoard = vi.fn(async () => board([task(), task({ id: 6, title: "Nueva", position: 1 })]));
    const stale = await gateway.listBoard("7");
    expect(stale.tasks).toHaveLength(1); // respuesta inmediata desde caché
    await flush();

    expect(listener).toHaveBeenCalled();
    const fresh = await gateway.listBoard("7");
    expect(fresh.tasks.map((t) => t.title)).toEqual(["Original", "Nueva"]);
  });

  it("cachea listProjects y no llama a la API en cada lectura", async () => {
    const clock = { value: 1_700_000_000_000 };
    const remote = makeRemote();
    const { gateway } = setup(remote, { clock });

    expect(await gateway.listProjects()).toEqual([
      { id: 7, title: "PAIEP", hexColor: "#4a90d9" },
    ]);
    await flush();
    expect(remote.listProjects).toHaveBeenCalledTimes(1);

    clock.value += 5000;
    await gateway.listProjects();
    await flush();
    expect(remote.listProjects).toHaveBeenCalledTimes(2);
  });

  it("la caché de proyectos preserva hexColor al escribir y releer sin red", async () => {
    const vault = new MemoryVault();
    const remote = makeRemote();
    const { gateway } = setup(remote, { vault });
    await gateway.listProjects();
    await flush();

    const stored = JSON.parse(
      vault.files.get("99. Meta/home/vikunja/projects.json")!,
    ) as { projects: { hexColor: string | null }[] };
    expect(stored.projects[0]!.hexColor).toBe("#4a90d9");

    const offline = makeRemote({
      listProjects: vi.fn(() => new Promise<never>(() => {})),
    });
    const { gateway: restarted } = setup(offline, { vault });
    await expect(restarted.listProjects()).resolves.toEqual([
      { id: 7, title: "PAIEP", hexColor: "#4a90d9" },
    ]);
  });

  it("syncNow sin proyecto rechaza si falla la red y no toca la caché", async () => {
    const clock = { value: 1_700_000_000_000 };
    const vault = new MemoryVault();
    const remote = makeRemote();
    const { gateway } = setup(remote, { vault, clock });
    await gateway.listProjects();
    await flush();
    const cachePath = "99. Meta/home/vikunja/projects.json";
    const before = vault.files.get(cachePath);

    clock.value += 5000;
    remote.listProjects = vi.fn(async () => {
      throw new Error("Failed to fetch");
    });

    await expect(gateway.syncNow()).rejects.toThrow("Failed to fetch");
    expect(gateway.status().online).toBe(false);
    expect(vault.files.get(cachePath)).toBe(before);
  });

  it("el refresh de proyectos en segundo plano sigue tragando errores", async () => {
    const clock = { value: 1_700_000_000_000 };
    const vault = new MemoryVault();
    const remote = makeRemote();
    const { gateway } = setup(remote, { vault, clock });
    await gateway.listProjects();
    await flush();
    const cachePath = "99. Meta/home/vikunja/projects.json";
    const before = vault.files.get(cachePath);

    clock.value += 5000;
    remote.listProjects = vi.fn(async () => {
      throw new Error("Failed to fetch");
    });

    await expect(gateway.listProjects()).resolves.toEqual([
      { id: 7, title: "PAIEP", hexColor: "#4a90d9" },
    ]);
    await flush();
    expect(gateway.status().online).toBe(false);
    expect(vault.files.get(cachePath)).toBe(before);
  });

  it("sin caché propaga el error de red en la primera carga", async () => {
    const remote = makeRemote({
      listBoard: vi.fn(async () => {
        throw new Error("Failed to fetch");
      }),
    });
    const { gateway } = setup(remote);
    await expect(gateway.listBoard("7")).rejects.toThrow("Failed to fetch");
  });

  it("sin red encola el movimiento, lo muestra optimista y lo sincroniza al volver", async () => {
    const clock = { value: 1_700_000_000_000 };
    const vault = new MemoryVault();
    const remote = makeRemote();
    const { gateway } = setup(remote, { vault, clock });
    await gateway.listBoard("7");
    await flush();

    remote.moveTask = vi.fn(async () => {
      throw new Error("Failed to fetch");
    });
    await gateway.moveTask({ projectId: "7", viewId: 8, taskId: "5", bucketId: 11 });
    await flush();

    expect(gateway.status()).toMatchObject({ online: false, pending: 1 });
    const optimistic = await gateway.listBoard("7");
    expect(optimistic.tasks[0]!.bucket_id).toBe(11);
    expect(JSON.parse(vault.files.get("99. Meta/home/vikunja/pending.json")!).ops).toHaveLength(1);

    // Vuelve la red: syncNow envía el pendiente y refresca el tablero.
    remote.moveTask = vi.fn(async () => {});
    remote.listBoard = vi.fn(async () => board([task({ bucket_id: 11 })]));
    await gateway.syncNow("7");
    await flush();

    expect(remote.moveTask).toHaveBeenCalledWith({
      projectId: "7",
      viewId: 8,
      taskId: "5",
      bucketId: 11,
    });
    expect(gateway.status()).toMatchObject({ online: true, pending: 0 });
    expect((await gateway.listBoard("7")).tasks[0]!.bucket_id).toBe(11);
  });

  it("crear sin red usa id temporal, coalesce edición/movimiento y borra el pendiente", async () => {
    const vault = new MemoryVault();
    const remote = makeRemote();
    const { gateway } = setup(remote, { vault });
    await gateway.listBoard("7");
    await flush();

    remote.createTask = vi.fn(async () => {
      throw new Error("Failed to fetch");
    });
    remote.updateTask = vi.fn(async () => {
      throw new Error("Failed to fetch");
    });
    remote.moveTask = vi.fn(async () => {
      throw new Error("Failed to fetch");
    });

    const created = await gateway.createTask("7", { title: "Nueva", bucketId: 10 });
    expect(created.id).toBeLessThan(0);
    await flush();
    expect(gateway.status().pending).toBe(1);

    const visible = await gateway.listBoard("7");
    expect(visible.tasks.some((t) => t.id === created.id && t.title === "Nueva")).toBe(true);

    await gateway.updateTask(String(created.id), { title: "Editada", priority: 5 });
    await gateway.moveTask({ projectId: "7", viewId: 8, taskId: String(created.id), bucketId: 11 });
    await flush();
    expect(gateway.status().pending).toBe(1);
    const merged = await gateway.listBoard("7");
    const local = merged.tasks.find((t) => t.id === created.id)!;
    expect(local).toMatchObject({ title: "Editada", priority: 5, bucket_id: 11 });

    await gateway.deleteTask(String(created.id));
    await flush();
    expect(gateway.status().pending).toBe(0);
    expect((await gateway.listBoard("7")).tasks.some((t) => t.id === created.id)).toBe(false);
  });

  it("al refrescar con pendientes, aplica los cambios locales sobre los datos frescos", async () => {
    const clock = { value: 1_700_000_000_000 };
    const vault = new MemoryVault();
    const remote = makeRemote();
    const { gateway } = setup(remote, { vault, clock });
    await gateway.listBoard("7");
    await flush();

    remote.updateTask = vi.fn(async () => {
      throw new Error("Failed to fetch");
    });
    await gateway.updateTask("5", { title: "Local" });
    await flush();
    expect(gateway.status().pending).toBe(1);

    clock.value += 5000;
    remote.listBoard = vi.fn(async () =>
      board([task({ title: "Del server" }), task({ id: 6, title: "Otra", position: 1 })]),
    );
    await gateway.listBoard("7");
    await flush();

    const merged = await gateway.listBoard("7");
    const local = merged.tasks.find((t) => t.id === 5)!;
    expect(local.title).toBe("Local");
    expect(merged.tasks.some((t) => t.id === 6)).toBe(true);
    expect(gateway.status().pending).toBe(1);
  });

  it("descarta pendientes rechazados con 4xx para no bloquear la cola", async () => {
    const remote = makeRemote();
    const { gateway } = setup(remote);
    await gateway.listBoard("7");
    await flush();

    remote.updateTask = vi.fn(async () => {
      throw new Error("Vikunja 404: tarea inexistente");
    });
    await gateway.updateTask("5", { title: "X" });
    await flush();

    expect(gateway.status().pending).toBe(0);
  });

  it("persiste la cola entre instancias (reinicio de la app)", async () => {
    const vault = new MemoryVault();
    const remote = makeRemote();
    const { gateway } = setup(remote, { vault });
    await gateway.listBoard("7");
    await flush();
    remote.createTask = vi.fn(async () => {
      throw new Error("Failed to fetch");
    });
    const created = await gateway.createTask("7", { title: "Pendiente", bucketId: 10 });
    await flush();

    const offline = makeRemote({
      listBoard: vi.fn(() => new Promise<never>(() => {})),
    });
    const { gateway: restarted } = setup(offline, { vault });
    await flush();
    expect(restarted.status().pending).toBe(1);
    const cached = await restarted.listBoard("7");
    expect(cached.tasks.some((t) => t.id === created.id && t.title === "Pendiente")).toBe(true);
  });

  it("401/403 conservan pendientes y marcan offline; 404 se descarta", async () => {
    const remote = makeRemote();
    const { gateway } = setup(remote);
    await gateway.listBoard("7");
    await flush();

    remote.updateTask = vi.fn(async () => {
      throw new Error("Vikunja 401: credenciales rechazadas");
    });
    await gateway.updateTask("5", { title: "X" });
    await flush();
    expect(gateway.status()).toMatchObject({ pending: 1, online: false });

    remote.updateTask = vi.fn(async () => {
      throw new Error("Vikunja 403: credenciales rechazadas");
    });
    await gateway.updateTask("5", { title: "Y" });
    await flush();
    expect(gateway.status()).toMatchObject({ pending: 1, online: false });

    remote.updateTask = vi.fn(async () => {
      throw new Error("Vikunja 404: tarea inexistente");
    });
    await gateway.updateTask("5", { title: "Z" });
    await flush();
    expect(gateway.status().pending).toBe(0);
  });

  it("editar mientras el create está en vuelo no muta el draft y actualiza el id real", async () => {
    const remote = makeRemote();
    const { gateway } = setup(remote);
    await gateway.listBoard("7");
    await flush();

    let releaseCreate!: () => void;
    const createGate = new Promise<void>((resolve) => {
      releaseCreate = resolve;
    });
    const createTask = vi.fn(
      async (projectId: string, draft: { title: string; bucketId: number }) => {
        await createGate;
        return task({
          id: 100,
          project_id: Number(projectId),
          title: draft.title,
          bucket_id: draft.bucketId,
        });
      },
    );
    remote.createTask = createTask;
    const updateTask = vi.fn(async () => {});
    remote.updateTask = updateTask;

    const created = await gateway.createTask("7", { title: "Original", bucketId: 10 });
    expect(created.id).toBeLessThan(0);
    await flush();
    expect(createTask).toHaveBeenCalledTimes(1);

    await gateway.updateTask(String(created.id), { title: "Editada", priority: 5 });
    expect(gateway.status().pending).toBe(2);
    // El draft que ya viajó no cambió.
    expect(createTask.mock.calls[0]![1]).toEqual({ title: "Original", bucketId: 10 });

    releaseCreate();
    await flush();
    await flush();

    expect(updateTask).toHaveBeenCalledTimes(1);
    expect(updateTask).toHaveBeenCalledWith("100", { title: "Editada", priority: 5 });
    expect(gateway.status().pending).toBe(0);

    // Llamadas posteriores con el id temporal viejo también usan el real.
    await gateway.updateTask(String(created.id), { title: "Otra" });
    await flush();
    expect(updateTask).toHaveBeenLastCalledWith("100", { title: "Otra" });
    expect(gateway.status().pending).toBe(0);
  });

  it("borrar mientras el create está en vuelo crea y luego borra el id real", async () => {
    const remote = makeRemote();
    const { gateway } = setup(remote);
    await gateway.listBoard("7");
    await flush();

    let releaseCreate!: () => void;
    const createGate = new Promise<void>((resolve) => {
      releaseCreate = resolve;
    });
    const createTask = vi.fn(
      async (_projectId: string, draft: { title: string; bucketId: number }) => {
        await createGate;
        return task({ id: 200, project_id: 7, title: draft.title, bucket_id: draft.bucketId });
      },
    );
    remote.createTask = createTask;
    const deleteTask = vi.fn(async () => {});
    remote.deleteTask = deleteTask;

    const created = await gateway.createTask("7", { title: "Temporal", bucketId: 10 });
    await flush();
    await gateway.deleteTask(String(created.id));
    expect(gateway.status().pending).toBe(2);

    releaseCreate();
    await flush();
    await flush();

    expect(createTask).toHaveBeenCalledTimes(1);
    expect(deleteTask).toHaveBeenCalledTimes(1);
    expect(deleteTask).toHaveBeenCalledWith("200");
    expect(gateway.status().pending).toBe(0);
  });

  it("una edición no se fusiona con la update en vuelo", async () => {
    const remote = makeRemote();
    const { gateway } = setup(remote);
    await gateway.listBoard("7");
    await flush();

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const updateTask = vi.fn(async (_id: string, _patch: { title?: string }) => {
      await gate;
    });
    remote.updateTask = updateTask;

    await gateway.updateTask("5", { title: "Primera" });
    await flush();
    expect(updateTask).toHaveBeenCalledTimes(1);
    await gateway.updateTask("5", { title: "Segunda" });
    expect(gateway.status().pending).toBe(2);

    release();
    await flush();
    await flush();

    expect(updateTask).toHaveBeenCalledTimes(2);
    expect(updateTask.mock.calls[0]![1]).toEqual({ title: "Primera" });
    expect(updateTask.mock.calls[1]![1]).toEqual({ title: "Segunda" });
    expect(gateway.status().pending).toBe(0);
  });

  it("un pending.json corrupto se respalda y la cola arranca vacía", async () => {
    const vault = new MemoryVault();
    const pendingPath = "99. Meta/home/vikunja/pending.json";
    vault.files.set(pendingPath, "{ esto no es json");
    const { gateway } = setup(makeRemote(), { vault });
    await flush();

    expect(gateway.status().pending).toBe(0);
    const backups = [...vault.files.keys()].filter((path) =>
      path.includes("pending.corrupt-"),
    );
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatch(
      /^99\. Meta\/home\/vikunja\/pending\.corrupt-.*\.json$/,
    );
    expect(vault.files.get(backups[0]!)).toBe("{ esto no es json");
  });

  it("un pending.json con forma inválida también se respalda", async () => {
    const vault = new MemoryVault();
    const raw = JSON.stringify({ ops: "no-es-array" });
    vault.files.set("99. Meta/home/vikunja/pending.json", raw);
    const { gateway } = setup(makeRemote(), { vault });
    await flush();

    expect(gateway.status().pending).toBe(0);
    const backups = [...vault.files.keys()].filter((path) =>
      path.includes("pending.corrupt-"),
    );
    expect(backups).toHaveLength(1);
    expect(vault.files.get(backups[0]!)).toBe(raw);
  });

  it("serializa escrituras y no pierde ops si falla una escritura de pending", async () => {
    const vault = new MemoryVault();
    // pending.json ya existe para que la escritura use vault.process (CAS).
    vault.files.set("99. Meta/home/vikunja/pending.json", JSON.stringify({ ops: [] }));
    const originalProcess = vault.process.bind(vault);
    let failPendingOnce = true;
    vault.process = async (path, mutate) => {
      if (path.endsWith("pending.json") && failPendingOnce) {
        failPendingOnce = false;
        throw new Error("archivo modificado desde la lectura");
      }
      return originalProcess(path, mutate);
    };
    const remote = makeRemote();
    const { gateway } = setup(remote, { vault });
    await gateway.listBoard("7");
    await flush();

    await expect(
      gateway.updateTask("5", { title: "Perdida" }),
    ).rejects.toThrow(/modificado/);
    expect(gateway.status().pending).toBe(1);

    await gateway.updateTask("5", { title: "Recuperada" });
    await flush();

    expect(gateway.status().pending).toBe(0);
    expect(remote.updateTask).toHaveBeenCalledWith("5", { title: "Recuperada" });
    const stored = JSON.parse(
      vault.files.get("99. Meta/home/vikunja/pending.json")!,
    ) as { ops: unknown[] };
    expect(stored.ops).toEqual([]);
  });

  it("createBucket mantiene los buckets de la caché ordenados por position", async () => {
    const vault = new MemoryVault();
    const remote = makeRemote({
      createBucket: vi.fn(async (_projectId: string, _viewId: number, title: string, position?: number) => ({
        id: 12,
        title,
        position: position ?? 0,
      })),
    });
    const { gateway } = setup(remote, { vault });
    await gateway.listBoard("7");
    await flush();

    await gateway.createBucket("7", 8, "Nuevo", 0);

    const cached = JSON.parse(
      vault.files.get("99. Meta/home/vikunja/boards/7.json")!,
    ) as { buckets: { title: string }[] };
    expect(cached.buckets.map((bucket) => bucket.title)).toEqual([
      "Backlog",
      "Nuevo",
      "Doing",
    ]);
  });

  it("con la caché desactivada no escribe en el vault y delega en el remoto", async () => {
    const vault = new MemoryVault();
    const remote = makeRemote();
    const { gateway } = setup(remote, { vault, cacheEnabled: () => false });

    expect((await gateway.listProjects()).map((p) => p.title)).toEqual(["PAIEP"]);
    const board = await gateway.listBoard("7");
    expect(board.tasks.map((t) => t.title)).toEqual(["Original"]);
    const created = await gateway.createTask("7", { title: "Nueva", bucketId: 10 });
    expect(created.id).toBe(100);
    await gateway.updateTask("100", { title: "Editada" });
    await gateway.moveTask({ projectId: "7", viewId: 8, taskId: "100", bucketId: 11 });
    await gateway.deleteTask("100");
    await gateway.createProject({ title: "Nuevo proyecto" });
    await gateway.syncNow("7");

    expect(remote.listProjects).toHaveBeenCalled();
    expect(remote.listBoard).toHaveBeenCalledWith("7");
    expect(remote.createTask).toHaveBeenCalled();
    expect(remote.updateTask).toHaveBeenCalled();
    expect(remote.moveTask).toHaveBeenCalled();
    expect(remote.deleteTask).toHaveBeenCalled();
    expect(remote.createProject).toHaveBeenCalled();
    expect(vault.files.size).toBe(0);
    expect(gateway.status().pending).toBe(0);
  });

  it("con la caché desactivada no toca un pending.json preexistente", async () => {
    const vault = new MemoryVault();
    const pending = JSON.stringify({ ops: [{ id: "op-1", projectId: 7, type: "update", taskId: 5, patch: {} }] });
    vault.files.set("99. Meta/home/vikunja/pending.json", pending);
    const { gateway } = setup(makeRemote(), { vault, cacheEnabled: () => false });

    await gateway.listProjects();
    await gateway.createTask("7", { title: "Nueva", bucketId: 10 });

    expect(vault.files.get("99. Meta/home/vikunja/pending.json")).toBe(pending);
  });

  it("un flush en segundo plano que rechaza deja rastro vía onFlushError sin propagar", async () => {
    const onFlushError = vi.fn();
    const { gateway } = setup(makeRemote(), { onFlushError });
    const boom = new Error("disco lleno");
    (gateway as unknown as { flushPending: () => Promise<void> }).flushPending = vi
      .fn()
      .mockRejectedValue(boom);

    (gateway as unknown as { runFlushInBackground(): void }).runFlushInBackground();
    await flush();

    expect(onFlushError).toHaveBeenCalledTimes(1);
    expect(onFlushError).toHaveBeenCalledWith(boom);
  });
});
