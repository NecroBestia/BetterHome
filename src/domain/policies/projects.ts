// Política de rutas de proyectos: sugiere dónde guardar `Tasks.md` y
// `Kanban.md` cuando varios proyectos comparten una carpeta (`root`).
// Dominio puro: sin Obsidian, sin filesystem.

import type { ProjectRecord } from "../model";

function normalize(path: string): string {
  return path.trim().replace(/\\/g, "/").replace(/\/+$/g, "").replace(/^\/+/, "");
}

function takenDestinations(projects: readonly ProjectRecord[]): Set<string> {
  const taken = new Set<string>();
  for (const project of projects) {
    taken.add(normalize(project.tasks_path));
    taken.add(normalize(project.kanban_path));
  }
  return taken;
}

function freePair(
  dir: string,
  taken: ReadonlySet<string>,
): { tasks_path: string; kanban_path: string } | null {
  const tasks_path = `${dir}/Tasks.md`;
  const kanban_path = `${dir}/Kanban.md`;
  if (taken.has(tasks_path) || taken.has(kanban_path)) return null;
  return { tasks_path, kanban_path };
}

/** Nombre de carpeta saneado para diferenciar un proyecto dentro de su root. */
export function projectFolderName(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[\\/]+/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned === "" || cleaned === "." || cleaned === ".." ? "proyecto" : cleaned;
}

/**
 * Rutas sugeridas para un proyecto nuevo:
 * - Si `<root>/Tasks.md` y `<root>/Kanban.md` están libres, se usan directo.
 * - Si alguno ya lo usa otro proyecto, se propone una subcarpeta con el
 *   título del proyecto (`<root>/<Nombre>/`), con sufijo numérico si también
 *   está ocupada.
 */
export function suggestProjectPaths(input: {
  title: string;
  root: string;
  projects: readonly ProjectRecord[];
}): { tasks_path: string; kanban_path: string } {
  const root = normalize(input.root);
  if (root === "") return { tasks_path: "", kanban_path: "" };
  const taken = takenDestinations(input.projects);
  const direct = freePair(root, taken);
  if (direct !== null) return direct;
  const folder = projectFolderName(input.title);
  for (let suffix = 1; ; suffix += 1) {
    const dir = suffix === 1 ? `${root}/${folder}` : `${root}/${folder} ${suffix}`;
    const candidate = freePair(dir, taken);
    if (candidate !== null) return candidate;
  }
}
