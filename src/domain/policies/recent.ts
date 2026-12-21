// Política de archivos recientes: dominio puro, sin Obsidian ni DOM.
import type { PageRef, VaultPage } from "../model";

function normalize(path: string | undefined | null): string {
  return (path ?? "").replace(/^\/+|\/+$/g, "");
}

/** La página pertenece a `base` si su carpeta es la base o está debajo de ella. */
function isInBase(page: VaultPage, base: string): boolean {
  const root = normalize(base);
  if (root === "") return true;
  const folder = normalize(page.folder);
  const path = normalize(page.path);
  return (
    folder === root ||
    folder.startsWith(`${root}/`) ||
    path === root ||
    path.startsWith(`${root}/`)
  );
}

/**
 * Últimas páginas de `base`, priorizando el orden de `recents` y completando
 * con mtime descendente. Los paths de `recents` ausentes se saltan y no se
 * inventan referencias; los paths repetidos se deduplican.
 */
export function selectRecent(
  pages: readonly VaultPage[],
  recents: readonly string[],
  base: string,
  limit: number,
): PageRef[] {
  if (!Number.isFinite(limit) || limit <= 0) return [];
  const allowed = pages.filter((page) => isInBase(page, base));
  const byPath = new Map<string, VaultPage>();
  for (const page of allowed) byPath.set(page.path, page);

  const result: PageRef[] = [];
  const seen = new Set<string>();
  const add = (page: VaultPage): void => {
    if (seen.has(page.path)) return;
    seen.add(page.path);
    result.push({ path: page.path, name: page.basename });
  };

  for (const path of recents) {
    if (result.length >= limit) break;
    const page = byPath.get(path);
    if (page) add(page);
  }

  if (result.length < limit) {
    const remaining = allowed
      .filter((page) => !seen.has(page.path))
      .slice()
      .sort((a, b) => b.mtime - a.mtime || a.path.localeCompare(b.path));
    for (const page of remaining) {
      if (result.length >= limit) break;
      add(page);
    }
  }
  return result;
}
