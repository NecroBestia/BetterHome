import { describe, expect, it } from "vitest";
import { ObsidianSecretStore } from "../../src/infrastructure/obsidian/secret-store";

describe("ObsidianSecretStore", () => {
  it("usa app.secretStorage para leer y escribir secretos", () => {
    const values = new Map<string, string>();
    const store = new ObsidianSecretStore({
      secretStorage: {
        getSecret: (id) => values.get(id) ?? null,
        setSecret: (id, value) => {
          values.set(id, value);
        },
      },
    });

    expect(store.available()).toBe(true);
    expect(store.get("missing")).toBeNull();
    store.set("better-home-vikunja-api-token", "token-123");
    expect(store.get("better-home-vikunja-api-token")).toBe("token-123");
  });

  it("no está disponible si la app no expone secretStorage o le faltan métodos", () => {
    expect(new ObsidianSecretStore(undefined).available()).toBe(false);
    expect(new ObsidianSecretStore(null).available()).toBe(false);
    expect(new ObsidianSecretStore({}).available()).toBe(false);
    expect(new ObsidianSecretStore({ secretStorage: {} }).available()).toBe(false);
    expect(
      new ObsidianSecretStore({ secretStorage: { getSecret: () => null } }).available(),
    ).toBe(false);
  });

  it("propaga el error al guardar sin almacén y devuelve null si falla la lectura", () => {
    const noStore = new ObsidianSecretStore({});
    expect(noStore.get("x")).toBeNull();
    expect(() => noStore.set("x", "y")).toThrow(/almacén seguro/);

    const failing = new ObsidianSecretStore({
      secretStorage: {
        getSecret: () => {
          throw new Error("boom");
        },
        setSecret: () => {},
      },
    });
    expect(failing.get("x")).toBeNull();
  });
});
