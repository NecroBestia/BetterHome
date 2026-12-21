// Servicio de proyectos: aplicación pura. CRUD validado sobre `layout.projects`
// con creación de notas vía `VaultFiles`. No conoce Obsidian ni mueve archivos.

import type { HomeLayout } from "../domain/layout";
import type { ProjectRecord } from "../domain/model";
import { suggestProjectPaths } from "../domain/policies/projects";
import type {
  LayoutRepository,
  Notifier,
  ProjectRegistry,
  VaultFiles,
} from "../domain/ports";

type Result = { ok: true } | { ok: false; error: string };
/** Como en `RamoService`: el puerto pide `() => void`, reenviamos el layout
 * como argumento opcional sin cambiar el contrato congelado. */
type Listener = (layout?: HomeLayout) => void;

const fail = (error: string): Result => ({ ok: false, error });

function blank(value: string | undefined): boolean {
  return typeof value !== "string" || value.trim().length === 0;
}

function base(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+$/g, "");
}

/** Ruta relativa y canónica del vault (sin raíz absoluta, vacíos ni `.`/`..`). */
function canonical(path: string): boolean {
  if (path.startsWith("/") || path.includes("\\")) return false;
  return !path
    .split("/")
    .some((part) => part === "" || part === ".." || part === ".");
}

function inside(path: string, root: string): boolean {
  const folder = base(root);
  const candidate = base(path);
  if (!candidate.startsWith(`${folder}/`) || candidate.length <= folder.length + 1) {
    return false;
  }
  return canonical(candidate);
}

