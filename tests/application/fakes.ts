// Fakes en memoria para los tests de aplicación. Sin Obsidian, sin DOM.
// Reutilizables por otros tests de `tests/application/`.

import {
  mergeDeviceSettings,
  type DeviceSettings,
} from "../../src/domain/device-settings";
import type {
  Clock,
  DailyNotesGateway,
  DeepPartial,
  DeviceSettingsRepository,
  Notifier,
  RecentSeed,
  WorkspaceGateway,
} from "../../src/domain/ports";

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
    result[key] =
      isRecord(value) && isRecord(result[key])
        ? deepMerge(result[key], value)
        : clone(value);
  }
  return result;
}

export class FakeDeviceSettingsRepository implements DeviceSettingsRepository {
  private state: DeviceSettings;
  readonly updates: DeviceSettings[] = [];
  private readonly listeners = new Set<(settings: DeviceSettings) => void>();

  constructor(initial: DeepPartial<DeviceSettings> = {}) {
    this.state = mergeDeviceSettings(initial);
  }

  get(): DeviceSettings {
    return clone(this.state);
  }

  async update(patch: DeepPartial<DeviceSettings>): Promise<DeviceSettings> {
    this.state = mergeDeviceSettings(deepMerge(this.get(), patch));
    this.updates.push(this.get());
    for (const listener of [...this.listeners]) listener(this.get());
    return this.get();
  }

  subscribe(listener: (settings: DeviceSettings) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export class FakeRecentSeed implements RecentSeed {
  readCount = 0;

  constructor(private paths: string[] = []) {}

  set(paths: string[]): void {
    this.paths = [...paths];
  }

  read(): string[] {
    this.readCount += 1;
    return [...this.paths];
  }
}

export class FakeWorkspaceGateway implements WorkspaceGateway {
  readonly opened: string[] = [];
  private readonly openListeners = new Set<(path: string) => void>();

  constructor(private paths: string[] = []) {}

  setOpenPaths(paths: string[]): void {
    this.paths = [...paths];
  }

  async openFile(path: string): Promise<void> {
    this.opened.push(path);
  }

  openPaths(): readonly string[] {
    return [...this.paths];
  }

  onFileOpen(listener: (path: string) => void): () => void {
    this.openListeners.add(listener);
    return () => this.openListeners.delete(listener);
  }

  emitFileOpen(path: string): void {
    for (const listener of [...this.openListeners]) listener(path);
  }
}

export class FakeClock implements Clock {
  constructor(
    private day = "2026-12-13",
    private date = new Date("2026-12-13T00:00:00Z"),
  ) {}

  set(day: string, date = new Date(`${day}T00:00:00Z`)): void {
    this.day = day;
    this.date = date;
  }

  today(): string {
    return this.day;
  }

  now(): Date {
    return this.date;
  }
}

export class FakeNotifier implements Notifier {
  readonly infos: string[] = [];
  readonly errors: string[] = [];

  info(message: string): void {
    this.infos.push(message);
  }

  error(message: string): void {
    this.errors.push(message);
  }
}

export class FakeDailyNotesGateway implements DailyNotesGateway {
  readonly ensured: string[] = [];
  readonly opened: string[] = [];
  todayPathCalls = 0;
  todayPathValue: string | null = "00. Diarias/2026-12-13.md";
  ensureResult: string | null = "00. Diarias/2026-12-13.md";
  ensureError: Error | null = null;
  openError: Error | null = null;

  todayPath(): string | null {
    this.todayPathCalls += 1;
    return this.todayPathValue;
  }

  async ensure(day: string): Promise<string | null> {
    this.ensured.push(day);
    if (this.ensureError) throw this.ensureError;
    return this.ensureResult;
  }

  async open(path: string): Promise<void> {
    this.opened.push(path);
    if (this.openError) throw this.openError;
  }
}
