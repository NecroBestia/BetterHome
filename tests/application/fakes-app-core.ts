// Dobles en memoria de los puertos que consumen los servicios de Task 8.
// Sin Obsidian, sin DOM y sin infraestructura: solo aplican los contratos de
// `domain/ports` y `application/ports`.

import type { TaskBoardHandle, TaskBoardOptions, TaskRuntime } from "../../src/application/ports";
import { EMPTY_LAYOUT } from "../../src/domain/layout";
import type { HomeLayout } from "../../src/domain/layout";
import type { ProjectRecord, RamoStatus, TaskDiagnostic, VaultPage } from "../../src/domain/model";
import type {
  LayoutRepository,
  Notifier,
  PageCatalog,
  RamoWriter,
  RecentHistory,
  VaultFiles,
} from "../../src/domain/ports";

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Layout de prueba sin proyectos, ramos ni widgets pre-registrados. */
export function makeTestLayout(
  overrides: Omit<Partial<HomeLayout>, "ramos"> & {
    ramos?: Partial<HomeLayout["ramos"]>;
  } = {},
): HomeLayout {
  const base = clone(EMPTY_LAYOUT);
  base.widgets = [];
  base.projects = [];
  base.ramos = { pinned: [], status: {}, manual: [] };
  // `ramos` se fusiona en vez de reemplazar: los overrides parciales no
  // tienen por qué repetir `manual`.
  const { ramos, ...rest } = overrides;
  if (ramos) base.ramos = { ...base.ramos, ...ramos };
  return { ...base, ...rest };
}

export function makePage(path: string, overrides: Partial<VaultPage> = {}): VaultPage {
  const slash = path.lastIndexOf("/");
  const folder = slash < 0 ? "" : path.slice(0, slash);
  const name = slash < 0 ? path : path.slice(slash + 1);
  const basename = name.replace(/\.md$/i, "");
  return {
    path,
    basename,
    name,
    folder,
    mtime: 0,
    tags: [],
    frontmatter: {},
    day: null,
    ...overrides,
  };
}

export function makeRecord(overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  const root = "Proyectos/demo";
  return {
    project_id: "demo",
    title: "Demo",
    root,
    tasks_path: `${root}/Tasks.md`,
    kanban_path: `${root}/Kanban.md`,
    ...overrides,
  };
}

export class FakeLayoutRepository implements LayoutRepository {
  readonly listeners = new Set<(layout: HomeLayout) => void>();
  updates = 0;
  disposes = 0;
  protected current: HomeLayout;

  constructor(initial: HomeLayout = makeTestLayout()) {
    this.current = initial;
  }

  setCurrent(layout: HomeLayout): void {
    this.current = layout;
  }

  get(): HomeLayout {
    return this.current;
  }

  async load() {
    return { ok: true, layout: this.current } as const;
  }

  async update(mutator: (layout: HomeLayout) => HomeLayout): Promise<HomeLayout> {
    this.current = mutator(this.current);
    this.updates += 1;
    for (const listener of [...this.listeners]) listener(this.current);
    return this.current;
  }

  subscribe(listener: (layout: HomeLayout) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.disposes += 1;
    this.listeners.clear();
  }
}

export class FakePageCatalog implements PageCatalog {
  readonly unsubscribeListeners = new Set<() => void>();
  disposes = 0;

  constructor(public pages: VaultPage[] = []) {}

  all(): readonly VaultPage[] {
    return this.pages;
  }

  byPath(path: string): VaultPage | undefined {
    return this.pages.find((page) => page.path === path);
  }

  inFolder(base: string): VaultPage[] {
    return this.pages.filter(
      (page) => page.folder === base || page.folder.startsWith(`${base}/`),
    );
  }

  groupByFirstSegment(base: string): Map<string, VaultPage[]> {
    const groups = new Map<string, VaultPage[]>();
    for (const page of this.inFolder(base)) {
      const relative = page.folder === base ? "" : page.folder.slice(base.length + 1);
      const key = relative ? relative.split("/")[0]! : page.basename;
      groups.set(key, [...(groups.get(key) ?? []), page]);
    }
    return groups;
  }

