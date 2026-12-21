// Fake de la API de Obsidian para los tests de infraestructura.
// No importa valores runtime de `obsidian` (el alias de vitest solo expone
// un mock mínimo); los tipos se importan con `import type` y se erasen.

import type {
  App,
  CachedMetadata,
  EventRef,
  TAbstractFile,
  TFile,
} from "obsidian";

type Listener = (...data: unknown[]) => unknown;

type Ref = { name: string; callback: Listener };

class Emitter {
  private listeners: Ref[] = [];

  on(name: string, callback: Listener): EventRef {
    const ref: Ref = { name, callback };
    this.listeners.push(ref);
    return ref as unknown as EventRef;
  }

  off(name: string, callback: Listener): void {
    this.listeners = this.listeners.filter(
      (ref) => !(ref.name === name && ref.callback === callback),
    );
  }

  offref(ref: EventRef): void {
    this.listeners = this.listeners.filter((item) => item !== ref);
  }

  trigger(name: string, ...data: unknown[]): void {
    for (const ref of [...this.listeners]) {
      if (ref.name === name) ref.callback(...data);
    }
  }

  count(name?: string): number {
    return this.listeners.filter((ref) => name === undefined || ref.name === name)
      .length;
  }
}

function clone<T>(value: T): T {
  return value === undefined
    ? value
    : (JSON.parse(JSON.stringify(value)) as T);
}

function parts(path: string): string[] {
  return path.split("/").filter((piece) => piece.length > 0);
}

export interface FakeFile {
  path: string;
  basename: string;
  name: string;
  extension: string;
  stat: { mtime: number; ctime: number; size: number };
  content: string;
  cache: CachedMetadata | null;
  frontmatter: Record<string, unknown>;
}

export function makeFile(
  path: string,
  content = "",
  cache: CachedMetadata | null = null,
  mtime = 1,
): FakeFile {
  const pieces = parts(path);
  const name = pieces[pieces.length - 1] ?? path;
  const dot = name.lastIndexOf(".");
  const basename = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot + 1) : "";
  return {
    path,
    basename,
    name,
    extension,
    stat: { mtime, ctime: mtime, size: content.length },
    content,
    cache,
    frontmatter: (cache?.frontmatter ?? {}) as Record<string, unknown>,
  };
}

export class FakeVault extends Emitter {
  readonly files = new Map<string, FakeFile>();
  readonly binaries = new Map<string, ArrayBuffer>();
  readonly folders = new Set<string>();
  readonly createdFolders: string[] = [];
  private metadataCache: FakeMetadataCache | null = null;
  reads = 0;
  processes = 0;
  creates = 0;
  adapter = {
    exists: (path: string): boolean =>
      this.files.has(path) || this.folders.has(path),
  };

  attach(cache: FakeMetadataCache): void {
    this.metadataCache = cache;
  }

  setFile(
    path: string,
    content = "",
    cache: CachedMetadata | null = null,
    mtime = 1,
  ): FakeFile {
    const file = makeFile(path, content, cache, mtime);
    this.files.set(path, file);
    if (cache) this.metadataCache?.setCache(path, cache);
    return file;
  }

  setContent(path: string, content: string): FakeFile {
    const file = this.files.get(path);
    if (!file) throw new Error(`no existe ${path}`);
    file.content = content;
    return file;
  }

  getAbstractFileByPath(path: string): TAbstractFile | null {
    const file = this.files.get(path);
    if (file) return file as unknown as TFile;
    if (this.folders.has(path)) return { path } as TAbstractFile;
    return null;
  }

  getFileByPath(path: string): TFile | null {
    return (this.files.get(path) as unknown as TFile) ?? null;
  }

  getMarkdownFiles(): TFile[] {
    return [...this.files.values()]
      .filter((file) => file.extension === "md")
      .map((file) => file as unknown as TFile);
  }

