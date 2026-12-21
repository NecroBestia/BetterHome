import { setIcon } from "obsidian";
import type { CanvasController } from "../../application/ports";
import type { GridSpec, HomeLayout, WidgetInstance } from "../../domain/layout";
import { canPlace, findFreeSpot } from "../../domain/policies/grid";
import type { WidgetDefinition, WidgetHandle } from "../types";
import { createErrorCard } from "../ui/error-card";
import { applyRectStyle, cellMetrics, type CellMetrics } from "./metrics";

export interface WidgetFrameOptions {
  instance: WidgetInstance;
  definition: WidgetDefinition | undefined;
  services: import("../../application/ports").WidgetServices;
  canvas: CanvasController;
  getWidth: () => number;
  stacked: boolean;
  onConfigure: (instance: WidgetInstance) => void;
  onDuplicate: (instance: WidgetInstance) => void;
  onRemove: (instance: WidgetInstance) => void;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  x: number;
  y: number;
}

interface ResizeState {
  pointerId: number;
  startX: number;
  startY: number;
  originW: number;
  originH: number;
  w: number;
  h: number;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** Copia profunda de datos planos de config (arrays y objetos JSON). */
function cloneConfigValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map(cloneConfigValue) as unknown as T;
  if (value !== null && typeof value === "object") {
    const copy: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      copy[key] = cloneConfigValue(child);
    }
    return copy as T;
  }
  return value;
}

/** Busca la posición libre más cercana al destino antes de revertir un move. */
export function nearbyMoveSpot(
  desired: { x: number; y: number },
  size: { w: number; h: number },
  layout: HomeLayout,
  excludeId: string,
): { x: number; y: number } | null {
  const others = layout.widgets.filter((widget) => widget.id !== excludeId);
  const candidates: { x: number; y: number; distance: number }[] = [];
  for (let dy = -4; dy <= 4; dy += 1) {
    for (let dx = -4; dx <= 4; dx += 1) {
      const x = desired.x + dx;
      const y = desired.y + dy;
      if (x < 0 || y < 0 || x + size.w > layout.grid.columns) continue;
      candidates.push({ x, y, distance: Math.abs(dx) + Math.abs(dy) });
    }
  }
  candidates.sort((a, b) => a.distance - b.distance || a.y - b.y || a.x - b.x);
  for (const candidate of candidates) {
    if (canPlace({ ...candidate, ...size }, others, layout.grid)) {
      return { x: candidate.x, y: candidate.y };
    }
  }
  const free = findFreeSpot(size, others, layout.grid);
  return canPlace({ ...free, ...size }, others, layout.grid) ? free : null;
}

/** Busca el tamaño libre más cercano al destino antes de revertir un resize. */
export function nearbyResizeSize(
  desired: { w: number; h: number },
  instance: WidgetInstance,
  layout: HomeLayout,
): { w: number; h: number } | null {
  const others = layout.widgets.filter((widget) => widget.id !== instance.id);
  const candidates: { w: number; h: number; distance: number }[] = [];
  for (let dh = -3; dh <= 3; dh += 1) {
    for (let dw = -3; dw <= 3; dw += 1) {
      const w = desired.w + dw;
      const h = desired.h + dh;
      if (w < 2 || h < 2 || w > layout.grid.columns || instance.x + w > layout.grid.columns) continue;
      candidates.push({ w, h, distance: Math.abs(dw) + Math.abs(dh) });
    }
  }
  candidates.sort((a, b) => a.distance - b.distance || a.w - b.w || a.h - b.h);
  for (const candidate of candidates) {
    if (
      canPlace(
        { x: instance.x, y: instance.y, w: candidate.w, h: candidate.h },
        others,
        layout.grid,
      )
    ) {
      return { w: candidate.w, h: candidate.h };
    }
  }
  return null;
}

/** Marco de un accesorio: header con menú, body montado diferidamente y resize. */
export class WidgetFrame {
  readonly element: HTMLElement;
  private readonly header: HTMLElement;
  private readonly grip: HTMLElement;
  private readonly iconEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly body: HTMLElement;
  private readonly menu: HTMLElement;
  private readonly menuButton: HTMLButtonElement;
  private readonly resizeHandle: HTMLElement;
  private handle: WidgetHandle | null = null;
  private observer: IntersectionObserver | null = null;
  private readyResolve: (() => void) | null = null;
  private readySettled = false;
  private drag: DragState | null = null;
  private resizing: ResizeState | null = null;
  private instance: WidgetInstance;
  private stacked: boolean;

