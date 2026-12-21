import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

type Layer = "domain" | "application" | "infrastructure" | "presentation" | "composition";
type SourceFile = { path: string; content: string };

const LAYERS: Layer[] = [
  "domain",
  "application",
  "infrastructure",
  "presentation",
  "composition",
];

// layer -> módulos bare prohibidos y capas destino prohibidas.
const RULES: Record<Layer, { bare: string[]; targetLayers: Layer[] }> = {
  domain: { bare: ["obsidian"], targetLayers: ["application", "infrastructure", "presentation", "composition"] },
  application: { bare: ["obsidian"], targetLayers: ["infrastructure", "presentation", "composition"] },
  infrastructure: { bare: [], targetLayers: ["presentation", "composition"] },
  presentation: { bare: [], targetLayers: ["infrastructure", "composition"] },
  composition: { bare: [], targetLayers: [] },
};

function layerOf(path: string): Layer | null {
  const normalized = path.split(sep).join("/");
  for (const layer of LAYERS) {
    if (new RegExp(`(^|/)${layer}/`).test(normalized)) return layer;
  }
  return null;
}

function importSpecifiers(content: string): string[] {
  const found = new Set<string>();
  const patterns = [
    /\bfrom\s+["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /^\s*import\s+["']([^"']+)["']/gm,
    /^\s*export\s+.*\sfrom\s+["']([^"']+)["']/gm,
  ];
  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(content)) !== null) found.add(match[1]!);
  }
  return [...found];
}

function resolveRelative(fromPath: string, spec: string): string {
  const parts = fromPath.split(sep).join("/").split("/");
  parts.pop(); // el archivo mismo
  for (const piece of spec.replace(/^\.\//, "").split("/")) {
    if (piece === "." || piece === "") continue;
    if (piece === "..") parts.pop();
    else parts.push(piece);
  }
  return parts.join("/");
}

function findViolations(files: SourceFile[]): string[] {
  const violations: string[] = [];
  for (const file of files) {
    const layer = layerOf(file.path);
    if (!layer) continue; // main.ts, constants.ts, etc. no pertenecen a una capa.
    const rule = RULES[layer];

    for (const spec of importSpecifiers(file.content)) {
      const isBare = !spec.startsWith(".");
      if (isBare) {
        if (rule.bare.some((name) => spec === name || spec.startsWith(`${name}/`))) {
          violations.push(`${file.path}: importa módulo prohibido "${spec}"`);
        }
        continue;
      }
      const resolved = resolveRelative(file.path, spec);
      for (const forbidden of rule.targetLayers) {
        if (new RegExp(`(^|/)${forbidden}/`).test(resolved)) {
          violations.push(`${file.path}: importa capa prohibida "${forbidden}" (${spec})`);
        }
      }
    }

    if (layer === "domain" || layer === "application") {
      if (/\bapp\.(vault|metadataCache)\b/.test(file.content)) {
        violations.push(`${file.path}: usa app.vault/app.metadataCache`);
      }
      if (/\bnew\s+Notice\b/.test(file.content)) {
        violations.push(`${file.path}: usa new Notice`);
      }
    }
  }
  return violations;
}

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile() && entry.name.endsWith(".ts")) out.push(full);
  }
  return out;
}

function readSourceFiles(): SourceFile[] {
  const here = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(here, "..");
  const srcRoot = join(repoRoot, "src");
  return walk(srcRoot).map((absolute) => ({
    path: relative(repoRoot, absolute).split(sep).join("/"),
    content: readFileSync(absolute, "utf8"),
  }));
}

describe("findViolations (checker)", () => {
  it("detecta import de obsidian en domain", () => {
    const v = findViolations([
      { path: "src/domain/x.ts", content: 'import { Notice } from "obsidian";' },
    ]);
    expect(v.join("\n")).toMatch(/módulo prohibido "obsidian"/);
  });

  it("detecta import de application desde domain", () => {
    const v = findViolations([
      { path: "src/domain/x.ts", content: 'import type { Foo } from "../application/ports";' },
    ]);
    expect(v.join("\n")).toMatch(/capa prohibida "application"/);
  });

  it("detecta import de infrastructure desde application", () => {
    const v = findViolations([
      { path: "src/application/x.ts", content: 'import { A } from "../infrastructure/a";' },
    ]);
    expect(v.join("\n")).toMatch(/capa prohibida "infrastructure"/);
  });

  it("detecta import de infrastructure desde presentation", () => {
    const v = findViolations([
      { path: "src/presentation/x.ts", content: 'import { A } from "../infrastructure/a";' },
    ]);
    expect(v.join("\n")).toMatch(/capa prohibida "infrastructure"/);
  });

  it("detecta import de composition desde presentation", () => {
    const v = findViolations([
      {
        path: "src/presentation/x.ts",
        content: 'import type { Container } from "../composition/container";',
      },
    ]);
    expect(v.join("\n")).toMatch(/capa prohibida "composition"/);
  });

  it("detecta app.vault y new Notice en domain/application", () => {
    const v = findViolations([
      {
        path: "src/application/x.ts",
        content: "const a = app.vault.getMarkdownFiles(); new Notice('x');",
      },
    ]);
    expect(v.join("\n")).toMatch(/app\.vault/);
    expect(v.join("\n")).toMatch(/new Notice/);
  });

  it("no marca imports permitidos ni archivos sin capa", () => {
    expect(
      findViolations([
        { path: "src/domain/x.ts", content: 'import type { A } from "./model";' },
        { path: "src/application/x.ts", content: 'import type { A } from "../domain/model";' },
        { path: "src/main.ts", content: 'import { Plugin } from "obsidian";' },
      ]),
    ).toEqual([]);
  });
});

describe("arquitectura del repo", () => {
  it("respeta la regla de dependencias entre capas", () => {
    const violations = findViolations(readSourceFiles());
    expect(violations.join("\n")).toBe("");
  });
});
