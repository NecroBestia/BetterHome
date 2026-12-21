// Composition root: único lugar que conoce adaptadores concretos y arma el
// `Container`. El resto del plugin solo ve `HomeContext`/`WidgetServices`.

import type { App, Component, Plugin } from "obsidian";
import type { HomeContext, WidgetCatalog } from "../application/ports";
import type { LayoutValidation } from "../domain/layout";
import type { IdGenerator, Notifier } from "../domain/ports";
import { createPerfLogger } from "../domain/perf";
import { CanvasBookService } from "../application/canvas-book-service";
import { CanvasService } from "../application/canvas-service";
import { DailyService } from "../application/daily-service";
import { ProjectService } from "../application/project-service";
import { RamoService } from "../application/ramo-service";
import { RecentService } from "../application/recent-service";
import { TaskService } from "../application/task-service";
import {
  migrateVikunjaSecrets,
  resolveVikunjaSettings,
} from "../application/vikunja-secrets";
import { SystemClock } from "../infrastructure/obsidian/clock";
import {
  ObsidianDailyNotesGateway,
  type DailyNotesConfig,
  type DailyNotesCore,
} from "../infrastructure/obsidian/daily-notes-gateway";
import { ObsidianDeviceSettingsRepository } from "../infrastructure/obsidian/device-settings-repository";
import { ObsidianLayoutRepository } from "../infrastructure/obsidian/layout-repository";
import { ObsidianNotifier } from "../infrastructure/obsidian/notifier";
import { ObsidianPageCatalog } from "../infrastructure/obsidian/page-catalog";
import { ObsidianRamoWriter } from "../infrastructure/obsidian/ramo-writer";
import {
  ObsidianRecentSeed,
  type RecentFilesHost,
} from "../infrastructure/obsidian/recent-seed";
import { ObsidianSecretStore } from "../infrastructure/obsidian/secret-store";
import { ObsidianTaskRuntime } from "../infrastructure/obsidian/task-runtime";
import { ObsidianRequestUrlTransport, VikunjaClient } from "../infrastructure/vikunja/client";
import { CachedVikunjaGateway } from "../infrastructure/vikunja/offline-gateway";
import { ObsidianVaultFiles } from "../infrastructure/obsidian/vault-files";
import { ObsidianWorkspaceGateway } from "../infrastructure/obsidian/workspace-gateway";
import { widgetCatalog as defaultWidgetCatalog } from "../presentation/widgets/registry";

/** Único conjunto de servicios del plugin, con ciclo de vida explícito. */
export interface Container extends HomeContext {
  dispose(): void;
}

/** Dependencias mínimas para componer. Inyectables para testear sin Obsidian. */
export interface ComposeDeps {
  /** Plugin real (o fake en tests): persistencia, `app` y ciclo de vida. */
  plugin: Plugin;
  /** App de Obsidian; por defecto `plugin.app`. */
  app?: App;
  /** Specs del catálogo; por defecto las de la v1. */
  catalog?: WidgetCatalog;
  /** Generador de ids; por defecto `crypto.randomUUID()`. */
  ids?: IdGenerator;
  /** Dueño del ciclo de vida del runtime de tareas; por defecto el plugin. */
  component?: Component;
  /** Notificador; por defecto `ObsidianNotifier` (inyectable para tests). */
  notifier?: Notifier;
}

/** Resuelve el plugin core Daily Notes respetando si está habilitado. */
function resolveDailyCore(app: App): any {
  const internal = (app as any).internalPlugins;
  if (!internal) return null;
  if (typeof internal.getEnabledPluginById === "function") {
    const plugin = internal.getEnabledPluginById("daily-notes");
    return plugin?.instance ?? plugin ?? null;
  }
  if (typeof internal.getPluginById === "function") {
    const plugin = internal.getPluginById("daily-notes");
    if (!plugin || plugin.enabled === false) return null;
    return plugin.instance ?? null;
  }
  return null;
}

