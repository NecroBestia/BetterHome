// Servicio de ramos: aplicación pura. Detecta ramos con la política del
// dominio y persiste pin/estado en el layout compartido. No conoce Obsidian.

import type { HomeLayout } from "../domain/layout";
import type {
  ManualRamo,
  RamoCard,
  RamoSeparation,
  RamoStatus,
} from "../domain/model";
import { detectRamos, type RamoScope } from "../domain/policies/ramos";
import type {
  LayoutRepository,
  Notifier,
  PageCatalog,
  RamoCatalog,
  RamoWriter,
  RecentHistory,
} from "../domain/ports";

const DEFAULT_LIMIT = 5;
const STATUS_ORDER: readonly RamoStatus[] = [
  "activo",
  "pausado",
  "completado",
  "archivado",
];

/** El puerto pide `() => void`; el layout se reenvía como argumento opcional
 * para quien quiera leerlo (los listeners sin parámetros siguen válidos). */
type Listener = (layout?: HomeLayout) => void;

export class RamoService implements RamoCatalog {
  private readonly listeners = new Set<Listener>();
  private readonly unsubscribeLayout: () => void;
  private readonly statusQueues = new Map<string, Promise<void>>();
  private lastEmittedKey: string;

  constructor(
    private readonly pages: PageCatalog,
    private readonly layout: LayoutRepository,
    private readonly recents: RecentHistory,
    private readonly writer: RamoWriter,
    private readonly notifier: Notifier,
  ) {
    this.unsubscribeLayout = this.layout.subscribe((layout) => this.emit(layout));
    this.lastEmittedKey = this.ramoKey(this.layout.get());
  }

  list(
    scope: RamoScope,
    limit: number = DEFAULT_LIMIT,
    academicBase?: string,
    separations?: readonly RamoSeparation[],
  ): RamoCard[] {
    return detectRamos(
      this.pages.all(),
      this.layout.get(),
      this.recents.list(),
      scope,
      limit,
      academicBase,
      separations,
    );
  }

  manual(): readonly ManualRamo[] {
    return this.layout.get().ramos.manual ?? [];
  }

  async addManualRamo(input: {
    ramo: string;
    semestre: string;
    folders?: string[];
  }): Promise<void> {
    const ramo = input.ramo.trim();
    const semestre = input.semestre.trim();
    if (ramo === "" || semestre === "") {
      throw new Error("Ramo y semestre son obligatorios.");
    }
    const folders = [
      ...new Set(
        (input.folders ?? [])
          .map((folder) => folder.trim().replace(/^\/+|\/+$/g, ""))
          .filter((folder) => folder !== ""),
      ),
    ];
    const entry: ManualRamo = { ramo, semestre, folders };
    await this.layout.update((layout) => {
      const manual = layout.ramos.manual ?? [];
      const next = manual.some(
        (candidate) => candidate.ramo === ramo && candidate.semestre === semestre,
      )
        ? manual.map((candidate) =>
            candidate.ramo === ramo && candidate.semestre === semestre ? entry : candidate,
          )
        : [...manual, entry];
      return { ...layout, ramos: { ...layout.ramos, manual: next } };
    });
  }

  async removeManualRamo(ramo: string, semestre: string): Promise<void> {
    const name = ramo.trim();
    const term = semestre.trim();
    await this.layout.update((layout) => ({
      ...layout,
      ramos: {
        ...layout.ramos,
        manual: (layout.ramos.manual ?? []).filter(
          (candidate) => candidate.ramo !== name || candidate.semestre !== term,
        ),
      },
    }));
  }

  async setColor(ramo: string, color: string | null): Promise<void> {
    const name = ramo.trim();
    if (name === "") throw new Error("El ramo es obligatorio.");
    let normalized: string | null = null;
    if (color !== null) {
      const hex = color.trim().replace(/^#/, "");
      if (!/^[0-9a-fA-F]{6}$/.test(hex)) throw new Error("Color inválido (usá #rrggbb).");
      normalized = `#${hex.toLowerCase()}`;
    }
    await this.layout.update((layout) => {
      const colors = { ...(layout.ramos.colors ?? {}) };
      if (normalized === null) delete colors[name];
      else colors[name] = normalized;
      return { ...layout, ramos: { ...layout.ramos, colors } };
    });
  }

  async togglePin(name: string): Promise<void> {
    await this.layout.update((layout) => {
      const pinned = layout.ramos.pinned;
      const next = pinned.includes(name)
        ? pinned.filter((candidate) => candidate !== name)
        : [...pinned, name];
      return { ...layout, ramos: { ...layout.ramos, pinned: next } };
    });
  }

  /** Serializa por nombre de ramo: clicks rápidos avanzan un paso cada uno. */
  cycleStatus(name: string, academicBase?: string): Promise<void> {
    const previous = this.statusQueues.get(name) ?? Promise.resolve();
    const run = previous.then(
      () => this.cycleStatusOnce(name, academicBase),
      () => this.cycleStatusOnce(name, academicBase),
    );
    this.statusQueues.set(name, run);
    return run.finally(() => {
      if (this.statusQueues.get(name) === run) this.statusQueues.delete(name);
    });
  }

  private async cycleStatusOnce(name: string, academicBase?: string): Promise<void> {
    let next!: RamoStatus;
    let paths: string[] = [];

    // Estado y paths se derivan del mismo mutator del layout: si cambia el
    // canvas activo mientras tanto, ambos siguen apuntando al mismo snapshot.
    await this.layout.update((layout) => {
      const current = layout.ramos.status[name] ?? "activo";
      const index = STATUS_ORDER.indexOf(current);
      const base = index < 0 ? 0 : index;
      next = STATUS_ORDER[(base + 1) % STATUS_ORDER.length]!;

      // `RamoCard.pages` incluye todas las páginas del ramo, no solo las
      // visibles en la tarjeta (clases/contenido están acotados por `limit`).
      paths = [
        ...new Set(
          detectRamos(
            this.pages.all(),
            layout,
            this.recents.list(),
            "todos",
            DEFAULT_LIMIT,
            academicBase,
          )
            .filter((card) => card.ramo === name)
            .flatMap((card) => card.pages.map((page) => page.path)),
        ),
      ];

      return {
        ...layout,
        ramos: {
          ...layout.ramos,
          status: { ...layout.ramos.status, [name]: next },
        },
      };
    });

    try {
      const failed = await this.writer.writeStatus(paths, next);
      if (failed.length > 0) {
        this.notifier.error(
          `No se pudo actualizar el estado de ${failed.length} nota(s) de ${name}: ${failed.join(", ")}`,
        );
      }
    } catch (error) {
      // Un fallo del writer no revierte el layout ya actualizado.
      this.notifier.error(
        `No se pudo actualizar el estado de las notas de ${name}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.unsubscribeLayout();
    this.listeners.clear();
  }

  /** El repo notifica en cada `update`; propagamos solo cambios reales de ramos. */
  private emit(layout: HomeLayout): void {
    const key = this.ramoKey(layout);
    if (key === this.lastEmittedKey) return;
    this.lastEmittedKey = key;
    for (const listener of [...this.listeners]) listener(layout);
  }

  private ramoKey(layout: HomeLayout): string {
    return JSON.stringify({
      pinned: layout.ramos.pinned,
      status: layout.ramos.status,
      manual: layout.ramos.manual ?? [],
      colors: layout.ramos.colors ?? {},
    });
  }
}
