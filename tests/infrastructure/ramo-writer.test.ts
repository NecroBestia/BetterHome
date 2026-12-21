import { describe, expect, it } from "vitest";
import type { VaultFiles } from "../../src/domain/ports";
import { ObsidianRamoWriter } from "../../src/infrastructure/obsidian/ramo-writer";

function stubFiles(failing: string[] = []): {
  files: VaultFiles;
  snapshot: (path: string) => Record<string, unknown>;
} {
  const frontmatter = new Map<string, Record<string, unknown>>();
  const files: VaultFiles = {
    exists: (path) => frontmatter.has(path),
    read: async () => null,
    createFolder: async () => {},
    create: async () => {},
    process: async () => {},
    processFrontMatter: async (path, mutate) => {
      if (failing.includes(path)) throw new Error(`falló ${path}`);
      const fm = frontmatter.get(path) ?? {};
      mutate(fm);
      frontmatter.set(path, fm);
    },
  };
  return {
    files,
    snapshot: (path) => frontmatter.get(path) ?? {},
  };
}

describe("ObsidianRamoWriter", () => {
  it("escribe ramoStatus en cada página y no reporta fallos", async () => {
    const { files, snapshot } = stubFiles();
    const writer = new ObsidianRamoWriter(files);

    const failed = await writer.writeStatus(["a.md", "b.md"], "activo");

    expect(failed).toEqual([]);
    expect(snapshot("a.md")).toEqual({ ramoStatus: "activo" });
    expect(snapshot("b.md")).toEqual({ ramoStatus: "activo" });
  });

  it("reporta los paths fallidos y continúa con los demás", async () => {
    const { files, snapshot } = stubFiles(["b.md"]);
    const writer = new ObsidianRamoWriter(files);

    const failed = await writer.writeStatus(
      ["a.md", "b.md", "c.md"],
      "completado",
    );

    expect(failed).toEqual(["b.md"]);
    expect(snapshot("a.md")).toEqual({ ramoStatus: "completado" });
    expect(snapshot("b.md")).toEqual({});
    expect(snapshot("c.md")).toEqual({ ramoStatus: "completado" });
  });

  it("acepta una clave de frontmatter personalizada", async () => {
    const { files, snapshot } = stubFiles();
    const writer = new ObsidianRamoWriter(files, "estadoRamo");

    await writer.writeStatus(["a.md"], "pausado");

    expect(snapshot("a.md")).toEqual({ estadoRamo: "pausado" });
  });

  it("resuelve una clave dinámica en cada llamada", async () => {
    const { files, snapshot } = stubFiles();
    let key = "estadoRamo";
    const writer = new ObsidianRamoWriter(files, () => key);

    await writer.writeStatus(["a.md"], "activo");
    expect(snapshot("a.md")).toEqual({ estadoRamo: "activo" });

    key = "otraClave";
    await writer.writeStatus(["b.md"], "pausado");
    expect(snapshot("b.md")).toEqual({ otraClave: "pausado" });
  });
});
