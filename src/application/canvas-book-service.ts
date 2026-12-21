// Servicio del libro de canvases: aplicación pura. No conoce Obsidian, el DOM
// ni la infraestructura. Orquesta `CanvasBookStore` (estructura y vista),
// `DeviceSettingsRepository` (canvas activo por dispositivo) e `IdGenerator`.

import { EMPTY_BOOK, createEmptyCanvas, validateBook } from "../domain/layout";
import type { HomeBook } from "../domain/layout";
import type {
  CanvasBookStore,
  Clock,
  DeviceSettingsRepository,
  IdGenerator,
  Notifier,
  VaultFiles,
} from "../domain/ports";
import type { CanvasBook, CanvasSummary } from "./ports";

type Listener = () => void;

const BACKUP_DIR = "99. Meta/home";

export interface CanvasBookBackupDeps {
  vault: VaultFiles;
  clock: Clock;
  notifier?: Notifier;
}

/** Copia profunda de datos planos (arrays y objetos JSON). */
function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map(cloneValue) as unknown as T;
  if (value !== null && typeof value === "object") {
    const copy: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      copy[key] = cloneValue(child);
    }
    return copy as T;
  }
  return value;
}

function folded(value: string): string {
  return value.toLowerCase();
}

export class CanvasBookService implements CanvasBook {
  private readonly listeners = new Set<Listener>();
  private readonly unsubscribeStore: () => void;

  constructor(
    private readonly store: CanvasBookStore,
    private readonly device: DeviceSettingsRepository,
    private readonly ids: IdGenerator,
    private readonly backup?: CanvasBookBackupDeps,
  ) {
    // El store es la fuente de los cambios estructurales. `updateBook` notifica
    // antes de mover el activo, así que cada operación que cambia la vista
    // emite de nuevo vía `activate` (ver abajo).
    this.unsubscribeStore = this.store.subscribeBook(() => this.emit());
  }

  async initialize(): Promise<void> {
    const lastId = this.device.get().lastCanvasId;
    if (lastId !== null && this.exists(lastId) && this.store.activeCanvasId() !== lastId) {
      // Reconciliación directa: no persistimos device. Sí notificamos el
      // cambio de activo para que la vista arranque en la pestaña guardada.
      this.activate(lastId);
    }
  }

  list(): readonly CanvasSummary[] {
    return this.store
      .getBook()
      .canvases.map((canvas) => ({ id: canvas.id, name: canvas.name }));
  }

  activeId(): string {
    return this.store.activeCanvasId();
  }

  select(id: string): boolean {
    if (!this.exists(id)) return false;
    this.activate(id);
    void this.persist(id); // best-effort: la vista ya quedó seleccionada
    return true;
  }

  async create(): Promise<string> {
    const id = this.ids.next();

    // Nombre y cantidad se calculan dentro del mutator: `updateBook` serializa
    // las escrituras, así dos altas concurrentes no repiten "Lienzo N".
    await this.store.updateBook((current) => {
      const name = this.uniqueLienzoName(current, current.canvases.length + 1);
      return {
        ...current,
        canvases: [...current.canvases, createEmptyCanvas(id, name)],
      };
    });
    // `updateBook` ya notificó con el activo anterior: emitimos de nuevo para
    // que la tab bar vea el canvas recién creado como activo.
    this.activate(id);
    await this.persist(id);
    return id;
  }

  async rename(id: string, name: string): Promise<void> {
    const trimmed = name.trim();
    if (trimmed.length === 0) throw new Error("El nombre del canvas no puede estar vacío");
    if (!this.exists(id)) return;

    await this.store.updateBook((current) => {
      if (!current.canvases.some((canvas) => canvas.id === id)) return current;
      if (
        current.canvases.some(
          (canvas) => canvas.id !== id && folded(canvas.name) === folded(trimmed),
        )
      ) {
        throw new Error(`Ya existe un canvas llamado "${trimmed}"`);
      }
      return {
        ...current,
        canvases: current.canvases.map((canvas) =>
          canvas.id === id ? { ...canvas, name: trimmed } : canvas,
        ),
      };
    });
  }

  async duplicate(id: string): Promise<string> {
    const newId = this.ids.next();

    await this.store.updateBook((current) => {
      const source = current.canvases.find((canvas) => canvas.id === id);
      if (!source) throw new Error(`Canvas no encontrado: ${id}`);
      const name = this.uniqueCopyName(current, `${source.name} copia`);
      const layout = cloneValue(source.layout);
      // Cada widget necesita su propia clave: `tasksWrites` se indexa por id.
      for (const widget of layout.widgets) widget.id = this.ids.next();
      return {
        ...current,
        canvases: [...current.canvases, { id: newId, name, layout }],
      };
    });
    this.activate(newId);
    await this.persist(newId);
    return newId;
  }

