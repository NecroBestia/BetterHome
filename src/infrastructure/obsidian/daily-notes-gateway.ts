// Gateway de notas diarias: usa el plugin core Daily Notes cuando está
// habilitado; si no, cae al path `folder/YYYY-MM-DD.md`. Toda la configuración
// se lee en memoria (nunca se lee/escribe data.json del vault).

import type { DailyNotesGateway } from "../../domain/ports";

export interface DailyNotesConfig {
  folder: string;
  format: string;
}

/**
 * Vista mínima del plugin core Daily Notes en memoria. `null` cuando no está
 * instalado o deshabilitado. Se inyecta para testear sin Obsidian; en la
 * composición se resuelve desde `app.internalPlugins.getPluginById(...)`.
 */
export interface DailyNotesCore {
  config(): DailyNotesConfig | null;
  /** Crea (o recupera) la nota del día y devuelve su path, o null si falla. */
  create(day: string): Promise<string | null>;
}

/** Dependencias inyectables: estado en memoria + primitivas de vault/workspace. */
export interface DailyNotesDeps {
  /** Configuración de respaldo (preferencias del dispositivo); se evalúa en cada uso. */
  fallback: DailyNotesConfig | (() => DailyNotesConfig);
  /** Día actual en ISO `YYYY-MM-DD`. */
  today(): string;
  /** Plugin core en memoria; null si no está habilitado. */
  core(): DailyNotesCore | null;
  /** Exige el core: sin él no hay path válido (modo `useCorePlugin`). */
  requireCore?: () => boolean;
  exists(path: string): boolean;
  /** Crea una carpeta; se llama para cada prefijo pendiente. */
  createFolder(path: string): Promise<void>;
  /** Crea una nota vacía. */
  create(path: string, content: string): Promise<void>;
  /** Abre un path en el workspace. */
  open(path: string): Promise<void>;
}

/** Sustituye YYYY/MM/DD del formato con las partes del día ISO. */
export function formatDailyPath(
  folder: string,
  format: string,
  day: string,
): string {
  const [year = "", month = "", dayOfMonth = ""] = day.split("-");
  const name = format
    .replace(/YYYY/g, year)
    .replace(/MM/g, month)
    .replace(/DD/g, dayOfMonth);
  const clean = folder.replace(/^\/+|\/+$/g, "");
  return clean ? `${clean}/${name}.md` : `${name}.md`;
}

function folderPrefixes(path: string): string[] {
  const pieces = path.split("/").filter(Boolean);
  pieces.pop(); // el archivo
  const prefixes: string[] = [];
  let accumulated = "";
  for (const piece of pieces) {
    accumulated = accumulated ? `${accumulated}/${piece}` : piece;
    prefixes.push(accumulated);
  }
  return prefixes;
}

export class ObsidianDailyNotesGateway implements DailyNotesGateway {
  constructor(private readonly deps: DailyNotesDeps) {}

  /** Decide core vs modo manual: `requireCore === false` fuerza el fallback. */
  private resolveCore(): { core: DailyNotesCore | null; requireCore: boolean } {
    const flag = this.deps.requireCore?.();
    return {
      core: flag === false ? null : this.deps.core(),
      requireCore: flag === true,
    };
  }

  private fallbackConfig(): DailyNotesConfig {
    const fallback = this.deps.fallback;
    return typeof fallback === "function" ? fallback() : fallback;
  }

  private config(): DailyNotesConfig {
    const { core } = this.resolveCore();
    return core?.config() ?? this.fallbackConfig();
  }

  private pathFor(day: string): string {
    const { folder, format } = this.config();
    return formatDailyPath(folder, format, day);
  }

  todayPath(): string | null {
    const { core, requireCore } = this.resolveCore();
    if (requireCore && core === null) return null;
    const day = this.deps.today();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
    return this.pathFor(day);
  }

  async ensure(day: string): Promise<string | null> {
    try {
      const { core } = this.resolveCore();
      if (core) return await core.create(day);

      const path = this.pathFor(day);
      if (this.deps.exists(path)) return path;
      for (const folder of folderPrefixes(path)) {
        await this.deps.createFolder(folder);
      }
      await this.deps.create(path, "");
      return path;
    } catch {
      return null;
    }
  }

  async open(path: string): Promise<void> {
    await this.deps.open(path);
  }
}
