// Parche `scanPaths` del runtime vendorizado: alcance del escaneo e
// invalidaciones, con un Vault falso en vez de Obsidian.

import { webcrypto } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { createTaskIndex } from "../../src/tasks/runtime.js";
import {
  BAD_PATH,
  OUTSIDE_PATH,
  OUTSIDE_TASK,
  REGISTRY,
  TASKS_PATH,
  activeListenerCount,
  makeFakeVault,
} from "./fake-task-vault";

beforeAll(() => {
  // jsdom no expone `crypto.subtle`, que el runtime usa para los hashes.
  if (!globalThis.crypto?.subtle) {
    Object.defineProperty(globalThis, "crypto", { configurable: true, value: webcrypto });
  }
});

const ids = (snapshot: { repository: { getGlobal(): readonly { task_id: string }[] } }) =>
  snapshot.repository.getGlobal().map((task) => task.task_id);

describe("createTaskIndex con scanPaths", () => {
  it("lee únicamente los archivos dentro del prefijo pedido", async () => {
    const vault = makeFakeVault(true);
    const index = createTaskIndex({ vault, registry: REGISTRY, scanPaths: [TASKS_PATH] });
    const snapshot = await index.refresh();

    expect(vault.reads).toEqual([TASKS_PATH]);
    expect(ids(snapshot)).toEqual(["nv-00000000-0000-4000-8000-000000000001"]);
    expect(snapshot.diagnostics.map((row) => row.code)).not.toContain("INVALID_TASK_STATUS");
    expect(snapshot.writable).toBe(true);
    index.dispose();
  });

  it("sin scanPaths escanea todo el vault", async () => {
    const vault = makeFakeVault(true);
    const index = createTaskIndex({ vault, registry: REGISTRY });
    const snapshot = await index.refresh();

    expect(vault.reads.slice().sort()).toEqual([BAD_PATH, OUTSIDE_PATH, TASKS_PATH].sort());
    expect(ids(snapshot)).toEqual(
      expect.arrayContaining([
        "nv-00000000-0000-4000-8000-000000000001",
        "nv-00000000-0000-4000-8000-000000000002",
      ]),
    );
    index.dispose();
  });

  it("ignora modify fuera de scope y notifica modify dentro", async () => {
    const vault = makeFakeVault();
    const index = createTaskIndex({ vault, registry: REGISTRY, scanPaths: [TASKS_PATH] });
    await index.refresh();
    const revisions: number[] = [];
    const unsubscribe = index.subscribe((snapshot) => revisions.push(snapshot.revision));

    vault.emit("modify", vault.files.get(OUTSIDE_PATH)!);
    expect(revisions).toHaveLength(0);
    expect(vault.reads).toEqual([TASKS_PATH]);

    vault.emit("modify", vault.files.get(TASKS_PATH)!);
    expect(revisions.length).toBeGreaterThan(0);
    expect(activeListenerCount(vault)).toBe(4);

    unsubscribe();
    index.dispose();
    expect(activeListenerCount(vault)).toBe(0);
  });

  it("reacciona a create/delete dentro de scope y no fuera", async () => {
    const vault = makeFakeVault();
    const index = createTaskIndex({ vault, registry: REGISTRY, scanPaths: ["tasks/demo"] });
    await index.refresh();
    const revisions: number[] = [];
    index.subscribe((snapshot) => revisions.push(snapshot.revision));

    const newFile = vault.set("tasks/demo/Extra.md", OUTSIDE_TASK);
    vault.emit("create", newFile);
    expect(revisions.length).toBeGreaterThan(0);
    const snapshot = await index.refresh();
    expect(ids(snapshot)).toContain("nv-00000000-0000-4000-8000-000000000002");

    const before = revisions.length;
    vault.emit("delete", vault.files.get(OUTSIDE_PATH)!);
    expect(revisions).toHaveLength(before);
    index.dispose();
  });

  it("un Bad.md dentro de scope produce INVALID_TASK_STATUS y writable false", async () => {
    const vault = makeFakeVault(true);
    const index = createTaskIndex({ vault, registry: REGISTRY, scanPaths: ["tasks/demo"] });
    const snapshot = await index.refresh();

    expect(vault.reads).toEqual(expect.arrayContaining([TASKS_PATH, BAD_PATH]));
    expect(vault.reads).not.toContain(OUTSIDE_PATH);
    expect(snapshot.diagnostics.map((row) => row.code)).toContain("INVALID_TASK_STATUS");
    expect(snapshot.writable).toBe(false);
    index.dispose();
  });

  it("la clave del cache distingue dos scanPaths distintos sobre el mismo vault", async () => {
    const vault = makeFakeVault();
    const inside = createTaskIndex({ vault, registry: REGISTRY, scanPaths: [TASKS_PATH] });
    const outside = createTaskIndex({ vault, registry: REGISTRY, scanPaths: [OUTSIDE_PATH] });

    const insideSnapshot = await inside.refresh();
    const outsideSnapshot = await outside.refresh();

    expect(ids(insideSnapshot)).toEqual(["nv-00000000-0000-4000-8000-000000000001"]);
    expect(ids(outsideSnapshot)).toEqual(["nv-00000000-0000-4000-8000-000000000002"]);
    inside.dispose();
    outside.dispose();
    expect(activeListenerCount(vault)).toBe(0);
  });
});
