// Preferencias locales por dispositivo. Sin dependencias de Obsidian.

export interface DeviceSettings {
  version: 1;
  openOnStartup: boolean;
  startupMode: "new-tab" | "replace-active";
  recents: string[];
  /** Canvas activo en este dispositivo; el layout compartido no lo guarda. */
  lastCanvasId: string | null;
  closedSections: Record<string, boolean>;
  /** Habilitación de escritura por id de instancia de widget. */
  tasksWrites: Record<string, boolean>;
  /**
   * Conexión con Vikunja (URL base y token de API). Si la instancia está
   * detrás de Cloudflare Access, `cfAccessClientId`/`cfAccessClientSecret`
   * son el service token que Access exige además del token de Vikunja.
   */
  vikunja: {
    baseUrl: string;
    apiToken: string;
    cfAccessClientId: string;
    cfAccessClientSecret: string;
    /** Caché offline en `99. Meta/home/vikunja/`; desactivarla delega todo en la API. */
    cacheInVault: boolean;
  };
  daily: { useCorePlugin: boolean; folder: string; format: string };
  /** `system` = seguir el tema de Obsidian (sin forzar color-scheme). */
  theme: "system" | "dark" | "light";
  /** `theme` = acento del tema de Obsidian; el resto son presets hex. */
  accent: "theme" | "amber" | "teal" | "violet" | "rose";
  legacyImportedAt: string | null;
  debug: boolean;
}

const RECENTS_LIMIT = 50;

const DEFAULT_DAILY = {
  useCorePlugin: true,
  folder: "00. Diarias",
  format: "YYYY-MM-DD",
};

export const DEFAULT_DEVICE_SETTINGS: DeviceSettings = {
  version: 1,
  openOnStartup: true,
  startupMode: "new-tab",
  recents: [],
  lastCanvasId: null,
  closedSections: {},
  tasksWrites: {},
  vikunja: {
    baseUrl: "",
    apiToken: "",
    cfAccessClientId: "",
    cfAccessClientSecret: "",
    cacheInVault: true,
  },
  daily: { ...DEFAULT_DAILY },
  theme: "system",
  accent: "amber",
  legacyImportedAt: null,
  debug: false,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function defaults(): DeviceSettings {
  return {
    ...DEFAULT_DEVICE_SETTINGS,
    recents: [],
    closedSections: {},
    tasksWrites: {},
    vikunja: {
      baseUrl: "",
      apiToken: "",
      cfAccessClientId: "",
      cfAccessClientSecret: "",
      cacheInVault: true,
    },
    daily: { ...DEFAULT_DAILY },
  };
}

/** Mezcla datos persistidos (potencialmente corruptos) con los defaults. */
export function mergeDeviceSettings(raw: unknown): DeviceSettings {
  const result = defaults();
  if (!isRecord(raw)) return result;

  if (raw.version === 1) result.version = 1;

  if (typeof raw.openOnStartup === "boolean") {
    result.openOnStartup = raw.openOnStartup;
  }
  if (raw.startupMode === "new-tab" || raw.startupMode === "replace-active") {
    result.startupMode = raw.startupMode;
  }
  if (Array.isArray(raw.recents)) {
    result.recents = raw.recents
      .filter((value): value is string => typeof value === "string")
      .slice(0, RECENTS_LIMIT);
  }
  if (typeof raw.lastCanvasId === "string") result.lastCanvasId = raw.lastCanvasId;
  if (isRecord(raw.closedSections)) {
    for (const [key, value] of Object.entries(raw.closedSections)) {
      if (typeof value === "boolean") result.closedSections[key] = value;
    }
  }
  if (isRecord(raw.tasksWrites)) {
    for (const [id, enabled] of Object.entries(raw.tasksWrites)) {
      if (typeof enabled === "boolean") result.tasksWrites[id] = enabled;
    }
  }
  if (isRecord(raw.vikunja)) {
    if (typeof raw.vikunja.baseUrl === "string") result.vikunja.baseUrl = raw.vikunja.baseUrl;
    if (typeof raw.vikunja.apiToken === "string") result.vikunja.apiToken = raw.vikunja.apiToken;
    if (typeof raw.vikunja.cfAccessClientId === "string")
      result.vikunja.cfAccessClientId = raw.vikunja.cfAccessClientId;
    if (typeof raw.vikunja.cfAccessClientSecret === "string")
      result.vikunja.cfAccessClientSecret = raw.vikunja.cfAccessClientSecret;
    if (typeof raw.vikunja.cacheInVault === "boolean")
      result.vikunja.cacheInVault = raw.vikunja.cacheInVault;
  }
  if (isRecord(raw.daily)) {
    if (typeof raw.daily.useCorePlugin === "boolean") {
      result.daily.useCorePlugin = raw.daily.useCorePlugin;
    }
    if (typeof raw.daily.folder === "string") result.daily.folder = raw.daily.folder;
    if (typeof raw.daily.format === "string") result.daily.format = raw.daily.format;
  }
  if (raw.theme === "system" || raw.theme === "dark" || raw.theme === "light") {
    result.theme = raw.theme;
  }
  if (
    raw.accent === "theme" ||
    raw.accent === "amber" ||
    raw.accent === "teal" ||
    raw.accent === "violet" ||
    raw.accent === "rose"
  ) {
    result.accent = raw.accent;
  }
  if (typeof raw.legacyImportedAt === "string") {
    result.legacyImportedAt = raw.legacyImportedAt;
  }
  if (typeof raw.debug === "boolean") result.debug = raw.debug;

  return result;
}
