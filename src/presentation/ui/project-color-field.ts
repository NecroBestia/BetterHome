// Control de color de proyecto: muestra de colores sugeridos + color custom.
// Lo comparten el diálogo de proyecto local y el de Vikunja. Sin el wrapper
// `.nv-color-picker__input`, el `<input type="color">` nativo dentro de
// `.nv-form` hereda el ancho completo y se ve como una barra.

import { el } from "./modal";

export const DEFAULT_PROJECT_COLOR = "#4a90d9";
export const PROJECT_COLOR_PRESETS = [
  "#4a90d9",
  "#d9a84a",
  "#4ad97a",
  "#a84ad9",
  "#d94a4a",
  "#4ad9d9",
] as const;

export interface ProjectColorFieldHandle {
  element: HTMLElement;
  input: HTMLInputElement;
  /** Color actual normalizado (`#rrggbb`). */
  value(): string;
  setColor(raw: string): void;
}

/** Normaliza `#rgb`/`#rrggbb` a `#rrggbb` en minúsculas; null si no es hex. */
export function normalizeHexColor(raw: string): string | null {
  const hex = raw.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    const [r, g, b] = hex.toLowerCase();
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(hex)) return `#${hex.toLowerCase()}`;
  return null;
}

export function createProjectColorField(options: {
  label?: string;
  initial?: string;
  presets?: readonly string[];
} = {}): ProjectColorFieldHandle {
  const presets = options.presets ?? PROJECT_COLOR_PRESETS;
  const field = el("div", "nv-color-field");
  field.appendChild(el("span", "nv-color-field__label", options.label ?? "Color"));
  const picker = el("div", "nv-color-picker");
  const swatches = el("div", "nv-color-picker__swatches");
  swatches.setAttribute("role", "group");
  swatches.setAttribute("aria-label", "Colores sugeridos");

  const input = document.createElement("input");
  input.type = "color";
  input.className = "nv-color-picker__input";
  input.setAttribute("aria-label", "Color personalizado");
  const valueEl = el("span", "nv-color-picker__value");
  const swatchButtons = new Map<string, HTMLButtonElement>();
  let color = normalizeHexColor(options.initial ?? "") ?? DEFAULT_PROJECT_COLOR;

  const setColor = (raw: string): void => {
    color = normalizeHexColor(raw) ?? DEFAULT_PROJECT_COLOR;
    input.value = color;
    valueEl.textContent = color.toUpperCase();
    for (const [hex, button] of swatchButtons) {
      button.setAttribute("aria-pressed", String(hex === color));
    }
  };

  for (const preset of presets) {
    const normalized = normalizeHexColor(preset) ?? DEFAULT_PROJECT_COLOR;
    const swatch = document.createElement("button");
    swatch.type = "button";
    swatch.className = "nv-color-picker__swatch";
    swatch.style.setProperty("--nv-swatch-color", normalized);
    swatch.title = normalized.toUpperCase();
    swatch.dataset.nvProjectColor = normalized;
    swatch.setAttribute("aria-label", `Color ${normalized.toUpperCase()}`);
    swatch.setAttribute("aria-pressed", "false");
    swatch.addEventListener("click", () => setColor(normalized));
    swatchButtons.set(normalized, swatch);
    swatches.appendChild(swatch);
  }

  const custom = el("label", "nv-color-picker__custom");
  custom.append(input, valueEl);
  picker.append(swatches, custom);
  field.appendChild(picker);
  setColor(color);
  input.addEventListener("input", () => setColor(input.value));
  input.addEventListener("change", () => setColor(input.value));

  return { element: field, input, value: () => color, setColor };
}
