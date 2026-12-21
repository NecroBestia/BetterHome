// Servicio de canvas: aplicación pura. No conoce Obsidian, el DOM ni la
// infraestructura. Toda la persistencia pasa por `LayoutRepository.update`
// con mutadores puros; las reglas de grilla viven en el dominio.

import type { HomeLayout, WidgetInstance } from "../domain/layout";
import {
  addInstance,
  duplicateInstance,
  moveInstance,
  removeInstance,
  resizeInstance,
} from "../domain/policies/grid";
import type { IdGenerator, LayoutRepository } from "../domain/ports";
import type { CanvasController, GridResult, WidgetCatalog } from "./ports";

type Listener = (layout: HomeLayout) => void;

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

export class CanvasService implements CanvasController {
  private readonly listeners = new Set<Listener>();
  private readonly unsubscribeRepository: () => void;
  private lastEmittedKey: string;

  constructor(
    private readonly repository: LayoutRepository,
    private readonly catalog: WidgetCatalog,
    private readonly ids: IdGenerator,
  ) {
    // Propaga cambios del repositorio (incluidos los propios) a los clientes.
    this.unsubscribeRepository = this.repository.subscribe((layout) => this.emit(layout));
    this.lastEmittedKey = JSON.stringify(this.repository.get());
  }

  layout(): HomeLayout {
    return cloneValue(this.repository.get());
  }

  async add(type: string, config: Record<string, unknown> = {}): Promise<WidgetInstance> {
    const spec = this.catalog.get(type);
    if (!spec) throw new Error(`tipo de widget desconocido: ${type}`);

    const instance: WidgetInstance = {
      id: this.ids.next(),
      type,
      x: 0,
      y: 0,
      w: spec.defaultSize.w,
      h: spec.defaultSize.h,
      config: cloneValue(config),
    };

    const next = await this.repository.update((layout) => {
      const result = addInstance(layout, instance);
      if (!result.ok) throw new Error(result.error);
      return result.layout;
    });
    this.emit(next);
    return cloneValue(next.widgets.find((widget) => widget.id === instance.id)!);
  }

  async remove(id: string): Promise<void> {
    const next = await this.repository.update((layout) => removeInstance(layout, id));
    this.emit(next);
  }

  async move(id: string, x: number, y: number): Promise<GridResult> {
    // El cálculo va dentro del mutador: cualquier cambio que el repositorio
    // haya aplicado antes de ejecutarlo queda preservado en el resultado.
    let edit: GridResult | undefined;
    const next = await this.repository.update((layout) => {
      const result = moveInstance(layout, id, x, y);
      if (!result.ok) {
        edit = { ok: false, error: result.error };
        return layout;
      }
      edit = { ok: true };
      return result.layout;
    });
    if (edit?.ok !== true) return edit ?? { ok: false, error: "movimiento rechazado" };
    this.emit(next);
    return { ok: true };
  }

  async resize(id: string, w: number, h: number): Promise<GridResult> {
    let edit: GridResult | undefined;
    const next = await this.repository.update((layout) => {
      const result = resizeInstance(layout, id, w, h);
      if (!result.ok) {
        edit = { ok: false, error: result.error };
        return layout;
      }
      edit = { ok: true };
      return result.layout;
    });
    if (edit?.ok !== true) return edit ?? { ok: false, error: "redimensionamiento rechazado" };
    this.emit(next);
    return { ok: true };
  }

  async configure(
    id: string,
    patch: {
      title?: string;
      appearance?: import("../domain/layout").WidgetAppearance;
      config?: Record<string, unknown>;
    },
  ): Promise<void> {
    const next = await this.repository.update((layout) => ({
      ...layout,
      widgets: layout.widgets.map((widget) => {
        if (widget.id !== id) return widget;
        const updated: WidgetInstance = {
          ...widget,
          ...(patch.config !== undefined
            ? { config: { ...widget.config, ...cloneValue(patch.config) } }
            : {}),
        };
        // "" limpia el título propio: el frame vuelve al nombre del catálogo.
        if (patch.title !== undefined) {
          if (patch.title === "") delete updated.title;
          else updated.title = patch.title;
        }
        // Presencia de `appearance` en el patch = aplicar; undefined limpia.
        if ("appearance" in patch) {
          if (patch.appearance === undefined) delete updated.appearance;
          else updated.appearance = { ...patch.appearance };
        }
        return updated;
      }),
    }));
    this.emit(next);
  }

  async duplicate(id: string): Promise<WidgetInstance> {
    const newId = this.ids.next();
    const next = await this.repository.update((layout) => {
      const result = duplicateInstance(layout, id, newId);
      if (!result.ok) throw new Error(result.error);
      return result.layout;
    });
    this.emit(next);
    return cloneValue(next.widgets.find((widget) => widget.id === newId)!);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispose(): void {
    this.unsubscribeRepository();
    this.listeners.clear();
  }

  /** Dedup por contenido: el repo notifica en `update` (incluso en los no-op
   * de `move`/`resize` rechazados), así que solo propagamos cambios reales. */
  private emit(layout: HomeLayout): void {
    const key = JSON.stringify(layout);
    if (key === this.lastEmittedKey) return;
    this.lastEmittedKey = key;
    for (const listener of [...this.listeners]) listener(layout);
  }
}
