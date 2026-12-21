import type { App, WorkspaceLeaf } from "obsidian";
import { ItemView, Menu } from "obsidian";
import type { CanvasSummary, HomeContext } from "../application/ports";
import { VIEW_TYPE_HOME } from "../constants";
import type { WidgetInstance } from "../domain/layout";
import type { WidgetSpec } from "../domain/model";
import type { VaultEntry } from "../domain/ports";
import { AddWidgetModal } from "./canvas/add-widget-modal";
import { CanvasNameModal } from "./canvas/canvas-name-modal";
import { CanvasGrid } from "./canvas/canvas-grid";
import { CanvasTabs } from "./canvas/canvas-tabs";
import { WidgetSettingsModal } from "./canvas/widget-settings-modal";
import { createPerfLogger } from "../domain/perf";
import { applyThemePreferences } from "./theme";
import { WIDGETS, widgetCatalog } from "./widgets";
import { resolveVaultEntries } from "./widgets/pickers/vault-entries";

/** Tope para el velo de arranque: si algo cuelga, no atrapa la vista. */
const VEIL_MAX_MS = 4000;
/** Tiempo de la transición de salida del velo (debe calzar con canvas.css). */
const VEIL_FADE_MS = 160;

/** Siguiente frame de pintura; sin rAF (tests) cae a un timeout de 0 ms. */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 0);
  });
}

