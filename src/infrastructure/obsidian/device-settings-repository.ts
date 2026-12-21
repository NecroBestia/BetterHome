// Preferencias por dispositivo, persistidas en data.json del plugin.

import type { Plugin } from "obsidian";
import { mergeDeviceSettings } from "../../domain/device-settings";
import type { DeviceSettings } from "../../domain/device-settings";
import type {
  DeepPartial,
  DeviceSettingsRepository,
} from "../../domain/ports";

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Los arrays se reemplazan; los objetos se mezclan (semántica de DeepPartial). */
function deepMerge(base: unknown, patch: unknown): unknown {
  if (!isRecord(patch)) return clone(patch);
  const result: Record<string, unknown> = isRecord(base) ? { ...base } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      result[key] = value.map((item) => clone(item));
    } else if (isRecord(value) && isRecord(result[key])) {
      result[key] = deepMerge(result[key], value);
    } else {
      result[key] = clone(value);
    }
  }
  return result;
}

export class ObsidianDeviceSettingsRepository
  implements DeviceSettingsRepository
{
  private settings: DeviceSettings = mergeDeviceSettings(null);
  private readonly listeners = new Set<(settings: DeviceSettings) => void>();
  // Cola: sin ella, dos `update` concurrentes (recientes + escritura + canvas)
  // fusionan desde el mismo snapshot y el último `saveData` pisa al primero.
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly plugin: Plugin) {}

  static async create(
    plugin: Plugin,
  ): Promise<ObsidianDeviceSettingsRepository> {
    const repository = new ObsidianDeviceSettingsRepository(plugin);
    await repository.load();
    return repository;
  }

  async load(): Promise<DeviceSettings> {
    this.settings = mergeDeviceSettings(await this.plugin.loadData());
    return this.get();
  }

  get(): DeviceSettings {
    return clone(this.settings);
  }

  async update(patch: DeepPartial<DeviceSettings>): Promise<DeviceSettings> {
    const run = async (): Promise<DeviceSettings> => {
      const merged = mergeDeviceSettings(deepMerge(this.get(), patch));
      await this.plugin.saveData(merged);
      this.settings = merged;
      for (const listener of this.listeners) listener(this.get());
      return this.get();
    };
    const result = this.queue.then(run, run);
    this.queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  subscribe(listener: (settings: DeviceSettings) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
