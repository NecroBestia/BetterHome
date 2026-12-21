import type { Plugin } from "obsidian";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_DEVICE_SETTINGS } from "../../src/domain/device-settings";
import type { DeviceSettings } from "../../src/domain/device-settings";
import { ObsidianDeviceSettingsRepository } from "../../src/infrastructure/obsidian/device-settings-repository";
import { FakePlugin } from "./fake-app";

function repoFor(plugin: FakePlugin): ObsidianDeviceSettingsRepository {
  return new ObsidianDeviceSettingsRepository(plugin as unknown as Plugin);
}

describe("ObsidianDeviceSettingsRepository", () => {
  let plugin: FakePlugin;
  let repo: ObsidianDeviceSettingsRepository;

  beforeEach(() => {
    plugin = new FakePlugin(null);
    repo = repoFor(plugin);
  });

  it("get devuelve defaults antes de cargar", () => {
    expect(repo.get()).toEqual(DEFAULT_DEVICE_SETTINGS);
    expect(repo.get()).not.toBe(DEFAULT_DEVICE_SETTINGS);
  });

  it("load mergea datos persistidos con los defaults", async () => {
    plugin = new FakePlugin({
      openOnStartup: false,
      recents: ["a", 123, "b"],
      daily: { folder: "Diarias" },
      unknown: 1,
    });
    repo = repoFor(plugin);
    await repo.load();

    const settings = repo.get();
    expect(settings.openOnStartup).toBe(false);
    expect(settings.startupMode).toBe("new-tab");
    expect(settings.recents).toEqual(["a", "b"]);
    expect(settings.daily).toEqual({
      useCorePlugin: true,
      folder: "Diarias",
      format: "YYYY-MM-DD",
    });
  });

  it("load con datos corruptos vuelve a defaults", async () => {
    plugin = new FakePlugin("esto no es un objeto");
    repo = repoFor(plugin);
    await repo.load();
    expect(repo.get()).toEqual(DEFAULT_DEVICE_SETTINGS);
  });

  it("update guarda, hace deep merge y notifica", async () => {
    await repo.load();
    const listener = vi.fn();
    repo.subscribe(listener);

    const next: DeviceSettings = await repo.update({
      recents: ["x"],
      tasksWrites: { w1: true },
      daily: { folder: "Otras" },
    });

    expect(next.recents).toEqual(["x"]);
    expect(next.tasksWrites).toEqual({ w1: true });
    expect(next.daily).toEqual({
      useCorePlugin: true,
      folder: "Otras",
      format: "YYYY-MM-DD",
    });
    expect(next.openOnStartup).toBe(true);
    expect(repo.get()).toEqual(next);
    expect(plugin.saved).toHaveLength(1);
    expect(plugin.saved[0]).toEqual(next);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]![0]).toEqual(next);
  });

  it("updates concurrentes no se pisan: cada uno fusiona sobre el anterior", async () => {
    await repo.load();
    await Promise.all([
      repo.update({ recents: ["x"] }),
      repo.update({ tasksWrites: { w1: true } }),
      repo.update({ debug: true }),
    ]);
    const settings = repo.get();
    expect(settings.recents).toEqual(["x"]);
    expect(settings.tasksWrites).toEqual({ w1: true });
    expect(settings.debug).toBe(true);
    expect(plugin.saved).toHaveLength(3);
  });

  it("la desuscripción deja de notificar", async () => {
    await repo.load();
    const listener = vi.fn();
    const off = repo.subscribe(listener);
    off();
    await repo.update({ debug: true });
    expect(listener).not.toHaveBeenCalled();
  });
});
