// Entradas del vault para los selectores de los widgets. Usa el listado real
// (`VaultFiles.listEntries`) y cae a las páginas conocidas si el servicio viejo
// no lo expone (tests/fakes).

import type { PageCatalog, VaultEntry } from "../../../domain/ports";
import type { VaultPage } from "../../../domain/model";

function extensionOf(path: string): string {
  const name = path.split("/").pop() ?? "";
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** Carpetas y archivos derivados del catálogo de páginas Markdown. */
export function entriesFromPages(pages: readonly VaultPage[]): VaultEntry[] {
  const entries: VaultEntry[] = [];
  const folders = new Set<string>();
  for (const page of pages) {
    const folder = page.folder.replace(/^\/+|\/+$/g, "");
    if (folder !== "" && !folders.has(folder)) {
      folders.add(folder);
      entries.push({ path: folder, kind: "folder" });
    }
    entries.push({
      path: page.path,
      kind: "file",
      extension: extensionOf(page.path),
    });
  }
  return entries;
}

/**
 * Prefiere el árbol real del vault (incluye carpetas vacías); si no está
 * disponible, deriva carpetas/archivos desde `pages.all()`.
 */
export function resolveVaultEntries(source: {
  vault?: { listEntries?: () => readonly VaultEntry[] };
  pages?: Pick<PageCatalog, "all">;
}): VaultEntry[] {
  if (typeof source.vault?.listEntries === "function") {
    return [...source.vault.listEntries()];
  }
  return entriesFromPages(source.pages?.all?.() ?? []);
}
