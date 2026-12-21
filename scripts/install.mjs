#!/usr/bin/env node
// Cross-platform installer for BetterHome.
//
// Works on Windows, macOS and Linux with plain Node.js (>= 18, for built-in
// fetch) and no shell, nix or OS-specific tools. If built artifacts
// (main.js, manifest.json, styles.css) are found in the working directory or
// next to this script, they are installed; otherwise the script downloads them
// from the latest (or requested) GitHub release.
//
// Usage:
//   node scripts/install.mjs <Vault> [--version <x.y.z>] [--from-release]
//   npm run install-plugin -- <Vault>
//
// The vault can also be passed with BETTERHOME_VAULT (NECROS_VAULT is accepted
// as a legacy alias). Existing data.json and notes are never touched.

import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = "NecroBestia/BetterHome";
export const ARTIFACTS = ["main.js", "manifest.json", "styles.css"];
const ID_PATTERN = /^[a-z][a-z0-9-]*$/;
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));

export const USAGE = `BetterHome installer (Windows, macOS, Linux)

Usage:
  node scripts/install.mjs <Vault> [options]

Options:
  --version <x.y.z>   Install a specific GitHub release (default: latest)
  --from-release      Force downloading from GitHub instead of local artifacts
  -h, --help          Show this help

Environment:
  BETTERHOME_VAULT    Vault path (NECROS_VAULT is accepted as a legacy alias)

Examples:
  node scripts/install.mjs "/path/to/My Vault"
  node scripts/install.mjs "C:\\Users\\me\\Documents\\My Vault"
  BETTERHOME_VAULT="/path/to/vault" node scripts/install.mjs
`;

export function parseArgs(argv) {
  const result = { vault: null, version: null, fromRelease: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      result.help = true;
    } else if (arg === "--from-release") {
      result.fromRelease = true;
    } else if (arg === "--version") {
      result.version = argv[index + 1] ?? "";
      index += 1;
    } else if (arg.startsWith("--version=")) {
      result.version = arg.slice("--version=".length);
    } else if (!arg.startsWith("-") && result.vault === null) {
      result.vault = arg;
    }
  }
  return result;
}

/** Remove surrounding quotes and expand a leading `~` using the OS home dir. */
export function expandHome(raw, home = homedir()) {
  let value = String(raw).trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim();
  }
  if (value === "~") return home;
  if (value.startsWith("~/") || value.startsWith("~\\")) {
    return join(home, value.slice(2));
  }
  return value;
}

export function resolveVault(
  argv = process.argv.slice(2),
  env = process.env,
  cwd = process.cwd(),
  home = homedir(),
) {
  const args = parseArgs(argv);
  const envVault =
    typeof env.BETTERHOME_VAULT === "string" && env.BETTERHOME_VAULT.trim() !== ""
      ? env.BETTERHOME_VAULT
      : typeof env.NECROS_VAULT === "string"
        ? env.NECROS_VAULT
        : "";
  const raw = args.vault ?? envVault;
  if (raw === null || raw.trim() === "") {
    throw new Error(
      "Missing vault path: pass it as an argument (`node scripts/install.mjs <Vault>`) or set BETTERHOME_VAULT=<Vault>.",
    );
  }
  const vault = resolve(cwd, expandHome(raw, home));
  if (!existsSync(vault) || !statSync(vault).isDirectory()) {
    throw new Error(`Vault folder does not exist or is not a directory: ${vault}`);
  }
  return { vault, args };
}

function findLocalArtifacts(roots) {
  for (const root of roots) {
    if (!root) continue;
    const base = resolve(root);
    if (ARTIFACTS.every((file) => existsSync(join(base, file)))) return base;
  }
  return null;
}

function parseManifest(buffer) {
  let manifest;
  try {
    manifest = JSON.parse(buffer.toString("utf8"));
  } catch {
    throw new Error("manifest.json is not valid JSON.");
  }
  const id = manifest?.id;
  if (typeof id !== "string" || !ID_PATTERN.test(id)) {
    throw new Error("manifest.json does not contain a valid plugin id.");
  }
  if (typeof manifest.version !== "string" || manifest.version.trim() === "") {
    throw new Error("manifest.json does not contain a version.");
  }
  return manifest;
}

function releaseUrl(version, file) {
  return version
    ? `https://github.com/${REPO}/releases/download/${version}/${file}`
    : `https://github.com/${REPO}/releases/latest/download/${file}`;
}

async function downloadArtifact(fetchImpl, version, file) {
  if (typeof fetchImpl !== "function") {
    throw new Error(
      "Global fetch() is not available (Node.js 18+ required) and no local artifacts were found. Run `npm run build` first or upgrade Node.js.",
    );
  }
  const url = releaseUrl(version, file);
  const response = await fetchImpl(url, { redirect: "follow" });
  if (!response?.ok) {
    throw new Error(
      `Could not download ${file} from ${url} (HTTP ${response?.status ?? "error"}).`,
    );
  }
  return Buffer.from(await response.arrayBuffer());
}

/**
 * Installs BetterHome into `<Vault>/.obsidian/plugins/<manifest.id>/`.
 * Returns `{ dest, id, version, source }` where `source` is `"local"` or
 * `"release"`. Keeps any existing `data.json` untouched.
 */
export async function installPlugin(
  {
    argv = process.argv.slice(2),
    env = process.env,
    cwd = process.cwd(),
    home = homedir(),
    roots,
    fetchImpl = globalThis.fetch,
  } = {},
) {
  const { vault, args } = resolveVault(argv, env, cwd, home);
  if (args.version !== null && !VERSION_PATTERN.test(args.version)) {
    throw new Error(
      `Invalid version "${args.version}" (expected x.y.z, for example 0.5.0).`,
    );
  }
  const useRelease = args.fromRelease || args.version !== null;
  const localRoot = useRelease
    ? null
    : findLocalArtifacts(roots ?? [cwd, SCRIPT_DIR, dirname(SCRIPT_DIR)]);

  const files = {};
  let source;
  if (localRoot !== null) {
    for (const file of ARTIFACTS) {
      files[file] = readFileSync(join(localRoot, file));
    }
    source = "local";
  } else {
    for (const file of ARTIFACTS) {
      files[file] = await downloadArtifact(fetchImpl, args.version, file);
    }
    source = "release";
  }

  const manifest = parseManifest(files["manifest.json"]);
  const dest = join(vault, ".obsidian", "plugins", manifest.id);
  mkdirSync(dest, { recursive: true });
  for (const file of ARTIFACTS) {
    writeFileSync(join(dest, file), files[file]);
  }
  return { dest, id: manifest.id, version: manifest.version, source };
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
  const self = fileURLToPath(import.meta.url);
  // realpath resolves OS symlinks (for example macOS /var -> /private/var).
  const left = canonicalPath(entry);
  const right = canonicalPath(self);
  return process.platform === "win32"
    ? left.toLowerCase() === right.toLowerCase()
    : left === right;
}

if (isMainModule()) {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USAGE);
  } else {
    installPlugin()
      .then((result) => {
        console.log(
          `BetterHome ${result.version} installed into ${result.dest} (${result.source}).`,
        );
        console.log(
          "Reload Obsidian and enable BetterHome in Settings → Community plugins.",
        );
      })
      .catch((error) => {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
      });
  }
}
