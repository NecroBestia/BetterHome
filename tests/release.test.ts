import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function readJson(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(root, name), "utf8")) as Record<string, unknown>;
}

describe("release 0.5.1", () => {
  it("manifest, package.json y package-lock.json declaran la misma versión 0.5.1", () => {
    const manifest = readJson("manifest.json");
    const pkg = readJson("package.json");
    const lock = readJson("package-lock.json");
    expect(manifest.version).toBe("0.5.1");
    expect(pkg.version).toBe("0.5.1");
    expect(lock.version).toBe("0.5.1");
    expect(manifest.id).toBe(pkg.name);
  });

  it("CHANGELOG.md documenta 0.5.1 con los cambios desde 0.5.0", () => {
    const changelog = readFileSync(join(root, "CHANGELOG.md"), "utf8");
    expect(changelog).toContain("## [0.5.1]");
    expect(changelog).toContain("0.5.0");
    expect(changelog).toContain("BetterHome");
    expect(changelog).toMatch(/Ramos académicos/);
    expect(changelog).toMatch(/altura/);
  });
});
