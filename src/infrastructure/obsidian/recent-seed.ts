// Semilla de archivos recientes: lee la lista en memoria del plugin community
// Recent Files. No hace I/O de archivos (nunca lee data.json del vault).

import type { RecentSeed } from "../../domain/ports";

export const RECENT_FILES_PLUGIN_ID = "recent-files-obsidian";

/**
 * Vista mínima del registro de plugins community. `App` la cumple en runtime,
 * pero la API pública de Obsidian no la declara; por eso se modela aparte y se
 * inyecta para poder testear sin Obsidian.
 */
export interface RecentFilesHost {
  plugins?: { plugins?: Record<string, unknown> };
}

type RecentEntry = { path?: unknown };
type RecentFilesData = { recentFiles?: unknown };

/** Entrada real del plugin: `{ basename, path }`. Solo nos interesa `path`. */
function isRecentEntry(value: unknown): value is RecentEntry {
  return typeof value === "object" && value !== null;
}

export class ObsidianRecentSeed implements RecentSeed {
  constructor(private readonly host: RecentFilesHost) {}

  read(): string[] {
    const plugin = this.host.plugins?.plugins?.[RECENT_FILES_PLUGIN_ID] as
      | { data?: RecentFilesData }
      | undefined;
    const list = plugin?.data?.recentFiles;
    if (!Array.isArray(list)) return [];

    const paths: string[] = [];
    for (const entry of list) {
      if (isRecentEntry(entry) && typeof entry.path === "string") {
        paths.push(entry.path);
      }
    }
    return paths;
  }
}
