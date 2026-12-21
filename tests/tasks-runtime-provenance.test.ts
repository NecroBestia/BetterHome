import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const runtimePath = join(root, "src/tasks/runtime.js");
const docPath = join(root, "docs/runtime-provenance.md");

describe("runtime de tareas vendorizado", () => {
  it("coincide con el SHA-256 documentado de la copia local", () => {
    const hash = createHash("sha256").update(readFileSync(runtimePath)).digest("hex");
    const doc = readFileSync(docPath, "utf8");
    // Cualquier cambio al bundle o a los parches debe actualizar docs/runtime-provenance.md.
    expect(doc).toContain(hash);
  });

  it("conserva el shim ESM y los parches documentados", () => {
    const source = readFileSync(runtimePath, "utf8");
    expect(source).toContain("export default NecrosTasks;");
    expect(source).toMatch(/export const \{[^}]*createTaskIndex/);
    expect(source).toMatch(/export const \{[^}]*readProjectRegistry/);
    expect(source).toContain("scanPaths");
    expect(source).toContain("preferencesKey");
    expect(source).toContain("persistPreferences");
    expect(source).toContain("onRequestCreateProject");
  });
});
