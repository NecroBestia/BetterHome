import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (name: string) => readFileSync(join(root, name), "utf8");
const readJson = (name: string) => JSON.parse(read(name)) as Record<string, unknown>;

describe("artefactos de publicación", () => {
  it("manifest cumple los requisitos de la comunidad de Obsidian", () => {
    const manifest = readJson("manifest.json");
    const id = String(manifest.id);
    expect(id).toMatch(/^[a-z][a-z0-9-]*$/);
    expect(id).not.toContain("obsidian");
    expect(id.endsWith("plugin")).toBe(false);
    expect(String(manifest.name)).not.toMatch(/obsidian|plugin/i);
    expect(String(manifest.version)).toMatch(/^\d+\.\d+\.\d+$/);
    expect(String(manifest.minAppVersion)).toMatch(/^\d+\.\d+\.\d+$/);
    const description = String(manifest.description);
    expect(description.length).toBeLessThanOrEqual(250);
    expect(description.endsWith(".")).toBe(true);
    expect(manifest.isDesktopOnly).toBe(false);
    expect(String(manifest.authorUrl)).toMatch(/^https:\/\//);
    expect(manifest.fundingUrl).toBeUndefined();
  });

  it("versions.json mapea la versión actual a su minAppVersion", () => {
    const manifest = readJson("manifest.json");
    const versions = readJson("versions.json") as Record<string, unknown>;
    const entryMin = versions[String(manifest.version)];
    expect(entryMin).toBe(manifest.minAppVersion);
    for (const [version, minApp] of Object.entries(versions)) {
      expect(version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(minApp).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });

  it("LICENSE existe y declara la licencia MIT", () => {
    expect(existsSync(join(root, "LICENSE"))).toBe(true);
    const license = read("LICENSE");
    expect(license).toContain("MIT License");
    expect(license).toContain("Permission is hereby granted");
  });

  it("la descripción del manifest es genérica y no menciona el vault del autor", () => {
    const manifest = readJson("manifest.json");
    expect(String(manifest.description)).not.toMatch(/Necros vault/i);
    expect(String(manifest.description).length).toBeGreaterThan(10);
  });

  it("el build de release no embebe sourcemap inline", () => {
    expect(read("esbuild.config.mjs")).not.toContain('sourcemap: "inline"');
  });

  it("hay CI mínimo que ejecuta npm run verify", () => {
    const workflow = join(root, ".github/workflows/verify.yml");
    expect(existsSync(workflow)).toBe(true);
    expect(readFileSync(workflow, "utf8")).toContain("npm run verify");
  });

  it("hay workflow de release que adjunta main.js, manifest.json y styles.css al tag", () => {
    const workflow = join(root, ".github/workflows/release.yml");
    expect(existsSync(workflow)).toBe(true);
    const content = readFileSync(workflow, "utf8");
    expect(content).toContain("gh release create");
    expect(content).toContain("main.js manifest.json styles.css");
    expect(content).toMatch(/tags:/);
    expect(content).toContain("attestations: write");
  });
});
