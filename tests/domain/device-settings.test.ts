import { describe, expect, it } from "vitest";
import {
  DEFAULT_DEVICE_SETTINGS,
  mergeDeviceSettings,
} from "../../src/domain/device-settings";

const DEFAULT_DAILY = {
  useCorePlugin: true,
  folder: "00. Diarias",
  format: "YYYY-MM-DD",
};

describe("DEFAULT_DEVICE_SETTINGS", () => {
  it("tiene los valores acordados", () => {
    expect(DEFAULT_DEVICE_SETTINGS).toEqual({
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
      daily: DEFAULT_DAILY,
      theme: "system",
      accent: "amber",
      legacyImportedAt: null,
      debug: false,
    });
  });

  it("la escritura de tareas arranca apagada por instancia", () => {
    expect(DEFAULT_DEVICE_SETTINGS.tasksWrites).toEqual({});
    expect(DEFAULT_DEVICE_SETTINGS).not.toHaveProperty("tasksWritesEnabled");
  });

  it("usa Daily Notes core con los defaults del vault", () => {
    expect(DEFAULT_DEVICE_SETTINGS.daily).toEqual(DEFAULT_DAILY);
  });
});

describe("mergeDeviceSettings", () => {
  it("devuelve los defaults con raw vacío", () => {
    expect(mergeDeviceSettings({})).toEqual(DEFAULT_DEVICE_SETTINGS);
  });

  it("acepta un merge parcial", () => {
    const merged = mergeDeviceSettings({
      openOnStartup: false,
      recents: ["a.md", "b.md"],
      lastCanvasId: "home",
      closedSections: { ramos: true },
      debug: true,
    });
    expect(merged.openOnStartup).toBe(false);
    expect(merged.recents).toEqual(["a.md", "b.md"]);
    expect(merged.lastCanvasId).toBe("home");
    expect(merged.closedSections).toEqual({ ramos: true });
    expect(merged.debug).toBe(true);
    // El resto queda en default.
    expect(merged.startupMode).toBe("new-tab");
    expect(merged.tasksWrites).toEqual({});
    expect(merged.daily).toEqual(DEFAULT_DAILY);
    expect(merged.legacyImportedAt).toBe(null);
  });

  it("respeta vikunja.cacheInVault booleano y descarta corruptos", () => {
    expect(mergeDeviceSettings({ vikunja: { cacheInVault: false } }).vikunja.cacheInVault).toBe(
      false,
    );
    expect(
      mergeDeviceSettings({ vikunja: { cacheInVault: "no" as unknown as boolean } }).vikunja
        .cacheInVault,
    ).toBe(true);
    expect(mergeDeviceSettings({ vikunja: { cacheInVault: true } }).vikunja.cacheInVault).toBe(
      true,
    );
  });

  it("acepta theme/accent válidos y filtra los inválidos", () => {
    expect(
      mergeDeviceSettings({ theme: "light", accent: "teal" }),
    ).toMatchObject({ theme: "light", accent: "teal" });
    expect(mergeDeviceSettings({ theme: "neón", accent: "chartreuse" })).toMatchObject({
      theme: "system",
      accent: "amber",
    });
  });

  it("respeta tasksWrites por instance id", () => {
    const merged = mergeDeviceSettings({
      tasksWrites: { "w-tasks-1": true, "w-tasks-2": false },
    });
    expect(merged.tasksWrites).toEqual({
      "w-tasks-1": true,
      "w-tasks-2": false,
    });
  });

  it("filtra el mapa tasksWrites: solo keys string con valores boolean", () => {
    const merged = mergeDeviceSettings({
      tasksWrites: {
        "w-1": true,
        "w-2": "si",
        "w-3": 1,
        "w-4": false,
      } as unknown as Record<string, boolean>,
    });
    expect(merged.tasksWrites).toEqual({ "w-1": true, "w-4": false });
  });

  it("vuelve a defaults si tasksWrites no es un mapa", () => {
    for (const raw of ["si", 42, [], true]) {
      expect(mergeDeviceSettings({ tasksWrites: raw }).tasksWrites).toEqual({});
    }
  });

  it("mezcla daily campo por campo", () => {
    const merged = mergeDeviceSettings({
      daily: { folder: "Diarias", format: "DD-MM-YYYY" },
    });
    expect(merged.daily).toEqual({
      useCorePlugin: true,
      folder: "Diarias",
      format: "DD-MM-YYYY",
    });
    expect(mergeDeviceSettings({ daily: { useCorePlugin: false } }).daily).toEqual({
      useCorePlugin: false,
      folder: "00. Diarias",
      format: "YYYY-MM-DD",
    });
  });

  it("descarta campos corruptos de daily y conserva los válidos", () => {
    const merged = mergeDeviceSettings({
      daily: {
        useCorePlugin: "si",
        folder: 7,
        format: "YYYY/MM/DD",
      } as unknown as { useCorePlugin: boolean; folder: string; format: string },
    });
    expect(merged.daily).toEqual({
      useCorePlugin: true,
      folder: "00. Diarias",
      format: "YYYY/MM/DD",
    });
    expect(mergeDeviceSettings({ daily: [] }).daily).toEqual(DEFAULT_DAILY);
  });

  it("acepta startupMode válido", () => {
    expect(mergeDeviceSettings({ startupMode: "replace-active" }).startupMode).toBe(
      "replace-active",
    );
  });

  it("vuelve a defaults con datos corruptos", () => {
    for (const raw of [null, undefined, "basura", 42, []]) {
      expect(mergeDeviceSettings(raw)).toEqual(DEFAULT_DEVICE_SETTINGS);
    }
  });

  it("descarta campos individuales corruptos y conserva los válidos", () => {
    const merged = mergeDeviceSettings({
      openOnStartup: "si",
      recents: "no",
      startupMode: "raro",
      closedSections: { ramos: "si", stats: false },
      tasksWrites: "true",
      daily: "no",
      legacyImportedAt: 123,
      debug: "no",
    });
    expect(merged.closedSections).toEqual({ stats: false });
    expect(merged.openOnStartup).toBe(DEFAULT_DEVICE_SETTINGS.openOnStartup);
    expect(merged.recents).toEqual(DEFAULT_DEVICE_SETTINGS.recents);
    expect(merged.startupMode).toBe(DEFAULT_DEVICE_SETTINGS.startupMode);
    expect(merged.lastCanvasId).toBe(DEFAULT_DEVICE_SETTINGS.lastCanvasId);
    expect(merged.tasksWrites).toEqual({});
    expect(merged.daily).toEqual(DEFAULT_DAILY);
    expect(merged.legacyImportedAt).toBe(null);
    expect(merged.debug).toBe(false);
  });

  it("limita recents a 50 y filtra no-string", () => {
    const many = Array.from({ length: 60 }, (_, i) => `note-${i}.md`);
    const merged = mergeDeviceSettings({ recents: [...many, 99] as unknown as string[] });
    expect(merged.recents).toHaveLength(50);
    expect(merged.recents[0]).toBe("note-0.md");
    expect(merged.recents[49]).toBe("note-49.md");
  });

  it("no comparte referencias con los defaults", () => {
    const a = mergeDeviceSettings({});
    const b = mergeDeviceSettings({});
    a.recents.push("x.md");
    a.closedSections.ramos = true;
    a.tasksWrites["w-1"] = true;
    a.daily.folder = "Otras";
    expect(b.recents).toEqual([]);
    expect(b.closedSections).toEqual({});
    expect(b.tasksWrites).toEqual({});
    expect(b.daily).toEqual(DEFAULT_DAILY);
    expect(DEFAULT_DEVICE_SETTINGS.tasksWrites).toEqual({});
    expect(DEFAULT_DEVICE_SETTINGS.daily).toEqual(DEFAULT_DAILY);
  });
});