/** Vista principal: tab bar de lienzos, shell del canvas y sus modales. */
export class HomeView extends ItemView {
  private grid: CanvasGrid | null = null;
  private tabs: CanvasTabs | null = null;
  private veil: HTMLElement | null = null;
  private veilSafetyTimer: ReturnType<typeof setTimeout> | null = null;
  private veilRemoveTimer: ReturnType<typeof setTimeout> | null = null;
  private veilReadyTimer: ReturnType<typeof setTimeout> | null = null;
  private veilLifted = false;
  /** Generación de apertura: onClose la incrementa e invalida awaits en curso. */
  private openToken = 0;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly container: HomeContext,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_TYPE_HOME;
  }

  getDisplayText(): string {
    return "BetterHome";
  }

  getIcon(): string {
    return "home";
  }

  async onOpen(): Promise<void> {
    const token = ++this.openToken;
    // Velo negro síncrono: se pinta antes de cualquier await, así el leaf
    // nunca muestra frames sin body ni el fondo del tema durante la carga.
    this.contentEl.empty();
    const root = document.createElement("div");
    root.className = "necros-home-view";
    applyThemePreferences(root, this.container.device?.get());
    root.setAttribute("aria-busy", "true");
    const veil = this.buildVeil();
    this.veil = veil;
    this.veilLifted = false;
    root.appendChild(veil);
    this.contentEl.appendChild(root);
    this.veilSafetyTimer = setTimeout(() => this.liftVeil(root), VEIL_MAX_MS);

    // Carga primero: un JSON corrupto se notifica y se renderiza EMPTY_LAYOUT
    // (el repositorio no sobrescribe el archivo al fallar la validación).
    const perf = createPerfLogger(this.container.device?.get().debug === true, (message) =>
      console.info(message),
    );
    const loaded = await this.container.layout.load();
    perf.lap("layout.load");
    if (token !== this.openToken) return;
    if (!loaded.ok) this.container.notifier.error(loaded.error);
    // El activo guardado por dispositivo se aplica antes de pintar pestañas.
    await this.container.canvases.initialize();
    perf.lap("canvases.initialize");
    if (token !== this.openToken) return;

    // El shell no usa `.necros-home`: esa clase es la raíz del tablero de tareas
    // (embed y widget) y sus resets de botones/inputs no deben tocar el canvas.
    const home = document.createElement("div");
    home.className = "nv-home";
    root.appendChild(home);
    if (!loaded.ok) home.appendChild(this.buildLayoutErrorBanner(loaded.error));

    this.tabs = new CanvasTabs({
      container: home,
      book: this.container.canvases,
      onMenu: (canvas, event) => this.openCanvasMenu(canvas, event),
      onCreate: () => this.createCanvas(),
    });

    const canvas = document.createElement("div");
    canvas.className = "nv-canvas";
    home.appendChild(canvas);

    this.grid = new CanvasGrid({
      container: canvas,
      canvas: this.container.canvas,
      services: this.container,
      definitions: WIDGETS,
      onAddWidget: () => this.openAddModal(),
      onConfigure: (instance) => this.openSettings(instance),
      onRemove: (instance) => this.remove(instance),
    });
    this.grid.render();
    perf.lap("grid.render");
    // Levantar solo cuando lo visible ya está montado y pintado.
    await Promise.race([this.grid.whenReady(), this.veilReadyTimeout()]);
    perf.lap("grid.whenReady");
    if (token !== this.openToken) return;
    await nextFrame();
    if (token !== this.openToken) return;
    await nextFrame();
    if (token !== this.openToken) return;
    perf.lap("frames de pintura");
    this.liftVeil(root);
  }

  /** Estado de error accionable: el canvas queda vacío pero no en silencio. */
  private buildLayoutErrorBanner(error: string): HTMLElement {
    const banner = document.createElement("div");
    banner.className = "nv-layout-error";
    banner.setAttribute("role", "alert");
    const title = document.createElement("p");
    title.className = "nv-layout-error__title";
    title.textContent = "layout.json está corrupto o es inválido";
    const message = document.createElement("p");
    message.className = "nv-layout-error__message";
    message.textContent = `${error}. Los cambios están bloqueados y el archivo no se sobrescribe. Corregilo a mano o exportá una copia cruda desde Ajustes → Avanzado.`;
    banner.append(title, message);
    return banner;
  }

  private veilReadyTimeout(): Promise<void> {
    return new Promise((resolve) => {
      if (this.veilReadyTimer) clearTimeout(this.veilReadyTimer);
      this.veilReadyTimer = setTimeout(() => {
        this.veilReadyTimer = null;
        resolve();
      }, VEIL_MAX_MS);
    });
  }

  private buildVeil(): HTMLElement {
    const veil = document.createElement("div");
    veil.className = "nv-veil";
    veil.setAttribute("role", "status");
    veil.setAttribute("aria-label", "Cargando BetterHome");

    const brand = document.createElement("div");
    brand.className = "nv-veil__brand";
    brand.textContent = "BetterHome";
    const spinner = document.createElement("div");
    spinner.className = "nv-veil__spinner";
    spinner.setAttribute("aria-hidden", "true");
    const label = document.createElement("div");
    label.className = "nv-veil__label";
    label.textContent = "Cargando…";
    veil.append(brand, spinner, label);
    return veil;
  }

  /** Idempotente: el timeout de seguridad y el camino normal compiten. */
  private liftVeil(root: HTMLElement): void {
    if (this.veilLifted || !this.veil) return;
    this.veilLifted = true;
    if (this.veilSafetyTimer) {
      clearTimeout(this.veilSafetyTimer);
      this.veilSafetyTimer = null;
    }
    if (this.veilReadyTimer) {
      clearTimeout(this.veilReadyTimer);
      this.veilReadyTimer = null;
    }
    root.removeAttribute("aria-busy");
    const veil = this.veil;
    this.veil = null;
    veil.classList.add("nv-veil--leaving");
    this.veilRemoveTimer = setTimeout(() => veil.remove(), VEIL_FADE_MS);
  }

  async onClose(): Promise<void> {
    // Invalida cualquier onOpen en curso para que no cree DOM ni timers.
    this.openToken += 1;
    if (this.veilSafetyTimer) {
      clearTimeout(this.veilSafetyTimer);
      this.veilSafetyTimer = null;
    }
    if (this.veilRemoveTimer) {
      clearTimeout(this.veilRemoveTimer);
      this.veilRemoveTimer = null;
    }
    if (this.veilReadyTimer) {
      clearTimeout(this.veilReadyTimer);
      this.veilReadyTimer = null;
    }
    this.veil?.remove();
    this.veil = null;
    this.tabs?.destroy();
    this.tabs = null;
    this.grid?.destroy();
    this.grid = null;
  }

  private appRef(): App {
    return this.app;
  }

  /** Menú nativo de Obsidian: renombrar / duplicar / eliminar. */
  private openCanvasMenu(canvas: CanvasSummary, event: MouseEvent): void {
    const menu = new Menu();
    menu.addItem((item) =>
      item
        .setTitle("Renombrar")
        .setIcon("pencil")
        .onClick(() => this.openRename(canvas)),
    );
    menu.addItem((item) =>
      item
        .setTitle("Duplicar")
        .setIcon("copy")
        .onClick(() => {
          void this.run(
            "No se pudo duplicar el lienzo",
            () => this.container.canvases.duplicate(canvas.id),
          );
        }),
    );
    menu.addItem((item) =>
      item
        .setTitle("Eliminar")
        .setIcon("trash")
        .setDisabled(this.container.canvases.list().length <= 1)
        .onClick(() => {
          if (window.confirm(`¿Eliminar el lienzo “${canvas.name}”?`)) {
            void this.run(
              "No se pudo eliminar el lienzo",
              () => this.container.canvases.remove(canvas.id),
            );
          }
        }),
    );
    menu.showAtMouseEvent(event);
  }

  private openRename(canvas: CanvasSummary): void {
    new CanvasNameModal(this.appRef(), this.container.canvases, canvas).open();
  }

  private createCanvas(): void {
    void this.run("No se pudo crear el lienzo", () => this.container.canvases.create());
  }

  /** Notifica con Notice (vía Notifier) sin dejar promesas sin manejar. */
  private async run(label: string, action: () => Promise<unknown>): Promise<void> {
    try {
      await action();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.container.notifier.error(`${label}: ${message}`);
    }
  }

  private openAddModal(): void {
    new AddWidgetModal(this.appRef(), widgetCatalog, (type) => {
      void this.run("No se pudo agregar el accesorio", () => this.container.canvas.add(type));
    }).open();
  }

  private openSettings(instance: WidgetInstance): void {
    const spec = widgetCatalog.get(instance.type);
    new WidgetSettingsModal(
      this.appRef(),
      instance,
      spec,
      this.container.projects,
      (patch) => {
        void this.run("No se pudo guardar la configuración", () =>
          this.container.canvas.configure(instance.id, patch),
        );
      },
      () => this.remove(instance),
      this.vaultEntries(spec),
      this.knownTags(spec),
    ).open();
  }

  /**
   * Tags presentes en el vault para el autocompletado del editor de
   * separaciones de ramos. Solo se calcula si el schema lo necesita.
   */
  private knownTags(spec: WidgetSpec | undefined): string[] {
    const needsTags = (spec?.configSchema ?? []).some(
      (field) => field.type === "separations",
    );
    if (!needsTags) return [];
    const tags = new Set<string>();
    for (const page of this.container.pages.all()) {
      for (const raw of page.tags) {
        for (const piece of raw.split(/[,\s]+/)) {
          const tag = piece.trim().replace(/^#+/, "").toLowerCase();
          if (tag !== "") tags.add(tag);
        }
      }
    }
    return [...tags].sort((a, b) => a.localeCompare(b));
  }

  /**
   * Entradas reales del vault (carpetas y archivos) para los selectores del
   * modal. Solo se resuelven si el schema declara campos de ruta; el resto de
   * los modales no usa la lista.
   */
  private vaultEntries(spec: WidgetSpec | undefined): VaultEntry[] {
    const needsEntries = (spec?.configSchema ?? []).some(
      (field) =>
        field.type === "folder" ||
        field.type === "file" ||
        field.type === "files" ||
        field.type === "blocks",
    );
    if (!needsEntries) return [];
    return resolveVaultEntries(this.container);
  }

  private remove(instance: WidgetInstance): void {
    const title = instance.title || instance.type;
    if (window.confirm(`¿Quitar “${title}” del canvas?`)) {
      void this.run("No se pudo quitar el accesorio", () =>
        this.container.canvas.remove(instance.id),
      );
    }
  }
}
