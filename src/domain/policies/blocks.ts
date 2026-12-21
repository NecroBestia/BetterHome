// Política de bloques de carpetas: dominio puro, sin Obsidian ni DOM.
import type { BlockSection, PageRef, VaultPage } from "../model";

/** Bloque = primer subdirectorio de una base, con sus páginas ya ordenadas. */
export interface BlockGroup {
  title: string;
  pages: PageRef[];
  /** mtime mayor del bloque; se usa para ordenar los bloques. */
  mtime: number;
}

/** Resultado por sección. Las secciones vacías no se incluyen. */
export interface BlockSectionGroup {
  title: string;
  groups: BlockGroup[];
}

// Equivale a heuristics.folder_number_prefix_pattern del layout por defecto.
const NUMBER_PREFIX = /^\d+[\.\s]+\s*/;

function normalize(path: string | undefined | null): string {
  return (path ?? "").replace(/^\/+|\/+$/g, "");
}

/** Quita el prefijo numérico del nombre de carpeta ("02. Beta" -> "Beta"). */
export function cleanName(name: string): string {
  return name.replace(NUMBER_PREFIX, "").trim();
}

/** Base más específica a la que pertenece la página, entre las de la sección. */
function baseFor(page: VaultPage, bases: readonly string[]): string | null {
  const folder = normalize(page.folder);
  const path = normalize(page.path);
  let best: string | null = null;
  for (const rawBase of bases) {
    const base = normalize(rawBase);
    if (base === "") continue;
    const belongs =
      folder === base ||
      folder.startsWith(`${base}/`) ||
      path === base ||
      path.startsWith(`${base}/`);
    if (belongs && (best === null || base.length > best.length)) best = base;
  }
  return best;
}

/** Título del bloque: primer subdirectorio, o la base si la nota está en raíz. */
function groupTitle(page: VaultPage, base: string): string {
  const folder = normalize(page.folder);
  let relative = "";
  if (folder === base) relative = "";
  else if (folder.startsWith(`${base}/`)) relative = folder.slice(base.length + 1);
  else {
    const path = normalize(page.path);
    const segments = path.split("/");
    segments.pop();
    const parent = segments.join("/");
    relative = parent === base ? "" : parent.startsWith(`${base}/`) ? parent.slice(base.length + 1) : "";
  }
  const first = relative.split("/")[0];
  if (first) return cleanName(first);
  return cleanName(base.split("/").pop() ?? base);
}

/** Índice en `recents`; los ausentes quedan después de todos los presentes. */
function buildRanks(recents: readonly string[]): Map<string, number> {
  const ranks = new Map<string, number>();
  recents.forEach((path, index) => {
    if (!ranks.has(path)) ranks.set(path, index);
  });
  return ranks;
}

function rank(page: VaultPage, ranks: ReadonlyMap<string, number>): number {
  return ranks.get(page.path) ?? Number.MAX_SAFE_INTEGER;
}

function bestRank(group: BlockGroup, ranks: ReadonlyMap<string, number>): number {
  return group.pages.reduce(
    (best, ref) => Math.min(best, ranks.get(ref.path) ?? Number.MAX_SAFE_INTEGER),
    Number.MAX_SAFE_INTEGER,
  );
}

/**
 * Agrupa las páginas de cada sección por primer subdirectorio, limpia el
 * prefijo numérico del título, ordena por recents y mtime, y aplica
 * `section.limit` (páginas por bloque) y `limit` (bloques por sección).
 */
export function groupBlocks(
  pages: readonly VaultPage[],
  sections: readonly BlockSection[],
  recents: readonly string[],
  limit: number,
): BlockSectionGroup[] {
  const result: BlockSectionGroup[] = [];
  const ranks = buildRanks(recents);

  for (const section of sections) {
    const buckets = new Map<string, VaultPage[]>();
    for (const page of pages) {
      const base = baseFor(page, section.bases);
      if (base === null) continue;
      const title = groupTitle(page, base);
      const bucket = buckets.get(title);
      if (bucket) bucket.push(page);
      else buckets.set(title, [page]);
    }

    const groups: BlockGroup[] = [];
    for (const [title, bucket] of buckets) {
      const ordered = bucket
        .slice()
        .sort(
          (a, b) =>
            rank(a, ranks) - rank(b, ranks) ||
            b.mtime - a.mtime ||
            a.path.localeCompare(b.path),
        );
      const pageLimit = Number.isFinite(section.limit) && section.limit > 0 ? section.limit : ordered.length;
      const chosen = ordered.slice(0, pageLimit);
      if (chosen.length === 0) continue;
      groups.push({
        title,
        pages: chosen.map((page) => ({ path: page.path, name: page.basename })),
        mtime: chosen.reduce((max, page) => Math.max(max, page.mtime), 0),
      });
    }

    groups.sort(
      (a, b) =>
        bestRank(a, ranks) - bestRank(b, ranks) ||
        b.mtime - a.mtime ||
        a.title.localeCompare(b.title),
    );

    const groupLimit = Number.isFinite(limit) && limit > 0 ? limit : groups.length;
    const selected = groups.slice(0, groupLimit);
    if (selected.length > 0) result.push({ title: section.title, groups: selected });
  }

  return result;
}
