import { describe, expect, it } from "vitest";
import { DailyService } from "../../src/application/daily-service";
import {
  FakeClock,
  FakeDailyNotesGateway,
  FakeDeviceSettingsRepository,
  FakeNotifier,
} from "./fakes";

function make(
  overrides: {
    useCorePlugin?: boolean;
    gateway?: FakeDailyNotesGateway;
    clock?: FakeClock;
  } = {},
) {
  const settings = new FakeDeviceSettingsRepository({
    daily: {
      useCorePlugin: overrides.useCorePlugin ?? false,
      folder: "00. Diarias",
      format: "YYYY-MM-DD",
    },
  });
  const gateway = overrides.gateway ?? new FakeDailyNotesGateway();
  const clock = overrides.clock ?? new FakeClock("2026-12-13");
  const notifier = new FakeNotifier();
  const service = new DailyService(settings, gateway, clock, notifier);
  return { service, settings, gateway, clock, notifier };
}

describe("DailyService", () => {
  it("todayDay usa Clock; todayPath delega en el gateway en ambos modos", () => {
    const gateway = new FakeDailyNotesGateway();
    gateway.todayPathValue = "00. Diarias/2026-12-13.md";
    const manual = make({ gateway });
    const core = make({ useCorePlugin: true, gateway });

    expect(manual.service.todayDay()).toBe("2026-12-13");
    expect(manual.service.todayPath()).toBe("00. Diarias/2026-12-13.md");
    expect(core.service.todayPath()).toBe("00. Diarias/2026-12-13.md");
    expect(gateway.todayPathCalls).toBe(2);
  });

  it("todayPath devuelve cadena vacía si el gateway no conoce la ruta, sin crear nada", () => {
    const gateway = new FakeDailyNotesGateway();
    gateway.todayPathValue = null;
    const { service, clock } = make({ gateway });

    clock.set("2026-12-14");
    expect(service.todayDay()).toBe("2026-12-14");
    expect(service.todayPath()).toBe("");
    expect(gateway.ensured).toEqual([]);
    expect(gateway.opened).toEqual([]);
  });

  it("ensure en modo manual delega siempre en gateway.ensure", async () => {
    const gateway = new FakeDailyNotesGateway();
    gateway.todayPathValue = "00. Diarias/2026-12-13.md";
    gateway.ensureResult = "00. Diarias/2026-12-13.md";
    const { service, notifier } = make({ gateway });

    expect(await service.ensure("2026-12-13")).toBe("00. Diarias/2026-12-13.md");
    expect(gateway.ensured).toEqual(["2026-12-13"]);
    expect(notifier.errors).toEqual([]);
  });

  it("ensure en modo manual delega aunque gateway.todayPath sea null", async () => {
    const gateway = new FakeDailyNotesGateway();
    gateway.todayPathValue = null;
    gateway.ensureResult = "Diarias/manual-2026-12-13.md";
    const { service, notifier } = make({ gateway });

    expect(await service.ensure("2026-12-13")).toBe("Diarias/manual-2026-12-13.md");
    expect(gateway.ensured).toEqual(["2026-12-13"]);
    expect(notifier.errors).toEqual([]);
  });

  it("ensure en modo core delega en gateway.ensure", async () => {
    const gateway = new FakeDailyNotesGateway();
    gateway.ensureResult = "Core/2026-12-14.md";
    const { service, notifier } = make({ useCorePlugin: true, gateway });

    expect(await service.ensure("2026-12-14")).toBe("Core/2026-12-14.md");
    expect(gateway.ensured).toEqual(["2026-12-14"]);
    expect(notifier.errors).toEqual([]);
  });

  it("core deshabilitado con useCorePlugin true: error, null y sin delegar", async () => {
    const gateway = new FakeDailyNotesGateway();
    gateway.todayPathValue = null;
    const { service, notifier } = make({ useCorePlugin: true, gateway });

    expect(await service.ensure("2026-12-13")).toBeNull();
    expect(notifier.errors).toHaveLength(1);
    expect(gateway.ensured).toEqual([]);
  });

  it("gateway.ensure devuelve null: notifica y devuelve null", async () => {
    const gateway = new FakeDailyNotesGateway();
    gateway.ensureResult = null;
    const { service, notifier } = make({ gateway });

    expect(await service.ensure("2026-12-13")).toBeNull();
    expect(gateway.ensured).toEqual(["2026-12-13"]);
    expect(notifier.errors).toHaveLength(1);
  });

  it("gateway.ensure lanza: notifica sin lanzar y devuelve null", async () => {
    const gateway = new FakeDailyNotesGateway();
    gateway.ensureError = new Error("boom");
    const { service, notifier } = make({ gateway });

    await expect(service.ensure("2026-12-13")).resolves.toBeNull();
    expect(notifier.errors).toHaveLength(1);
  });

  it("openToday asegura con el día del Clock y abre la ruta del gateway en modo manual", async () => {
    const gateway = new FakeDailyNotesGateway();
    gateway.todayPathValue = "00. Diarias/2026-12-14.md";
    gateway.ensureResult = "00. Diarias/2026-12-14.md";
    const clock = new FakeClock("2026-12-14");
    const { service } = make({ gateway, clock });

    await service.openToday();

    expect(gateway.ensured).toEqual(["2026-12-14"]);
    expect(gateway.opened).toEqual(["00. Diarias/2026-12-14.md"]);
  });

  it("openToday en modo core asegura y abre la ruta devuelta", async () => {
    const gateway = new FakeDailyNotesGateway();
    gateway.ensureResult = "Core/2026-12-13.md";
    const { service } = make({ useCorePlugin: true, gateway });

    await service.openToday();

    expect(gateway.ensured).toEqual(["2026-12-13"]);
    expect(gateway.opened).toEqual(["Core/2026-12-13.md"]);
  });

  it("openToday no abre nada si ensure falla", async () => {
    const gateway = new FakeDailyNotesGateway();
    gateway.todayPathValue = null;
    const { service, notifier } = make({ useCorePlugin: true, gateway });

    await expect(service.openToday()).resolves.toBeUndefined();
    expect(gateway.opened).toEqual([]);
    expect(notifier.errors).toHaveLength(1);
  });

  it("gateway.open lanza: openToday notifica sin lanzar", async () => {
    const gateway = new FakeDailyNotesGateway();
    gateway.openError = new Error("no abre");
    const { service, notifier } = make({ gateway });

    await expect(service.openToday()).resolves.toBeUndefined();
    expect(gateway.opened).toEqual(["00. Diarias/2026-12-13.md"]);
    expect(notifier.errors).toHaveLength(1);
  });
});
