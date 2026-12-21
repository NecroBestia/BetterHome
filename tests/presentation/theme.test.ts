import { describe, expect, it } from "vitest";
import {
  applyThemePreferences,
  THEME_ACCENTS,
} from "../../src/presentation/theme";

describe("applyThemePreferences", () => {
  it("aplica tema y acento como data attributes", () => {
    const root = document.createElement("div");
    applyThemePreferences(root, { theme: "light", accent: "teal" });
    expect(root.dataset.nvTheme).toBe("light");
    expect(root.dataset.nvAccent).toBe("teal");
    expect(root.style.getPropertyValue("--nv-accent")).toBe("");
  });

  it("con acento 'theme' usa el --interactive-accent del tema o cae al ámbar", () => {
    const root = document.createElement("div");
    applyThemePreferences(root, { theme: "system", accent: "theme" });
    expect(root.dataset.nvAccent).toBe("theme");
    // jsdom no define --interactive-accent en body: fallback ámbar.
    expect(root.style.getPropertyValue("--nv-accent")).toBe("#d9a55a");
  });

  it("define presets de acento en hex", () => {
    expect(THEME_ACCENTS.amber).toBe("#d9a55a");
    expect(Object.keys(THEME_ACCENTS).sort()).toEqual([
      "amber",
      "rose",
      "teal",
      "violet",
    ]);
  });
});
