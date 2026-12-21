import { describe, expect, it } from "vitest";
import type { VikunjaTask } from "../../src/domain/policies/vikunja";
import {
  isVikunjaTaskOverdue,
  isVikunjaTaskUrgent,
  matchesVikunjaFilters,
} from "../../src/domain/policies/vikunja-filters";

const TODAY = "2026-12-20";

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

describe("isVikunjaTaskOverdue", () => {
  it("atrasada si no está hecha y vence antes de hoy", () => {
    expect(isVikunjaTaskOverdue(task({ due_date: "2026-12-19" }), TODAY)).toBe(true);
    expect(isVikunjaTaskOverdue(task({ due_date: "2026-12-19T10:00:00Z" }), TODAY)).toBe(true);
  });

  it("no es atrasada si vence hoy, en el futuro o sin fecha", () => {
    expect(isVikunjaTaskOverdue(task({ due_date: "2026-12-20" }), TODAY)).toBe(false);
    expect(isVikunjaTaskOverdue(task({ due_date: "2026-12-21" }), TODAY)).toBe(false);
    expect(isVikunjaTaskOverdue(task({ due_date: null }), TODAY)).toBe(false);
  });

  it("ignora la fecha centinela 0001 y las tareas hechas", () => {
    expect(isVikunjaTaskOverdue(task({ due_date: "0001-01-01T00:00:00Z" }), TODAY)).toBe(false);
    expect(isVikunjaTaskOverdue(task({ done: true, due_date: "2026-12-01" }), TODAY)).toBe(false);
  });
});

describe("isVikunjaTaskUrgent", () => {
  it("urgente si no está hecha y prioridad >= 3", () => {
    expect(isVikunjaTaskUrgent(task({ priority: 3 }))).toBe(true);
    expect(isVikunjaTaskUrgent(task({ priority: 5 }))).toBe(true);
    expect(isVikunjaTaskUrgent(task({ priority: 2 }))).toBe(false);
    expect(isVikunjaTaskUrgent(task({ done: true, priority: 5 }))).toBe(false);
  });
});

describe("matchesVikunjaFilters", () => {
  it("sin filtros pasa todo", () => {
    expect(matchesVikunjaFilters(task(), {}, TODAY)).toBe(true);
  });

  it("exige urgente y/o atrasada según los filtros activos", () => {
    const urgent = task({ priority: 4 });
    const overdue = task({ due_date: "2026-12-10" });
    expect(matchesVikunjaFilters(urgent, { urgent: true }, TODAY)).toBe(true);
    expect(matchesVikunjaFilters(overdue, { urgent: true }, TODAY)).toBe(false);
    expect(matchesVikunjaFilters(overdue, { overdue: true }, TODAY)).toBe(true);
    expect(matchesVikunjaFilters(urgent, { overdue: true }, TODAY)).toBe(false);
    expect(matchesVikunjaFilters(task({ priority: 4, due_date: "2026-12-10" }), { urgent: true, overdue: true }, TODAY)).toBe(true);
    expect(matchesVikunjaFilters(urgent, { urgent: true, overdue: true }, TODAY)).toBe(false);
  });
});
