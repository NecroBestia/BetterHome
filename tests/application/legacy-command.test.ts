// Comando legacy: los errores de preview/import se notifican y no quedan como
// unhandled rejections.

import { describe, expect, it, vi } from "vitest";
import type { LegacyImportPreview } from "../../src/application/legacy-import-service";
import {
  loadLegacyPreview,
  runLegacyImport,
} from "../../src/migrations/legacy-command";
import { FakeNotifier } from "./fakes";

const PREVIEW: LegacyImportPreview = {
  projects: 1,
  pinnedRamos: 0,
  ramoStatus: 0,
  paths: 0,
  heuristics: 0,
  closedSections: 0,
  warnings: [],
};

describe("legacy-command", () => {
  it("runLegacyImport devuelve el resultado en éxito sin notificar error", async () => {
    const notifier = new FakeNotifier();
    const result = {
      imported: true,
      skipped: false,
      mode: "parity" as const,
      backupPath: "99. Meta/home/layout.backup.json",
      preview: PREVIEW,
    };
    const service = { import: vi.fn(async () => result) };

    await expect(runLegacyImport(service, notifier, "parity")).resolves.toBe(result);
    expect(service.import).toHaveBeenCalledWith("parity");
    expect(notifier.errors).toEqual([]);
  });

  it("runLegacyImport captura rechazos y notifica con notifier.error", async () => {
    const notifier = new FakeNotifier();
    const service = {
      import: vi.fn(async () => {
        throw new Error("backup falló");
      }),
    };

    await expect(runLegacyImport(service, notifier, "empty")).resolves.toBeNull();
    expect(notifier.errors).toHaveLength(1);
    expect(notifier.errors[0]).toMatch(/backup falló/);
  });

  it("loadLegacyPreview devuelve el preview en éxito", async () => {
    const notifier = new FakeNotifier();
    const service = { preview: vi.fn(async () => PREVIEW) };

    await expect(loadLegacyPreview(service, notifier)).resolves.toBe(PREVIEW);
    expect(notifier.errors).toEqual([]);
  });

  it("loadLegacyPreview captura rechazos y notifica con notifier.error", async () => {
    const notifier = new FakeNotifier();
    const service = {
      preview: vi.fn(async () => {
        throw new Error("vault ilegible");
      }),
    };

    await expect(loadLegacyPreview(service, notifier)).resolves.toBeNull();
    expect(notifier.errors).toHaveLength(1);
    expect(notifier.errors[0]).toMatch(/vault ilegible/);
  });
});
