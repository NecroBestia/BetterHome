// Buscador/selector de carpetas y archivos para la configuración de widgets.
//
// Módulo único y reutilizable: cualquier `ConfigField` (o cualquier otra
// superficie de presentación) lo monta con `createVaultPicker({ entries })` y
// recibe la elección por `onPick` (modo simple) o `onSelectionChange` (modo
// múltiple). Sin Obsidian ni DOM global: solo usa `el()` de ui/modal.
//
// Modos: `folder` (carpeta única), `folders` (varias carpetas), `file` (archivo
// único) y `files` (varios archivos). Las extensiones se filtran para archivos.

import type { VaultEntry } from "../../../domain/ports";
import { el } from "../../ui/modal";

export type VaultPickerMode = "folder" | "folders" | "file" | "files";

export interface VaultPickerOptions {
  entries: readonly VaultEntry[];
  /** Por defecto `folder`. */
  mode?: VaultPickerMode;
  /** Extensiones permitidas (sin punto, minúsculas); solo modos file/files. */
  extensions?: readonly string[];
  initiallySelected?: readonly string[];
  /** Se dispara en modos simples (folder/file) al elegir. */
  onPick?: (path: string) => void;
  /** Se dispara en modos múltiples (folders/files) en cada cambio. */
  onSelectionChange?: (paths: string[]) => void;
  searchPlaceholder?: string;
}

export interface VaultPickerHandle {
  el: HTMLElement;
  open(): void;
  close(): void;
  toggle(): void;
  /** Selección actual (modos múltiples; en simples queda vacía). */
  selected(): string[];
  setSelected(paths: string[]): void;
  destroy(): void;
}

export interface FolderPickerOptions {
  folders: readonly string[];
  initiallySelected?: readonly string[];
  multiple?: boolean;
  onPick?: (folder: string) => void;
  onSelectionChange?: (selected: string[]) => void;
  searchPlaceholder?: string;
}

export type FolderPickerHandle = VaultPickerHandle;

interface PickerNode {
  name: string;
  path: string;
  kind: "folder" | "file";
  extension?: string;
  children: Map<string, PickerNode>;
}

function normalizePath(path: string): string {
  return path.replace(/^\/+|\/+$/g, "");
}

/** Glifo del toggle: refleja el estado, nunca es ambiguo. Las hojas no lo llevan. */
function toggleGlyph(hasChildren: boolean, isExpanded: boolean): string {
  if (!hasChildren) return "";
  return isExpanded ? "▾" : "▸";
}

const SVG_NS = "http://www.w3.org/2000/svg";
const ICON_PATHS: Record<"folder" | "search" | "file", string> = {
  folder:
    '<path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  file:
    '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M8 13h8M8 17h6"/>',
};

/** Icono SVG propio (Lucide): el picker no depende de la API de Obsidian. */
function iconSpan(kind: "folder" | "search" | "file", className: string): HTMLSpanElement {
  const span = el("span", className);
  span.setAttribute("aria-hidden", "true");
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.innerHTML = ICON_PATHS[kind];
  span.appendChild(svg);
  return span;
}

function normalizeExtension(value: string | undefined): string {
  return (value ?? "").replace(/^\./, "").trim().toLowerCase();
}