function slug(title: string): string {
  return title
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Normaliza color `#rrggbb` o devuelve null si no es un hex válido. */
export function normalizeProjectColor(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const hex = value.trim().replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(hex) ? `#${hex.toLowerCase()}` : null;
}

function uniqueId(title: string, projects: readonly ProjectRecord[]): string {
  const stem = slug(title) || "proyecto";
  let candidate = stem;
  let suffix = 2;
  while (projects.some((project) => project.project_id === candidate)) {
    candidate = `${stem}-${suffix}`;
    suffix += 1;
  }
  return candidate;
}

/** Nota de tareas: template propio, sin Dataview. */
function tasksTemplate(title: string): string {
  return `# Tareas — ${title}\n\n`;
}

/** Kanban migrateado: bloque `necros-tasks` en vez de `dataviewjs`. */
function kanbanTemplate(record: ProjectRecord): string {
  return [
    "---",
    "type: kanban_view",
    `project_id: ${record.project_id}`,
    "---",
    `# Kanban — ${record.title}`,
    "",
    "```necros-tasks",
    `project_id: ${record.project_id}`,
    "```",
    "",
  ].join("\n");
}

export class ProjectService implements ProjectRegistry {
  private readonly listeners = new Set<Listener>();
  private readonly unsubscribeLayout: () => void;
  private lastEmittedKey: string;

  constructor(
    private readonly layout: LayoutRepository,
    private readonly vault: VaultFiles,
    private readonly notifier?: Notifier,
  ) {
    this.unsubscribeLayout = this.layout.subscribe((layout) => this.emit(layout));
    this.lastEmittedKey = this.projectKey(this.layout.get());
  }

  list(): readonly ProjectRecord[] {
    return this.layout.get().projects.map((record) => ({ ...record }));
  }

  validate(record: ProjectRecord): Result {
    if (blank(record.project_id)) return fail("project_id no puede estar vacío");
    if (blank(record.title)) return fail("título no puede estar vacío");
    if (blank(record.root)) return fail("root no puede estar vacío");
    if (!canonical(base(record.root))) return fail("root debe ser una ruta relativa y canónica");

    for (const [key, label] of [
      ["tasks_path", "tasks_path"],
      ["kanban_path", "kanban_path"],
    ] as const) {
      const value = record[key];
      if (blank(value)) return fail(`${label} no puede estar vacío`);
      if (!value.toLowerCase().endsWith(".md")) return fail(`${label} debe terminar en .md`);
      const segments = value.split("/");
      const filename = segments[segments.length - 1] ?? "";
      if (filename === "" || filename.toLowerCase() === ".md") {
        return fail(`${label} debe tener un nombre de archivo válido`);
      }
      if (!inside(value, record.root)) return fail(`${label} debe estar dentro de root`);
    }
    if (base(record.tasks_path) === base(record.kanban_path)) {
      return fail("tasks_path y kanban_path deben ser archivos distintos");
    }

    // Varios proyectos pueden compartir root; lo que no puede repetirse es
    // el archivo de tareas ni el Kanban de otro proyecto.
    const otherDestinations = (project: ProjectRecord): string[] => [
      base(project.tasks_path),
      base(project.kanban_path),
    ];
    for (const other of this.layout.get().projects) {
      // Mismo ID y root inmutable => es el propio registro validándose.
      if (other.project_id === record.project_id && other.root === record.root) continue;
      if (other.project_id === record.project_id) {
        return fail(`project_id duplicado: ${record.project_id}`);
      }
      const destinations = otherDestinations(other);
      if (destinations.includes(base(record.tasks_path))) {
        return fail(`el archivo de tareas se solapa con el proyecto ${other.project_id}`);
      }
      if (destinations.includes(base(record.kanban_path))) {
        return fail(`el archivo Kanban se solapa con el proyecto ${other.project_id}`);
      }
    }
    return { ok: true };
  }

  async create(input: {
    title: string;
    root: string;
    tasks_path?: string;
    kanban_path?: string;
    color?: string | null;
  }): Promise<ProjectRecord> {
    const title = typeof input.title === "string" ? input.title.trim() : "";
    const root = typeof input.root === "string" ? base(input.root.trim()) : "";
    if (blank(title)) throw new Error("título no puede estar vacío");
    if (blank(root)) throw new Error("root no puede estar vacío");
    if (!canonical(root)) throw new Error("root debe ser una ruta relativa y canónica");
    const rawColor = input.color;
    const color =
      rawColor === undefined || rawColor === null || rawColor.trim() === ""
        ? undefined
        : normalizeProjectColor(rawColor);
    if (rawColor !== undefined && rawColor !== null && rawColor.trim() !== "" && color === null) {
      throw new Error("color debe tener formato #rrggbb");
    }

    const existing = this.layout.get().projects;
    const suggested = suggestProjectPaths({ title, root, projects: existing });
    const tasksPath =
      typeof input.tasks_path === "string" && input.tasks_path.trim() !== ""
        ? base(input.tasks_path.trim())
        : suggested.tasks_path;
    const kanbanPath =
      typeof input.kanban_path === "string" && input.kanban_path.trim() !== ""
        ? base(input.kanban_path.trim())
        : suggested.kanban_path;
    const record: ProjectRecord = {
      project_id: uniqueId(title, existing),
      title,
      root,
      tasks_path: tasksPath,
      kanban_path: kanbanPath,
      ...(color !== undefined && color !== null ? { color } : {}),
    };
    const validation = this.validate(record);
    if (!validation.ok) throw new Error(validation.error);

    // Reutiliza carpeta y archivos existentes sin sobrescribirlos; solo crea
    // lo que falte para que el registro quede operativo en el vault actual.
    await this.vault.createFolder(root);
    if (!this.vault.exists(record.tasks_path)) {
      await this.vault.create(record.tasks_path, tasksTemplate(title));
    }
    if (!this.vault.exists(record.kanban_path)) {
      await this.vault.create(record.kanban_path, kanbanTemplate(record));
    }
    await this.layout.update((layout) => ({ ...layout, projects: [...layout.projects, record] }));
    return { ...record };
  }

  async update(
    id: string,
    patch: { title?: string; tasks_path?: string; kanban_path?: string },
  ): Promise<ProjectRecord> {
    const current = this.layout.get().projects.find((project) => project.project_id === id);
    if (!current) throw new Error(`proyecto no encontrado: ${id}`);
    if (patch.title !== undefined && blank(patch.title)) {
      throw new Error("título no puede estar vacío");
    }

    // `project_id` y `root` no se editan; el resto del patch se ignora.
    const next: ProjectRecord = {
      ...current,
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.tasks_path !== undefined ? { tasks_path: patch.tasks_path } : {}),
      ...(patch.kanban_path !== undefined ? { kanban_path: patch.kanban_path } : {}),
    };
    const validation = this.validate(next);
    if (!validation.ok) throw new Error(validation.error);

    await this.layout.update((layout) => ({
      ...layout,
      projects: layout.projects.map((project) =>
        project.project_id === id ? next : project,
      ),
    }));
    return { ...next };
  }

  async remove(id: string): Promise<void> {
    const exists = this.layout.get().projects.some((project) => project.project_id === id);
    if (!exists) return;
    await this.layout.update((layout) => ({
      ...layout,
      projects: layout.projects.filter((project) => project.project_id !== id),
    }));
    this.notifier?.info(`Proyecto ${id} quitado del registro; los archivos no se borraron.`);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.unsubscribeLayout();
    this.listeners.clear();
  }

  private emit(layout: HomeLayout): void {
    const key = this.projectKey(layout);
    if (key === this.lastEmittedKey) return;
    this.lastEmittedKey = key;
    for (const listener of [...this.listeners]) listener(layout);
  }

  private projectKey(layout: HomeLayout): string {
    return JSON.stringify(layout.projects);
  }
}
