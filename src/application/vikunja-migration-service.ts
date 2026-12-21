// Migración one-shot de los proyectos locales (layout + Tasks.md) a Vikunja.
// Idempotente: empareja proyectos por título y saltea tareas cuyo título ya
// existe en el tablero remoto. Crea los buckets Kanban que falten.

import type { ProjectRecord } from "../domain/model";
import type { LayoutRepository, VaultFiles, VikunjaGateway } from "../domain/ports";
import {
  localDateToIso,
  parseLocalTasks,
  vikunjaBucketForStatus,
  vikunjaPriority,
  type LocalTask,
} from "../domain/policies/local-tasks";
import type { VikunjaBucket, VikunjaProject } from "../domain/policies/vikunja";

export interface MigrationPreviewProject {
  projectId: string;
  title: string;
  tasks: number;
  done: number;
}

export interface MigrationPreview {
  projects: MigrationPreviewProject[];
  totalProjects: number;
  totalTasks: number;
}

export interface MigrationProjectReport {
  projectId: string;
  title: string;
  vikunjaProjectId: number;
  createdProject: boolean;
  createdTasks: number;
  skippedTasks: number;
  createdBuckets: string[];
}

export interface MigrationReport {
  projects: MigrationProjectReport[];
  totalCreated: number;
  totalSkipped: number;
}

function normalizeTitle(title: string): string {
  return title.trim().toLowerCase();
}

export class VikunjaMigrationService {
  constructor(
    private readonly deps: {
      layout: LayoutRepository;
      vault: VaultFiles;
      vikunja: VikunjaGateway;
    },
  ) {}

  private localProjects(): readonly ProjectRecord[] {
    return this.deps.layout.get().projects;
  }

  private async tasksFor(project: ProjectRecord): Promise<LocalTask[]> {
    try {
      const content = await this.deps.vault.read(project.tasks_path);
      return content === null ? [] : parseLocalTasks(content, project.project_id);
    } catch {
      return [];
    }
  }

  async preview(): Promise<MigrationPreview> {
    const projects: MigrationPreviewProject[] = [];
    let totalTasks = 0;
    for (const project of this.localProjects()) {
      const tasks = await this.tasksFor(project);
      const done = tasks.filter((task) => task.done).length;
      totalTasks += tasks.length;
      projects.push({
        projectId: project.project_id,
        title: project.title,
        tasks: tasks.length,
        done,
      });
    }
    return { projects, totalProjects: projects.length, totalTasks };
  }

  async run(): Promise<MigrationReport> {
    if (!this.deps.vikunja.configured()) {
      throw new Error("Vikunja no configurado: agregá la URL y el token en Ajustes → Vikunja.");
    }
    // Fuerza datos frescos antes de decidir qué existe: una caché vieja
    // duplicaría proyectos, buckets y tareas. Si el sync falla, la migración
    // falla en vez de crear duplicados.
    await this.deps.vikunja.syncNow?.();
    const remoteProjects: VikunjaProject[] = [...(await this.deps.vikunja.listProjects())];
    const report: MigrationReport = { projects: [], totalCreated: 0, totalSkipped: 0 };

    for (const local of this.localProjects()) {
      const tasks = await this.tasksFor(local);
      let remote = remoteProjects.find(
        (candidate) => normalizeTitle(candidate.title) === normalizeTitle(local.title),
      );
      let createdProject = false;
      if (!remote) {
        remote = await this.deps.vikunja.createProject({
          title: local.title,
          description: `Migrado desde Obsidian (${local.project_id})`,
        });
        remoteProjects.push(remote);
        createdProject = true;
      }

      const remoteId = String(remote.id);
      // Vacía la cola del proyecto y refresca el tablero (para un proyecto
      // recién creado, trae su primera vista desde el servidor).
      await this.deps.vikunja.syncNow?.(remoteId);
      const board = await this.deps.vikunja.listBoard(remoteId);
      if (board.viewId === null) {
        throw new Error(`El proyecto “${local.title}” no tiene una vista Kanban en Vikunja.`);
      }
      const viewId = board.viewId;
      const buckets = new Map<string, VikunjaBucket>(
        board.buckets.map((bucket) => [normalizeTitle(bucket.title), bucket]),
      );
      let maxPosition = board.buckets.reduce((max, bucket) => Math.max(max, bucket.position), 0);
      const createdBuckets: string[] = [];

      // Buckets necesarios según los estados presentes en las tareas locales.
      for (const task of tasks) {
        const bucketTitle = vikunjaBucketForStatus(task.status);
        const key = normalizeTitle(bucketTitle);
        if (buckets.has(key)) continue;
        if (typeof this.deps.vikunja.createBucket !== "function") {
          throw new Error("El gateway de Vikunja no soporta crear buckets.");
        }
        maxPosition += 65536;
        const bucket = await this.deps.vikunja.createBucket(
          remoteId,
          viewId,
          bucketTitle,
          maxPosition,
        );
        buckets.set(key, bucket);
        createdBuckets.push(bucketTitle);
      }

      const existingTitles = new Set(board.tasks.map((task) => normalizeTitle(task.title)));
      let createdTasks = 0;
      let skippedTasks = 0;
      for (const task of tasks) {
        const titleKey = normalizeTitle(task.title);
        if (existingTitles.has(titleKey)) {
          skippedTasks += 1;
          continue;
        }
        const bucket = buckets.get(normalizeTitle(vikunjaBucketForStatus(task.status)));
        if (!bucket) {
          throw new Error(`No se encontró el bucket destino para “${task.title}”.`);
        }
        await this.deps.vikunja.createTask(remoteId, {
          title: task.title,
          description: "",
          priority: vikunjaPriority(task.priority),
          dueDate: localDateToIso(task.deadline ?? task.scheduled),
          done: task.done,
          bucketId: bucket.id,
        });
        existingTitles.add(titleKey);
        createdTasks += 1;
      }

      // Fuerza el envío de la cola offline y el refresco del tablero.
      try {
        await this.deps.vikunja.syncNow?.(remoteId);
      } catch {
        // La cola queda persistida para reintentar; el reporte igual vale.
      }

      report.projects.push({
        projectId: local.project_id,
        title: local.title,
        vikunjaProjectId: remote.id,
        createdProject,
        createdTasks,
        skippedTasks,
        createdBuckets,
      });
      report.totalCreated += createdTasks;
      report.totalSkipped += skippedTasks;
    }
    return report;
  }
}
