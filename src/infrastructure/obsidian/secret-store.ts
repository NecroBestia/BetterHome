// Adaptador de `app.secretStorage`: secreto por vault/dispositivo, encriptado
// en disco por Obsidian (1.11.5+). Si la app no lo expone, `available()` es
// false y el llamador conserva el almacenamiento legacy en data.json.

import type { SecretStore } from "../../domain/ports";

interface SecretStorageLike {
  getSecret?(id: string): string | null;
  setSecret?(id: string, secret: string): void;
}

export interface SecretAppLike {
  secretStorage?: SecretStorageLike | null;
}

export class ObsidianSecretStore implements SecretStore {
  constructor(private readonly app: SecretAppLike | null | undefined) {}

  private storage(): Required<SecretStorageLike> | null {
    const storage = this.app?.secretStorage;
    if (
      !storage ||
      typeof storage.getSecret !== "function" ||
      typeof storage.setSecret !== "function"
    ) {
      return null;
    }
    return storage as Required<SecretStorageLike>;
  }

  available(): boolean {
    return this.storage() !== null;
  }

  get(id: string): string | null {
    const storage = this.storage();
    if (!storage) return null;
    try {
      return storage.getSecret(id);
    } catch {
      return null;
    }
  }

  set(id: string, value: string): void {
    const storage = this.storage();
    if (!storage) throw new Error("El almacén seguro de Obsidian no está disponible.");
    storage.setSecret(id, value);
  }
}
