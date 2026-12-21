import type { CanvasController, WidgetServices } from "../../application/ports";
import type { WidgetInstance } from "../../domain/layout";
import type { WidgetDefinition } from "../types";
import { WidgetFrame } from "./widget-frame";
import { cellMetrics } from "./metrics";

const STACK_BREAKPOINT = 720;
const REFRESH_DEBOUNCE_MS = 250;
/** Aire inferior del lienzo para que el último accesorio no quede pegado. */
const SURFACE_BOTTOM_SPACE = 24;

export interface CanvasGridOptions {
  container: HTMLElement;
  canvas: CanvasController;
  services: WidgetServices;
  definitions: readonly WidgetDefinition[];
  /** Ancho disponible; inyectable para probar el breakpoint. */
  getWidth?: () => number;
  onAddWidget?: () => void;
  onConfigure?: (instance: WidgetInstance) => void;
  onRemove?: (instance: WidgetInstance) => void;
}

/** Grilla de accesorios: posiciona frames, aísla errores y reacciona al layout. */
export class CanvasGrid {
  private readonly header: HTMLElement;
  private readonly label: HTMLElement;
  private readonly surface: HTMLElement;
  private readonly frames = new Map<string, WidgetFrame>();
  private readonly getWidth: () => number;
  private unsubscribe: (() => void) | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private stacked = false;
  private destroyed = false;
  private readyPromise: Promise<void> | null = null;
  private readyResolve: (() => void) | null = null;
  private firstReconcileDone = false;
  private readySettled = false;