function buildTree(
  entries: readonly VaultEntry[],
  filesAllowed: boolean,
  allowedExtensions: ReadonlySet<string> | null,
): PickerNode[] {
  const root = new Map<string, PickerNode>();

  for (const raw of entries) {
    const path = normalizePath(raw.path);
    if (path === "") continue;
    if (raw.kind === "file") {
      if (!filesAllowed) continue;
      const extension = normalizeExtension(raw.extension);
      if (allowedExtensions && !allowedExtensions.has(extension)) continue;
      const parts = path.split("/");
      const leaf = parts.pop()!;
      let level = root;
      let prefix = "";
      for (const part of parts) {
        prefix = prefix === "" ? part : `${prefix}/${part}`;
        let node = level.get(part);
        if (!node) {
          node = { name: part, path: prefix, kind: "folder", children: new Map() };
          level.set(part, node);
        }
        level = node.children;
      }
      level.set(leaf, {
        name: leaf,
        path,
        kind: "file",
        extension,
        children: new Map(),
      });
      continue;
    }
    const parts = path.split("/");
    let level = root;
    let prefix = "";
    for (const part of parts) {
      prefix = prefix === "" ? part : `${prefix}/${part}`;
      let node = level.get(part);
      if (!node) {
        node = { name: part, path: prefix, kind: "folder", children: new Map() };
        level.set(part, node);
      }
      level = node.children;
    }
  }

  const sorted = (nodes: Map<string, PickerNode>): PickerNode[] =>
    [...nodes.values()]
      .sort((a, b) =>
        a.kind === b.kind
          ? a.name.localeCompare(b.name)
          : a.kind === "folder"
            ? -1
            : 1,
      )
      .map((node) => ({
        ...node,
        children: new Map(
          sorted(node.children).map((child) => [child.name, child] as const),
        ),
      }));
  return sorted(root);
}

