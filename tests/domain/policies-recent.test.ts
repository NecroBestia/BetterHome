import { describe, expect, it } from "vitest";
import { selectRecent } from "../../src/domain/policies/recent";
import type { VaultPage } from "../../src/domain/model";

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

const BASE = "07. Notas Permanentes";

const pages: VaultPage[] = [
  page(`${BASE}/A.md`, BASE, 100),
  page(`${BASE}/B.md`, BASE, 200),
  page(`${BASE}/sub/C.md`, `${BASE}/sub`, 300),
  page("05. Notas Fugaces/D.md", "05. Notas Fugaces", 400),
];

describe("selectRecent", () => {
  it("filtra por carpeta base, incluyendo subcarpetas", () => {
    const result = selectRecent(pages, [], BASE, 10);
    expect(result.map((ref) => ref.path).sort()).toEqual([
      `${BASE}/A.md`,
      `${BASE}/B.md`,
      `${BASE}/sub/C.md`,
    ]);
  });

  it("ordena por el orden de recents y completa con mtime", () => {
    const result = selectRecent(pages, [`${BASE}/A.md`, `${BASE}/B.md`], BASE, 10);
    expect(result.map((ref) => ref.path)).toEqual([
      `${BASE}/A.md`,
      `${BASE}/B.md`,
      `${BASE}/sub/C.md`,
    ]);
  });

  it("dedupe paths repetidos en recents", () => {
    const result = selectRecent(
      pages,
      [`${BASE}/A.md`, `${BASE}/A.md`, `${BASE}/B.md`],
      BASE,
      2,
    );
    expect(result.map((ref) => ref.path)).toEqual([`${BASE}/A.md`, `${BASE}/B.md`]);
  });

  it("respeta el límite", () => {
    expect(selectRecent(pages, [], BASE, 2)).toHaveLength(2);
    expect(selectRecent(pages, [`${BASE}/B.md`], BASE, 1)).toEqual([
      { path: `${BASE}/B.md`, name: "B" },
    ]);
  });

  it("detiene la lista de recents al alcanzar el límite", () => {
    const result = selectRecent(
      pages,
      [`${BASE}/A.md`, `${BASE}/B.md`, `${BASE}/sub/C.md`],
      BASE,
      2,
    );
    expect(result.map((ref) => ref.path)).toEqual([`${BASE}/A.md`, `${BASE}/B.md`]);
  });

  it("no cuenta duplicados de recents para el límite y conserva el orden", () => {
    const result = selectRecent(
      pages,
      [
        `${BASE}/B.md`,
        `${BASE}/B.md`,
        `${BASE}/B.md`,
        `${BASE}/sub/C.md`,
        `${BASE}/sub/C.md`,
        `${BASE}/A.md`,
        `${BASE}/B.md`,
      ],
      BASE,
      2,
    );
    expect(result).toEqual([
      { path: `${BASE}/B.md`, name: "B" },
      { path: `${BASE}/sub/C.md`, name: "C" },
    ]);
  });

  it("salta recents ausentes del catálogo", () => {
    const result = selectRecent(
      pages,
      ["no/existe.md", `${BASE}/B.md`, "otro/fantasma.md"],
      BASE,
      10,
    );
    expect(result[0]).toEqual({ path: `${BASE}/B.md`, name: "B" });
    expect(result.some((ref) => ref.path.includes("fantasma"))).toBe(false);
    expect(result).toHaveLength(3);
  });

  it("devuelve PageRef con name del basename", () => {
    expect(selectRecent(pages, [`${BASE}/sub/C.md`], BASE, 1)).toEqual([
      { path: `${BASE}/sub/C.md`, name: "C" },
    ]);
  });
});
