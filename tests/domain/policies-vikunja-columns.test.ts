import { describe, expect, it } from "vitest";
import {
  setHiddenColumn,
  visibleHiddenColumns,
} from "../../src/domain/policies/vikunja-columns";

describe("setHiddenColumn", () => {
  it("oculta sin duplicar y muestra quitando", () => {
    expect(setHiddenColumn([], "Doing", true)).toEqual(["Doing"]);
    expect(setHiddenColumn(["Doing"], "Doing", true)).toEqual(["Doing"]);
    expect(setHiddenColumn(["Doing", "Backlog"], "Doing", false)).toEqual(["Backlog"]);
    expect(setHiddenColumn(["Doing"], "Inexistente", false)).toEqual(["Doing"]);
  });

  it("no muta la entrada", () => {
    const input = ["Doing"];
    setHiddenColumn(input, "Backlog", true);
    expect(input).toEqual(["Doing"]);
  });
});

describe("visibleHiddenColumns", () => {
  it("solo deja las columnas ocultas que siguen presentes", () => {
    expect(visibleHiddenColumns(["Doing", "Archivada", "Backlog"], ["Doing", "Backlog"])).toEqual([
      "Doing",
      "Backlog",
    ]);
    expect(visibleHiddenColumns([], ["Doing"])).toEqual([]);
  });
});