  /** Igual que Obsidian: archivos y carpetas cargadas, con `.path`. */
  getAllLoadedFiles(): TAbstractFile[] {
    return [
      ...[...this.files.values()].map((file) => file as unknown as TAbstractFile),
      ...[...this.folders].map((path) => ({ path }) as TAbstractFile),
    ];
  }

  async read(file: TFile): Promise<string> {
    this.reads += 1;
    return (file as unknown as FakeFile).content;
  }

  async process(
    file: TFile,
    fn: (data: string) => string,
  ): Promise<string> {
    this.processes += 1;
    const fake = file as unknown as FakeFile;
    const next = fn(fake.content);
    fake.content = next;
    return next;
  }

  async create(path: string, data: string): Promise<TFile> {
    this.creates += 1;
    const file = this.setFile(path, data);
    this.trigger("create", file);
    return file as unknown as TFile;
  }

  async createBinary(path: string, data: ArrayBuffer): Promise<TFile> {
    this.creates += 1;
    this.binaries.set(path, data);
    const file = this.setFile(path, "");
    this.trigger("create", file);
    return file as unknown as TFile;
  }

  async createFolder(path: string): Promise<unknown> {
    this.createdFolders.push(path);
    this.folders.add(path);
    return { path };
  }
}

export class FakeMetadataCache extends Emitter {
  readonly caches = new Map<string, CachedMetadata>();

  setCache(path: string, cache: CachedMetadata): void {
    this.caches.set(path, cache);
  }

  getFileCache(file: TFile): CachedMetadata | null {
    return this.caches.get(file.path) ?? null;
  }
}

export class FakeWorkspace extends Emitter {
  readonly openLog: string[] = [];
  readonly openFiles: FakeFile[] = [];

  async openLinkText(
    linktext: string,
    _sourcePath: string,
    _newLeaf?: boolean,
  ): Promise<void> {
    this.openLog.push(linktext);
    this.pushOpen(linktext);
  }

  private readonly byPath = new Map<string, FakeFile>();

  pushOpen(path: string): FakeFile {
    let file = this.byPath.get(path);
    if (!file) {
      file = makeFile(path);
      this.byPath.set(path, file);
    }
    if (!this.openFiles.includes(file)) this.openFiles.push(file);
    this.trigger("file-open", file);
    return file;
  }

  getLeavesOfType(_type: string): unknown[] {
    return this.openFiles.map((file) => ({ view: { file } }));
  }

  closeAll(): void {
    this.openFiles.splice(0, this.openFiles.length);
  }
}

export class FakeFileManager {
  async processFrontMatter(
    file: TFile,
    fn: (frontmatter: Record<string, unknown>) => void,
  ): Promise<void> {
    const fake = file as unknown as FakeFile;
    fn(fake.frontmatter);
    fake.cache = {
      ...(fake.cache ?? {}),
      frontmatter: clone(fake.frontmatter),
    } as CachedMetadata;
  }
}

export class FakePlugin {
  saved: unknown[] = [];

  constructor(private data: unknown = null) {}

  async loadData(): Promise<unknown> {
    return clone(this.data);
  }

  async saveData(data: unknown): Promise<void> {
    this.saved.push(clone(data));
    this.data = clone(data);
  }
}

export class FakeSecretStorage {
  readonly values = new Map<string, string>();

  getSecret(id: string): string | null {
    return this.values.get(id) ?? null;
  }

  setSecret(id: string, secret: string): void {
    if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`ID de secreto inválido: ${id}`);
    this.values.set(id, secret);
  }

  listSecrets(): string[] {
    return [...this.values.keys()];
  }
}

export class FakeApp {
  readonly vault = new FakeVault();
  readonly metadataCache = new FakeMetadataCache();
  readonly workspace = new FakeWorkspace();
  readonly fileManager = new FakeFileManager();
  readonly secretStorage = new FakeSecretStorage();

  constructor() {
    this.vault.attach(this.metadataCache);
  }

  asApp(): App {
    return this as unknown as App;
  }
}

/** Espera a que se resuelvan las promesas pendientes (microtareas). */
export async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}
