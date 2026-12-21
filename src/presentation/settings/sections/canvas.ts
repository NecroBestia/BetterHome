import type { LayoutRepository, Notifier } from "../../../domain/ports";
import { associateLabel, el } from "../../ui/modal";

/** Sección Canvas: parámetros de la grilla compartida (funcional). */
export function renderCanvas(
  container: HTMLElement,
  layout: LayoutRepository,
  notifier?: Notifier,
): void {
  const section = el("div", "nv-settings__section");
  section.appendChild(el("h3", "nv-settings__title", "Canvas"));

  const grid = layout.get().grid;
  const fields: { key: keyof typeof grid; label: string; min: number }[] = [
    { key: "columns", label: "Columnas", min: 1 },
    { key: "rowHeight", label: "Alto de fila (px)", min: 1 },
    { key: "gap", label: "Espacio (px)", min: 0 },
  ];

  const errorHost = el("div", "nv-settings__error");
  errorHost.setAttribute("role", "alert");
  errorHost.hidden = true;
  const clearError = (): void => {
    errorHost.hidden = true;
    errorHost.textContent = "";
  };
  const showError = (message: string): void => {
    errorHost.hidden = false;
    errorHost.textContent = message;
  };

  for (const field of fields) {
    const row = el("div", "nv-settings__row");
    const label = el("label", "nv-settings__label", field.label);
    const input = el("input", "nv-settings__input");
    input.type = "number";
    input.min = String(field.min);
    input.value = String(grid[field.key]);
    associateLabel(label, input);
    input.addEventListener("change", () => {
      const value = Number(input.value);
      const currentValue = layout.get().grid[field.key];
      if (!Number.isFinite(value) || value < field.min) {
        input.value = String(currentValue);
        clearError();
        return;
      }
      void layout
        .update((current) => ({
          ...current,
          grid: { ...current.grid, [field.key]: value },
        }))
        .then(() => {
          clearError();
        })
        .catch((error: unknown) => {
          const detail = error instanceof Error ? error.message : String(error);
          const message = `No se pudo actualizar el canvas: ${detail}`;
          showError(message);
          input.value = String(layout.get().grid[field.key]);
          notifier?.error(message);
        });
    });
    row.append(label, input);
    section.appendChild(row);
  }

  section.appendChild(errorHost);
  container.appendChild(section);
}
