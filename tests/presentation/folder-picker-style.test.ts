import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const baseCss = readFileSync(join(root, "src/styles/base.css"), "utf8");
const pickerCss = readFileSync(
  join(root, "src/styles/widgets/folder-picker.css"),
  "utf8",
);

/** Devuelve el cuerpo de la primera regla que incluye el selector (también
 *  si la regla agrupa varios selectores con comas). */
function ruleBody(source: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = source.match(
    new RegExp(`${escaped}(?:\\s*,\\s*[^\\{]+?)*\\s*\\{([^}]*)\\}`),
  );
  expect(match, `regla CSS ausente: ${selector}`).not.toBeNull();
  return match![1]!;
}

describe("estilo del picker de carpetas y editor de bloques (022, rediseño plano)", () => {
  it("el picker va debajo de los controles, a ancho completo, en columna", () => {
    // El host es columna con controles envueltos: el picker cae debajo,
    // nunca al lado, como ítem flex de una fila.
    expect(ruleBody(baseCss, ".nv-settings-form__blocks-base-row")).toContain(
      "flex-direction: column",
    );
    expect(ruleBody(baseCss, ".nv-settings-form__blocks-add")).toContain(
      "flex-direction: column",
    );
    expect(baseCss).not.toContain("flex: 1 1 100%");
  });

  it("el picker vive en su propio archivo, fuera de base.css", () => {
    expect(pickerCss).toContain(".nv-folder-picker__row");
    expect(baseCss).not.toContain(".nv-folder-picker__row");
  });

  it("las filas del árbol no heredan el botón gris del tema", () => {
    const row = ruleBody(pickerCss, ".nv-modal, .nv-settings, .nv-dialog) .nv-folder-picker__row");
    expect(row).toContain("background: transparent");
    expect(row).toContain("box-shadow: none");
    expect(row).toContain("border: 0");
    expect(row).toContain("appearance: none");
  });

  it("la tarjeta de sección tiene superficie y la base es un breadcrumb plano", () => {
    expect(ruleBody(baseCss, ".nv-settings-form__blocks-section")).toContain(
      "background: var(--nv-surface",
    );
    expect(ruleBody(baseCss, ".nv-settings-form__blocks-base")).toContain(
      "border-radius: 8px",
    );
    expect(baseCss).toContain(".nv-settings-form__blocks-base-seg");
    // Sin píldoras ni punteados.
    expect(baseCss).not.toContain("border-radius: 999px");
    expect(baseCss).not.toContain("border: 1px dashed");
  });

  it("los botones del editor son uniformes: borde suave, fondo plano e icono", () => {
    const button = ruleBody(baseCss, ".nv-modal :is(.nv-settings-form__blocks-remove");
    expect(button).toContain("border: 1px solid var(--nv-border-soft)");
    expect(button).toContain("display: inline-flex");
    expect(baseCss).toContain(".nv-settings-form__btn-icon");
  });
});
