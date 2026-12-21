import { describe, expect, it } from "vitest";
import { ObsidianRecentSeed } from "../../src/infrastructure/obsidian/recent-seed";

type Host = { plugins?: { plugins?: Record<string, unknown> } };

function hostWith(plugin: unknown): Host {
  return { plugins: { plugins: { "recent-files-obsidian": plugin } } };
}

describe("ObsidianRecentSeed", () => {
  it("devuelve [] si el plugin no está instalado/habilitado", () => {
    const seed = new ObsidianRecentSeed({ plugins: { plugins: {} } });
    expect(seed.read()).toEqual([]);
  });

  it("devuelve [] si el plugin no tiene datos cargados", () => {
    const seed = new ObsidianRecentSeed(hostWith({}));
    expect(seed.read()).toEqual([]);
  });

  it("devuelve [] si recentFiles no es un array", () => {
    const seed = new ObsidianRecentSeed(
      hostWith({ data: { recentFiles: null } }),
    );
    expect(seed.read()).toEqual([]);
  });

  it("lee los paths del plugin en orden, sin I/O de archivos", () => {
    const seed = new ObsidianRecentSeed(
      hostWith({
        data: {
          recentFiles: [
            { basename: "A", path: "A.md" },
            { basename: "B", path: "carpeta/B.md" },
          ],
        },
      }),
    );
    expect(seed.read()).toEqual(["A.md", "carpeta/B.md"]);
  });

  it("ignora entradas malformadas", () => {
    const seed = new ObsidianRecentSeed(
      hostWith({
        data: {
          recentFiles: [null, { path: 5 }, { basename: "sin path" }, { path: "ok.md" }],
        },
      }),
    );
    expect(seed.read()).toEqual(["ok.md"]);
  });

  it("tolera un host sin registro de plugins", () => {
    const seed = new ObsidianRecentSeed({});
    expect(seed.read()).toEqual([]);
  });
});
