import type { App, Plugin } from "obsidian";
import {
  LegacyImportService,
  type LegacyImportMode,
  type LegacyImportPreview,
  type LegacyImportResult,
} from "../application/legacy-import-service";
import type { HomeContext } from "../application/ports";
import type { Notifier } from "../domain/ports";
import { BaseModal, el } from "../presentation/ui/modal";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Ejecuta la importación y reporta cualquier rechazo sin dejarlo colgado. */
export async function runLegacyImport(
  service: Pick<LegacyImportService, "import">,
  notifier: Notifier,
  mode: LegacyImportMode,
): Promise<LegacyImportResult | null> {
  try {
    return await service.import(mode);
  } catch (error) {
    notifier.error(`No se pudo importar el dashboard legacy: ${errorMessage(error)}`);
    return null;
  }
}

/** Lee el preview y reporta errores de lectura sin unhandled rejection. */
export async function loadLegacyPreview(
  service: Pick<LegacyImportService, "preview">,
  notifier: Notifier,
): Promise<LegacyImportPreview | null> {
  try {
    return await service.preview();
  } catch (error) {
    notifier.error(`No se pudo leer la configuración legacy: ${errorMessage(error)}`);
    return null;
  }
}

/** Modal de resumen: ofrece las dos salidas sin ejecutar nada automáticamente. */
class LegacyImportModal extends BaseModal {
  private running = false;

  constructor(
    app: App,
    private readonly service: LegacyImportService,
    private readonly preview: LegacyImportPreview,
    private readonly notifier: Notifier,
  ) {
    super(app);
  }

  protected getTitleText(): string {
    return "BetterHome: Importar dashboard legacy";
  }

  protected render(container: HTMLElement): void {
    this.running = false;
    const buttons: HTMLButtonElement[] = [];
    const setBusy = (busy: boolean): void => {
      for (const button of buttons) button.disabled = busy;
    };
    container.appendChild(
      el(
        "p",
        "nv-modal__text",
        `Proyectos: ${this.preview.projects} · Ramos fijados: ${this.preview.pinnedRamos} · ` +
          `Estados: ${this.preview.ramoStatus} · Paths: ${this.preview.paths} · ` +
          `Heurísticas: ${this.preview.heuristics} · Secciones cerradas: ${this.preview.closedSections}`,
      ),
    );
    if (this.preview.warnings.length > 0) {
      container.appendChild(
        el("p", "nv-modal__text", `Avisos: ${this.preview.warnings.join("; ")}`),
      );
    }
    container.appendChild(
      el(
        "p",
        "nv-modal__text",
        "La importación reemplaza los accesorios del canvas activo y conserva las demás pestañas.",
      ),
    );

    const actions = el("div", "nv-modal__actions");
    const choose = (mode: LegacyImportMode): void => {
      if (this.running) return;
      this.running = true;
      setBusy(true);
      void runLegacyImport(this.service, this.notifier, mode).then((result) => {
        this.running = false;
        if (result !== null) {
          this.close();
          return;
        }
        setBusy(false);
      });
    };
    for (const [label, mode] of [
      ["Importar con paridad", "parity"],
      ["Importar vacío", "empty"],
    ] as const) {
      const button = el("button", "nv-modal__button", label);
      button.type = "button";
      button.addEventListener("click", () => choose(mode));
      buttons.push(button);
      actions.appendChild(button);
    }
    const cancel = el("button", "nv-modal__button", "Cancelar");
    cancel.type = "button";
    cancel.addEventListener("click", () => {
      if (this.running) return;
      this.close();
    });
    buttons.push(cancel);
    actions.appendChild(cancel);
    container.appendChild(actions);
  }
}

/** Comando "Importar dashboard legacy" del palette. */
export function registerLegacyCommand(plugin: Plugin, context: HomeContext): void {
  const service = new LegacyImportService({
    vault: context.vault,
    layout: context.layout,
    device: context.device,
    clock: context.clock,
    notifier: context.notifier,
    canvases: context.canvases,
  });

  plugin.addCommand({
    id: "import-legacy-dashboard",
    name: "BetterHome: Importar dashboard legacy",
    callback: () => {
      void loadLegacyPreview(service, context.notifier).then((preview) => {
        if (preview === null) return;
        new LegacyImportModal(
          plugin.app,
          service,
          preview,
          context.notifier,
        ).open();
      });
    },
  });
}
