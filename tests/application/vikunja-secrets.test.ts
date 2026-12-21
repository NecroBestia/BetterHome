import { describe, expect, it, vi } from "vitest";
import {
  migrateVikunjaSecrets,
  resolveVikunjaSettings,
} from "../../src/application/vikunja-secrets";
import { mergeDeviceSettings, type DeviceSettings } from "../../src/domain/device-settings";
import type { DeepPartial, SecretStore } from "../../src/domain/ports";
import { VIKUNJA_SECRET_IDS } from "../../src/domain/vikunja-secrets";

function fakeSecrets(initial: Record<string, string> = {}, options: {
  available?: boolean;
  failSet?: boolean;
} = {}): SecretStore & { values: Map<string, string>; sets: Array<[string, string]> } {
  const values = new Map(Object.entries(initial));
  const sets: Array<[string, string]> = [];
  return {
    values,
    sets,
    available: () => options.available !== false,
    get: (id) => values.get(id) ?? null,
    set: (id, value) => {
      if (options.failSet) throw new Error("sin almacén");
      sets.push([id, value]);
      values.set(id, value);
    },
  };
}

function deviceWith(
  vikunja: Partial<DeviceSettings["vikunja"]>,
): { get(): DeviceSettings; update: ReturnType<typeof vi.fn>; current: DeviceSettings } {
  let current = mergeDeviceSettings({
    vikunja: {
      baseUrl: "https://vikunja.example.com",
      ...vikunja,
    },
  });
  const update = vi.fn(async (patch: DeepPartial<DeviceSettings>) => {
    current = mergeDeviceSettings({
      ...current,
      vikunja: { ...current.vikunja, ...(patch.vikunja ?? {}) },
    });
    return current;
  });
  return { get: () => current, update, current: current };
}

describe("resolveVikunjaSettings", () => {
  it("resuelve token y Client Secret desde el almacén seguro", () => {
    const settings = mergeDeviceSettings({
      vikunja: { baseUrl: "https://v.example.com", apiToken: "legacy", cfAccessClientSecret: "legacy-cf" },
    });
    const secrets = fakeSecrets({
      [VIKUNJA_SECRET_IDS.apiToken]: "token-seguro",
      [VIKUNJA_SECRET_IDS.cfAccessClientSecret]: "cf-seguro",
    });

    const resolved = resolveVikunjaSettings(settings, secrets);

    expect(resolved.vikunja.apiToken).toBe("token-seguro");
    expect(resolved.vikunja.cfAccessClientSecret).toBe("cf-seguro");
    expect(resolved.vikunja.baseUrl).toBe("https://v.example.com");
    // No muta el snapshot original de device settings.
    expect(settings.vikunja.apiToken).toBe("legacy");
  });

  it("sin almacén disponible conserva los valores legacy", () => {
    const settings = mergeDeviceSettings({ vikunja: { apiToken: "legacy" } });
    expect(resolveVikunjaSettings(settings, undefined)).toBe(settings);
    expect(resolveVikunjaSettings(settings, fakeSecrets({}, { available: false }))).toBe(settings);
  });

  it("con almacén vacío devuelve strings vacíos", () => {
    const settings = mergeDeviceSettings({ vikunja: { apiToken: "legacy" } });
    const resolved = resolveVikunjaSettings(settings, fakeSecrets());
    expect(resolved.vikunja.apiToken).toBe("");
    expect(resolved.vikunja.cfAccessClientSecret).toBe("");
  });
});

describe("migrateVikunjaSecrets", () => {
  it("migra token y Client Secret en texto plano, los guarda y los limpia de data.json", async () => {
    const device = deviceWith({
      apiToken: "token-plano",
      cfAccessClientSecret: "cf-plano",
      cfAccessClientId: "client-id",
    });
    const secrets = fakeSecrets();

    const changed = await migrateVikunjaSecrets(device, secrets);

    expect(changed).toBe(true);
    expect(secrets.values.get(VIKUNJA_SECRET_IDS.apiToken)).toBe("token-plano");
    expect(secrets.values.get(VIKUNJA_SECRET_IDS.cfAccessClientSecret)).toBe("cf-plano");
    expect(device.update).toHaveBeenCalledWith({
      vikunja: { apiToken: "", cfAccessClientSecret: "" },
    });
    expect(device.get().vikunja.apiToken).toBe("");
    expect(device.get().vikunja.cfAccessClientSecret).toBe("");
    expect(device.get().vikunja.cfAccessClientId).toBe("client-id");
  });

  it("no pisa un secreto ya guardado y limpia el texto plano", async () => {
    const device = deviceWith({ apiToken: "viejo-plano" });
    const secrets = fakeSecrets({ [VIKUNJA_SECRET_IDS.apiToken]: "nuevo-seguro" });

    await migrateVikunjaSecrets(device, secrets);

    expect(secrets.values.get(VIKUNJA_SECRET_IDS.apiToken)).toBe("nuevo-seguro");
    expect(secrets.sets).toEqual([]);
    expect(device.get().vikunja.apiToken).toBe("");
  });

  it("no hace nada si no hay texto plano", async () => {
    const device = deviceWith({});
    const secrets = fakeSecrets();

    expect(await migrateVikunjaSecrets(device, secrets)).toBe(false);
    expect(device.update).not.toHaveBeenCalled();
    expect(secrets.sets).toEqual([]);
  });

  it("no limpia data.json si el almacén seguro no está disponible o falla", async () => {
    const unavailable = deviceWith({ apiToken: "token-plano" });
    expect(await migrateVikunjaSecrets(unavailable, fakeSecrets({}, { available: false }))).toBe(false);
    expect(unavailable.get().vikunja.apiToken).toBe("token-plano");

    const failing = deviceWith({ apiToken: "token-plano" });
    expect(await migrateVikunjaSecrets(failing, fakeSecrets({}, { failSet: true }))).toBe(false);
    expect(failing.update).not.toHaveBeenCalled();
    expect(failing.get().vikunja.apiToken).toBe("token-plano");
  });
});
