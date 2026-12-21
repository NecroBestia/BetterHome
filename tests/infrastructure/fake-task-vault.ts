// Fake Vault mínimo para el runtime vendorizado de tareas (sin Obsidian real).

export interface FakeFile {
  path: string;
  content: string;
}

export type VaultListener = (file: FakeFile, oldPath?: string) => void;

export interface FakeVault {
  files: Map<string, FakeFile>;
  reads: string[];
  listeners: Map<string, Set<VaultListener>>;
  getMarkdownFiles(): { path: string }[];
  getAbstractFileByPath(path: string): FakeFile | null;
  read(file: { path: string }): Promise<string>;
  process(file: { path: string }, mutate: (content: string) => string): Promise<string>;
  on(event: string, listener: VaultListener): symbol;
  offref(ref: symbol): void;
  emit(event: string, file: FakeFile, oldPath?: string): void;
  set(path: string, content: string): FakeFile;
}

export const DEMO_PROJECT = Object.freeze({
  project_id: "demo",
  title: "Demo",
  root: "tasks/demo",
  tasks_path: "tasks/demo/Tasks.md",
  kanban_path: "tasks/demo/Kanban.md",
});

export const REGISTRY = Object.freeze({
  projects: Object.freeze([DEMO_PROJECT]),
  diagnostics: Object.freeze([]),
});

export const TASKS_PATH = "tasks/demo/Tasks.md";
export const OUTSIDE_PATH = "notes/outside.md";
export const BAD_PATH = "tasks/demo/Bad.md";

export const INSIDE_TASK =
  "- [ ] [task_id:: nv-00000000-0000-4000-8000-000000000001] [project_id:: demo] [task_status:: To do] Tarea dentro\n";
export const OUTSIDE_TASK =
  "- [ ] [task_id:: nv-00000000-0000-4000-8000-000000000002] [project_id:: demo] [task_status:: To do] Tarea fuera\n";
export const BAD_TASK =
  "- [ ] [task_id:: nv-00000000-0000-4000-8000-000000000003] [project_id:: demo] [task_status:: Wrong] Tarea inválida\n";

export function makeFakeVault(includeBad = false): FakeVault {
  const files = new Map<string, FakeFile>();
  const reads: string[] = [];
  const listeners = new Map<string, Set<VaultListener>>();
  let nextRef = 0;

  const set = (path: string, content: string): FakeFile => {
    const file = { path, content };
    files.set(path, file);
    return file;
  };

  set(TASKS_PATH, INSIDE_TASK);
  set(OUTSIDE_PATH, OUTSIDE_TASK);
  if (includeBad) set(BAD_PATH, BAD_TASK);

  return {
    files,
    reads,
    listeners,
    getMarkdownFiles: () => [...files.keys()].map((path) => ({ path })),
    getAbstractFileByPath: (path) => files.get(path) ?? null,
    async read(file: { path: string }) {
      reads.push(file.path);
      const found = files.get(file.path);
      if (!found) throw new Error(`Missing file: ${file.path}`);
      return found.content;
    },
    async process(file: { path: string }, mutate: (content: string) => string) {
      const found = files.get(file.path);
      if (!found) throw new Error(`Missing file: ${file.path}`);
      const next = mutate(found.content);
      found.content = next;
      for (const listener of listeners.get("modify") ?? []) listener(found);
      return next;
    },
    on(event: string, listener: VaultListener) {
      const ref = Symbol(`ref-${++nextRef}`);
      const group = listeners.get(event) ?? new Set();
      group.add(listener);
      listeners.set(event, group);
      refsToListeners.set(ref, { event, listener });
      return ref;
    },
    offref(ref: symbol) {
      const entry = refsToListeners.get(ref);
      if (!entry) return;
      refsToListeners.delete(ref);
      const group = listeners.get(entry.event);
      if (!group) return;
      group.delete(entry.listener);
      if (group.size === 0) listeners.delete(entry.event);
    },
    emit(event: string, file: FakeFile, oldPath?: string) {
      for (const listener of listeners.get(event) ?? []) listener(file, oldPath);
    },
    set,
  };
}

// `offref` en Obsidian usa el ref devuelto por `on`; lo asociamos aquí para
// poder comprobar que el índice se da de baja sin exponer detalle interno.
const refsToListeners = new Map<symbol, { event: string; listener: VaultListener }>();
export function activeListenerCount(vault: FakeVault): number {
  let total = 0;
  for (const group of vault.listeners.values()) total += group.size;
  return total;
}
