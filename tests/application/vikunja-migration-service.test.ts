import { describe, expect, it, vi } from "vitest";
import { VikunjaMigrationService } from "../../src/application/vikunja-migration-service";
import type { VikunjaGateway } from "../../src/domain/ports";
import type { VikunjaBucket, VikunjaTask } from "../../src/domain/policies/vikunja";
import { FakeLayoutRepository, FakeVaultFiles, makeTestLayout } from "./fakes-app-core";

const TASKS_PAIEP = [
  "# Tareas — PAIEP",
  "- [ ] [task_id:: nv-1] [project_id:: paiep] [task_status:: To do] Tarea pendiente [priority:: high] [deadline:: 2026-10-10]",
  "- [x] [task_id:: nv-2] [project_id:: paiep] [task_status:: Done] Tarea hecha [priority:: low] [completed:: 2026-11-19T20:19:22-03:00]",
].join("\n");

const TASKS_UP = "- [ ] [project_id:: up] Tarea de UP [priority:: medium] [scheduled:: 2026-12-01]";

function localLayout() {
  return makeTestLayout({
    projects: [
      {
        project_id: "paiep",
        title: "PAIEP",
        root: "99. Meta/tasks/projects/paiep",
        tasks_path: "99. Meta/tasks/projects/paiep/Tasks.md",
        kanban_path: "99. Meta/tasks/projects/paiep/Kanban.md",
      },
      {
        project_id: "up",
        title: "UP",
        root: "99. Meta/tasks/projects/up",
        tasks_path: "99. Meta/tasks/projects/up/Tasks.md",
        kanban_path: "99. Meta/tasks/projects/up/Kanban.md",
      },
    ],
  });
}

function task(overrides: Partial<VikunjaTask> = {}): VikunjaTask {
  return {
    id: 1,
    project_id: 7,
    bucket_id: 10,
    title: "Existente",
    description: "",
    done: false,
    priority: 2,
    due_date: null,
    created: "",
    updated: "",
    position: 0,
    ...overrides,
  };
}

function makeGateway() {
  const projects = [{ id: 7, title: "PAIEP", hexColor: null }];
  const bucketsByProject = new Map<number, VikunjaBucket[]>([
    [7, [{ id: 10, title: "Backlog", position: 0 }]],
  ]);
  const tasksByProject = new Map<number, VikunjaTask[]>([[7, [task({ id: 5, title: "Tarea hecha" })]]]);
  let nextProject = 20;
  let nextBucket = 100;
  let nextTask = 500;

  const gateway: VikunjaGateway = {
    configured: vi.fn(() => true),
    testConnection: vi.fn(async () => true),
    listProjects: vi.fn(async () => projects.map((p) => ({ ...p }))),
    createProject: vi.fn(async (input: { title: string }) => {
      const project = { id: nextProject++, title: input.title, hexColor: null };
      projects.push(project);
      bucketsByProject.set(project.id, [{ id: nextBucket++, title: "Backlog", position: 0 }]);
      tasksByProject.set(project.id, []);
      return project;
    }),
    listBoard: vi.fn(async (projectId: string) => {
      const id = Number(projectId);
      return {
        viewId: 8,
        buckets: (bucketsByProject.get(id) ?? []).map((b) => ({ ...b })),
        tasks: (tasksByProject.get(id) ?? []).map((t) => ({ ...t })),
      };
    }),
    createBucket: vi.fn(async (projectId: string, _viewId: number, title: string, position?: number) => {
      const bucket: VikunjaBucket = { id: nextBucket++, title, position: position ?? 0 };
      bucketsByProject.set(Number(projectId), [...(bucketsByProject.get(Number(projectId)) ?? []), bucket]);
      return bucket;
    }),
    createTask: vi.fn(async (projectId: string, draft) => {
      const created = task({
        id: nextTask++,
        project_id: Number(projectId),
        bucket_id: draft.bucketId,
        title: draft.title,
        done: draft.done ?? false,
        priority: draft.priority ?? 0,
        due_date: draft.dueDate ? `${draft.dueDate}T12:00:00Z` : null,
      });
      tasksByProject.set(Number(projectId), [...(tasksByProject.get(Number(projectId)) ?? []), created]);
      return created;
    }),
    moveTask: vi.fn(async () => {}),
    updateTask: vi.fn(async () => {}),
    deleteTask: vi.fn(async () => {}),
    syncNow: vi.fn(async () => {}),
  };
  return { gateway, projects, bucketsByProject, tasksByProject };
}

