import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const css = readFileSync(join(root, "src/styles/base.css"), "utf8");
const pickerCss = readFileSync(
  join(root, "src/styles/widgets/folder-picker.css"),
  "utf8",
);

/** Devuelve el cuerpo de la primera regla cuyo selector coincide exactamente. */
function ruleBody(selector: string, source: string = css): string {
  const match = source.match(
    new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`),
  );
  expect(match, `regla CSS ausente: ${selector}`).not.toBeNull();
  return match![1]!;
}

describe("modal de configuración: scroll (019)", () => {
  it("el shell limita su altura al viewport y se comporta como flex en columna", () => {
    const shell = ruleBody(".modal.nv-modal-shell");
    expect(shell).toContain("display: flex");
    expect(shell).toContain("flex-direction: column");
    // Fallback vh primero, dvh después (el navegador sin dvh ignora la segunda).
    expect(shell).toContain("max-height: calc(100vh - 32px)");
    expect(shell).toContain("max-height: calc(100dvh - 32px)");
    expect(shell.indexOf("100vh")).toBeLessThan(shell.indexOf("100dvh"));
  });

  it("el contenido es la región desplazable y el título queda fijo", () => {
    const content = ruleBody(".nv-modal-shell .modal-content");
    expect(content).toContain("overflow-y: auto");
    expect(content).toContain("flex: 1 1 auto");
    expect(content).toContain("min-height: 0");
    expect(ruleBody(".nv-modal-shell .modal-title-container")).toContain(
      "flex: 0 0 auto",
    );
  });

  it("el árbol del picker no atrapa el scroll del modal", () => {
    const body = ruleBody(".nv-folder-picker__body", pickerCss);
    expect(body).toContain("max-height: 260px");
    expect(body).toContain("overflow-y: auto");
    expect(body).toContain("overscroll-behavior: contain");
  });

  it("las acciones quedan al final del formulario, sin sticky (021)", () => {
    // Un `sticky` inferior dentro del flex-column hace que el último campo
    // asome debajo de la barra de acciones al hacer scroll.
    const actions = ruleBody(".nv-settings-form__actions");
    expect(actions).not.toContain("position: sticky");
    expect(actions).not.toContain("bottom:");
    expect(actions).not.toContain("z-index:");
  });
});
