// Barra de pestañas de lienzos. DOM puro: no importa Obsidian para poder
// probarla sin runtime. El libro (`CanvasBook`) es la única fuente de verdad.

import type { CanvasBook, CanvasSummary } from "../../application/ports";

export interface CanvasTabsOptions {
  container: HTMLElement;
  book: CanvasBook;
  onMenu: (canvas: CanvasSummary, event: MouseEvent) => void;
  /** Si no se provee, el botón + crea directamente en el libro. */
  onCreate?: () => void;
}

/** Tab bar de la home: una pestaña por canvas, menú por pestaña y botón +. */
export class CanvasTabs {
  private readonly element: HTMLElement;
  private readonly strip: HTMLElement;
  private unsubscribe: (() => void) | null = null;
  private destroyed = false;

  constructor(private readonly options: CanvasTabsOptions) {
    this.element = document.createElement("div");
    this.element.className = "nv-tabs";

    // El tablist contiene solo pestañas: el + es una acción y queda afuera.
    this.strip = document.createElement("div");
    this.strip.className = "nv-tabs__strip";
    this.strip.setAttribute("role", "tablist");
    this.strip.setAttribute("aria-label", "Lienzos");

    const add = document.createElement("button");
    add.type = "button";
    add.className = "nv-tabs__add";
    add.setAttribute("aria-label", "Nuevo lienzo");
    add.textContent = "+";
    add.addEventListener("click", () => {
      if (options.onCreate) options.onCreate();
      else void options.book.create();
    });

    this.element.append(this.strip, add);
    options.container.appendChild(this.element);

    this.unsubscribe = options.book.subscribe(() => this.render());
    this.render();
  }

  /** Repinta el strip desde `book.list()` / `book.activeId()`. */
  render(): void {
    if (this.destroyed) return;
    const { book, onMenu } = this.options;
    const active = book.activeId();
    const nodes: HTMLElement[] = [];
    let activeTab: HTMLElement | null = null;

    for (const item of book.list()) {
      const wrapper = document.createElement("div");
      wrapper.className = "nv-tabs__item";

      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = "nv-tabs__tab";
      tab.setAttribute("role", "tab");
      tab.dataset.canvasId = item.id;
      tab.textContent = item.name;
      const isActive = item.id === active;
      tab.setAttribute("aria-selected", isActive ? "true" : "false");
      tab.addEventListener("click", () => {
        void book.select(item.id);
      });
      if (isActive) activeTab = tab;

      const menu = document.createElement("button");
      menu.type = "button";
      menu.className = "nv-tabs__menu";
      menu.dataset.canvasId = item.id;
      menu.setAttribute("aria-label", `Acciones de ${item.name}`);
      menu.textContent = "⋯";
      menu.addEventListener("click", (event) => onMenu(item, event));

      wrapper.append(tab, menu);
      nodes.push(wrapper);
    }

    this.strip.replaceChildren(...nodes);
    // El render reemplaza el DOM: la activa que hay que hacer visible es la
    // nueva, no el nodo que disparó el click.
    if (activeTab) this.keepVisible(activeTab);
  }

  /** jsdom no implementa `scrollIntoView`: se usa solo si existe. */
  private keepVisible(tab: HTMLElement): void {
    const scroll = (tab as HTMLElement & { scrollIntoView?: (options?: unknown) => void })
      .scrollIntoView;
    if (typeof scroll === "function") scroll.call(tab, { block: "nearest", inline: "nearest" });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.element.remove();
  }
}