  constructor(private readonly options: WidgetFrameOptions) {
    this.instance = options.instance;
    this.stacked = options.stacked;

    this.element = document.createElement("div");
    this.element.className = "nv-widget-frame";
    this.element.dataset.widgetId = this.instance.id;
    this.element.dataset.widgetType = this.instance.type;

    this.header = document.createElement("div");
    this.header.className = "nv-widget-frame__header";
    this.header.tabIndex = 0;
    this.header.title =
      "Arrastrá para mover · Ctrl/Cmd+flechas para mover · Shift+flechas para redimensionar";

    this.grip = document.createElement("span");
    this.grip.className = "nv-widget-frame__handle";
    this.grip.setAttribute("aria-hidden", "true");
    this.header.appendChild(this.grip);

    this.iconEl = document.createElement("span");
    this.iconEl.className = "nv-widget-frame__icon";
    this.iconEl.setAttribute("aria-hidden", "true");
    this.header.appendChild(this.iconEl);

    this.titleEl = document.createElement("span");
    this.titleEl.className = "nv-widget-frame__title";
    this.titleEl.textContent = this.title();
    this.header.appendChild(this.titleEl);

    this.menuButton = document.createElement("button");
    this.menuButton.type = "button";
    this.menuButton.className = "nv-widget-frame__menu-button";
    this.menuButton.textContent = "⋯";
    this.menuButton.setAttribute("aria-label", "Opciones del accesorio");
    this.menuButton.setAttribute("aria-haspopup", "menu");
    this.menuButton.setAttribute("aria-expanded", "false");
    this.menuButton.addEventListener("click", (event) => {
      event.stopPropagation();
      this.toggleMenu();
    });
    this.header.appendChild(this.menuButton);

    this.menu = this.buildMenu();
    this.header.appendChild(this.menu);

    this.body = document.createElement("div");
    this.body.className = "nv-widget-frame__body";

    this.resizeHandle = document.createElement("div");
    this.resizeHandle.className = "nv-widget-frame__resize";
    this.resizeHandle.setAttribute("aria-hidden", "true");
    this.resizeHandle.title = "Arrastrá para redimensionar";

    this.element.append(this.header, this.body, this.resizeHandle);

    this.header.addEventListener("pointerdown", this.onPointerDown);
    this.header.addEventListener("pointermove", this.onPointerMove);
    this.header.addEventListener("pointerup", this.onPointerUp);
    this.header.addEventListener("pointercancel", this.onPointerCancel);
    this.resizeHandle.addEventListener("pointerdown", this.onResizeDown);
    this.resizeHandle.addEventListener("pointermove", this.onResizeMove);
    this.resizeHandle.addEventListener("pointerup", this.onResizeUp);
    this.resizeHandle.addEventListener("pointercancel", this.onResizeCancel);
    this.element.addEventListener("keydown", this.onKeyDown);
    document.addEventListener("pointerdown", this.onDocumentPointerDown);

    this.applyAppearance();
    this.layout();
  }

  /** Aplica `appearance` como clase, variable CSS y visibilidad del header. */
  private applyAppearance(): void {
    const appearance = this.instance.appearance;
    this.element.classList.toggle(
      "nv-widget-frame--compact",
      appearance?.density === "compact",
    );
    this.element.classList.toggle(
      "nv-widget-frame--header-hidden",
      appearance?.showHeader === false,
    );
    if (appearance?.accent) this.element.style.setProperty("--nv-widget-accent", appearance.accent);
    else this.element.style.removeProperty("--nv-widget-accent");
    this.titleEl.hidden = appearance?.showHeader === false;
    this.grip.hidden = appearance?.showHeader === false;
    const icon = appearance?.icon ?? this.options.definition?.icon;
    if (icon) setIcon(this.iconEl, icon);
    this.iconEl.hidden = !icon || appearance?.showHeader === false;
  }

  private toggleMenu(): void {
    if (this.menu.classList.contains("nv-widget-frame__menu--open")) {
      this.closeMenu();
      return;
    }
    this.openMenu(false);
  }

  private openMenu(focusFirst: boolean): void {
    this.menu.classList.add("nv-widget-frame__menu--open");
    this.menuButton.setAttribute("aria-expanded", "true");
    if (focusFirst) {
      const first = this.menu.querySelector<HTMLButtonElement>("button");
      first?.focus();
    }
  }

  private closeMenu(returnFocus = false): void {
    this.menu.classList.remove("nv-widget-frame__menu--open");
    this.menuButton.setAttribute("aria-expanded", "false");
    if (returnFocus) this.header.focus();
  }

