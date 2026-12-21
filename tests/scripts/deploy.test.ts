import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { deploy, resolveVaultDir } from "../../scripts/deploy.mjs";

const temps: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  while (temps.length > 0) {
    rmSync(temps.pop()!, { recursive: true, force: true });
  }
});

describe("scripts/deploy.mjs", () => {
  it("exige la ruta del vault: no hay ruta personal por defecto", () => {
    expect(() => resolveVaultDir([], {})).toThrow(/Falta el vault destino/);
    expect(() => resolveVaultDir([], { BETTERHOME_VAULT: "   " })).toThrow(
      /Falta el vault destino/,
    );
  });

  it("acepta argumento o BETTERHOME_VAULT (y NECROS_VAULT legacy), con prioridad del argumento", () => {
    const fromArg = tempDir("betterhome-vault-arg-");
    const fromEnv = tempDir("betterhome-vault-env-");
    const legacyEnv = tempDir("betterhome-vault-legacy-");
    expect(resolveVaultDir([fromArg], { BETTERHOME_VAULT: fromEnv })).toBe(fromArg);
    expect(resolveVaultDir([], { BETTERHOME_VAULT: fromEnv })).toBe(fromEnv);
    expect(resolveVaultDir([], { NECROS_VAULT: legacyEnv })).toBe(legacyEnv);
    expect(
      resolveVaultDir([], { BETTERHOME_VAULT: fromEnv, NECROS_VAULT: legacyEnv }),
    ).toBe(fromEnv);
  });

  it("rechaza una ruta inexistente o que no es carpeta", () => {
    const dir = tempDir("necros-vault-");
    const file = join(dir, "archivo.txt");
    writeFileSync(file, "x");
    expect(() => resolveVaultDir([join(dir, "no-existe")], {})).toThrow(
      /no existe o no es una carpeta/,
    );
    expect(() => resolveVaultDir([file], {})).toThrow(
      /no existe o no es una carpeta/,
    );
  });

  it("copia main.js, manifest.json y styles.css al plugin del vault según manifest.id", () => {
    const root = tempDir("betterhome-src-");
    writeFileSync(join(root, "manifest.json"), JSON.stringify({ id: "better-home" }));
    for (const file of ["main.js", "styles.css"]) {
      writeFileSync(join(root, file), `contenido ${file}`);
    }
    const vault = tempDir("betterhome-vault-");
    const dest = deploy({ root, argv: [vault], env: {} });
    expect(dest).toBe(join(vault, ".obsidian", "plugins", "better-home"));
    for (const file of ["main.js", "styles.css"]) {
      expect(readFileSync(join(dest, file), "utf8")).toBe(`contenido ${file}`);
    }
    expect(JSON.parse(readFileSync(join(dest, "manifest.json"), "utf8"))).toEqual({
      id: "better-home",
    });
  });

  it("si falta un artefacto falla antes de crear la carpeta destino", () => {
    const root = tempDir("betterhome-src-");
    writeFileSync(join(root, "main.js"), "x");
    const vault = tempDir("betterhome-vault-");
    expect(() => deploy({ root, argv: [vault], env: {} })).toThrow(
      /Falta manifest\.json/,
    );
    expect(existsSync(join(vault, ".obsidian"))).toBe(false);
  });

  it("como CLI termina con código 1 y mensaje claro si falta el vault", () => {
    const script = join(
      dirname(fileURLToPath(import.meta.url)),
      "../../scripts/deploy.mjs",
    );
    const result = spawnSync(process.execPath, [script], {
      env: { ...process.env, BETTERHOME_VAULT: "", NECROS_VAULT: "" },
      encoding: "utf8",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Falta el vault destino");
  });
});