function makeService(gateway: VikunjaGateway) {
  const vault = new FakeVaultFiles();
  vault.files.set("99. Meta/tasks/projects/paiep/Tasks.md", TASKS_PAIEP);
  vault.files.set("99. Meta/tasks/projects/up/Tasks.md", TASKS_UP);
  const layout = new FakeLayoutRepository(localLayout());
  const service = new VikunjaMigrationService({ layout, vault, vikunja: gateway });
  return { service, vault, layout };
}

describe("VikunjaMigrationService", () => {
  it("preview cuenta proyectos y tareas locales", async () => {
    const { gateway } = makeGateway();
    const { service } = makeService(gateway);

    expect(await service.preview()).toEqual({
      projects: [
        { projectId: "paiep", title: "PAIEP", tasks: 2, done: 1 },
        { projectId: "up", title: "UP", tasks: 1, done: 0 },
      ],
      totalProjects: 2,
      totalTasks: 3,
    });
  });

  it("migra: reutiliza proyecto por título, crea buckets faltantes y tareas con mapeo", async () => {
    const { gateway } = makeGateway();
    const { service } = makeService(gateway);

    const report = await service.run();

    expect(gateway.createProject).toHaveBeenCalledTimes(1);
    expect(gateway.createProject).toHaveBeenCalledWith({
      title: "UP",
      description: "Migrado desde Obsidian (up)",
    });
    // PAIEP ya existía: solo crea el bucket Done que faltaba.
    expect(gateway.createBucket).toHaveBeenCalledWith("7", 8, "Done", expect.any(Number));
    // "Tarea hecha" ya existía en el tablero: se saltea.
    expect(report.projects[0]).toMatchObject({
      projectId: "paiep",
      vikunjaProjectId: 7,
      createdProject: false,
      createdTasks: 1,
      skippedTasks: 1,
      createdBuckets: ["Done"],
    });
    expect(gateway.createTask).toHaveBeenCalledWith("7", {
      title: "Tarea pendiente",
      description: "",
      priority: 3,
      dueDate: "2026-10-10",
      done: false,
      bucketId: 10,
    });
    // UP es nuevo: proyecto + tarea en Backlog con dueDate de scheduled.
    expect(report.projects[1]).toMatchObject({
      projectId: "up",
      createdProject: true,
      createdTasks: 1,
      skippedTasks: 0,
      createdBuckets: [],
    });
    expect(gateway.createTask).toHaveBeenCalledWith("20", {
      title: "Tarea de UP",
      description: "",
      priority: 2,
      dueDate: "2026-12-01",
      done: false,
      bucketId: 101,
    });
    expect(report.totalCreated).toBe(2);
    expect(report.totalSkipped).toBe(1);
    expect(gateway.syncNow).toHaveBeenCalledWith("7");
    expect(gateway.syncNow).toHaveBeenCalledWith("20");
  });

  it("es idempotente: la segunda corrida no crea nada", async () => {
    const { gateway } = makeGateway();
    const { service } = makeService(gateway);
    await service.run();
    vi.mocked(gateway.createProject!).mockClear();
    vi.mocked(gateway.createTask!).mockClear();
    vi.mocked(gateway.createBucket!).mockClear();

    const second = await service.run();

    expect(gateway.createProject).not.toHaveBeenCalled();
    expect(gateway.createBucket).not.toHaveBeenCalled();
    expect(gateway.createTask).not.toHaveBeenCalled();
    expect(second.totalCreated).toBe(0);
    expect(second.totalSkipped).toBe(3);
  });

  it("falla claro si Vikunja no está configurado", async () => {
    const { gateway } = makeGateway();
    gateway.configured = vi.fn(() => false);
    const { service } = makeService(gateway);
    await expect(service.run()).rejects.toThrow(/no configurado/i);
  });

  it("fuerza syncNow antes de leer proyectos y de cada tablero para no duplicar", async () => {
    // Servidor "fresco": PAIEP existe con bucket Done y tarea hecha.
    const serverProjects = [{ id: 7, title: "PAIEP", hexColor: null }];
    const serverBuckets = new Map<number, VikunjaBucket[]>([
      [7, [
        { id: 10, title: "Backlog", position: 0 },
        { id: 11, title: "Done", position: 65536 },
      ]],
    ]);
    const serverTasks = new Map<number, VikunjaTask[]>([
      [7, [
        task({ id: 5, title: "Tarea hecha", done: true }),
        task({ id: 6, title: "Tarea pendiente" }),
      ]],
    ]);
    // Caché "vieja" que devuelven listProjects/listBoard salvo syncNow.
    let projectsCache: { id: number; title: string; hexColor: string | null }[] = [];
    const boardCache = new Map<number, { buckets: VikunjaBucket[]; tasks: VikunjaTask[] }>();
    const calls: string[] = [];
    const gateway: VikunjaGateway = {
      configured: vi.fn(() => true),
      testConnection: vi.fn(async () => true),
      syncNow: vi.fn(async (projectId?: string) => {
        calls.push(projectId === undefined ? "syncNow" : `syncNow:${projectId}`);
        if (projectId === undefined) {
          projectsCache = serverProjects.map((project) => ({ ...project }));
          return;
        }
        const id = Number(projectId);
        boardCache.set(id, {
          buckets: (serverBuckets.get(id) ?? []).map((bucket) => ({ ...bucket })),
          tasks: (serverTasks.get(id) ?? []).map((item) => ({ ...item })),
        });
      }),
      listProjects: vi.fn(async () => {
        calls.push("listProjects");
        return projectsCache.map((project) => ({ ...project }));
      }),
      createProject: vi.fn(async (input: { title: string }) => {
        calls.push("createProject");
        const project = { id: 99, title: input.title, hexColor: null };
        serverProjects.push(project);
        return project;
      }),
      listBoard: vi.fn(async (projectId: string) => {
        calls.push(`listBoard:${projectId}`);
        const cached = boardCache.get(Number(projectId));
        return {
          viewId: 8,
          buckets: (cached?.buckets ?? []).map((bucket) => ({ ...bucket })),
          tasks: (cached?.tasks ?? []).map((item) => ({ ...item })),
        };
      }),
      createBucket: vi.fn(async (_projectId: string, _viewId: number, title: string, position?: number) => ({
        id: 100,
        title,
        position: position ?? 0,
      })),
      createTask: vi.fn(async (projectId: string, draft) =>
        task({
          id: 500,
          project_id: Number(projectId),
          bucket_id: draft.bucketId,
          title: draft.title,
        }),
      ),
      moveTask: vi.fn(async () => {}),
      updateTask: vi.fn(async () => {}),
      deleteTask: vi.fn(async () => {}),
    };
    const vault = new FakeVaultFiles();
    vault.files.set("99. Meta/tasks/projects/paiep/Tasks.md", TASKS_PAIEP);
    const layout = new FakeLayoutRepository(
      makeTestLayout({
        projects: [
          {
            project_id: "paiep",
            title: "PAIEP",
            root: "99. Meta/tasks/projects/paiep",
            tasks_path: "99. Meta/tasks/projects/paiep/Tasks.md",
            kanban_path: "99. Meta/tasks/projects/paiep/Kanban.md",
          },
        ],
      }),
    );
    const service = new VikunjaMigrationService({ layout, vault, vikunja: gateway });

    const report = await service.run();

    expect(calls[0]).toBe("syncNow");
    expect(calls[1]).toBe("listProjects");
    expect(calls.indexOf("syncNow:7")).toBeGreaterThan(calls.indexOf("listProjects"));
    expect(calls.indexOf("syncNow:7")).toBeLessThan(calls.indexOf("listBoard:7"));
    // Con la caché refrescada no duplica proyecto, bucket Done ni tareas.
    expect(gateway.createProject).not.toHaveBeenCalled();
    expect(gateway.createBucket).not.toHaveBeenCalled();
    expect(gateway.createTask).not.toHaveBeenCalled();
    expect(report.projects[0]).toMatchObject({
      vikunjaProjectId: 7,
      createdProject: false,
      createdTasks: 0,
      skippedTasks: 2,
      createdBuckets: [],
    });
  });

  it("si el sync falla, la migración falla en vez de usar caché vieja", async () => {
    const { gateway } = makeGateway();
    gateway.syncNow = vi.fn(async () => {
      throw new Error("sin red");
    });
    const { service } = makeService(gateway);

    await expect(service.run()).rejects.toThrow(/sin red/i);
    expect(gateway.createProject).not.toHaveBeenCalled();
    expect(gateway.createTask).not.toHaveBeenCalled();
  });

  it("fechas inválidas se envían sin dueDate", async () => {
    const { gateway } = makeGateway();
    const { service, vault } = makeService(gateway);
    vault.files.set(
      "99. Meta/tasks/projects/paiep/Tasks.md",
      "- [ ] [project_id:: paiep] Tarea sin fecha [deadline:: mañana]",
    );

    await service.run();

    expect(gateway.createTask).toHaveBeenCalledWith(
      "7",
      expect.objectContaining({ title: "Tarea sin fecha", dueDate: null }),
    );
  });
});
