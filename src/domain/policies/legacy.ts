// Parseo de la configuración legacy del dashboard. Dominio puro: sin Obsidian ni DOM.
// Acepta markdown con frontmatter (como lo lee el reader) u objetos ya parseados.
import type { LegacyConfig } from "../ports";

export type LegacyConfigFile = string | Record<string, unknown> | null | undefined;
export type LegacyConfigFiles = Record<string, LegacyConfigFile>;

type Frontmatter = Record<string, unknown>;

const SCHEMA_NAMES = ["schema.md", "99. Meta/schema.md"] as const;
const RAMOS_NAMES = [
  "config/ramos.md",
  "99. Meta/config/ramos.md",
  "ramos.md",
] as const;
const DASHBOARD_NAMES = [
  "config/dashboard.md",
  "99. Meta/config/dashboard.md",
  "dashboard.md",
] as const;
const UI_NAMES = ["config/ui.md", "99. Meta/config/ui.md", "ui.md"] as const;
const PROJECTS_NAMES = [
  "config/projects.md",
  "99. Meta/config/projects.md",
  "projects.md",
] as const;

function isRecord(value: unknown): value is Frontmatter {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stripQuotes(value: string): string {
  if (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return value.slice(1, -1);
    }
  }
  return value;
}

function splitInline(value: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quote: string | null = null;
  for (const char of value) {
    if (quote !== null) {
      current += char;
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if (char === ",") {
      parts.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim().length > 0) parts.push(current.trim());
  return parts;
}

function parseScalar(raw: string): unknown {
  const value = raw.trim();
  if (value === "" || value === "null" || value === "~") return null;
  if (value === "true") return true;
  if (value === "false") return false;
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);

  if (value.startsWith("[") && value.endsWith("]")) {
    const inner = value.slice(1, -1).trim();
    return inner === "" ? [] : splitInline(inner).map(parseScalar);
  }
  if (value.startsWith("{") && value.endsWith("}")) {
    const inner = value.slice(1, -1).trim();
    const out: Frontmatter = {};
    if (inner !== "") {
      for (const part of splitInline(inner)) {
        const colon = part.indexOf(":");
        if (colon === -1) continue;
        out[stripQuotes(part.slice(0, colon).trim())] = parseScalar(part.slice(colon + 1));
      }
    }
    return out;
  }
  return stripQuotes(value);
}

function isMapLine(line: string): boolean {
  return /:\s/.test(line) && !/^(["']).*\1$/.test(line.trim());
}

/** Parser YAML mínimo: mapas anidados, listas de escalares y listas de mapas. */
function parseBlock(
  lines: string[],
  start: number,
  indent: number,
): [unknown, number] {
  const first = lines[start];
  if (first === undefined) return [{}, start];
  return /^\s*-\s/.test(first)
    ? parseList(lines, start, indent)
    : parseMap(lines, start, indent);
}

function parseMap(
  lines: string[],
  start: number,
  indent: number,
): [Frontmatter, number] {
  const out: Frontmatter = {};
  let i = start;
  while (i < lines.length) {
    const line = lines[i]!;
    const current = line.search(/\S/);
    if (current < indent) break;
    if (current > indent || line.trim().startsWith("- ")) {
      i += 1;
      continue;
    }
    const colon = line.indexOf(":");
    if (colon === -1) {
      i += 1;
      continue;
    }
    const key = line.slice(0, colon).trim();
    const rest = line.slice(colon + 1).trim();
    if (rest === "") {
      let j = i + 1;
      while (j < lines.length && lines[j]!.trim() === "") j += 1;
      if (j < lines.length && lines[j]!.search(/\S/) > indent) {
        const [child, next] = parseBlock(lines, j, lines[j]!.search(/\S/));
        out[key] = child;
        i = next;
      } else {
        out[key] = {};
        i += 1;
      }
      continue;
    }
    out[key] = parseScalar(rest);
    i += 1;
  }
  return [out, i];
}

function parseList(
  lines: string[],
  start: number,
  indent: number,
): [unknown[], number] {
  const out: unknown[] = [];
  let i = start;
  while (i < lines.length) {
    const line = lines[i]!;
    const current = line.search(/\S/);
    if (current < indent) break;
    if (current > indent) {
      i += 1;
      continue;
    }
    if (!line.trim().startsWith("-")) break;
    const content = line.trim().slice(1).trim();
    if (content === "") {
      let j = i + 1;
      while (j < lines.length && lines[j]!.trim() === "") j += 1;
      if (j < lines.length && lines[j]!.search(/\S/) > indent) {
        const [child, next] = parseBlock(lines, j, lines[j]!.search(/\S/));
        out.push(child);
        i = next;
      } else {
        out.push(null);
        i += 1;
      }
      continue;
    }
    if (isMapLine(content)) {
      const itemLines = [line.replace(/^\s*-\s*/, "")];
      let j = i + 1;
      while (j < lines.length) {
        const next = lines[j]!;
        if (next.trim() === "") {
          j += 1;
          continue;
        }
        if (next.search(/\S/) <= indent) break;
        itemLines.push(next.slice(Math.min(next.search(/\S/), indent + 2)));
        j += 1;
      }
      out.push(parseMap(itemLines, 0, 0)[0]);
      i = j;
      continue;
    }
    out.push(parseScalar(content));
    i += 1;
  }
  return [out, i];
}

function parseFrontmatter(content: string): Frontmatter {
  const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  const match = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(normalized);
  if (!match) return {};
  const lines = match[1]!
    .split("\n")
    .filter((line) => line.trim() !== "" && !line.trim().startsWith("#"));
  return parseBlock(lines, 0, 0)[0] as Frontmatter;
}

function matches(key: string, name: string): boolean {
  const normalizedKey = key.replace(/\\/g, "/");
  const normalizedName = name.replace(/\\/g, "/");
  return normalizedKey === normalizedName || normalizedKey.endsWith(`/${normalizedName}`);
}

function pick(files: LegacyConfigFiles, names: readonly string[]): LegacyConfigFile {
  for (const name of names) {
    for (const key of Object.keys(files)) {
      if (matches(key, name)) return files[key];
    }
  }
  return undefined;
}

function toFrontmatter(
  value: LegacyConfigFile,
  name: string,
  warnings: string[],
): Frontmatter | null {
  if (value === undefined || value === null) {
    warnings.push(`falta ${name}`);
    return null;
  }
  if (typeof value === "string") return parseFrontmatter(value);
  if (isRecord(value)) return value;
  warnings.push(`${name} con formato inválido`);
  return null;
}

/**
 * Proyecta los archivos de configuración legacy a `LegacyConfig`.
 * `config/ramos.md` tiene prioridad sobre `config/dashboard.md`.
 * Función pura: la misma entrada produce siempre la misma salida.
 */
export function parseLegacyConfig(files: LegacyConfigFiles): LegacyConfig {
  const warnings: string[] = [];
  const schema = toFrontmatter(pick(files, SCHEMA_NAMES), "schema.md", warnings);
  const dashboard = toFrontmatter(
    pick(files, DASHBOARD_NAMES),
    "config/dashboard.md",
    warnings,
  );

  const ramosRaw = pick(files, RAMOS_NAMES);
  let ramos: Frontmatter | null;
  if (ramosRaw === undefined || ramosRaw === null) {
    if (dashboard === null) {
      warnings.push("faltan config/ramos.md y config/dashboard.md");
      ramos = null;
    } else {
      warnings.push("falta config/ramos.md; se usa config/dashboard.md como fallback");
      ramos = dashboard;
    }
  } else {
    ramos = toFrontmatter(ramosRaw, "config/ramos.md", warnings);
  }

  const ui = toFrontmatter(pick(files, UI_NAMES), "config/ui.md", warnings);
  const projects = toFrontmatter(
    pick(files, PROJECTS_NAMES),
    "config/projects.md",
    warnings,
  );

  return { schema, ramos, dashboard, ui, projects, warnings };
}
