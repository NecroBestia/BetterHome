// Comando "Migrar proyectos locales a Vikunja": confirma con resumen del
// preview y ejecuta la migración idempotente.

import type { Plugin } from "obsidian";
import type { HomeContext } from "../application/ports";
import {
  VikunjaMigrationService,
  type MigrationReport,
} from "../application/vikunja-migration-service";
import type { Notifier } from "../domain/ports";

export async function runVikunjaMigration(
  service: VikunjaMigrationService,
  notifier: Notifier,
  confirm: (message: string) => boolean = (message) => window.confirm(message),
): Promise<MigrationReport | null> {
  try {
    const preview = await service.preview();
    if (preview.totalProjects === 0) {
      notifier.info("No hay proyectos locales para migrar a Vikunja.");
      return null;
    }
    const detail = preview.projects
      .map((project) => `· ${project.title}: ${project.tasks} tareas (${project.done} hechas)`)
      .join("\n");
    const ok = confirm(
      `¿Migrar ${preview.totalProjects} proyectos y ${preview.totalTasks} tareas locales a Vikunja?\n\n${detail}\n\nEs idempotente: no duplica proyectos ni tareas existentes.`,
    );
    if (!ok) {
      notifier.info("Migración a Vikunja cancelada.");
      return null;
    }
    const report = await service.run();
    const buckets = report.projects.reduce((sum, project) => sum + project.createdBuckets.length, 0);
    notifier.info(
      `Migración a Vikunja completada: ${report.projects.length} proyectos, ${report.totalCreated} tareas creadas, ${report.totalSkipped} salteadas` +
        (buckets > 0 ? `, ${buckets} columnas nuevas.` : "."),
    );
    return report;
  } catch (error) {
    notifier.error(
      `No se pudo migrar a Vikunja: ${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
}

export function registerVikunjaMigrationCommand(plugin: Plugin, container: HomeContext): void {
  const service = new VikunjaMigrationService({
    layout: container.layout,
    vault: container.vault,
    vikunja: container.vikunja,
  });
  plugin.addCommand({
    id: "migrate-local-projects-vikunja",
    name: "BetterHome: Migrar proyectos locales a Vikunja",
    callback: () => void runVikunjaMigration(service, container.notifier),
  });
}
