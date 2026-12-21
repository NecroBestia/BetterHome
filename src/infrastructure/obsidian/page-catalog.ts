// Catálogo de páginas del vault construido desde metadataCache.

import type { App, CachedMetadata, EventRef, TFile } from "obsidian";
import type { VaultPage } from "../../domain/model";
import type { PageCatalog } from "../../domain/ports";

export interface PageCatalogOptions {
  /** Tags a excluir (sin `#`); se consultan en cada reconstrucción. */
  excludedTags?: () => readonly string[];
  debounceMs?: number;
  /** Construye por chunks en segundo plano en vez de escanear en `all()`. */
  progressive?: boolean;
  /** Presupuesto en ms por chunk del modo progresivo (por defecto 8). */
  chunkBudgetMs?: number;
}

const DEFAULT_CHUNK_BUDGET_MS = 8;
const MAX_FILES_PER_CHUNK = 100;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stripHash(tag: string): string {
  return tag.startsWith("#") ? tag.slice(1) : tag;
}

function collectTags(cache: CachedMetadata, frontmatter: Record<string, unknown>): string[] {
  const found = new Set<string>();
  for (const entry of cache.tags ?? []) {
    if (typeof entry.tag === "string" && entry.tag) found.add(stripHash(entry.tag));
  }
  const raw = frontmatter.tags ?? frontmatter.tag;
  const values = typeof raw === "string" ? [raw] : Array.isArray(raw) ? raw : [];
  for (const value of values) {
    if (typeof value === "string" && value) found.add(stripHash(value));
  }
  return [...found];
}

