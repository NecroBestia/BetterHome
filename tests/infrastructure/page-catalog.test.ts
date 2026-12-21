import type { CachedMetadata, TFile } from "obsidian";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { VaultPage } from "../../src/domain/model";
import { ObsidianPageCatalog } from "../../src/infrastructure/obsidian/page-catalog";
import { FakeApp } from "./fake-app";

type Seed = [path: string, tags: string[], frontmatter?: Record<string, unknown>, mtime?: number];

function cacheOf(
  tags: string[],
  frontmatter: Record<string, unknown> = {},
): CachedMetadata {
  return {
    tags: tags.map((tag) => ({ tag })),
    frontmatter,
  } as unknown as CachedMetadata;
}

function appWith(seeds: Seed[]): FakeApp {
  const app = new FakeApp();
  for (const [path, tags, frontmatter = {}, mtime = 1] of seeds) {
    app.vault.setFile(path, "", cacheOf(tags, frontmatter), mtime);
  }
  return app;
}

function byPath(pages: readonly VaultPage[], path: string): VaultPage {
  const page = pages.find((item) => item.path === path);
  if (!page) throw new Error(`falta ${path}`);
  return page;
}

describe("ObsidianPageCatalog", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("proyecta páginas desde markdown + cache y excluye tags", () => {
    const app = appWith([
      ["A/2026-12-13.md", ["#daily"], {}, 10],
      ["A/Sub/clase.md", ["#archive"], {}, 5],
      ["AB/otro.md", [], {}, 2],
      ["A/no-markdown.txt", [], {}, 9],
    ]);
    const catalog = new ObsidianPageCatalog(app.asApp(), {
      excludedTags: () => ["archive"],
      debounceMs: 20,
    });

    const pages = catalog.all();
    expect(pages.map((page) => page.path)).toEqual([
      "A/2026-12-13.md",
      "AB/otro.md",
    ]);
    const daily = byPath(pages, "A/2026-12-13.md");
    expect(daily.basename).toBe("2026-12-13");
    expect(daily.name).toBe("2026-12-13.md");
    expect(daily.folder).toBe("A");
    expect(daily.mtime).toBe(10);
    expect(daily.tags).toEqual(["daily"]);
  });

  it("byPath devuelve la página o undefined", () => {
    const catalog = new ObsidianPageCatalog(
      appWith([["A/x.md", []]]).asApp(),
      { debounceMs: 20 },
    );
    expect(catalog.byPath("A/x.md")?.basename).toBe("x");
    expect(catalog.byPath("A/no.md")).toBeUndefined();
  });

  it("inFolder incluye subcarpetas pero no prefijos de nombre", () => {
    const catalog = new ObsidianPageCatalog(
      appWith([
        ["A/x.md", []],
        ["A/Sub/y.md", []],
        ["AB/z.md", []],
      ]).asApp(),
      { debounceMs: 20 },
    );
    expect(catalog.inFolder("A").map((page) => page.path).sort()).toEqual([
      "A/Sub/y.md",
      "A/x.md",
    ]);
  });

  it("groupByFirstSegment agrupa por el primer subdirectorio", () => {
    const catalog = new ObsidianPageCatalog(
      appWith([
        ["A/X/a.md", []],
        ["A/X/b.md", []],
        ["A/Y/c.md", []],
        ["A/root.md", []],
      ]).asApp(),
      { debounceMs: 20 },
    );
    const groups = catalog.groupByFirstSegment("A");
    expect(groups.get("X")?.map((page) => page.path)).toEqual([
      "A/X/a.md",
      "A/X/b.md",
    ]);
    expect(groups.get("Y")).toHaveLength(1);
    expect(groups.get("root")?.map((page) => page.path)).toEqual(["A/root.md"]);
  });

  it("parsea day desde frontmatter o desde el nombre", () => {
    const catalog = new ObsidianPageCatalog(
      appWith([
        ["A/2026-12-13.md", []],
        ["A/random.md", [], { date: "2026-12-14" }],
        ["A/other.md", [], { day: "2026-12-15" }],
        ["A/no-date.md", []],
      ]).asApp(),
      { debounceMs: 20 },
    );
    expect(byPath(catalog.all(), "A/2026-12-13.md").day).toBe("2026-12-13");
    expect(byPath(catalog.all(), "A/random.md").day).toBe("2026-12-14");
    expect(byPath(catalog.all(), "A/other.md").day).toBe("2026-12-15");
    expect(byPath(catalog.all(), "A/no-date.md").day).toBeNull();
  });

  it("invalidate recalcula las exclusiones del canvas en el próximo all", () => {
    let excluded = ["archive"];
    const app = appWith([
      ["A/visible.md", ["#daily"]],
      ["A/archivada.md", ["#archive"]],
    ]);
    const catalog = new ObsidianPageCatalog(app.asApp(), {
      excludedTags: () => excluded,
      debounceMs: 20,
    });

    expect(catalog.all().map((page) => page.path)).toEqual(["A/visible.md"]);

    excluded = [];
    catalog.invalidate();
    expect(catalog.all().map((page) => page.path).sort()).toEqual([
      "A/archivada.md",
      "A/visible.md",
    ]);
  });

  it("parsea date de frontmatter como Date UTC sin correr el día", () => {
    const originalTz = process.env.TZ;
    process.env.TZ = "America/Santiago";
    try {
      const catalog = new ObsidianPageCatalog(
        appWith([
          [
            "A/nota.md",
            [],
            { date: new Date("2026-12-15T00:00:00Z") },
          ],
        ]).asApp(),
        { debounceMs: 20 },
      );
      expect(byPath(catalog.all(), "A/nota.md").day).toBe("2026-12-15");
    } finally {
      if (originalTz === undefined) delete process.env.TZ;
      else process.env.TZ = originalTz;
    }
  });

  it("inFolder normaliza la base y una base vacía abarca todo el vault", () => {
    const catalog = new ObsidianPageCatalog(
      appWith([
        ["root.md", []],
        ["A/x.md", []],
        ["A/Sub/y.md", []],
        ["AB/z.md", []],
      ]).asApp(),
      { debounceMs: 20 },
    );
    expect(catalog.inFolder("A/").map((page) => page.path).sort()).toEqual([
      "A/Sub/y.md",
      "A/x.md",
    ]);
    expect(catalog.inFolder("/A/").map((page) => page.path).sort()).toEqual([
      "A/Sub/y.md",
      "A/x.md",
    ]);
    expect(catalog.inFolder("").map((page) => page.path).sort()).toEqual([
      "A/Sub/y.md",
      "A/x.md",
      "AB/z.md",
      "root.md",
    ]);
    expect(catalog.inFolder("/").map((page) => page.path).sort()).toEqual([
      "A/Sub/y.md",
      "A/x.md",
      "AB/z.md",
      "root.md",
    ]);
  });

  it("groupByFirstSegment normaliza la base y agrupa también con base vacía", () => {
    const catalog = new ObsidianPageCatalog(
      appWith([
        ["root.md", []],
        ["A/X/a.md", []],
        ["A/b.md", []],
        ["A/X/c.md", []],
      ]).asApp(),
      { debounceMs: 20 },
    );
    const withSlash = catalog.groupByFirstSegment("A/");
    expect(withSlash.get("X")?.map((page) => page.path).sort()).toEqual([
      "A/X/a.md",
      "A/X/c.md",
    ]);
    expect(withSlash.get("b")?.map((page) => page.path).sort()).toEqual(["A/b.md"]);

    const whole = catalog.groupByFirstSegment("");
    expect(whole.get("A")?.map((page) => page.path).sort()).toEqual([
      "A/X/a.md",
      "A/X/c.md",
      "A/b.md",
    ]);
    expect(whole.get("root")?.map((page) => page.path)).toEqual(["root.md"]);
  });

  it("all devuelve una copia y las páginas no son mutables", () => {
    const catalog = new ObsidianPageCatalog(
      appWith([["A/x.md", []]]).asApp(),
      { debounceMs: 20 },
    );
    const first = catalog.all() as VaultPage[];
    first.push({ ...first[0]!, path: "A/inyectada.md" });
    expect(catalog.all()).toHaveLength(1);

    const page = catalog.all()[0]!;
    expect(Object.isFrozen(page)).toBe(true);
    expect(Object.isFrozen(page.tags)).toBe(true);
    expect(() => {
      (page as { basename: string }).basename = "hackeada";
    }).toThrow();
    expect(catalog.all()[0]!.basename).toBe("x");
  });

  it("invalidate notifica a los listeners", () => {
    const catalog = new ObsidianPageCatalog(
      appWith([["A/x.md", []]]).asApp(),
      { debounceMs: 20 },
    );
    expect(catalog.all()).toHaveLength(1);
    const listener = vi.fn();
    catalog.subscribe(listener);

    catalog.invalidate();

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("invalida con debounce y notifica; dispose desuscribe", () => {
    const app = appWith([["A/one.md", []]]);
    const catalog = new ObsidianPageCatalog(app.asApp(), { debounceMs: 20 });
    expect(catalog.all()).toHaveLength(1);
    const listener = vi.fn();
    catalog.subscribe(listener);

    app.vault.setFile("A/two.md", "", cacheOf([]));
    app.vault.trigger("create", app.vault.getFileByPath("A/two.md") as TFile);
    vi.advanceTimersByTime(25);

    expect(catalog.all()).toHaveLength(2);
    expect(listener).toHaveBeenCalledTimes(1);

    catalog.dispose();
    app.vault.setFile("A/three.md", "", cacheOf([]));
    app.metadataCache.trigger(
      "changed",
      app.vault.getFileByPath("A/three.md") as TFile,
      "",
      cacheOf([]),
    );
    vi.advanceTimersByTime(25);

    expect(catalog.all()).toHaveLength(2);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