/** Compone los adaptadores reales en orden de dependencias. */
export async function compose(deps: ComposeDeps): Promise<Container> {
  const { plugin } = deps;
  const app = deps.app ?? plugin.app;
  const catalog = deps.catalog ?? defaultWidgetCatalog;
  const ids = deps.ids ?? { next: () => crypto.randomUUID() };

  // 1. Layout compartido (99. Meta/home/layout.json) y preferencias del
  // dispositivo (data.json): ambas lecturas de disco arrancan en paralelo.
  // Un layout corrupto no lanza acá: el repositorio queda en estado fallido
  // y bloquea escrituras. Se registra y se notifica sin impedir el arranque:
  // la vista reintenta la carga y muestra su propio estado de error.
  const notifier = deps.notifier ?? new ObsidianNotifier();
  const layout = new ObsidianLayoutRepository(app);
  // Almacén seguro del dispositivo para los tokens de Vikunja (secretStorage).
  const secrets = new ObsidianSecretStore(app);
  // Diagnóstico de arranque (solo con `debug`): se mide layout+device y las
  // etapas posteriores; el flag se lee tras cargar device.
  const composeStart = performance.now();
  const [device, loaded] = await Promise.all([
    ObsidianDeviceSettingsRepository.create(plugin),
    layout.load().catch((error: unknown): LayoutValidation => ({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    })),
  ]);
  // Migra tokens en texto plano de data.json al almacén seguro y los limpia
  // del archivo (si el host no tiene secretStorage, se conservan como están).
  await migrateVikunjaSecrets(device, secrets).catch((error: unknown) => {
    console.error("[better-home] No se pudieron migrar los secretos de Vikunja:", error);
  });
  const perf = createPerfLogger(device.get().debug, (message) =>
    console.info(message),
  );
  if (device.get().debug) {
    console.info(
      `[better-home:perf] layout+device: ${Math.round(performance.now() - composeStart)}ms (total ${Math.round(performance.now() - composeStart)}ms)`,
    );
  }
  if (!loaded.ok) {
    console.error("[better-home] No se pudo cargar el layout:", loaded.error);
    notifier.error(
      `No se pudo cargar el layout: ${loaded.error}. Los cambios están bloqueados hasta corregirlo.`,
    );
  }

  // 3. Primitivas sin estado o sin dependencias previas.
  const clock = new SystemClock();
  const vault = new ObsidianVaultFiles(app);
  const workspace = new ObsidianWorkspaceGateway(app);

  // 4. Catálogo de páginas: exclude tags leídos del layout en cada rebuild.
  // Progresivo: el arranque no bloquea el hilo escaneando todo el vault.
  const pages = new ObsidianPageCatalog(app, {
    excludedTags: () => layout.get().exclusions.tags,
    progressive: true,
  });

  // 5. Recientes: semilla del plugin community + pestañas abiertas.
  const recents = new RecentService(
    device,
    new ObsidianRecentSeed(app as unknown as RecentFilesHost),
    workspace,
  );

  // 6. Gateway de diarias: core en memoria o fallback manual.
  const dailyFallback = (): DailyNotesConfig => device.get().daily;
  const dailyGateway = new ObsidianDailyNotesGateway({
    fallback: dailyFallback,
    today: () => clock.today(),
    requireCore: () => device.get().daily.useCorePlugin,
    core: (): DailyNotesCore | null => {
      const instance = resolveDailyCore(app);
      if (!instance) return null;
      return {
        config: (): DailyNotesConfig => {
          const settings = instance.getDailyNoteSettings?.();
          return settings && typeof settings === "object"
            ? (settings as DailyNotesConfig)
            : dailyFallback();
        },
        create: async (day: string): Promise<string | null> => {
          const moment = (window as any).moment?.(day);
          if (!moment) return null;
          const file = await instance.createDailyNote(moment);
          return file?.path ?? null;
        },
      };
    },
    exists: (path) => vault.exists(path),
    createFolder: (path) => vault.createFolder(path),
    create: (path, content) => vault.create(path, content),
    open: (path) => workspace.openFile(path),
  });

  // 7. Servicio de diarias (decide cuándo el core deshabilitado bloquea).
  const daily = new DailyService(device, dailyGateway, clock, notifier);

  // 8. Ramos: páginas + layout + recientes + escritura de frontmatter.
  const ramos = new RamoService(
    pages,
    layout,
    recents,
    new ObsidianRamoWriter(vault, () => layout.get().props.ramo_status),
    notifier,
  );

  // 9. Registro de proyectos sobre el layout y el vault.
  const projects = new ProjectService(layout, vault, notifier);

  // 10. Runtime vendorizado: registry y paths se resuelven en cada board.
  const runtime = new ObsidianTaskRuntime({
    app,
    vault: app.vault,
    component: deps.component ?? (plugin as unknown as Component),
    clock: () => clock.now(),
    registryFrontmatter: () => ({ projects: layout.get().projects }),
    vaultPaths: () => app.vault.getAllLoadedFiles().map((file) => file.path),
  });

  // 11. Fachada de tareas.
  const tasks = new TaskService(runtime);

  // 12. Canvas con ids del entorno (UUID en Obsidian, inyectable en tests).
  const canvas = new CanvasService(layout, catalog, ids);

  // 13. Libro de canvases sobre el mismo repositorio y preferencias (M4).
  const canvases = new CanvasBookService(layout, device, ids, {
    vault,
    clock,
    notifier,
  });
  // Las exclusiones de tags viven en el layout de cada canvas: al cambiar de
  // pestaña hay que reconstruir el catálogo con las exclusiones del nuevo.
  const unsubscribePageRefresh = canvases.subscribe(() => pages.invalidate());
  // Recientes vivos: sin esto `record()` nunca se llamaba y la lista quedaba
  // congelada en la semilla inicial.
  const unsubscribeFileOpen = workspace.onFileOpen((path) => recents.record(path));

  // 13.5 Gateway de Vikunja con caché offline en 99. Meta/home/vikunja/.
  const vikunja = new CachedVikunjaGateway(
    new VikunjaClient({
      settings: () => resolveVikunjaSettings(device.get(), secrets),
      transport: new ObsidianRequestUrlTransport(),
    }),
    {
      vault,
      // El flush en segundo plano no debe romper el flujo offline; solo
      // deja rastro cuando el modo debug está activo.
      onFlushError: (error: unknown) => {
        if (device.get().debug) {
          console.error("[better-home] flushPending falló:", error);
        }
      },
      cacheEnabled: () => device.get().vikunja.cacheInVault,
      debug: () => device.get().debug,
    },
  );

  // Reconcilia el canvas guardado en device antes de exponer settings/comandos.
  await canvases.initialize();
  perf.lap("servicios+canvases.initialize");

  // 14. Container con dispose (tasks.dispose ya cierra el runtime).
  return {
    layout,
    device,
    secrets,
    canvas,
    canvases,
    pages,
    recents,
    daily,
    ramos,
    projects,
    tasks,
    vikunja,
    workspace,
    clock,
    vault,
    notifier,
    dispose() {
      unsubscribeFileOpen();
      unsubscribePageRefresh();
      recents.dispose();
      canvas.dispose();
      canvases.dispose();
      layout.dispose();
      pages.dispose();
      ramos.dispose();
      projects.dispose();
      tasks.dispose();
    },
  };
}

/** Punto de entrada del plugin. */
export async function createContainer(plugin: Plugin): Promise<Container> {
  return compose({ plugin });
}
