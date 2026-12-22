import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const css = readFileSync(join(root, "src/styles/widgets/ramos.css"), "utf8");

function ruleBody(source: string, selector: string, mustContain?: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const bodies = [...source.matchAll(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, "g"))].map(
    (match) => match[1]!,
  );
  expect(bodies.length, `regla CSS ausente: ${selector}`).toBeGreaterThan(0);
  if (mustContain === undefined) return bodies[0]!;
  const body = bodies.find((candidate) => candidate.includes(mustContain));
  expect(body, `regla sin "${mustContain}": ${selector}`).toBeDefined();
  return body!;
}

describe("Ramos académicos: tarjetas uniformes por fila", () => {
  it("las grillas de tarjetas activas y de secciones estiran las tarjetas a la altura de la fila", () => {
    for (const selector of [".nv-ramos__active", ".nv-ramos__section-body"]) {
      const body = ruleBody(css, selector, "display: grid");
      expect(body).toContain("align-items: stretch");
      expect(body).not.toMatch(/align-items:\s*start/);
    }
  });

  it("la tarjeta es flex en columna para llenar la altura de la celda", () => {
    const card = ruleBody(css, ".nv-ramos__card", "display: flex");
    expect(card).toContain("flex-direction: column");
  });
});
