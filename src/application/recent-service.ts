// Historial de archivos recientes: aplicación pura. No conoce Obsidian, el DOM
// ni la infraestructura. La lista se mantiene en memoria y se persiste en
// `DeviceSettings.recents` con semántica de arrays: se reemplaza completa.

import type {
  DeviceSettingsRepository,
  RecentHistory,
  RecentSeed,
  WorkspaceGateway,
} from "../domain/ports";

const RECENTS_LIMIT = 50;

type Listener = () => void;

/** Dedup por contenido (estable, conserva el orden de llegada) y aplica el tope. */
function normalize(paths: readonly string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const path of paths) {
    if (typeof path !== "string" || seen.has(path)) continue;
    seen.add(path);
    result.push(path);
  }
  return result.slice(0, RECENTS_LIMIT);
}

function samePaths(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((path, index) => path === b[index]);
}

interface PendingWrite {
  recents: string[];
}

export class RecentService implements RecentHistory {
  private items: string[];
  private seeded = false;
  private readonly listeners = new Set<Listener>();
  private readonly pendingWrites: PendingWrite[] = [];
  private readonly unsubscribeSettings: () => void;

  constructor(
    private readonly settings: DeviceSettingsRepository,
    private readonly seedSource: RecentSeed,
    private readonly workspace: WorkspaceGateway,
  ) {
    this.items = [...settings.get().recents];
    // La fuente persistida puede cambiar por fuera (p. ej. `resetAll` deja
    // `recents: []`): reflejarla evita que el próximo `record()` resucite
    // entradas viejas al escribir su copia en memoria.
    this.unsubscribeSettings = settings.subscribe((next) => {
      const recents = [...next.recents];
      // El repo serializa los updates: un snapshot que coincide con la
      // escritura propia más vieja es un eco, no un cambio externo.
      const pending = this.pendingWrites[0];
      if (pending !== undefined && samePaths(pending.recents, recents)) {
        this.pendingWrites.shift();
        return;
      }
      if (samePaths(recents, this.items)) return;
      // Un cambio externo (p. ej. `resetAll` → []) es autoritativo: no debe
      // volver a sembrarse desde `RecentSeed` en el próximo `list()`.
      this.seeded = true;
      this.items = recents;
      this.emit();
    });
  }

  dispose(): void {
    this.unsubscribeSettings();
    this.pendingWrites.length = 0;
    this.listeners.clear();
  }

  list(): string[] {
    this.ensureSeeded();
    return [...this.items];
  }

  record(path: string): void {
    this.ensureSeeded();
    const next = normalize([path, ...this.items]);
    if (samePaths(next, this.items)) return;
    this.items = next;
    this.persist();
    this.emit();
  }

  isOpen(path: string): boolean {
    return this.workspace.openPaths().includes(path);
  }

  seed(paths: string[]): void {
    if (this.seeded) return;
    this.seeded = true;
    if (this.items.length > 0) return;
    const next = normalize(paths);
    if (next.length === 0) return;
    this.items = next;
    this.persist();
    this.emit();
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Semilla diferida: Recent Files y, si está vacío, pestañas abiertas. */
  private ensureSeeded(): void {
    if (this.seeded) return;
    const fromSeed = this.seedSource.read();
    this.seed(fromSeed.length > 0 ? fromSeed : [...this.workspace.openPaths()]);
  }

  /** La caché ya refleja el cambio; la escritura es fire-and-forget. */
  private persist(): void {
    const pending: PendingWrite = { recents: [...this.items] };
    this.pendingWrites.push(pending);
    void this.settings.update({ recents: [...pending.recents] }).catch(() => {
      // Si la escritura falla, su eco nunca llega: descartar el snapshot.
      const index = this.pendingWrites.indexOf(pending);
      if (index >= 0) this.pendingWrites.splice(index, 1);
    });
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
