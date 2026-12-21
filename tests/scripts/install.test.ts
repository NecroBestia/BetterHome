import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { installPlugin, parseArgs, resolveVault } from "../../scripts/install.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, "../../scripts/install.mjs");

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

function makeArtifacts(root: string, version = "0.5.0"): void {
  writeFileSync(
    join(root, "manifest.json"),
    JSON.stringify({ id: "better-home", name: "BetterHome", version }),
  );
  writeFileSync(join(root, "main.js"), "console.log('main');\n");
  writeFileSync(join(root, "styles.css"), ".x{color:red}\n");
}

describe("scripts/install.mjs (instalador multiplataforma)", () => {
  it("parsea argumentos y resuelve el vault desde argumento, env o alias legacy", () => {
    expect(parseArgs(["/vault", "--version", "0.5.0", "--from-release"])).toEqual({
      vault: "/vault",
      version: "0.5.0",
      fromRelease: true,
      help: false,
    });
    expect(parseArgs(["--version=0.4.0", "-h"]).version).toBe("0.4.0");
    expect(parseArgs(["-h"]).help).toBe(true);

    const cwd = tempDir("bh-install-cwd-");
    const vaultArg = join(tempDir("bh-install-vault-arg-"), "vault");
    const vaultEnv = join(tempDir("bh-install-vault-env-"), "vault");
    const vaultLegacy = join(tempDir("bh-install-vault-legacy-"), "vault");
    for (const vault of [vaultArg, vaultEnv, vaultLegacy]) mkdirSync(vault);

    expect(resolveVault([vaultArg], {}, cwd).vault).toBe(resolve(vaultArg));
    expect(resolveVault([], { BETTERHOME_VAULT: vaultEnv }, cwd).vault).toBe(resolve(vaultEnv));
    expect(resolveVault([], { BETTERHOME_VAULT: vaultEnv, NECROS_VAULT: vaultLegacy }, cwd).vault).toBe(
      resolve(vaultEnv),
    );
    expect(resolveVault([], { NECROS_VAULT: vaultLegacy }, cwd).vault).toBe(resolve(vaultLegacy));
    expect(resolveVault([vaultArg], { BETTERHOME_VAULT: vaultEnv }, cwd).vault).toBe(resolve(vaultArg));
  });

  it("expande ~, quita comillas y falla claro si el vault no existe o no es carpeta", () => {
    const home = tempDir("bh-install-home-");
    const vault = join(home, "My Vault");
    mkdirSync(vault);
    const cwd = tempDir("bh-install-cwd-");

    expect(resolveVault(["~/My Vault"], {}, cwd, home).vault).toBe(resolve(vault));
    expect(resolveVault([`"${vault}"`], {}, cwd, home).vault).toBe(resolve(vault));
    expect(() => resolveVault([], {}, cwd, home)).toThrow(/Missing vault path/);
    expect(() => resolveVault([join(home, "no-existe")], {}, cwd, home)).toThrow(
      /does not exist or is not a directory/,
    );
    const file = join(home, "archivo.txt");
    writeFileSync(file, "x");
    expect(() => resolveVault([file], {}, cwd, home)).toThrow(/not a directory/);
  });

  it("instala artefactos locales creando las carpetas y sin tocar data.json", async () => {
    const root = tempDir("bh-install-src-");
    makeArtifacts(root);
    const vault = tempDir("bh-install-vault-");
    const dest = join(vault, ".obsidian", "plugins", "better-home");
    mkdirSync(dest, { recursive: true });
    writeFileSync(join(dest, "data.json"), '{"keep":true}');
    const cwd = tempDir("bh-install-cwd-");

    const result = await installPlugin({
      argv: [vault],
      env: {},
      cwd,
      roots: [root],
      fetchImpl: (async () => {
        throw new Error("no debería descargar");
      }) as never,
    });

    expect(result).toEqual({
      dest,
      id: "better-home",
      version: "0.5.0",
      source: "local",
    });
    expect(readFileSync(join(dest, "main.js"), "utf8")).toBe("console.log('main');\n");
    expect(readFileSync(join(dest, "styles.css"), "utf8")).toBe(".x{color:red}\n");
    expect(JSON.parse(readFileSync(join(dest, "manifest.json"), "utf8")).version).toBe("0.5.0");
    expect(readFileSync(join(dest, "data.json"), "utf8")).toBe('{"keep":true}');
  });

  it("descarga del release más reciente si no hay artefactos locales", async () => {
    const vault = tempDir("bh-install-vault-");
    const calls: string[] = [];
    const files: Record<string, string> = {
      "manifest.json": JSON.stringify({ id: "better-home", version: "0.5.0" }),
      "main.js": "console.log('remote');\n",
      "styles.css": ".remote{}\n",
    };
    const fetchImpl = async (url: string) => {
      calls.push(url);
      const name = url.split("/").pop() ?? "";
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => Buffer.from(files[name] ?? ""),
      };
    };

    const result = await installPlugin({
      argv: [vault],
      env: {},
      roots: [],
      fetchImpl: fetchImpl as never,
    });

    expect(result.source).toBe("release");
    expect(result.version).toBe("0.5.0");
    expect(calls).toEqual([
      "https://github.com/NecroBestia/BetterHome/releases/latest/download/main.js",
      "https://github.com/NecroBestia/BetterHome/releases/latest/download/manifest.json",
      "https://github.com/NecroBestia/BetterHome/releases/latest/download/styles.css",
    ]);
    const dest = join(vault, ".obsidian", "plugins", "better-home");
    expect(readFileSync(join(dest, "main.js"), "utf8")).toBe(files["main.js"]);
    expect(readFileSync(join(dest, "styles.css"), "utf8")).toBe(files["styles.css"]);
  });

  it("--version baja una release específica e ignora artefactos locales", async () => {
    const root = tempDir("bh-install-src-");
    makeArtifacts(root, "0.5.0");
    const vault = tempDir("bh-install-vault-");
    const calls: string[] = [];
    const fetchImpl = async (url: string) => {
      calls.push(url);
      const name = url.split("/").pop() ?? "";
      const body =
        name === "manifest.json"
          ? JSON.stringify({ id: "better-home", version: "0.4.0" })
          : `remote ${name}`;
      return { ok: true, status: 200, arrayBuffer: async () => Buffer.from(body) };
    };

    const result = await installPlugin({
      argv: [vault, "--version=0.4.0"],
      env: {},
      roots: [root],
      fetchImpl: fetchImpl as never,
    });

    expect(result.source).toBe("release");
    expect(result.version).toBe("0.4.0");
    expect(calls.every((url) => url.includes("/releases/download/0.4.0/"))).toBe(true);
  });

  it("valida versión, respuestas HTTP y manifest antes de escribir", async () => {
    const root = tempDir("bh-install-src-");
    makeArtifacts(root);
    writeFileSync(join(root, "manifest.json"), JSON.stringify({ id: "../evil", version: "0.5.0" }));
    const vault = tempDir("bh-install-vault-");

    await expect(
      installPlugin({ argv: [vault, "--version", "nope"], roots: [root], fetchImpl: (() => {}) as never }),
    ).rejects.toThrow(/Invalid version/);

    await expect(
      installPlugin({
        argv: [vault],
        roots: [],
        fetchImpl: (async () => ({ ok: false, status: 404, arrayBuffer: async () => Buffer.alloc(0) })) as never,
      }),
    ).rejects.toThrow(/Could not download main\.js.*HTTP 404/);

    await expect(
      installPlugin({
        argv: [vault],
        roots: [root],
        fetchImpl: (async () => {
          throw new Error("no");
        }) as never,
      }),
    ).rejects.toThrow(/valid plugin id/);
    expect(existsSync(join(vault, ".obsidian"))).toBe(false);
  });

  it("la CLI instala usando artefactos locales y --help muestra la ayuda", () => {
    const root = tempDir("bh-install-cli-src-");
    makeArtifacts(root);
    const copiedScript = join(root, "install.mjs");
    copyFileSync(script, copiedScript);
    const vault = tempDir("bh-install-cli-vault-");

    const run = spawnSync(process.execPath, [copiedScript, vault], {
      cwd: root,
      encoding: "utf8",
    });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain("BetterHome 0.5.0 installed");
    expect(existsSync(join(vault, ".obsidian", "plugins", "better-home", "main.js"))).toBe(true);

    const help = spawnSync(process.execPath, [copiedScript, "--help"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("Usage:");
    expect(help.stdout).toContain("BETTERHOME_VAULT");
  });

  it("la CLI termina con código 1 y mensaje claro si falta el vault", () => {
    const result = spawnSync(process.execPath, [script], {
      env: { ...process.env, BETTERHOME_VAULT: "", NECROS_VAULT: "" },
      encoding: "utf8",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("Missing vault path");
  });
});