  subscribe(listener: () => void): () => void {
    this.unsubscribeListeners.add(listener);
    return () => {
      this.unsubscribeListeners.delete(listener);
    };
  }

  dispose(): void {
    this.disposes += 1;
    this.unsubscribeListeners.clear();
  }
}

export class FakeRecentHistory implements RecentHistory {
  readonly listeners = new Set<() => void>();

  constructor(public paths: string[] = []) {}

  list(): string[] {
    return [...this.paths];
  }

  record(path: string): void {
    this.paths = [path, ...this.paths.filter((entry) => entry !== path)];
    for (const listener of [...this.listeners]) listener();
  }

  isOpen(path: string): boolean {
    return this.paths.includes(path);
  }

  seed(paths: string[]): void {
    this.paths = [...paths];
    for (const listener of [...this.listeners]) listener();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export interface RamoWriteCall {
  paths: readonly string[];
  status: RamoStatus;
}

export class FakeRamoWriter implements RamoWriter {
  readonly calls: RamoWriteCall[] = [];
  readonly failures = new Set<string>();
  throwError: string | null = null;

  async writeStatus(paths: readonly string[], status: RamoStatus): Promise<string[]> {
    this.calls.push({ paths: [...paths], status });
    if (this.throwError !== null) throw new Error(this.throwError);
    return paths.filter((path) => this.failures.has(path));
  }
}

export class FakeNotifier implements Notifier {
  readonly infos: string[] = [];
  readonly errors: string[] = [];

  info(message: string): void {
    this.infos.push(message);
  }

  error(message: string): void {
    this.errors.push(message);
  }
}

export interface VaultCreateCall {
  path: string;
  content: string;
}

export class FakeVaultFiles implements VaultFiles {
  readonly createdFolders: string[] = [];
  readonly created: VaultCreateCall[] = [];
  readonly processed: string[] = [];
  readonly frontMatter: string[] = [];
  readonly files = new Map<string, string>();
  readonly existing = new Set<string>();
  /** Si se define, `create` rechaza exactamente este path. */
  failCreate: string | null = null;

  exists(path: string): boolean {
    return this.existing.has(path) || this.files.has(path);
  }

  async read(path: string): Promise<string | null> {
    return this.files.get(path) ?? null;
  }

  async createFolder(path: string): Promise<void> {
    this.createdFolders.push(path);
    this.existing.add(path);
  }

  async create(path: string, content: string): Promise<void> {
    if (path === this.failCreate) throw new Error(`No se pudo crear ${path}`);
    this.created.push({ path, content });
    this.files.set(path, content);
  }

  async process(path: string, mutate: (content: string) => string | Promise<string>): Promise<void> {
    this.processed.push(path);
    const before = this.files.get(path) ?? "";
    this.files.set(path, await mutate(before));
  }

  async processFrontMatter(
    path: string,
    mutate: (frontmatter: Record<string, unknown>) => void,
  ): Promise<void> {
    this.frontMatter.push(path);
    mutate({});
  }
}

export interface FakeBoardHandle extends TaskBoardHandle {
  refreshCalls: number;
  disposed: boolean;
}

export class FakeTaskRuntime implements TaskRuntime {
  readonly createBoardCalls: TaskBoardOptions[] = [];
  readonly boards: FakeBoardHandle[] = [];
  readonly diagnosticsRows: TaskDiagnostic[] = [];
  refreshCalls = 0;
  disposeCalls = 0;

  createBoard(options: TaskBoardOptions): TaskBoardHandle {
    this.createBoardCalls.push({ ...options });
    const handle: FakeBoardHandle = {
      refreshCalls: 0,
      disposed: false,
      refresh() {
        handle.refreshCalls += 1;
      },
      dispose() {
        handle.disposed = true;
      },
    };
    this.boards.push(handle);
    return handle;
  }

  diagnostics(): TaskDiagnostic[] {
    return this.diagnosticsRows.map((row) => ({ ...row }));
  }

  refresh(): void {
    this.refreshCalls += 1;
  }

  dispose(): void {
    this.disposeCalls += 1;
    for (const board of [...this.boards]) board.dispose();
    this.boards.length = 0;
  }
}

export function fakeContainer(): HTMLElement {
  return document.createElement("div");
}
