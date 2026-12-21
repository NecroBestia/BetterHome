// Comando de migración Kanban/Tablero: usa VaultFiles.process, confirma con
// modal, reporta el resultado y nunca borra archivos del vault.

import type { App, Plugin } from "obsidian";
import { Modal } from "obsidian";
import type { Notifier, VaultFiles } from "../domain/ports";
import { migrateKanbanContent } from "../domain/policies/kanban";

export interface KanbanMigrationTarget {
  path: string;
  projectId: string;
}

export interface KanbanMigrationReport {
  changed: string[];
  unchanged: string[];
  missing: string[];
  errors: { path: string; message: string }[];
}

export const DEFAULT_KANBAN_TARGETS: readonly KanbanMigrationTarget[] = Object.freeze([
  { path: "Kanban.md", projectId: "" },
  { path: "Tablero.md", projectId: "" },
]);

/** Extrae el `project_id` del bloque legacy para no perderlo al migrar. */
function projectIdFromContent(content: string): string {
  const match =
    /dv\.view\s*\([^)]*?project_id\s*:\s*["']([^"']+)["']/i.exec(content) ??
    /project_id\s*:\s*["']?([^"'\s,}\]]+)["']?/i.exec(content);
  return match?.[1]?.trim() ?? "";
}

/** Migra cada target existente; los ausentes se reportan sin crearlos. */
export async function migrateKanbanFiles(
  vault: VaultFiles,
  targets: readonly KanbanMigrationTarget[] = DEFAULT_KANBAN_TARGETS,
): Promise<KanbanMigrationReport> {
  const report: KanbanMigrationReport = {
    changed: [],
    unchanged: [],
    missing: [],
    errors: [],
  };

  for (const { path, projectId } of targets) {
    if (!vault.exists(path) && (await vault.read(path)) === null) {
      report.missing.push(path);
      continue;
    }
    let changed = false;
    try {
      await vault.process(path, (content) => {
        const effective = projectId.trim() || projectIdFromContent(content);
        const result = migrateKanbanContent(content, effective);
        changed = result.changed;
        return result.content;
      });
    } catch (error) {
      report.errors.push({
        path,
        message: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    (changed ? report.changed : report.unchanged).push(path);
  }

  return report;
}

function summaryOf(report: KanbanMigrationReport): string {
  const parts = [
    `${report.changed.length} migrado(s)`,
    `${report.unchanged.length} sin cambios`,
    `${report.missing.length} ausente(s)`,
  ];
  if (report.errors.length > 0) parts.push(`${report.errors.length} error(es)`);
  return `Kanban/Tablero: ${parts.join(", ")}.`;
}

export interface KanbanCommandDeps {
  app?: App;
  vault: VaultFiles;
  notifier: Notifier;
  targets?: readonly KanbanMigrationTarget[];
  /** Compuerta de confirmación; en producción la provee el modal. */
  confirm?: (paths: readonly string[]) => boolean | Promise<boolean>;
}

/** Ejecuta la migración tras confirmar. Devuelve null si se canceló. */
export async function runKanbanMigrationCommand(
  deps: KanbanCommandDeps,
): Promise<KanbanMigrationReport | null> {
  const targets = deps.targets ?? DEFAULT_KANBAN_TARGETS;
  if (deps.confirm) {
    const ok = await deps.confirm(targets.map((target) => target.path));
    if (!ok) {
      deps.notifier.info("Migración de Kanban/Tablero cancelada.");
      return null;
    }
  }

  const report = await migrateKanbanFiles(deps.vault, targets);
  deps.notifier.info(summaryOf(report));
  for (const error of report.errors) {
    deps.notifier.error(`${error.path}: ${error.message}`);
  }
  return report;
}

class KanbanMigrationModal extends Modal {
  private settled = false;

  constructor(
    app: App,
    private readonly paths: readonly string[],
    private readonly done: (ok: boolean) => void,
  ) {
    super(app);
  }

  private settle(ok: boolean): void {
    if (this.settled) return;
    this.settled = true;
    this.done(ok);
  }

  /** Cerrar con Esc/X sin elegir debe resolver, no dejar la promesa colgada. */
  onClose(): void {
    this.settle(false);
  }

  onOpen(): void {
    this.titleEl.setText("Migrar Kanban / Tablero");
    this.contentEl.empty();
    const info = document.createElement("p");
    info.textContent = `Se reemplazarán los bloques dv.view por necros-tasks (solo lectura) en: ${this.paths.join(", ")}. No se borrará ningún archivo.`;
    this.contentEl.appendChild(info);

    const actions = document.createElement("div");
    const cancel = document.createElement("button");
    cancel.textContent = "Cancelar";
    cancel.onclick = () => {
      this.settle(false);
      this.close();
    };
    const accept = document.createElement("button");
    accept.textContent = "Migrar";
    accept.onclick = () => {
      this.settle(true);
      this.close();
    };
    actions.append(cancel, accept);
    this.contentEl.appendChild(actions);
  }
}

/** Confirmación real con modal, para cablear desde la registración. */
export function confirmWithModal(app: App, paths: readonly string[]): Promise<boolean> {
  return new Promise((resolve) => {
    new KanbanMigrationModal(app, paths, resolve).open();
  });
}

/** Registra el comando; la migración no corre hasta que el usuario lo invoca. */
export function registerKanbanMigrationCommand(
  plugin: Plugin,
  deps: KanbanCommandDeps,
): void {
  const confirm =
    deps.confirm ??
    (deps.app ? (paths: readonly string[]) => confirmWithModal(deps.app!, paths) : undefined);
  plugin.addCommand({
    id: "migrate-kanban-blocks",
    name: "BetterHome: Migrar Kanban/Tablero a necros-tasks",
    callback: () => void runKanbanMigrationCommand({ ...deps, confirm }),
  });
}
