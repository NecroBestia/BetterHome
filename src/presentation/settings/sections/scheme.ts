import { LegacyImportService } from "../../../application/legacy-import-service";
import type { HomeContext } from "../../../application/ports";
import { el } from "../../ui/modal";

/** Sección Esquema: exportar/importar toda la configuración y empezar de cero. */
export function renderScheme(container: HTMLElement, context: HomeContext): void {
  const service = new LegacyImportService({
    vault: context.vault,
    layout: context.layout,
    device: context.device,
    clock: context.clock,
    notifier: context.notifier,
    canvases: context.canvases,
  });

  const section = el("div", "nv-settings__section");
  section.appendChild(el("h3", "nv-settings__title", "Esquema"));
  section.appendChild(
    el(
      "p",
      "nv-settings__hint",
      "Un esquema guarda todos los lienzos, widgets y su configuración (layout compartido), sin preferencias locales ni credenciales. Podés exportarlo, importarlo en otro dispositivo o crear uno desde cero. No es un respaldo completo: para eso usá Avanzado → Exportar JSON de respaldo.",
    ),
  );

  const status = el("p", "nv-settings__pending", "");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");

  const run = <T>(action: () => Promise<T>, done: (result: T) => string): void => {
    void action()
      .then((result) => {
        status.textContent = done(result);
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        context.notifier.error(message);
        status.textContent = `Error: ${message}`;
      });
  };

  const addButton = (
    label: string,
    onClick: () => void,
    danger = false,
  ): HTMLButtonElement => {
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
    return button;
  };

  section.appendChild(status);

  const exportButton = addButton("Exportar esquema (solo lienzos, sin preferencias)", () => {
    try {
      const blob = new Blob([service.exportScheme()], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `better-home-scheme-${context.clock.today()}.json`;
      link.click();
      URL.revokeObjectURL(url);
      status.textContent = "Esquema exportado como JSON.";
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      context.notifier.error(message);
      status.textContent = `Error al exportar: ${message}`;
    }
  });
  exportButton.dataset.nvAction = "scheme-export";

  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "application/json,.json";
  fileInput.hidden = true;
  fileInput.dataset.nvSchemeImportInput = "";
  section.appendChild(fileInput);

  const importButton = addButton("Importar esquema (reemplaza todos los lienzos)", () => {
    fileInput.value = "";
    fileInput.click();
  });
  importButton.dataset.nvAction = "scheme-import";

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    run(
      async () => {
        const text = await file.text();
        return service.importScheme(text);
      },
      (result) =>
        `Esquema importado (${result.canvases} lienzo(s)); backup en ${result.backupPath}.`,
    );
  });

  const newButton = addButton(
    "Crear esquema desde cero (borra todos los lienzos)",
    () => {
      if (
        !window.confirm(
          "¿Reemplazar todos los lienzos y widgets por un Home vacío? Se guardará un backup antes.",
        )
      ) {
        return;
      }
      run(
        () => service.newScheme(),
        (result) => `Esquema nuevo creado; backup del anterior en ${result.backupPath}.`,
      );
    },
    true,
  );
  newButton.dataset.nvAction = "scheme-new";

  container.appendChild(section);
}
