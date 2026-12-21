import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const css = readFileSync(join(root, "src/styles/widgets/tasks.css"), "utf8");
const marker = "/* --- Look de referencia del Kanban";
const start = css.indexOf(marker);
const section = start >= 0 ? css.slice(start) : "";

/** Devuelve el cuerpo de la primera regla del look que incluye el selector. */
function ruleBody(source: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = source.match(
    new RegExp(`${escaped}(?:\\s*,\\s*[^\\{]+?)*\\s*\\{([^}]*)\\}`),
  );
  expect(match, `regla CSS ausente: ${selector}`).not.toBeNull();
  return match![1]!;
}

describe("look Kanban de referencia (scoped a .nv-tasks__board)", () => {
  it("existe la sección del look y ningún selector sale de .nv-tasks", () => {
    expect(section.length).toBeGreaterThan(0);
    const blocks = [
      ...section
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .matchAll(/([^{}]+)\{[^{}]*\}/g),
    ].map((match) => match[1]!.trim());
    expect(blocks.length).toBeGreaterThan(20);
    for (const selectors of blocks) {
      expect(selectors).toMatch(/\.nv-tasks(?:__board|\s)/);
    }
  });

  it("declara los iconos como custom props y los usa con mask en el header", () => {
    const rootRule = ruleBody(section, ".nv-tasks__board > .necros-home");
    expect(rootRule).toContain("--nv-icon-plus: url(");
    expect(rootRule).toContain("--nv-icon-refresh: url(");
    expect(rootRule).toContain("--nv-icon-note: url(");

    const plus = ruleBody(
      section,
      ".nv-tasks__board .necros-home .nv-header-actions button::before",
    );
    expect(plus).toContain("background-color: currentColor");
    expect(plus).toContain("mask: var(--nv-icon-plus) center / contain no-repeat");

    const refresh = ruleBody(
      section,
      ".nv-tasks__board .necros-home .nv-header-actions button:nth-last-child(1)::before",
    );
    expect(refresh).toContain("mask-image: var(--nv-icon-refresh)");
  });

  it("tabs de vista: la activa es una caja sutil sin subrayado", () => {
    const base = ruleBody(
      section,
      ".nv-tasks__board .necros-home .nv-context-bar > .nv-toolbar button",
    );
    expect(base).toContain("border: 0");
    expect(base).toContain("background: transparent");

    const active = ruleBody(
      section,
      '.nv-tasks__board .necros-home .nv-context-bar > .nv-toolbar button[aria-pressed="true"]',
    );
    expect(active).toContain("background: var(--nv-project-selected)");
    expect(active).not.toContain("border-block-end");
    expect(active).not.toContain("text-decoration");
  });

  it("chips de proyecto con barra inferior del color y contorno+tinte activos", () => {
    const chip = ruleBody(
      section,
      ".nv-tasks__board .necros-home .nv-project-tabs button[data-nv-vikunja-project]",
    );
    expect(chip).toContain(
      "border-block-end: 2px solid var(--nv-project-color, var(--nv-border-strong))",
    );
    expect(chip).toContain("border-radius: 4px 4px 0 0");

    const active = ruleBody(
      section,
      '.nv-tasks__board .necros-home .nv-project-tabs button[data-nv-vikunja-project][aria-pressed="true"]',
    );
    expect(active).toContain(
      "border-color: var(--nv-project-color, var(--nv-border-strong))",
    );
    expect(active).toContain("border-block-end-width: 2px");
    expect(active).toContain(
      "background: color-mix(in srgb, var(--nv-project-color, var(--nv-border-strong)) 12%, transparent)",
    );

    const add = ruleBody(
      section,
      ".nv-tasks__board .necros-home .nv-project-tabs .nv-project-tabs__add",
    );
    expect(add).toContain("inline-size: 30px");
    expect(add).toContain("min-block-size: 30px");
  });

  it("columnas, estado vacío y tarjetas con radio 4px e icono de nota", () => {
    const column = ruleBody(
      section,
      ".nv-tasks__board .necros-home .nv-column",
    );
    expect(column).toContain("border: 1px solid var(--nv-border)");
    expect(column).toContain("border-radius: 4px");
    expect(column).toContain("background: var(--nv-section-bg)");

    const note = ruleBody(
      section,
      ".nv-tasks__board .necros-home .nv-empty-column::before",
    );
    expect(note).toContain("mask: var(--nv-icon-note) center / contain no-repeat");

    const task = ruleBody(section, ".nv-tasks__board .necros-home .nv-task");
    expect(task).toContain("border-color: var(--nv-border-soft)");
    expect(task).toContain("border-radius: 4px");
    expect(task).toContain("background: var(--nv-card-bg)");
  });

  it("píldora de escritura con borde neutro y punto ámbar", () => {
    const pill = ruleBody(
      section,
      ".nv-tasks > .nv-tasks__controls .nv-tasks__writes-toggle",
    );
    expect(pill).toContain("border-radius: 4px");

    const active = ruleBody(
      section,
      '.nv-tasks > .nv-tasks__controls .nv-tasks__writes-toggle[aria-pressed="true"]',
    );
    expect(active).toContain("border-color: var(--nv-border-strong)");
    expect(active).toContain("background: transparent");

    // El punto ámbar vive en el chrome del widget, fuera del tablero.
    const dot = ruleBody(
      css,
      '.nv-tasks__writes-toggle[aria-pressed="true"]::before',
    );
    expect(dot).toContain("background: var(--interactive-accent)");
  });
});
