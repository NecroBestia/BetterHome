import { describe, expect, it, vi } from "vitest";
import { RecentService } from "../../src/application/recent-service";
import {
  mergeDeviceSettings,
  type DeviceSettings,
} from "../../src/domain/device-settings";
import type {
  DeepPartial,
  DeviceSettingsRepository,
} from "../../src/domain/ports";
import {
  FakeDeviceSettingsRepository,
  FakeRecentSeed,
  FakeWorkspaceGateway,
} from "./fakes";

/** Repo con escrituras diferidas, para intercalar ecos propios y externos. */
class DeferredSettingsRepository implements DeviceSettingsRepository {
  private settings: DeviceSettings;
  private readonly listeners = new Set<(settings: DeviceSettings) => void>();
  readonly writes: Array<{
    resolve: () => void;
    reject: (error: unknown) => void;
  }> = [];

  constructor(initial: DeepPartial<DeviceSettings> = {}) {
    this.settings = mergeDeviceSettings(initial);
  }

  get(): DeviceSettings {
    return JSON.parse(JSON.stringify(this.settings)) as DeviceSettings;
  }

  update(patch: DeepPartial<DeviceSettings>): Promise<DeviceSettings> {
    return new Promise((resolve, reject) => {
      this.writes.push({
        resolve: () => {
          this.settings = mergeDeviceSettings({
            ...this.get(),
            ...(Array.isArray(patch.recents)
              ? { recents: [...patch.recents] }
              : {}),
          });
          const snapshot = this.get();
          for (const listener of [...this.listeners]) listener(snapshot);
          resolve(snapshot);
        },
        reject,
      });
    });
  }