export function createVaultPicker(options: VaultPickerOptions): VaultPickerHandle {
  const mode = options.mode ?? "folder";
  const multiple = mode === "folders" || mode === "files";
  const filesOnly = mode === "file" || mode === "files";
  const allowedExtensions =
    filesOnly && options.extensions && options.extensions.length > 0
      ? new Set(options.extensions.map((extension) => normalizeExtension(extension)))
      : null;
  const selected = new Set(
    (options.initiallySelected ?? []).map((path) => normalizePath(path)),
  );
  const trees = buildTree(options.entries, filesOnly, allowedExtensions);

  // Rutas planas para el buscador y setSelected.
  const folderPaths = [
    ...new Set(
      options.entries
        .filter((entry) => entry.kind === "folder")
        .map((entry) => normalizePath(entry.path))
        .filter((path) => path !== ""),
    ),
  ].sort((a, b) => a.localeCompare(b));
  const filePaths = [
    ...new Set(
      options.entries
        .filter((entry) => entry.kind === "file")
        .filter((entry) => {
          if (!allowedExtensions) return true;
          return allowedExtensions.has(normalizeExtension(entry.extension));
        })
        .map((entry) => normalizePath(entry.path))
        .filter((path) => path !== ""),
    ),
  ].sort((a, b) => a.localeCompare(b));

  const expanded = new Set<string>();
  for (const node of trees) {
    if (node.kind === "folder") expanded.add(node.path);
  }

  const root = el("div", "nv-folder-picker");
  root.dataset.nvFolderPicker = "";
  root.hidden = true;

  const header = el("div", "nv-folder-picker__header");
  const searchWrap = el("div", "nv-folder-picker__search-wrap");
  const search = el("input", "nv-folder-picker__search");
  search.type = "search";
  search.placeholder =
    options.searchPlaceholder ?? (filesOnly ? "Buscar archivo…" : "Buscar carpeta…");
  search.dataset.nvFolderSearch = "";
  searchWrap.append(iconSpan("search", "nv-folder-picker__search-icon"), search);
  header.appendChild(searchWrap);
  root.appendChild(header);

  const body = el("div", "nv-folder-picker__body");
  root.appendChild(body);

  const pick = (path: string): void => {
    if (multiple) {
      const key = normalizePath(path);
      if (selected.has(key)) selected.delete(key);
      else selected.add(key);
      render();
      options.onSelectionChange?.([...selected]);
      return;
    }
    options.onPick?.(path);
    close();
  };

  const makeRow = (node: PickerNode, label: string, hasChildren: boolean): HTMLElement => {
    const item = el("li", "nv-folder-picker__item");
    const row = el("button", "nv-folder-picker__row");
    if (node.kind === "file") row.classList.add("nv-folder-picker__row--file");
    row.type = "button";
    if (node.kind === "folder") row.dataset.nvFolder = node.path;
    else row.dataset.nvFile = node.path;
    row.title = node.path;
    row.setAttribute("aria-pressed", String(selected.has(node.path)));
    if (hasChildren) {
      row.setAttribute("aria-expanded", String(expanded.has(node.path)));
    }
    if (selected.has(node.path)) row.dataset.selected = "";

    const toggle = el(
      "span",
      "nv-folder-picker__toggle",
      toggleGlyph(hasChildren, expanded.has(node.path)),
    );
    toggle.setAttribute("aria-hidden", "true");
    if (hasChildren) {
      toggle.dataset.nvFolderToggle = node.path;
      toggle.dataset.expanded = String(expanded.has(node.path));
    }
    const icon = iconSpan(node.kind === "folder" ? "folder" : "file", "nv-folder-picker__icon");
    const name = el("span", "nv-folder-picker__name", label);
    row.append(toggle, icon, name);
    if (multiple && selected.has(node.path)) {
      row.appendChild(el("span", "nv-folder-picker__check", "✓"));
    }
    row.addEventListener("click", (event) => {
      if ((event.target as HTMLElement).closest("[data-nv-folder-toggle]")) return;
      if (node.kind === "folder" && filesOnly) {
        if (expanded.has(node.path)) expanded.delete(node.path);
        else expanded.add(node.path);
        render();
        return;
      }
      pick(node.path);
    });
    item.appendChild(row);
    return item;
  };

  const renderNodes = (nodes: PickerNode[], parent: HTMLElement): void => {
    const list = el("ul", "nv-folder-picker__list");
    for (const node of nodes) {
      const hasChildren = node.kind === "folder" && node.children.size > 0;
      const item = makeRow(node, node.name, hasChildren);
      if (hasChildren && expanded.has(node.path)) {
        renderNodes([...node.children.values()], item);
      }
      list.appendChild(item);
    }
    parent.appendChild(list);
  };

  const render = (): void => {
    body.replaceChildren();
    const query = search.value.trim().toLowerCase();
    if (query !== "") {
      const matches = (filesOnly ? filePaths : folderPaths).filter((path) =>
        path.toLowerCase().includes(query),
      );
      if (matches.length === 0) {
        body.appendChild(
          el(
            "p",
            "nv-folder-picker__empty",
            filesOnly ? "Sin archivos que coincidan." : "Sin carpetas que coincidan.",
          ),
        );
        return;
      }
      const list = el("ul", "nv-folder-picker__list");
      for (const path of matches) {
        const flatNode: PickerNode = {
          name: path.split("/").pop() ?? path,
          path,
          kind: filesOnly ? "file" : "folder",
          children: new Map(),
        };
        list.appendChild(makeRow(flatNode, path, false));
      }
      body.appendChild(list);
      return;
    }
    renderNodes(trees, body);
  };

  body.addEventListener("click", (event) => {
    const target = (event.target as HTMLElement).closest<HTMLElement>(
      "[data-nv-folder-toggle]",
    );
    if (!target) return;
    event.stopPropagation();
    const path = target.dataset.nvFolderToggle;
    if (!path) return;
    if (expanded.has(path)) expanded.delete(path);
    else expanded.add(path);
    render();
  });

  search.addEventListener("input", render);
  // Enter dentro de un <form> dispararía el submit implícito; el buscador
  // solo filtra, así que se corta la propagación y el default.
  search.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
    }
  });
  render();

  const open = (): void => {
    root.hidden = false;
    search.focus();
  };
  const close = (): void => {
    root.hidden = true;
  };
  return {
    el: root,
    open,
    close,
    toggle: () => (root.hidden ? open() : close()),
    selected: () => [...selected],
    setSelected: (paths: string[]) => {
      selected.clear();
      for (const path of paths) selected.add(normalizePath(path));
      render();
    },
    destroy: () => root.remove(),
  };
}

/** Compatibilidad: selector de carpetas sobre el picker genérico. */
export function createFolderPicker(options: FolderPickerOptions): FolderPickerHandle {
  return createVaultPicker({
    entries: options.folders.map((path) => ({ path, kind: "folder" as const })),
    mode: options.multiple ? "folders" : "folder",
    initiallySelected: options.initiallySelected,
    onPick: options.onPick,
    onSelectionChange: options.onSelectionChange,
    searchPlaceholder: options.searchPlaceholder,
  });
}
