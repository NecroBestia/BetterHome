import { describe, expect, it } from "vitest";
import { groupBlocks } from "../../src/domain/policies/blocks";
import type { BlockSection, VaultPage } from "../../src/domain/model";

function page(path: string, folder: string, mtime: number): VaultPage {
  const name = path.split("/").pop()!;
  return {
    path,
    basename: name.replace(/\.md$/, ""),
    name,
    folder,
    mtime,
    tags: [],
    frontmatter: {},
    day: null,
  };
}

const sections: BlockSection[] = [
  { title: "Proyectos", bases: ["01.Proyectos"], limit: 2 },
  { title: "Escritura", bases: ["05. Notas Fugaces", "07. Notas Permanentes"], limit: 5 },
  { title: "Vacía", bases: ["99. Nada"], limit: 3 },
];

describe("groupBlocks", () => {
  it("agrupa por primer subdirectorio y limpia el prefijo numérico", () => {
    const pages = [
      page("01.Proyectos/Alpha/A.md", "01.Proyectos/Alpha", 10),
      page("01.Proyectos/02. Beta/B.md", "01.Proyectos/02. Beta", 30),
      page("01.Proyectos/02. Beta/C.md", "01.Proyectos/02. Beta", 20),
    ];

    const result = groupBlocks(pages, sections, [], 5);

    expect(result).toHaveLength(1);
    expect(result[0]!.title).toBe("Proyectos");
    expect(result[0]!.groups.map((group) => group.title).sort()).toEqual(["Alpha", "Beta"]);
    expect(result[0]!.groups.find((group) => group.title === "Beta")!.pages).toEqual([
      { path: "01.Proyectos/02. Beta/B.md", name: "B" },
      { path: "01.Proyectos/02. Beta/C.md", name: "C" },
    ]);
  });

  it("usa el nombre de la base cuando la página está directamente en ella", () => {
    const pages = [page("05. Notas Fugaces/Idea.md", "05. Notas Fugaces", 10)];

    const result = groupBlocks(pages, sections, [], 5);
    const escritura = result.find((section) => section.title === "Escritura");

    expect(escritura!.groups).toHaveLength(1);
    expect(escritura!.groups[0]!.title).toBe("Notas Fugaces");
  });

  it("ordena bloques por recents y luego por mtime", () => {
    const pages = [
      page("01.Proyectos/Alpha/A.md", "01.Proyectos/Alpha", 500),
      page("01.Proyectos/Beta/B.md", "01.Proyectos/Beta", 10),
    ];

    const byRecents = groupBlocks(
      pages,
      sections,
      ["01.Proyectos/Beta/B.md"],
      5,
    );
    expect(byRecents[0]!.groups.map((group) => group.title)).toEqual(["Beta", "Alpha"]);

    const byMtime = groupBlocks(pages, sections, [], 5);
    expect(byMtime[0]!.groups.map((group) => group.title)).toEqual(["Alpha", "Beta"]);
  });

  it("ordena las páginas de un bloque por recents y luego por mtime", () => {
    const pages = [
      page("01.Proyectos/Alpha/A.md", "01.Proyectos/Alpha", 500),
      page("01.Proyectos/Alpha/B.md", "01.Proyectos/Alpha", 100),
      page("01.Proyectos/Alpha/C.md", "01.Proyectos/Alpha", 300),
    ];

    const unlimited: BlockSection[] = [
      { title: "Proyectos", bases: ["01.Proyectos"], limit: 5 },
    ];
    const result = groupBlocks(
      pages,
      unlimited,
      ["01.Proyectos/Alpha/B.md", "01.Proyectos/Alpha/C.md"],
      5,
    );
    expect(result[0]!.groups[0]!.pages.map((ref) => ref.name)).toEqual(["B", "C", "A"]);
  });

  it("respeta el límite de páginas por bloque y el de bloques por sección", () => {
    const pages = [
      page("01.Proyectos/Alpha/A.md", "01.Proyectos/Alpha", 10),
      page("01.Proyectos/Alpha/B.md", "01.Proyectos/Alpha", 20),
      page("01.Proyectos/Alpha/C.md", "01.Proyectos/Alpha", 30),
      page("01.Proyectos/Beta/B.md", "01.Proyectos/Beta", 5),
    ];

    // section.limit = 2 páginas por bloque; limit = 1 bloque por sección.
    const result = groupBlocks(pages, sections, [], 1);
    expect(result[0]!.groups).toHaveLength(1);
    expect(result[0]!.groups[0]!.pages).toHaveLength(2);
  });

  it("no incluye secciones sin contenido", () => {
    const pages = [page("01.Proyectos/Alpha/A.md", "01.Proyectos/Alpha", 10)];
    const result = groupBlocks(pages, sections, [], 5);
    expect(result.map((section) => section.title)).toEqual(["Proyectos"]);
  });

  it("no muta las páginas ni las secciones recibidas", () => {
    const pages = [page("01.Proyectos/03. Gamma/G.md", "01.Proyectos/03. Gamma", 10)];
    const before = JSON.stringify({ pages, sections });
    groupBlocks(pages, sections, [], 5);
    expect(JSON.stringify({ pages, sections })).toBe(before);
  });
});
