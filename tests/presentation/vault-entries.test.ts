import { describe, expect, it } from "vitest";
import type { VaultEntry } from "../../src/domain/ports";
import type { VaultPage } from "../../src/domain/model";
import {
  entriesFromPages,
  resolveVaultEntries,
} from "../../src/presentation/widgets/pickers/vault-entries";

function page(path: string, folder: string): VaultPage {
  const name = path.split("/").pop()!;
  return {
    path,
    basename: name.replace(/\.md$/, ""),
    name,
    folder,
    mtime: 1,
    tags: [],
    frontmatter: {},
    day: null,
  };
}

describe("resolveVaultEntries", () => {
  it("prefiere listEntries del vault cuando existe, aunque devuelva vacío", () => {
    const listed: VaultEntry[] = [{ path: "Proyectos", kind: "folder" }];
    const source = {
      vault: { listEntries: () => listed },
      pages: { all: () => [page("A/nota.md", "A")] },
    };
    expect(resolveVaultEntries(source)).toEqual(listed);
    expect(
      resolveVaultEntries({
        vault: { listEntries: () => [] },
        pages: { all: () => [page("A/nota.md", "A")] },
      }),
    ).toEqual([]);
  });

  it("cae a pages.all() derivando carpetas y archivos .md si no hay listEntries", () => {
    const entries = resolveVaultEntries({
      pages: {
        all: () => [page("A/B/nota.md", "A/B"), page("A/raiz.md", "A")],
      },
    });
    expect(entries).toEqual(
      expect.arrayContaining([
        { path: "A/B", kind: "folder" },
        { path: "A", kind: "folder" },
        { path: "A/B/nota.md", kind: "file", extension: "md" },
        { path: "A/raiz.md", kind: "file", extension: "md" },
      ]),
    );
    expect(entries).toHaveLength(4);
  });

  it("entriesFromPages deduplica carpetas y calcula extensión vacía si no hay punto", () => {
    const entries = entriesFromPages([
      page("SinExtension", "A"),
      page("A/otra.md", "A"),
    ]);
    expect(entries).toEqual(
      expect.arrayContaining([
        { path: "A", kind: "folder" },
        { path: "SinExtension", kind: "file", extension: "" },
        { path: "A/otra.md", kind: "file", extension: "md" },
      ]),
    );
  });
});
