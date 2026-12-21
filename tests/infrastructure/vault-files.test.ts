import { beforeEach, describe, expect, it } from "vitest";
import { ObsidianVaultFiles } from "../../src/infrastructure/obsidian/vault-files";
import { FakeApp } from "./fake-app";

describe("ObsidianVaultFiles", () => {
  let app: FakeApp;
  let files: ObsidianVaultFiles;

  beforeEach(() => {
    app = new FakeApp();
    files = new ObsidianVaultFiles(app.asApp());
  });

  it("exists distingue archivos de paths inexistentes", () => {
    app.vault.setFile("a.md", "hola");
    expect(files.exists("a.md")).toBe(true);
    expect(files.exists("no.md")).toBe(false);
  });

  it("read devuelve el contenido o null si no existe", async () => {
    app.vault.setFile("a.md", "hola");
    await expect(files.read("a.md")).resolves.toBe("hola");
    await expect(files.read("no.md")).resolves.toBeNull();
  });

  it("createFolder crea la jerarquía faltante y es idempotente", async () => {
    await files.createFolder("99. Meta/home");
    expect(app.vault.createdFolders).toEqual(["99. Meta", "99. Meta/home"]);
    await files.createFolder("99. Meta/home");
    expect(app.vault.createdFolders).toEqual(["99. Meta", "99. Meta/home"]);
  });

  it("create delega en vault.create", async () => {
    await files.create("a.md", "contenido");
    expect(app.vault.creates).toBe(1);
    expect(app.vault.files.get("a.md")!.content).toBe("contenido");
    expect(app.vault.createdFolders).toEqual([]);
  });

  it("create crea las carpetas padre antes del archivo", async () => {
    await files.create("A/B/x.md", "contenido");
    expect(app.vault.createdFolders).toEqual(["A", "A/B"]);
    expect(app.vault.folders.has("A")).toBe(true);
    expect(app.vault.folders.has("A/B")).toBe(true);
    expect(app.vault.files.get("A/B/x.md")!.content).toBe("contenido");
  });

  it("createBinary crea las carpetas padre antes del binario", async () => {
    const data = new ArrayBuffer(4);
    await files.createBinary("A/B/foto.png", data);
    expect(app.vault.createdFolders).toEqual(["A", "A/B"]);
    expect(app.vault.binaries.get("A/B/foto.png")).toBe(data);
  });

  it("process aplica el mutador (incluso asíncrono) y persiste", async () => {
    app.vault.setFile("a.md", "inicio");
    await files.process("a.md", async (content) => `${content}\nfin`);
    expect(app.vault.files.get("a.md")!.content).toBe("inicio\nfin");
    expect(app.vault.processes).toBe(1);
  });

  it("process propaga errores de archivo faltante y del mutador", async () => {
    await expect(files.process("no.md", (content) => content)).rejects.toThrow();
    app.vault.setFile("a.md", "x");
    await expect(
      files.process("a.md", () => {
        throw new Error("mutador roto");
      }),
    ).rejects.toThrow("mutador roto");
  });

  it("listEntries devuelve archivos y carpetas reales, incluidas vacías", () => {
    app.vault.setFile("A/nota.md", "x");
    app.vault.folders.add("A/Vacia");
    expect(files.listEntries()).toEqual(
      expect.arrayContaining([
        { path: "A/nota.md", kind: "file", extension: "md" },
        { path: "A/Vacia", kind: "folder" },
      ]),
    );
  });

  it("processFrontMatter delega y propaga errores", async () => {
    app.vault.setFile("a.md", "");
    await files.processFrontMatter("a.md", (frontmatter) => {
      frontmatter.ramoStatus = "activo";
    });
    expect(app.vault.files.get("a.md")!.frontmatter.ramoStatus).toBe("activo");

    app.fileManager.processFrontMatter = async () => {
      throw new Error("frontmatter roto");
    };
    await expect(
      files.processFrontMatter("a.md", () => {}),
    ).rejects.toThrow("frontmatter roto");
  });
});
