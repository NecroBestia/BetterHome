import { LegacyImportService } from "../../../application/legacy-import-service";
import type { HomeContext } from "../../../application/ports";
import { el } from "../../ui/modal";

/** Sección Avanzado: importación, exportación, resets y diagnóstico legacy. */
export function renderAdvanced(container: HTMLElement, context: HomeContext): void {
  const service = new LegacyImportService({
    vault: context.vault,
    layout: context.layout,
    device: context.device,
    clock: context.clock,
    notifier: context.notifier,
    canvases: context.canvases,
  });

  const section = el("div", "nv-settings__section");
  section.appendChild(el("h3", "nv-settings__title", "Avanzado"));
  section.appendChild(
    el(
      "p",
      "nv-settings__hint",
      "Respaldo completo y migración desde el dashboard legacy: acá el alcance es libro + preferencias (redactadas) o solo el canvas activo. Los esquemas portables (solo lienzos, sin preferencias) están en la sección Esquema. Las acciones destructivas piden confirmación y guardan un backup antes de escribir.",
    ),
  );

  const status = el("p", "nv-settings__pending", "");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const showStatus = (message?: string): void => {
    if (message !== undefined) {
      status.textContent = message;
      return;
    }
    const imported = context.device.get().legacyImportedAt;
    status.textContent = imported
      ? `Dashboard legacy importado el ${imported}.`
      : "Dashboard legacy sin importar.";
  };
  showStatus();

  const run = <T>(action: () => Promise<T>, done: (result: T) => string): void => {
    void action()
      .then((result) => showStatus(done(result)))
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        context.notifier.error(message);
        showStatus(`Error: ${message}`);
      });
  };

  const addButton = (label: string, onClick: () => void, danger = false): void => {
    const row = el("div", "nv-settings__row nv-settings__row--action");
    const button = el(
      "button",
      danger ? "nv-settings__button nv-settings__button--danger" : "nv-settings__button",
      label,
    );
    button.type = "button";
    button.addEventListener("click", onClick);
    row.appendChild(button);
    section.appendChild(row);
  };

  section.appendChild(status);
  section.appendChild(
    el(
      "p",
      "nv-settings__hint",
      "Importar reemplaza los accesorios del canvas activo y conserva las demás pestañas.",
    ),
  );

  addButton("Importar con paridad (legacy → solo canvas activo)", () => {
    run(
      () => service.import("parity"),
      (result) =>
        result.imported
          ? `Paridad importada en el canvas activo; backup en ${result.backupPath ?? "—"}.`
          : "Legacy ya importado; no se modificó nada.",
    );
  });

  addButton("Importar vacío (legacy → solo canvas activo)", () => {
    run(
      () => service.import("empty"),
      (result) =>
        result.imported
          ? `Canvas activo importado vacío; backup en ${result.backupPath ?? "—"}.`
          : "Legacy ya importado; no se modificó nada.",
    );
  });

  addButton("Exportar JSON de respaldo (libro + preferencias redactadas)", () => {
    try {
      const blob = new Blob([service.exportJson()], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `better-home-${context.clock.today()}.json`;
      link.click();
      URL.revokeObjectURL(url);
      showStatus("Estado exportado como JSON.");
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      context.notifier.error(message);
      showStatus(`Error al exportar: ${message}`);
    }
  });

  const corruptRaw = context.layout.corruptRaw?.() ?? null;
  if (corruptRaw !== null) {
    const rawText: string = corruptRaw;
    section.appendChild(
      el(
        "p",
        "nv-settings__hint",
        "layout.json está corrupto o es inválido y no se sobrescribirá; puedes exportar una copia cruda.",
      ),
    );
    addButton("Exportar copia cruda de layout.json", () => {
      try {
        const blob = new Blob([rawText], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `better-home-layout-corrupto-${context.clock.today()}.json`;
        link.click();
        URL.revokeObjectURL(url);
        showStatus("Copia cruda exportada.");
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        context.notifier.error(message);
        showStatus(`Error al exportar: ${message}`);
      }
    });
  }

  addButton("Restablecer canvas activo (solo accesorios de esta pestaña)", () => {
    if (!window.confirm("¿Quitar todos los accesorios del canvas activo?")) return;
    run(
      () => service.resetCanvas(),
      () =>
        "Canvas activo restablecido; datos compartidos y demás pestañas conservados.",
    );
  });

  addButton("Resetear todo (todos los lienzos + preferencias)", () => {
    if (
      !window.confirm(
        "¿Restablecer todos los canvas y las preferencias a valores por defecto?",
      )
    ) {
      return;
    }
    if (!window.confirm("Confirmación final: no se borrarán archivos del vault.")) {
      return;
    }
    run(
      () => service.resetAll(),
      () => "BetterHome restablecido: un único Home vacío y valores por defecto.",
    );
  }, true);

  addButton("Diagnóstico", () => {
    run(
      () => service.preview(),
      (preview) => {
        const warnings = preview.warnings.length
          ? ` Avisos: ${preview.warnings.join("; ")}.`
          : "";
        return (
          `Legacy: ${preview.projects} proyectos, ${preview.pinnedRamos} ramos fijados, ` +
          `${preview.ramoStatus} estados, ${preview.paths} paths, ` +
          `${preview.heuristics} heurísticas, ${preview.closedSections} secciones cerradas.` +
          warnings
        );
      },
    );
  });

  container.appendChild(section);
}