  constructor(private readonly options: CanvasGridOptions) {
    this.header = document.createElement("div");
    this.header.className = "nv-canvas__header";
    this.label = document.createElement("span");
    this.label.className = "nv-canvas__label";
    this.label.textContent = "Accesorios · 0";
    this.header.append(this.label);
    const addButton = document.createElement("button");
    addButton.type = "button";
    addButton.className = "nv-canvas__add";
    addButton.textContent = "+ Accesorio";
    addButton.addEventListener("click", () => this.openCatalog());
    this.header.append(addButton);

    this.surface = document.createElement("div");
    this.surface.className = "nv-canvas__surface";
    options.container.append(this.header, this.surface);

    // El lienzo se mide a sí mismo: el ancho de la ventana incluye sidebars y
    // paneles, y usaría una grilla más ancha que el espacio real.
    this.getWidth =
      options.getWidth ??
      (() => {
        const width = this.surface.clientWidth;
        return width > 0 ? width : window.innerWidth;
      });

    this.stacked = this.isStacked();
    window.addEventListener("resize", this.onResize);
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.onResize());
      this.resizeObserver.observe(this.surface);
    }
  }

  private isStacked(): boolean {
    return this.getWidth() < STACK_BREAKPOINT;
  }

  private onResize = (): void => {
    if (this.destroyed) return;
    if (this.stacked !== this.isStacked()) {
      this.render();
      return;
    }
    this.relayout();
  };

  /** Reaplica posición y tamaño de cada frame tras cambiar el ancho. */
  private relayout(): void {
    const widgets = this.options.canvas.layout().widgets;
    for (const instance of widgets) {
      this.frames.get(instance.id)?.update(instance, this.stacked);
    }
    this.resizeSurface();
  }

  /**
   * Los frames son absolutos y no aportan altura al lienzo: fijamos la altura
   * del surface para que el scroll llegue al último accesorio, el header
   * sticky tenga recorrido y el fondo de retícula cubra todo el canvas.
   */
  private resizeSurface(): void {
    const layout = this.options.canvas.layout();
    if (this.stacked || layout.widgets.length === 0) {
      this.surface.style.removeProperty("height");
      return;
    }
    const metrics = cellMetrics(layout.grid, this.getWidth());
    let rows = 0;
    for (const widget of layout.widgets) {
      rows = Math.max(rows, widget.y + widget.h);
    }
    const height = rows * metrics.rowStep - layout.grid.gap + SURFACE_BOTTOM_SPACE;
    this.surface.style.height = `${Math.max(240, height)}px`;
  }

  /**
   * Se resuelve tras el primer `reconcile` cuando cada frame creado está
   * montado o confirmado fuera del viewport. La vista lo usa para levantar
   * el velo de arranque solo cuando lo visible ya está dibujado.
   */
  whenReady(): Promise<void> {
    if (this.readySettled) return Promise.resolve();
    if (!this.readyPromise) {
      this.readyPromise = new Promise((resolve) => {
        this.readyResolve = resolve;
      });
    }
    return this.readyPromise;
  }

  private settleReady(): void {
    if (this.readySettled) return;
    this.readySettled = true;
    this.readyResolve?.();
    this.readyResolve = null;
  }

  /** Abre el catálogo (inyectado por la vista). */
  openCatalog(): void {
    this.options.onAddWidget?.();
  }

  /** Render inicial: suscribe una vez y muestra el layout actual. */
  render(): void {
    if (this.destroyed) return;
    this.stacked = this.isStacked();
    this.options.container.classList.toggle("nv-canvas--stacked", this.stacked);
    this.reconcile(this.options.canvas.layout().widgets);
    if (!this.unsubscribe) {
      this.unsubscribe = this.options.canvas.subscribe(() => this.scheduleRefresh());
    }
  }

  /** Refresco con debounce; recrea, actualiza o quita solo lo que cambió. */
  private scheduleRefresh(): void {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      if (!this.destroyed) this.reconcile(this.options.canvas.layout().widgets);
    }, REFRESH_DEBOUNCE_MS);
  }

  /** Así el toolbar dice cuántos accesorios hay, sin repetir el nombre del lienzo. */
  private updateLabel(count: number): void {
    this.label.textContent = `Accesorios · ${count}`;
  }

  private notifyError(label: string, error: unknown): void {
    if (this.destroyed) return;
    const message = error instanceof Error ? error.message : String(error);
    this.options.services.notifier?.error?.(`${label}: ${message}`);
  }

  private reconcile(widgets: readonly WidgetInstance[]): void {
    const stacked = this.isStacked();
    this.options.container.classList.toggle("nv-canvas--stacked", stacked);
    this.stacked = stacked;
    this.updateLabel(widgets.length);
    const ids = new Set(widgets.map((widget) => widget.id));

    for (const [id, frame] of this.frames) {
      if (ids.has(id)) continue;
      frame.destroy();
      this.frames.delete(id);
    }

    if (widgets.length === 0) {
      this.surface.replaceChildren(this.buildEmptyState());
      this.resizeSurface();
      if (!this.firstReconcileDone) {
        this.firstReconcileDone = true;
        this.settleReady();
      }
      return;
    }

    const existing = this.surface.querySelector(".nv-canvas__empty");
    if (existing) existing.remove();

    const createdFrames: WidgetFrame[] = [];
    for (const instance of widgets) {
      const definition = this.options.definitions.find((item) => item.type === instance.type);
      const frame = this.frames.get(instance.id);
      if (frame) {
        frame.update(instance, stacked);
        continue;
      }
      const created = new WidgetFrame({
        instance,
        definition,
        services: this.options.services,
        canvas: this.options.canvas,
        getWidth: this.getWidth,
        stacked,
        onConfigure: this.options.onConfigure ?? (() => {}),
        onDuplicate: () => {
          void this.options.canvas.duplicate(instance.id).catch((error: unknown) => {
            this.notifyError("No se pudo duplicar el accesorio", error);
          });
        },
        onRemove:
          this.options.onRemove ??
          (() => {
            void this.options.canvas.remove(instance.id).catch((error: unknown) => {
              this.notifyError("No se pudo quitar el accesorio", error);
            });
          }),
      });
      this.frames.set(instance.id, created);
      this.surface.appendChild(created.element);
      created.observe();
      createdFrames.push(created);
    }
    this.resizeSurface();
    if (!this.firstReconcileDone) {
      this.firstReconcileDone = true;
      // allSettled: un frame con error también cuenta como dibujado.
      void Promise.allSettled(createdFrames.map((frame) => frame.whenMounted())).then(() =>
        this.settleReady(),
      );
    }
  }

  private buildEmptyState(): HTMLElement {
    const empty = document.createElement("div");
    empty.className = "nv-canvas__empty";

    const brand = document.createElement("div");
    brand.className = "nv-canvas__empty-brand";
    brand.textContent = "BetterHome";
    empty.appendChild(brand);

    const title = document.createElement("div");
    title.className = "nv-canvas__empty-title";
    title.textContent = "Agregá tu primer accesorio";
    empty.appendChild(title);

    const description = document.createElement("div");
    description.className = "nv-canvas__empty-description";
    description.textContent = "Elegí un accesorio para armar tu home.";
    empty.appendChild(description);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "nv-canvas__empty-button";
    button.textContent = "+ Accesorio";
    button.addEventListener("click", () => this.openCatalog());
    empty.appendChild(button);

    return empty;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.settleReady();
    window.removeEventListener("resize", this.onResize);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.unsubscribe?.();
    this.unsubscribe = null;
    for (const frame of this.frames.values()) frame.destroy();
    this.frames.clear();
    this.options.container.replaceChildren();
  }
}
