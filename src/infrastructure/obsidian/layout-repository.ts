// Adaptador del layout compartido: 99. Meta/home/layout.json dentro del vault.
// Única capa que toca app.vault y conoce el formato en disco.
// Guarda un HomeBook v2 pero expone, sin cambiar el contrato, el layout del
// canvas activo.

import type { App, EventRef, TAbstractFile, TFile } from "obsidian";
import {
  EMPTY_BOOK,
  migrateBook,
  validateBook,
  validateLayout,
} from "../../domain/layout";
import type { CanvasDocument, HomeBook, HomeLayout, LayoutValidation } from "../../domain/layout";
import type { CanvasBookStore, LayoutRepository } from "../../domain/ports";

export const LAYOUT_PATH = "99. Meta/home/layout.json";

type LoadState = "unloaded" | "loaded" | "failed";

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function cloneLayout(layout: HomeLayout): HomeLayout {
  return cloneJson(layout);
}

function cloneBook(book: HomeBook): HomeBook {
  return cloneJson(book);
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function timestamp(date: Date): string {
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

export class ObsidianLayoutRepository implements LayoutRepository, CanvasBookStore {
  private book: HomeBook = cloneBook(EMPTY_BOOK);
  private activeId = "home";
  private loadState: LoadState = "unloaded";
  private loadError: string | null = null;
  /** Archivo cargado la última vez; si el vault devuelve otro, se relee. */
  private loadedFile: TAbstractFile | null = null;
  /** Ruta actual del layout; puede cambiar si el archivo se renombra afuera. */
  private currentPath: string;
  private readonly listeners = new Set<(layout: HomeLayout) => void>();
  private readonly bookListeners = new Set<(book: HomeBook) => void>();
  private readonly refs: EventRef[] = [];
  private queue: Promise<void> = Promise.resolve();
  private selfWrite = 0;
  private pendingMigrationBackup: string | null = null;
  /** Raw de layout.json que falló al cargar (corrupto/inválido); null si no hubo fallo. */
  private corruptRawText: string | null = null;

  constructor(
    private readonly app: App,
    path: string = LAYOUT_PATH,
  ) {
    this.currentPath = path;
    const external = (...data: unknown[]): void => this.onExternal(...data);
    this.refs.push(this.app.vault.on("modify", external));
    this.refs.push(this.app.vault.on("rename", external));
    this.refs.push(this.app.vault.on("delete", external));
  }

  // --- LayoutRepository ----------------------------------------------------

  get(): HomeLayout {
    return cloneLayout(this.activeCanvas().layout);
  }

  load(): Promise<LayoutValidation> {
    return this.serialize(async () => {
      if (this.loadState === "loaded") {
        const current = this.app.vault.getAbstractFileByPath(this.currentPath);
        if (current === this.loadedFile) {
          return { ok: true, layout: this.get() };
        }
      }
      return this.loadFromDisk();
    });
  }

  update(mutator: (layout: HomeLayout) => HomeLayout): Promise<HomeLayout> {
    return this.serialize(async () => {
      await this.ensureLoadedForWrite();
      const candidate = mutator(this.get());
      const validated = validateLayout(candidate);
      if (!validated.ok) throw new Error(validated.error);

      // Se reemplaza solo el layout del canvas activo: los otros canvases,
      // con sus projects/ramos/paths, quedan intactos.
      const next = cloneBook(this.book);
      const index = this.activeIndex(next);
      next.canvases[index]!.layout = validated.layout;
      const candidateBook = validateBook(next);
      if (!candidateBook.ok) throw new Error(candidateBook.error);

      await this.persist(candidateBook.book);
      // `selectCanvas` puede cambiar el activo mientras se persiste: no se
      // revierte; si el canvas elegido ya no existe se cae al primero.
      const activeId = candidateBook.book.canvases.some((canvas) => canvas.id === this.activeId)
        ? this.activeId
        : candidateBook.book.canvases[0]!.id;
      this.setBook(candidateBook.book, activeId);
      return this.get();
    });
  }

  subscribe(listener: (layout: HomeLayout) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    for (const ref of this.refs) this.app.vault.offref(ref);
    this.refs.length = 0;
    this.listeners.clear();
    this.bookListeners.clear();
  }

  corruptRaw(): string | null {
    return this.corruptRawText;
  }

  // --- CanvasBookStore -----------------------------------------------------

  getBook(): HomeBook {
    return cloneBook(this.book);
  }

  updateBook(mutator: (book: HomeBook) => HomeBook): Promise<HomeBook> {
    return this.serialize(async () => {
      await this.ensureLoadedForWrite();
      const candidate = mutator(this.getBook());
      const validated = validateBook(candidate);
      if (!validated.ok) throw new Error(validated.error);

      const next = validated.book;
      await this.persist(next);
      const activeId = next.canvases.some((canvas) => canvas.id === this.activeId)
        ? this.activeId
        : next.canvases[0]!.id;
      this.setBook(next, activeId);
      return this.getBook();
    });
  }

  subscribeBook(listener: (book: HomeBook) => void): () => void {
    this.bookListeners.add(listener);
    return () => this.bookListeners.delete(listener);
  }

  selectCanvas(id: string): boolean {
    if (!this.book.canvases.some((canvas) => canvas.id === id)) return false;
    this.activeId = id;
    for (const listener of this.listeners) listener(this.get());
    return true;
  }

  activeCanvasId(): string {
    return this.activeCanvas().id;
  }

  // --- Internos ------------------------------------------------------------

  private serialize<T>(run: () => Promise<T>): Promise<T> {
    const result = this.queue.then(run, run);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  /** Carga desde disco sin pasar por la cola (ya se está dentro de ella). */
  private async loadFromDisk(): Promise<LayoutValidation> {
    const file = this.app.vault.getAbstractFileByPath(this.currentPath);
    if (!file) {
      this.pendingMigrationBackup = null;
      this.corruptRawText = null;
      this.loadState = "loaded";
      this.loadError = null;
      this.loadedFile = null;
      this.setBook(cloneBook(EMPTY_BOOK), "home");
      return { ok: true, layout: this.get() };
    }

    let raw: string;
    try {
      raw = await this.app.vault.read(file as TFile);
    } catch (error) {
      this.corruptRawText = null;
      return this.failLoad(`no se pudo leer ${this.currentPath}: ${message(error)}`);
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      this.corruptRawText = raw;
      return this.failLoad(`${this.currentPath} no es JSON válido`);
    }

    const result = migrateBook(parsed);
    if (!result.ok) {
      this.corruptRawText = raw;
      return this.failLoad(result.error);
    }

    // Un v1 se migra solo en memoria: el raw se guarda para hacer backup
    // recién cuando haya una primera escritura v2.
    this.pendingMigrationBackup = isRecord(parsed) && parsed.version === 2 ? null : raw;
    this.corruptRawText = null;
    this.loadState = "loaded";
    this.loadError = null;
    this.loadedFile = file;
    // Un reload externo no debe sacar al usuario del canvas activo; si el id
    // ya no existe en el libro recién cargado, se cae al primero.
    const activeId = result.book.canvases.some((canvas) => canvas.id === this.activeId)
      ? this.activeId
      : result.book.canvases[0]!.id;
    this.setBook(result.book, activeId);
    return { ok: true, layout: this.get() };
  }

  private failLoad(error: string): LayoutValidation {
    // Sin backup pendiente de una carga anterior: el archivo en disco ya no
    // corresponde a ese raw y escribir uno viejo sería incorrecto.
    this.pendingMigrationBackup = null;
    this.loadState = "failed";
    this.loadError = error;
    this.loadedFile = null;
    return { ok: false, error };
  }

  /** Relee desde disco aunque el estado sea `loaded` (evento externo). */
  private reloadFromDisk(): Promise<LayoutValidation> {
    return this.serialize(() => this.loadFromDisk());
  }

  /**
   * Antes de escribir, el libro tiene que haberse cargado: si no, se cargaría
   * `EMPTY_BOOK` encima de los datos en disco. Un load fallido mantiene el
   * repositorio bloqueado para escritura hasta que una carga válida lo recupere.
   */
  private async ensureLoadedForWrite(): Promise<void> {
    if (this.loadState === "loaded") return;
    if (this.loadState === "failed") {
      throw new Error(this.loadError ?? `no se pudo cargar ${this.currentPath}`);
    }
    const result = await this.loadFromDisk();
    if (!result.ok) throw new Error(result.error);
  }

  private activeIndex(book: HomeBook = this.book): number {
    const found = book.canvases.findIndex((canvas) => canvas.id === this.activeId);
    return found >= 0 ? found : 0;
  }

  private activeCanvas(): CanvasDocument {
    return this.book.canvases[this.activeIndex()]!;
  }

  private setBook(book: HomeBook, activeId: string): void {
    this.book = cloneBook(book);
    this.activeId = activeId;
    for (const listener of this.listeners) listener(this.get());
    for (const listener of this.bookListeners) listener(this.getBook());
  }

  /**
   * Backup + escritura v2. El backup fallido aborta la escritura.
   * Sin debounce a propósito: cada cambio se persiste de inmediato para no
   * perder datos si la app se cierra o el vault se sincroniza.
   */
  private async persist(book: HomeBook): Promise<void> {
    this.selfWrite += 1;
    try {
      await this.writeBackupIfPending();
      await this.write(book);
    } finally {
      this.selfWrite -= 1;
    }
  }

  private async writeBackupIfPending(): Promise<void> {
    if (this.pendingMigrationBackup === null) return;
    const raw = this.pendingMigrationBackup;
    await this.ensureParentFolders();

    const pieces = this.currentPath.split("/").filter(Boolean);
    const filename = pieces.pop() ?? "layout.json";
    const base = filename.replace(/\.json$/i, "") || "layout";
    const dir = pieces.join("/");
    const stamp = timestamp(new Date());
    const prefix = `${dir ? `${dir}/` : ""}${base}.backup-${stamp}`;

    let candidate = `${prefix}.json`;
    let suffix = 0;
    while (this.app.vault.getAbstractFileByPath(candidate)) {
      suffix += 1;
      candidate = `${prefix}-${suffix}.json`;
    }

    await this.app.vault.create(candidate, raw);
    this.pendingMigrationBackup = null;
  }

  private async write(book: HomeBook): Promise<void> {
    const text = JSON.stringify(book, null, 2);
    const file = this.app.vault.getAbstractFileByPath(this.currentPath);
    if (file) {
      await this.app.vault.process(file as TFile, () => text);
      return;
    }
    await this.ensureParentFolders();
    await this.app.vault.create(this.currentPath, text);
  }

  private async ensureParentFolders(): Promise<void> {
    const pieces = this.currentPath.split("/").filter(Boolean);
    pieces.pop(); // el archivo
    let accumulated = "";
    for (const piece of pieces) {
      accumulated = accumulated ? `${accumulated}/${piece}` : piece;
      if (!this.app.vault.getAbstractFileByPath(accumulated)) {
        await this.app.vault.createFolder(accumulated);
      }
    }
  }

  private onExternal(...data: unknown[]): void {
    if (this.selfWrite > 0) return;
    const file = data[0] as TAbstractFile | undefined;
    const oldPath = data[1] as string | undefined;
    if (!file) return;
    if (file.path === this.currentPath) {
      void this.reloadFromDisk().catch(() => {});
      return;
    }
    if (oldPath === this.currentPath) {
      // Renombrado externo del layout: seguir el archivo a su nueva ruta para
      // no dejarlo huérfano ni escribir una copia en la ruta vieja.
      this.currentPath = file.path;
      void this.reloadFromDisk().catch(() => {});
    }
  }
}
