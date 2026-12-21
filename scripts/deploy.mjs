import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const ARTIFACTS = ["main.js", "manifest.json", "styles.css"];

/**
 * Resuelve el vault destino: argumento posicional (`npm run deploy -- <Vault>`)
 * o `BETTERHOME_VAULT` / `NECROS_VAULT` (legacy). No hay ruta por defecto.
 */
export function resolveVaultDir(argv = process.argv.slice(2), env = process.env) {
  const fromArg = argv.find((arg) => !arg.startsWith("-") && arg.trim() !== "");
  const fromEnv =
    typeof env.BETTERHOME_VAULT === "string" && env.BETTERHOME_VAULT.trim() !== ""
      ? env.BETTERHOME_VAULT.trim()
      : typeof env.NECROS_VAULT === "string"
        ? env.NECROS_VAULT.trim()
        : "";
  const chosen = (fromArg ?? fromEnv).trim();
  if (!chosen) {
    throw new Error(
      "Falta el vault destino: pasá la ruta como argumento (`npm run deploy -- <Vault>`) o definí BETTERHOME_VAULT=<Vault>.",
    );
  }
  const vault = resolve(chosen);
  if (!existsSync(vault) || !statSync(vault).isDirectory()) {
    throw new Error(`El vault destino no existe o no es una carpeta: ${vault}`);
  }
  return vault;
}

/** Carpeta destino dentro del vault: `<vault>/.obsidian/plugins/<manifest.id>/`. */
function pluginFolder(root = projectRoot) {
  const manifestPath = join(root, "manifest.json");
  if (!existsSync(manifestPath)) {
    throw new Error("Falta manifest.json; ejecutá npm run build antes de deployar");
  }
  let id;
  try {
    id = JSON.parse(readFileSync(manifestPath, "utf8")).id;
  } catch {
    throw new Error("manifest.json no es JSON válido");
  }
  if (typeof id !== "string" || !/^[a-z][a-z0-9-]*$/.test(id)) {
    throw new Error("manifest.json no tiene un id de plugin válido");
  }
  return join(".obsidian", "plugins", id);
}

/** Copia los artefactos de build al plugin dentro del vault; devuelve el destino. */
export function deploy({
  argv = process.argv.slice(2),
  env = process.env,
  root = projectRoot,
} = {}) {
  const vault = resolveVaultDir(argv, env);
  const dest = join(vault, pluginFolder(root));
  const copies = ARTIFACTS.map((file) => {
    const src = join(root, file);
    if (!existsSync(src)) {
      throw new Error(`Falta ${file}; ejecutá npm run build antes de deployar`);
    }
    return [src, join(dest, file)];
  });
  mkdirSync(dest, { recursive: true });
  for (const [src, target] of copies) copyFileSync(src, target);
  return dest;
}

function canonicalPath(file) {
  try {
    return realpathSync(file);
  } catch {
    return resolve(file);
  }
}

function isMainModule() {
  const entry = process.argv[1];
  if (!entry) return false;
  const left = canonicalPath(entry);
  const right = canonicalPath(fileURLToPath(import.meta.url));
  return process.platform === "win32"
    ? left.toLowerCase() === right.toLowerCase()
    : left === right;
}

if (isMainModule()) {
  try {
    console.log(`Deployado a ${deploy()}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
