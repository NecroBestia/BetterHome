import { describe, expect, it } from "vitest";
import {
  localDateToIso,
  parseLocalTasks,
  vikunjaBucketForStatus,
  vikunjaPriority,
} from "../../src/domain/policies/local-tasks";

describe("parseLocalTasks", () => {
  it("parsea checkboxes con campos inline y limpia el título", () => {
    const content = [
      "# Tareas — PAIEP",
      "- [ ] [task_id:: nv-1] [project_id:: paiep] [task_status:: To do] rellenar formulario. [priority:: high] [scheduled:: 2026-10-10] [deadline:: 2026-10-10]",
      "- [x] [task_id:: nv-2] [project_id:: paiep] [task_status:: Done] Firmar Agosto [priority:: medium] [completed:: 2026-11-19T20:19:22-03:00]",
      "- [ ] sin campos",
      "texto normal",
    ].join("\n");

    const tasks = parseLocalTasks(content, "paiep");

    expect(tasks).toHaveLength(3);
    expect(tasks[0]).toMatchObject({
      taskId: "nv-1",
      title: "rellenar formulario.",
      status: "To do",
      priority: "high",
      scheduled: "2026-10-10",
      deadline: "2026-10-10",
      done: false,
    });
    expect(tasks[1]).toMatchObject({
      taskId: "nv-2",
      title: "Firmar Agosto",
      status: "Done",
      priority: "medium",
      completed: "2026-11-19T20:19:22-03:00",
      done: true,
    });
    expect(tasks[2]).toMatchObject({ title: "sin campos", status: "To do", priority: "medium" });
  });

  it("ignora tareas de otro project_id y líneas vacías", () => {
    const content = [
      "- [ ] [project_id:: otro] Tarea ajena",
      "- [ ] [project_id:: paiep] [task_status:: Done]",
      "- [x] [project_id:: paiep] Válida",
    ].join("\n");
    const tasks = parseLocalTasks(content, "paiep");
    expect(tasks.map((task) => task.title)).toEqual(["Válida"]);
    expect(tasks[0]!.status).toBe("Done");
  });

  it("soporta campos en cualquier orden y prioridades inválidas caen a medium", () => {
    const tasks = parseLocalTasks("- [ ] Título [priority:: rara] [task_status:: Doing]");
    expect(tasks[0]).toMatchObject({ title: "Título", priority: "medium", status: "Doing" });
  });

  it("usa el número de línea real como taskId por defecto, estable ante filtros", () => {
    const content = [
      "# Tareas",
      "- [ ] [project_id:: paiep] Primera",
      "- [ ] [project_id:: otro] Ajena",
      "- [ ] [project_id:: paiep] Segunda",
    ].join("\n");
    const all = parseLocalTasks(content);
    expect(all.map((task) => task.taskId)).toEqual(["line-2", "line-3", "line-4"]);
    const filtered = parseLocalTasks(content, "paiep");
    expect(filtered.map((task) => task.taskId)).toEqual(["line-2", "line-4"]);
    expect(filtered.map((task) => task.title)).toEqual(["Primera", "Segunda"]);
  });

  it("un checkbox [x] fuerza Done aunque task_status diga otra cosa", () => {
    const [checked] = parseLocalTasks("- [x] [task_status:: Doing] Contradictoria");
    expect(checked).toMatchObject({ status: "Done", done: true });
    const [unchecked] = parseLocalTasks("- [ ] [task_status:: Doing] Normal");
    expect(unchecked).toMatchObject({ status: "Doing", done: false });
    const [uncheckedDone] = parseLocalTasks("- [ ] [task_status:: Done] Marcada por campo");
    expect(uncheckedDone).toMatchObject({ status: "Done", done: true });
  });
});

describe("helpers de migración", () => {
  it("mapea estado a bucket y prioridad numérica", () => {
    expect(vikunjaBucketForStatus("To do")).toBe("Backlog");
    expect(vikunjaBucketForStatus("Doing")).toBe("Doing");
    expect(vikunjaBucketForStatus("Done")).toBe("Done");
    expect(vikunjaPriority("low")).toBe(1);
    expect(vikunjaPriority("medium")).toBe(2);
    expect(vikunjaPriority("high")).toBe(3);
  });

  it("normaliza fechas a YYYY-MM-DD", () => {
    expect(localDateToIso("2026-10-10")).toBe("2026-10-10");
    expect(localDateToIso("2026-11-19T20:19:22-03:00")).toBe("2026-11-19");
    expect(localDateToIso("mañana")).toBeNull();
    expect(localDateToIso(null)).toBeNull();
  });

  it("rechaza fechas de calendario inválidas", () => {
    for (const value of [
      "2026-13-99",
      "2026-02-30",
      "2026-00-00",
      "2026-02-30T10:00:00Z",
      "2025-02-29",
      "2026-04-31",
    ]) {
      expect(localDateToIso(value), value).toBeNull();
    }
    expect(localDateToIso("2024-02-29")).toBe("2024-02-29");
  });
});