  async remove(id: string): Promise<void> {
    const book = this.store.getBook();
    if (!book.canvases.some((canvas) => canvas.id === id)) return;
    if (book.canvases.length === 1) {
      throw new Error("No se puede eliminar el último canvas");
    }

    const backupPath = this.backup ? await this.writeBackup() : null;
    const outcome = {
      removed: false,
      name: "",
      wasActive: false,
      fallbackId: null as string | null,
    };

    await this.store.updateBook((current) => {
      const index = current.canvases.findIndex((canvas) => canvas.id === id);
      if (index < 0) return current;
      if (current.canvases.length === 1) {
        throw new Error("No se puede eliminar el último canvas");
      }
      outcome.removed = true;
      outcome.name = current.canvases[index]!.name;
      outcome.wasActive = this.store.activeCanvasId() === id;
      const remaining = current.canvases.filter((canvas) => canvas.id !== id);
      // El store reasigna al primero; queremos el vecino anterior al eliminado
      // si sigue existiendo tras la mutación (puede haber cambiado en carrera).
      const previous = index > 0 ? current.canvases[index - 1]!.id : null;
      outcome.fallbackId =
        previous !== null && remaining.some((canvas) => canvas.id === previous)
          ? previous
          : remaining[0]?.id ?? null;
      return { ...current, canvases: remaining };
    });

    if (!outcome.removed) return;
    if (outcome.wasActive && outcome.fallbackId !== null) {
      const target = this.exists(outcome.fallbackId)
        ? outcome.fallbackId
        : this.store.activeCanvasId();
      this.activate(target);
      await this.persist(target);
    }
    this.backup?.notifier?.info(
      backupPath !== null
        ? `Canvas "${outcome.name}" eliminado; backup en ${backupPath}.`
        : `Canvas "${outcome.name}" eliminado.`,
    );
  }

  async resetAll(): Promise<void> {
    await this.store.updateBook(() => cloneValue(EMPTY_BOOK));
    this.activate("home");
    await this.persist("home");
  }

  async importBook(book: HomeBook, activeId?: string): Promise<void> {
    const validated = validateBook(book);
    if (!validated.ok) throw new Error(validated.error);
    const next = validated.book;
    await this.store.updateBook(() => next);
    const target =
      activeId !== undefined && next.canvases.some((canvas) => canvas.id === activeId)
        ? activeId
        : next.canvases[0]!.id;
    this.activate(target);
    await this.persist(target);
  }

  snapshot(): HomeBook {
    return this.store.getBook();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.unsubscribeStore();
    this.listeners.clear();
  }

  private exists(id: string): boolean {
    return this.store.getBook().canvases.some((canvas) => canvas.id === id);
  }

  /** Backup completo del libro antes de eliminar un canvas. */
  private async writeBackup(): Promise<string> {
    const backup = this.backup!;
    const date = backup.clock.now();
    const pad = (value: number): string => String(value).padStart(2, "0");
    const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
    const base = `${BACKUP_DIR}/layout.backup-${stamp}`;
    let path = `${base}.json`;
    let suffix = 1;
    // Nunca sobreescribe un backup previo del mismo segundo.
    while (backup.vault.exists(path)) {
      path = `${base}-${suffix}.json`;
      suffix += 1;
    }

    await backup.vault.createFolder(BACKUP_DIR);
    const payload = JSON.stringify(
      {
        exportedAt: date.toISOString(),
        activeCanvasId: this.store.activeCanvasId(),
        book: this.store.getBook(),
      },
      null,
      2,
    );
    await backup.vault.create(path, payload);
    return path;
  }

  private uniqueLienzoName(book: HomeBook, start: number): string {
    const taken = new Set(book.canvases.map((canvas) => folded(canvas.name)));
    let n = start;
    while (taken.has(folded(`Lienzo ${n}`))) n += 1;
    return `Lienzo ${n}`;
  }

  private uniqueCopyName(book: HomeBook, base: string): string {
    const taken = new Set(book.canvases.map((canvas) => folded(canvas.name)));
    if (!taken.has(folded(base))) return base;
    let n = 2;
    while (taken.has(folded(`${base} ${n}`))) n += 1;
    return `${base} ${n}`;
  }

  /** Mueve la vista y notifica con el activo ya aplicado. No toca device:
   *  la persistencia de `lastCanvasId` la decide quien llama. */
  private activate(id: string): void {
    this.store.selectCanvas(id);
    this.emit();
  }

  private async persist(id: string): Promise<void> {
    try {
      await this.device.update({ lastCanvasId: id });
    } catch {
      // Persistencia best-effort: no rompemos la selección ya aplicada.
    }
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