  /** Cierra el menú al tocar fuera del frame (pointerdown cubre mouse y touch). */
  private onDocumentPointerDown = (event: PointerEvent): void => {
    if (!this.menu.classList.contains("nv-widget-frame__menu--open")) return;
    const target = event.target as Node | null;
    if (!target) return;
    if (this.menu.contains(target) || this.menuButton.contains(target)) return;
    this.closeMenu();
  };

  private title(): string {
    return this.instance.title || this.options.definition?.name || this.instance.type;
  }

  private buildMenu(): HTMLElement {
    const menu = document.createElement("div");
    menu.className = "nv-widget-frame__menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Opciones del accesorio");
    const actions: [string, (instance: WidgetInstance) => void, boolean?][] = [
      ["Configurar", this.options.onConfigure],
      ["Duplicar", this.options.onDuplicate],
      ["Quitar", this.options.onRemove, true],
    ];
    for (const [label, action, danger] of actions) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "nv-widget-frame__menu-item";
      if (danger) button.classList.add("nv-widget-frame__menu-item--danger");
      button.setAttribute("role", "menuitem");
      button.textContent = label;
      button.addEventListener("click", (event) => {
        event.stopPropagation();
        this.closeMenu();
        action(this.instance);
      });
      menu.appendChild(button);
    }
    return menu;
  }

  private get grid(): GridSpec {
    return this.options.canvas.layout().grid;
  }

  private get metrics(): CellMetrics {
    return cellMetrics(this.grid, this.options.getWidth());
  }

  private layout(): void {
    applyRectStyle(this.element, this.instance, this.metrics);
    this.element.classList.toggle("nv-widget-frame--stacked", this.stacked);
    this.resizeHandle.hidden = this.stacked;
  }

  /**
   * Recalcula posición y título tras un cambio del layout. Si cambia la
   * configuración (o el tipo/título) del accesorio, lo remonta para que el
   * widget aplique la nueva vista sin recargar la home (p. ej. cambiar la
   * fuente de tareas de local a Vikunja). Los patches que el propio widget
   * persiste con `saveConfig` ya se reflejan en `this.instance` (ver `mount`),
   * así que no disparan un remonte ni le resetean su estado local.
   */
  update(instance: WidgetInstance, stacked: boolean): void {
    const changed =
      instance.type !== this.instance.type ||
      instance.title !== this.instance.title ||
      JSON.stringify(instance.appearance) !== JSON.stringify(this.instance.appearance) ||
      JSON.stringify(instance.config) !== JSON.stringify(this.instance.config);
    this.instance = instance;
    this.stacked = stacked;
    this.titleEl.textContent = this.title();
    this.applyAppearance();
    this.layout();
    if (!changed) return;
    const wasMounted = this.handle !== null;
    this.unmount();
    if (wasMounted) this.mount();
  }

  /**
   * Se resuelve en el primer `mount()` (incluida la tarjeta de error) o,
   * si el frame quedó fuera del viewport, cuando el observer lo confirma.
   * Así el arranque sabe cuándo lo visible está dibujado sin esperar
   * a los widgets que están bajo el pliegue.
   */
  whenMounted(): Promise<void> {
    if (this.readySettled) return Promise.resolve();
    return new Promise((resolve) => {
      this.readyResolve = resolve;
    });
  }

  private settleReady(): void {
    if (this.readySettled) return;
    this.readySettled = true;
    this.readyResolve?.();
    this.readyResolve = null;
  }

  /** Monta el body. Se llama al entrar en viewport (o enseguida sin IntersectionObserver). */
  mount(): void {
    if (this.handle) return;
    try {
      if (!this.options.definition) {
        throw new Error(`Accesorio no disponible: ${this.instance.type}`);
      }
      this.handle = this.options.definition.create({
        services: this.options.services,
        instance: this.instance,
        saveConfig: async (patch) => {
          // Refleja el patch en la instancia local antes de persistirlo: el
          // layout actualizado que vuelve por `update` ya coincide y el
          // accesorio no se desmonta (conserva vista, filtros y scroll).
          const previous = this.instance;
          const optimistic: WidgetInstance = {
            ...previous,
            config: { ...previous.config, ...cloneConfigValue(patch) },
          };
          this.instance = optimistic;
          try {
            await this.options.canvas.configure(previous.id, { config: patch });
          } catch (error) {
            if (this.instance === optimistic) this.instance = previous;
            throw error;
          }
        },
      });
      this.body.appendChild(this.handle.element);
    } catch (error) {
      this.body.replaceChildren(createErrorCard(error));
    } finally {
      this.settleReady();
    }
  }

  /** Desmonta y destruye el accesorio al salir de viewport o al cerrar. */
  unmount(): void {
    this.handle?.dispose();
    this.handle = null;
    this.body.replaceChildren();
  }

  /** ¿Ya está en el viewport? Sin layout (jsdom) se asume visible. */
  private isInViewport(): boolean {
    const rect = this.element.getBoundingClientRect();
    if (rect.height === 0 && rect.width === 0) return true;
    const viewHeight = typeof window !== "undefined" ? window.innerHeight : 0;
    return rect.bottom > 0 && rect.top < viewHeight;
  }

  /** Registra el observer de visibilidad; sin IntersectionObserver monta de inmediato. */
  observe(): void {
    if (typeof IntersectionObserver === "undefined") {
      this.mount();
      return;
    }
    // Primera pantalla: montar ya, sin esperar el primer callback del
    // observer. Lo que queda bajo el pliegue sigue diferido por IO.
    if (this.isInViewport()) {
      this.mount();
      return;
    }
    this.observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) this.mount();
        else {
          this.unmount();
          this.settleReady();
        }
      }
    });
    this.observer.observe(this.element);
  }

  destroy(): void {
    this.observer?.disconnect();
    this.observer = null;
    document.removeEventListener("pointerdown", this.onDocumentPointerDown);
    this.settleReady();
    this.unmount();
    this.element.remove();
  }

  // --- Drag desde el header ---

  private onPointerDown = (event: PointerEvent): void => {
    if (this.stacked) return;
    const target = event.target as HTMLElement;
    if (target.closest(".nv-widget-frame__menu") || target.closest("button")) return;
    this.drag = {
      pointerId: event.pointerId ?? 0,
      startX: event.clientX,
      startY: event.clientY,
      originX: this.instance.x,
      originY: this.instance.y,
      x: this.instance.x,
      y: this.instance.y,
    };
    this.element.classList.add("nv-widget-frame--dragging");
    (this.header as HTMLElement & { setPointerCapture?: (id: number) => void })
      .setPointerCapture?.(this.drag.pointerId);
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (!this.drag || (event.pointerId ?? 0) !== this.drag.pointerId) return;
    const { cellWidth, rowStep } = this.metrics;
    const stepX = cellWidth + this.grid.gap;
    const dx = stepX > 0 ? Math.round((event.clientX - this.drag.startX) / stepX) : 0;
    const dy = rowStep > 0 ? Math.round((event.clientY - this.drag.startY) / rowStep) : 0;
    this.drag.x = Math.max(0, Math.min(this.grid.columns - this.instance.w, this.drag.originX + dx));
    this.drag.y = Math.max(0, this.drag.originY + dy);
    const preview = { ...this.instance, x: this.drag.x, y: this.drag.y };
    applyRectStyle(this.element, preview, this.metrics);
  };

  private onPointerUp = (event: PointerEvent): void => {
    if (!this.drag || (event.pointerId ?? 0) !== this.drag.pointerId) return;
    const { x, y, originX, originY } = this.drag;
    this.drag = null;
    this.element.classList.remove("nv-widget-frame--dragging");
    void this.commitMove(x, y, originX, originY);
  };

  /** Sin pointercancel el drag quedaba activo si el sistema cancelaba el gesto. */
  private onPointerCancel = (event: PointerEvent): void => {
    if (!this.drag || (event.pointerId ?? 0) !== this.drag.pointerId) return;
    const { originX, originY } = this.drag;
    this.drag = null;
    this.element.classList.remove("nv-widget-frame--dragging");
    this.applyPosition(originX, originY);
  };

  private notifyError(message: string, error: unknown): void {
    const detail = error instanceof Error ? error.message : String(error);
    this.options.services.notifier?.error?.(`${message}: ${detail}`);
  }

  private async commitMove(x: number, y: number, originX: number, originY: number): Promise<void> {
    try {
      const result = await this.options.canvas.move(this.instance.id, x, y);
      if (result.ok) {
        this.applyPosition(x, y);
        return;
      }
      const spot = nearbyMoveSpot(
        { x, y },
        { w: this.instance.w, h: this.instance.h },
        this.options.canvas.layout(),
        this.instance.id,
      );
      if (spot) {
        const retry = await this.options.canvas.move(this.instance.id, spot.x, spot.y);
        if (retry.ok) {
          this.applyPosition(spot.x, spot.y);
          return;
        }
        this.applyPosition(originX, originY);
        this.notifyError("No se pudo mover el accesorio", new Error(retry.error));
        return;
      }
      this.applyPosition(originX, originY);
      this.notifyError("No se pudo mover el accesorio", new Error(result.error));
    } catch (error) {
      this.applyPosition(originX, originY);
      this.notifyError("No se pudo mover el accesorio", error);
    }
  }

  private applyPosition(x: number, y: number): void {
    applyRectStyle(this.element, { ...this.instance, x, y }, this.metrics);
  }

  // --- Resize desde la esquina inferior derecha ---

  private onResizeDown = (event: PointerEvent): void => {
    if (this.stacked) return;
    event.stopPropagation();
    this.resizing = {
      pointerId: event.pointerId ?? 0,
      startX: event.clientX,
      startY: event.clientY,
      originW: this.instance.w,
      originH: this.instance.h,
      w: this.instance.w,
      h: this.instance.h,
    };
    (this.resizeHandle as HTMLElement & { setPointerCapture?: (id: number) => void })
      .setPointerCapture?.(this.resizing.pointerId);
  };

  private onResizeMove = (event: PointerEvent): void => {
    if (!this.resizing || (event.pointerId ?? 0) !== this.resizing.pointerId) return;
    const { cellWidth, rowStep } = this.metrics;
    const stepX = cellWidth + this.grid.gap;
    const dw = stepX > 0 ? Math.round((event.clientX - this.resizing.startX) / stepX) : 0;
    const dh = rowStep > 0 ? Math.round((event.clientY - this.resizing.startY) / rowStep) : 0;
    this.resizing.w = clamp(this.resizing.originW + dw, 2, this.grid.columns - this.instance.x);
    this.resizing.h = Math.max(2, this.resizing.originH + dh);
    const preview = { ...this.instance, w: this.resizing.w, h: this.resizing.h };
    applyRectStyle(this.element, preview, this.metrics);
  };

  private onResizeUp = (event: PointerEvent): void => {
    if (!this.resizing || (event.pointerId ?? 0) !== this.resizing.pointerId) return;
    const { w, h, originW, originH } = this.resizing;
    this.resizing = null;
    void this.commitResize(w, h, originW, originH);
  };

  private onResizeCancel = (event: PointerEvent): void => {
    if (!this.resizing || (event.pointerId ?? 0) !== this.resizing.pointerId) return;
    const { originW, originH } = this.resizing;
    this.resizing = null;
    this.applySize(originW, originH);
  };

  private async commitResize(w: number, h: number, originW: number, originH: number): Promise<void> {
    try {
      const result = await this.options.canvas.resize(this.instance.id, w, h);
      if (result.ok) {
        this.applySize(w, h);
        return;
      }
      const size = nearbyResizeSize({ w, h }, this.instance, this.options.canvas.layout());
      if (size) {
        const retry = await this.options.canvas.resize(this.instance.id, size.w, size.h);
        if (retry.ok) {
          this.applySize(size.w, size.h);
          return;
        }
        this.applySize(originW, originH);
        this.notifyError("No se pudo redimensionar el accesorio", new Error(retry.error));
        return;
      }
      this.applySize(originW, originH);
      this.notifyError("No se pudo redimensionar el accesorio", new Error(result.error));
    } catch (error) {
      this.applySize(originW, originH);
      this.notifyError("No se pudo redimensionar el accesorio", error);
    }
  }

  private applySize(w: number, h: number): void {
    applyRectStyle(this.element, { ...this.instance, w, h }, this.metrics);
  }

  // --- Teclado ---

  private onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      if (!this.menu.classList.contains("nv-widget-frame__menu--open")) return;
      event.preventDefault();
      this.closeMenu(true);
      return;
    }
    if (this.stacked) return;
    // Los atajos del header solo aplican con foco en el header: si el foco está
    // en el menú o en un botón, Enter/Delete deben hacer lo suyo.
    if (event.target !== this.header) return;
    if (event.key === "Enter") {
      event.preventDefault();
      this.openMenu(true);
      return;
    }
    if (event.key === "Delete") {
      this.options.onRemove(this.instance);
      return;
    }
    const isResize = event.shiftKey;
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
      event.key
    ] as [number, number] | undefined;
    if (!step || !(event.ctrlKey || event.metaKey || event.shiftKey)) return;
    event.preventDefault();
    if (isResize) {
      void this.commitResize(
        clamp(this.instance.w + step[0], 2, this.grid.columns - this.instance.x),
        Math.max(2, this.instance.h + step[1]),
        this.instance.w,
        this.instance.h,
      );
    } else {
      void this.commitMove(
        clamp(this.instance.x + step[0], 0, this.grid.columns - this.instance.w),
        Math.max(0, this.instance.y + step[1]),
        this.instance.x,
        this.instance.y,
      );
    }
  };
}
