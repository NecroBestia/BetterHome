// Task 8: TaskService — fachada pura sobre TaskRuntime.

import { describe, expect, it } from "vitest";
import type { TaskBoardOptions } from "../../src/application/ports";
import { TaskService } from "../../src/application/task-service";
import type { TaskView } from "../../src/domain/model";
import { fakeContainer, FakeTaskRuntime } from "./fakes-app-core";

function makeService() {
  const runtime = new FakeTaskRuntime();
  return { service: new TaskService(runtime), runtime };
}

function options(overrides: Partial<TaskBoardOptions> = {}): TaskBoardOptions {
  return {
    container: fakeContainer(),
    projectId: "paiep",
    view: "project",
    writes: false,
    ...overrides,
  };
}

describe("TaskService", () => {
  describe("mount", () => {
    it("delega en createBoard con todas las opciones y la key por proyecto", () => {
      const { service, runtime } = makeService();
      const opts = options({ writes: true, scanPaths: ["tasks/paiep/Tasks.md"] });

      const handle = service.mount(opts);

      expect(runtime.createBoardCalls).toHaveLength(1);
      expect(runtime.createBoardCalls[0]).toMatchObject({
        ...opts,
        preferencesKey: "necros-tasks:paiep",
      });
      expect(handle).toBe(runtime.boards[0]);
    });

    it("usa la key global cuando no hay projectId", () => {
      const { service, runtime } = makeService();

      service.mount(options({ projectId: null, view: "today" }));
      service.mount(options({ projectId: undefined, view: "global" }));
      service.mount(options({ projectId: "", view: "today" }));

      expect(runtime.createBoardCalls.map((call) => call.preferencesKey)).toEqual([
        "necros-tasks:global",
        "necros-tasks:global",
        "necros-tasks:global",
      ]);
    });

    it("dos proyectos distintos no comparten preferencias", () => {
      const { service, runtime } = makeService();

      service.mount(options({ projectId: "paiep" }));
      service.mount(options({ projectId: "ingles" }));

      const keys = runtime.createBoardCalls.map((call) => call.preferencesKey);
      expect(new Set(keys).size).toBe(2);
      expect(keys).toEqual(["necros-tasks:paiep", "necros-tasks:ingles"]);
    });

    it("respeta una preferencesKey explícita", () => {
      const { service, runtime } = makeService();

      service.mount(options({ preferencesKey: "custom:board-1" }));

      expect(runtime.createBoardCalls[0]!.preferencesKey).toBe("custom:board-1");
    });

    it("delega view y el resto de opciones sin inventar valores", () => {
      const { service, runtime } = makeService();
      const view: TaskView = "global";

      service.mount(options({ view, persistPreferences: false, initialView: "today" }));

      expect(runtime.createBoardCalls[0]).toMatchObject({
        view: "global",
        persistPreferences: false,
        initialView: "today",
        writes: false,
      });
    });
  });

  describe("delegación", () => {
    it("diagnostics devuelve lo que informa el runtime", () => {
      const { service, runtime } = makeService();
      runtime.diagnosticsRows.push(
        { code: "EMPTY_PROJECT_REGISTRY", message: "sin proyectos" },
        { code: "BAD_STATUS", source_path: "x.md", line: 3 },
      );

      expect(service.diagnostics()).toEqual(runtime.diagnosticsRows);
    });

    it("refresh delega en el runtime", () => {
      const { service, runtime } = makeService();

      service.refresh();
      service.refresh();

      expect(runtime.refreshCalls).toBe(2);
    });

    it("dispose delega y limpia los boards montados", () => {
      const { service, runtime } = makeService();
      service.mount(options({ projectId: "paiep" }));
      service.mount(options({ projectId: "ingles" }));
      expect(runtime.boards).toHaveLength(2);

      service.dispose();

      expect(runtime.disposeCalls).toBe(1);
      expect(runtime.boards).toEqual([]);
    });
  });
});
