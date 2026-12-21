import { describe, expect, it } from "vitest";
import { VIEW_TYPE_HOME } from "../src/constants";
import { shouldOpenHome } from "../src/startup";

describe("shouldOpenHome", () => {
  it("abre si no hay vistas y openOnStartup es true", () => {
    expect(shouldOpenHome(true, [])).toBe(true);
  });

  it("no abre si ya existe una vista home", () => {
    expect(shouldOpenHome(true, [VIEW_TYPE_HOME])).toBe(false);
  });

  it("no abre si openOnStartup es false", () => {
    expect(shouldOpenHome(false, [])).toBe(false);
  });
});