  subscribe(listener: (settings: DeviceSettings) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async resolveNext(): Promise<void> {
    const next = this.writes.shift();
    if (!next) throw new Error("no hay escritura pendiente");
    next.resolve();
    await Promise.resolve();
  }

  async rejectNext(error: unknown): Promise<void> {
    const next = this.writes.shift();
    if (!next) throw new Error("no hay escritura pendiente");
    next.reject(error);
    await Promise.resolve();
    await Promise.resolve();
  }
}

describe("RecentService", () => {
  it("record pone el path al frente y dedupe sin duplicados", () => {
    const repo = new FakeDeviceSettingsRepository({ recents: ["a.md", "b.md"] });
    const service = new RecentService(
      repo,
      new FakeRecentSeed(),
      new FakeWorkspaceGateway(),
    );

    service.record("c.md");
    expect(service.list()).toEqual(["c.md", "a.md", "b.md"]);

    service.record("a.md");
    expect(service.list()).toEqual(["a.md", "c.md", "b.md"]);
  });

  it("record limita el historial a 50 entradas y persiste el resultado", () => {
    const repo = new FakeDeviceSettingsRepository();
    const service = new RecentService(
      repo,
      new FakeRecentSeed(),
      new FakeWorkspaceGateway(),
    );

    for (let i = 0; i < 60; i += 1) service.record(`p${i}.md`);

    expect(service.list()).toHaveLength(50);
    expect(service.list()[0]).toBe("p59.md");
    expect(service.list()[49]).toBe("p10.md");
    expect(repo.get().recents).toEqual(service.list());
  });

  it("isOpen consulta los paths abiertos del workspace", () => {
    const workspace = new FakeWorkspaceGateway(["a.md", "b.md"]);
    const service = new RecentService(
      new FakeDeviceSettingsRepository({ recents: ["a.md"] }),
      new FakeRecentSeed(),
      workspace,
    );

    expect(service.isOpen("a.md")).toBe(true);
    expect(service.isOpen("b.md")).toBe(true);
    expect(service.isOpen("c.md")).toBe(false);

    workspace.setOpenPaths(["c.md"]);
    expect(service.isOpen("b.md")).toBe(false);
    expect(service.isOpen("c.md")).toBe(true);
  });

  it("siembra una vez desde RecentSeed y sin duplicados", () => {
    const repo = new FakeDeviceSettingsRepository();
    const seed = new FakeRecentSeed(["seed-1.md", "seed-2.md", "seed-1.md"]);
    const service = new RecentService(repo, seed, new FakeWorkspaceGateway(["tab.md"]));

    expect(service.list()).toEqual(["seed-1.md", "seed-2.md"]);
    expect(repo.get().recents).toEqual(["seed-1.md", "seed-2.md"]);

    service.seed(["otro.md"]);
    expect(service.list()).toEqual(["seed-1.md", "seed-2.md"]);
  });

  it("si RecentSeed está vacío, siembra desde las pestañas abiertas", () => {
    const repo = new FakeDeviceSettingsRepository();
    const service = new RecentService(
      repo,
      new FakeRecentSeed([]),
      new FakeWorkspaceGateway(["tab-1.md", "tab-2.md", "tab-1.md"]),
    );

    expect(service.list()).toEqual(["tab-1.md", "tab-2.md"]);
    expect(repo.get().recents).toEqual(["tab-1.md", "tab-2.md"]);
  });

  it("seed(paths) dedupe, aplica el límite y no sobrescribe historial existente", () => {
    const emptyRepo = new FakeDeviceSettingsRepository();
    const emptyService = new RecentService(
      emptyRepo,
      new FakeRecentSeed(),
      new FakeWorkspaceGateway(),
    );
    const many = Array.from({ length: 55 }, (_, i) => `s${i}.md`);
    emptyService.seed([...many, "s0.md"]);

    expect(emptyService.list()).toHaveLength(50);
    expect(emptyService.list()[0]).toBe("s0.md");
    expect(emptyService.list()[49]).toBe("s49.md");
    expect(emptyService.list()).not.toContain("s54.md");
    expect(emptyRepo.get().recents).toEqual(emptyService.list());

    const repo = new FakeDeviceSettingsRepository({ recents: ["x.md"] });
    const service = new RecentService(
      repo,
      new FakeRecentSeed(),
      new FakeWorkspaceGateway(),
    );
    service.seed(["y.md"]);
    expect(service.list()).toEqual(["x.md"]);
  });

  it("subscribe notifica record y seed, y permite desuscribirse", () => {
    const service = new RecentService(
      new FakeDeviceSettingsRepository(),
      new FakeRecentSeed(),
      new FakeWorkspaceGateway(),
    );
    const listener = vi.fn();
    const unsubscribe = service.subscribe(listener);

    service.record("a.md");
    expect(listener).toHaveBeenCalledTimes(1);
    service.seed(["b.md"]);
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    service.record("c.md");
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("refleja un reset externo de device.recents y no resucita entradas viejas", async () => {
    const repo = new FakeDeviceSettingsRepository({ recents: ["a.md", "b.md"] });
    const service = new RecentService(repo, new FakeRecentSeed(), new FakeWorkspaceGateway());
    expect(service.list()).toEqual(["a.md", "b.md"]);
    const listener = vi.fn();
    service.subscribe(listener);

    await repo.update({ recents: [] });

    expect(service.list()).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);

    service.record("c.md");
    expect(service.list()).toEqual(["c.md"]);
    expect(repo.get().recents).toEqual(["c.md"]);
  });

  it("un reset externo a [] antes de list() no se re-siembra", async () => {
    const repo = new FakeDeviceSettingsRepository({ recents: ["a.md"] });
    const service = new RecentService(
      repo,
      new FakeRecentSeed(["seed.md"]),
      new FakeWorkspaceGateway(["tab.md"]),
    );

    await repo.update({ recents: [] });

    expect(service.list()).toEqual([]);
  });

  it("cambios propios de recents no generan feedback extra", async () => {
    const repo = new FakeDeviceSettingsRepository({ recents: ["a.md"] });
    const service = new RecentService(repo, new FakeRecentSeed(), new FakeWorkspaceGateway());
    const listener = vi.fn();
    service.subscribe(listener);

    service.record("b.md");
    await Promise.resolve();

    // Un solo aviso por el `record`; el eco de `device.update` se ignora.
    expect(listener).toHaveBeenCalledTimes(1);
    expect(service.list()).toEqual(["b.md", "a.md"]);
  });

  it("records rápidos ignoran ecos propios pendientes y no pierden entradas", async () => {
    const repo = new DeferredSettingsRepository();
    const service = new RecentService(repo, new FakeRecentSeed(), new FakeWorkspaceGateway());
    const listener = vi.fn();
    service.subscribe(listener);

    service.record("a.md");
    service.record("b.md");
    expect(service.list()).toEqual(["b.md", "a.md"]);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(repo.writes).toHaveLength(2);

    // Resuelve la escritura de [a.md]: es un eco propio, no pisa [b.md, a.md].
    await repo.resolveNext();
    expect(service.list()).toEqual(["b.md", "a.md"]);
    expect(listener).toHaveBeenCalledTimes(2);

    // Tercer record mientras la escritura [b.md, a.md] sigue pendiente.
    service.record("c.md");
    expect(service.list()).toEqual(["c.md", "b.md", "a.md"]);
    expect(listener).toHaveBeenCalledTimes(3);
    expect(repo.writes).toHaveLength(2);

    await repo.resolveNext();
    expect(service.list()).toEqual(["c.md", "b.md", "a.md"]);
    expect(listener).toHaveBeenCalledTimes(3);

    await repo.resolveNext();
    expect(service.list()).toEqual(["c.md", "b.md", "a.md"]);
    expect(listener).toHaveBeenCalledTimes(3);
    expect(repo.get().recents).toEqual(["c.md", "b.md", "a.md"]);
  });

  it("una escritura propia rechazada descarta su snapshot pendiente", async () => {
    const repo = new DeferredSettingsRepository();
    const service = new RecentService(repo, new FakeRecentSeed(), new FakeWorkspaceGateway());
    const listener = vi.fn();
    service.subscribe(listener);

    service.record("a.md");
    await repo.rejectNext(new Error("disco lleno"));
    service.record("b.md");
    await repo.resolveNext();

    expect(service.list()).toEqual(["b.md", "a.md"]);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("dispose deja de escuchar cambios del repositorio", async () => {
    const repo = new FakeDeviceSettingsRepository({ recents: ["a.md"] });
    const service = new RecentService(repo, new FakeRecentSeed(), new FakeWorkspaceGateway());
    const listener = vi.fn();
    service.subscribe(listener);

    service.dispose();
    await repo.update({ recents: ["z.md"] });

    expect(listener).not.toHaveBeenCalled();
    expect(service.list()).toEqual(["a.md"]);
  });

  it("list devuelve una copia defensiva", () => {
    const service = new RecentService(
      new FakeDeviceSettingsRepository({ recents: ["a.md"] }),
      new FakeRecentSeed(),
      new FakeWorkspaceGateway(),
    );

    const snapshot = service.list();
    snapshot.push("intruso.md");
    expect(service.list()).toEqual(["a.md"]);
  });
});
