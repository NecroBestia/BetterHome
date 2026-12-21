import { describe, expect, it } from "vitest";
import type { VikunjaProject, VikunjaTask } from "../../src/domain/policies/vikunja";
import {
  buildVikunjaOverviewRows,
  selectVikunjaOverviewRows,
} from "../../src/domain/policies/vikunja-overview";

const TODAY = "2026-12-20";

function project(id: number, title: string): VikunjaProject {
  return { id, title, hexColor: null };
}

function task(overrides: Partial<VikunjaTask> = {}): VikunjaTask {
  return {
    id: 1,
    project_id: 7,
    bucket_id: 10,
    title: "Tarea",
    description: "",
    done: false,
    priority: 1,
    due_date: null,
    created: "",
    updated: "",
    position: 0,
    ...overrides,
  };
}

function board(projectId: number, tasks: VikunjaTask[]) {
  return {
    project: project(projectId, projectId === 7 ? "Beta" : "Alfa"),
    board: {
      viewId: 8,
      buckets: [
        { id: 10, title: "Backlog", position: 0 },
        { id: 11, title: "Doing", position: 1 },
      ],
      tasks,
    },
  };
}

describe("buildVikunjaOverviewRows", () => {
  it("aplana tableros resolviendo el título de la columna y '' sin columna", () => {
    const rows = buildVikunjaOverviewRows([
      board(7, [
        task({ id: 1, bucket_id: 11, title: "En curso" }),
        task({ id: 2, bucket_id: 99, title: "Huérfana" }),
        task({ id: 3, bucket_id: null, title: "Sin columna" }),
      ]),
    ]);
    expect(rows.map((r) => [r.task.title, r.bucketTitle])).toEqual([
      ["En curso", "Doing"],
      ["Huérfana", ""],
      ["Sin columna", ""],
    ]);
    expect(rows[0]!.project.title).toBe("Beta");
  });
});

describe("selectVikunjaOverviewRows", () => {
  const rows = buildVikunjaOverviewRows([
    board(7, [
      task({ id: 1, title: "Hoy", due_date: "2026-12-20" }),
      task({ id: 2, title: "Atrasada", due_date: "2026-12-10", priority: 4 }),
      task({ id: 3, title: "Futura", due_date: "2026-12-25" }),
      task({ id: 4, title: "Hecha", done: true, due_date: "2026-12-10" }),
      task({ id: 5, title: "Sin fecha" }),
    ]),
    board(9, [task({ id: 6, title: "Hoy Alfa", due_date: "2026-12-20" })]),
  ]);

  it("global muestra todo salvo completadas si hideCompleted", () => {
    expect(
      selectVikunjaOverviewRows(rows, { hideCompleted: true, viewMode: "global", today: TODAY }).map(
        (r) => r.task.title,
      ),
    ).toEqual(["Atrasada", "Hoy Alfa", "Hoy", "Futura", "Sin fecha"]);
    expect(
      selectVikunjaOverviewRows(rows, { hideCompleted: false, viewMode: "global", today: TODAY }).map(
        (r) => r.task.title,
      ),
    ).toContain("Hecha");
  });

  it("today solo pendientes con vencimiento válido hasta hoy", () => {
    expect(
      selectVikunjaOverviewRows(rows, { hideCompleted: false, viewMode: "today", today: TODAY }).map(
        (r) => r.task.title,
      ),
    ).toEqual(["Atrasada", "Hoy Alfa", "Hoy"]);
  });

  it("aplica los filtros de urgente/atrasada y ordena por vencimiento, proyecto y título", () => {
    expect(
      selectVikunjaOverviewRows(rows, {
        hideCompleted: false,
        viewMode: "global",
        filters: { urgent: true },
        today: TODAY,
      }).map((r) => r.task.title),
    ).toEqual(["Atrasada"]);
    expect(
      selectVikunjaOverviewRows(rows, {
        hideCompleted: false,
        viewMode: "global",
        filters: { overdue: true },
        today: TODAY,
      }).map((r) => r.task.title),
    ).toEqual(["Atrasada"]);
  });

  it("las sin fecha van al final", () => {
    const selected = selectVikunjaOverviewRows(rows, {
      hideCompleted: true,
      viewMode: "global",
      today: TODAY,
    });
    expect(selected.at(-1)!.task.title).toBe("Sin fecha");
  });
});
