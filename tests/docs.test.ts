import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (name: string) => readFileSync(join(root, name), "utf8");

const WIDGET_TYPES = [
  "tasks",
  "recent",
  "today",
  "ramos",
  "stats",
  "blocks",
  "week",
  "progress",
  "pinned",
  "photo",
];

describe("documentación actual (registry.ts / settings-tab.ts)", () => {
  it("README nombra los 10 widgets del catálogo, Vikunja y esquemas", () => {
    const readme = read("README.md");
    for (const type of WIDGET_TYPES) expect(readme).toContain(`\`${type}\``);
    expect(readme).toMatch(/vikunja/i);
    expect(readme).toMatch(/schema|scheme/i);
    expect(readme).not.toMatch(/the 7 widgets/i);
  });

  it("README documenta Vikunja local y remoto, secciones de Ajustes y secretos", () => {
    const readme = read("README.md");
    expect(readme).toContain("https://");
    expect(readme).toContain("localhost");
    for (const section of [
      "General",
      "Scheme",
      "Canvas",
      "Projects",
      "Courses",
      "Vikunja",
      "Advanced",
    ]) {
      expect(readme).toContain(section);
    }
    expect(readme).toMatch(/SecretStorage|secretStorage/);
    expect(readme).toMatch(/telemetry/i);
  });

  it("manual-verification cubre los 10 widgets, Vikunja y esquemas", () => {
    const manual = read("docs/manual-verification.md");
    for (const type of WIDGET_TYPES) expect(manual).toContain(`\`${type}\``);
    expect(manual).toMatch(/vikunja/i);
    expect(manual).toMatch(/esquema/i);
  });

  it("ningún doc usa rutas absolutas personales", () => {
    for (const name of [
      "README.md",
      "docs/manual-verification.md",
      "docs/PUBLISHING.md",
      "docs/runtime-provenance.md",
    ]) {
      // Solo rutas absolutas (/home/…, /mnt/…, /Users/…); `99. Meta/home/…` es relativa.
      expect(read(name)).not.toMatch(/(?<![\w.\-/])\/(?:home|mnt|Users)\//);
    }
  });

  it("PUBLISHING.md describe el envío al directorio y el tag sin prefijo v", () => {
    const publishing = read("docs/PUBLISHING.md");
    expect(publishing).toContain("community.obsidian.md");
    expect(publishing).toContain("no `v` prefix");
    expect(publishing).toContain("main.js");
    expect(publishing).toContain("manifest.json");
    expect(publishing).toContain("styles.css");
  });
});
