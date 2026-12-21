import { describe, expect, it } from "vitest";
import {
  parseHiddenColumns,
  parseInitialFilter,
  parseTaskRefreshSeconds,
  parseTaskWidgetOptions,
} from "../../src/domain/policies/tasks-config";

describe("opciones Kanban compartidas", () => {
  it("usa defaults y normaliza filtros, refresco y columnas ocultas", () => {
    expect(parseTaskWidgetOptions(null)).toEqual({
      initialFilter: "all",
      hideCompleted: false,
      refreshSeconds: 30,
      hiddenColumns: [],
    });
    expect(parseInitialFilter("urgent")).toBe("urgent");
    expect(parseInitialFilter("overdue")).toBe("overdue");
    expect(parseInitialFilter("otro")).toBe("all");
    expect(parseTaskRefreshSeconds(1)).toBe(5);
    expect(parseTaskRefreshSeconds(99999)).toBe(3600);
    expect(parseTaskRefreshSeconds("30")).toBe(30);
    expect(parseHiddenColumns([" Listas ", "Listas", "", 3, "Done"])).toEqual([
      "Listas",
      "Done",
    ]);
  });

  it("parseTaskRefreshSeconds redondea y cae al default ante no-finito o no-número", () => {
    expect(parseTaskRefreshSeconds(30.6)).toBe(31);
    expect(parseTaskRefreshSeconds(4.4)).toBe(5);
    expect(parseTaskRefreshSeconds(Number.NaN)).toBe(30);
    expect(parseTaskRefreshSeconds(Number.POSITIVE_INFINITY)).toBe(30);
    expect(parseTaskRefreshSeconds(null)).toBe(30);
    expect(parseTaskRefreshSeconds(true)).toBe(30);
  });

  it("parseTaskWidgetOptions ignora tipos corruptos y no muta la entrada", () => {
    expect(parseTaskWidgetOptions([])).toEqual({
      initialFilter: "all",
      hideCompleted: false,
      refreshSeconds: 30,
      hiddenColumns: [],
    });
    expect(
      parseTaskWidgetOptions({ hideCompleted: "si", hiddenColumns: "Listas" }),
    ).toEqual({
      initialFilter: "all",
      hideCompleted: false,
      refreshSeconds: 30,
      hiddenColumns: [],
    });
    const input = { hiddenColumns: [" Listas ", "Listas"] };
    parseTaskWidgetOptions(input);
    expect(input.hiddenColumns).toEqual([" Listas ", "Listas"]);
  });

  it("lee la config del widget de forma uniforme", () => {
    expect(
      parseTaskWidgetOptions({
        initialFilter: "urgent",
        hideCompleted: true,
        refreshSeconds: 45,
        hiddenColumns: ["Listas"],
      }),
    ).toEqual({
      initialFilter: "urgent",
      hideCompleted: true,
      refreshSeconds: 45,
      hiddenColumns: ["Listas"],
    });
  });
});