function formatDate(date: Date): string {
  // YAML date-only llega como Date a medianoche UTC; los getters locales lo
  // correrían un día en zonas UTC-negativas.
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizeBase(base: string): string {
  return base.trim().replace(/^\/+|\/+$/g, "");
}

function parseDay(frontmatter: Record<string, unknown>, basename: string): string | null {
  for (const key of ["date", "day"]) {
    const value = frontmatter[key];
    if (value instanceof Date) return formatDate(value);
    if (typeof value === "string") {
      const match = /^(\d{4}-\d{2}-\d{2})/.exec(value);
      if (match) return match[1]!;
    }
  }
  return /^\d{4}-\d{2}-\d{2}$/.test(basename) ? basename : null;
}

function folderOf(path: string): string {
  const index = path.lastIndexOf("/");
  return index < 0 ? "" : path.slice(0, index);
}

export class ObsidianPageCatalog implements PageCatalog {
  private pages: VaultPage[] = [];
  private built = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private buildTimer: ReturnType<typeof setTimeout> | null = null;
  private generation = 0;
  private building = false;
  private disposed = false;
  private readonly refs: Array<{
    offref: (ref: EventRef) => void;
    ref: EventRef;
  }> = [];
  private readonly listeners = new Set<() => void>();
  private readonly debounceMs: number;
  private readonly progressive: boolean;
  private readonly chunkBudgetMs: number;

  constructor(
    private readonly app: App,
    private readonly options: PageCatalogOptions = {},
  ) {
    this.debounceMs = options.debounceMs ?? 500;
    this.progressive = options.progressive ?? false;
    this.chunkBudgetMs = options.chunkBudgetMs ?? DEFAULT_CHUNK_BUDGET_MS;
    const invalidate = (): void => this.scheduleRebuild();
    this.refs.push({
      offref: (ref) => this.app.metadataCache.offref(ref),
      ref: this.app.metadataCache.on("changed", invalidate),
    });
    const vaultOn = this.app.vault.on.bind(this.app.vault) as (
      event: string,
      cb: (...data: unknown[]) => unknown,
    ) => EventRef;
    for (const event of ["create", "delete", "rename"]) {
      this.refs.push({
        offref: (ref) => this.app.vault.offref(ref),
        ref: vaultOn(event, invalidate),
      });
    }
    // En modo progresivo el catálogo arranca a calentarse solo: el primer
    // `all()` devuelve lo publicado (vacío) sin bloquear el hilo principal.
    if (this.progressive) this.scheduleProgressiveBuild();
  }

  all(): readonly VaultPage[] {
    if (this.progressive) {
      if (!this.disposed && !this.built && !this.building && this.buildTimer === null) {
        this.scheduleProgressiveBuild();
      }
      // Copia: el arreglo interno no debe poder mutarse desde afuera.
      return this.pages.slice();
    }
    this.ensureBuilt();
    // Copia: el arreglo interno no debe poder mutarse desde afuera.
    return this.pages.slice();
  }

  /** Invalida el cache para el próximo `all()`; usado al cambiar de canvas
   *  porque las exclusiones de tags son parte del layout activo. */
  invalidate(): void {
    this.built = false;
    if (this.progressive) {
      if (this.timer !== null) clearTimeout(this.timer);
      this.timer = null;
      // Programar antes de notificar evita que cada listener vuelva a agendar
      // un build al consultar `all()`.
      this.scheduleProgressiveBuild();
    }
    // Los widgets escuchan para re-renderizar al cambiar de canvas, sin
    // esperar a que alguien vuelva a pedir `all()`.
    this.notify();
  }

  byPath(path: string): VaultPage | undefined {
    return this.all().find((page) => page.path === path);
  }

  inFolder(base: string): VaultPage[] {
    const prefix = normalizeBase(base);
    // Base vacía = todo el vault (incluye páginas de la raíz).
    if (prefix === "") return [...this.all()];
    return this.all().filter(
      (page) => page.folder === prefix || page.folder.startsWith(`${prefix}/`),
    );
  }

  groupByFirstSegment(base: string): Map<string, VaultPage[]> {
    const prefix = normalizeBase(base);
    const groups = new Map<string, VaultPage[]>();
    for (const page of this.inFolder(prefix)) {
      const relative =
        prefix === ""
          ? page.folder
          : page.folder === prefix
            ? ""
            : page.folder.slice(prefix.length + 1);
      const key = relative ? relative.split("/")[0]! : page.basename;
      const bucket = groups.get(key) ?? [];
      bucket.push(page);
      groups.set(key, bucket);
    }
    return groups;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    this.disposed = true;
    this.generation += 1;
    this.building = false;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (this.buildTimer !== null) clearTimeout(this.buildTimer);
    this.buildTimer = null;
    for (const entry of this.refs) entry.offref(entry.ref);
    this.refs.length = 0;
    this.listeners.clear();
  }

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  private ensureBuilt(): void {
    if (this.built) return;
    this.rebuild();
    this.built = true;
  }

  private scheduleRebuild(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.progressive) {
        if (this.disposed) return;
        this.built = false;
        this.scheduleProgressiveBuild();
        this.notify();
        return;
      }
      this.rebuild();
      this.notify();
    }, this.debounceMs);
  }

  private scheduleProgressiveBuild(): void {
    if (this.disposed) return;
    // Supersede cualquier build en curso: el callback viejo ve otra generación.
    this.generation += 1;
    const generation = this.generation;
    if (this.buildTimer !== null) {
      clearTimeout(this.buildTimer);
      this.buildTimer = null;
    }
    this.building = true;
    const excluded = this.excludedSet();
    const files = this.app.vault.getMarkdownFiles() as TFile[];
    const pages: VaultPage[] = [];
    let index = 0;

    const step = (): void => {
      this.buildTimer = null;
      if (this.disposed || generation !== this.generation) return;
      const startedAt = Date.now();
      let processed = 0;
      while (
        index < files.length &&
        processed < MAX_FILES_PER_CHUNK &&
        (processed === 0 || Date.now() - startedAt < this.chunkBudgetMs)
      ) {
        const page = this.pageFor(files[index]!, excluded);
        index += 1;
        processed += 1;
        if (page) pages.push(page);
      }
      if (index < files.length) {
        this.buildTimer = setTimeout(step, 0);
        return;
      }
      pages.sort((a, b) => b.mtime - a.mtime || a.path.localeCompare(b.path));
      this.pages = pages;
      this.built = true;
      this.building = false;
      this.notify();
    };
    this.buildTimer = setTimeout(step, 0);
  }

  private excludedSet(): Set<string> {
    return new Set(
      (this.options.excludedTags?.() ?? []).map((tag) =>
        stripHash(tag).toLowerCase(),
      ),
    );
  }

  private pageFor(file: TFile, excluded: ReadonlySet<string>): VaultPage | null {
    const cache = this.app.metadataCache.getFileCache(file);
    if (!cache) return null;
    const frontmatter = isRecord(cache.frontmatter) ? cache.frontmatter : {};
    const tags = collectTags(cache, frontmatter);
    if (tags.some((tag) => excluded.has(tag.toLowerCase()))) return null;
    const page: VaultPage = {
      path: file.path,
      basename: file.basename,
      name: file.name,
      folder: folderOf(file.path),
      mtime: file.stat.mtime,
      tags,
      frontmatter,
      day: parseDay(frontmatter, file.basename),
    };
    // Inmutable de hecho: el catálogo se comparte entre widgets.
    Object.freeze(page.tags);
    return Object.freeze(page);
  }

  private rebuild(): void {
    const excluded = this.excludedSet();
    const pages: VaultPage[] = [];
    for (const file of this.app.vault.getMarkdownFiles() as TFile[]) {
      const page = this.pageFor(file, excluded);
      if (page) pages.push(page);
    }
    pages.sort(
      (a, b) => b.mtime - a.mtime || a.path.localeCompare(b.path),
    );
    this.pages = pages;
  }
}
