import type { CachedMetadata, TFile } from "obsidian";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ObsidianPageCatalog } from "../../src/infrastructure/obsidian/page-catalog";
import { FakeApp } from "./fake-app";

type Seed = [
  path: string,
  tags: string[],
  frontmatter?: Record<string, unknown>,
  mtime?: number,
];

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

const catalogs: ObsidianPageCatalog[] = [];

function track(catalog: ObsidianPageCatalog): ObsidianPageCatalog {
  catalogs.push(catalog);
  return catalog;
}

function waitUntil(assertion: () => void): Promise<void> {
  return vi.waitFor(assertion, { timeout: 2000, interval: 1 });
}

afterEach(() => {
  for (const catalog of catalogs.splice(0)) catalog.dispose();
});

describe("ObsidianPageCatalog (modo progresivo)", () => {
  it("all() devuelve vacío al instante sin escanear y notifica al completar el warmup", async () => {
    const app = appWith([
      ["A/b.md", ["daily"], {}, 2],
      ["A/a.md", [], {}, 3],
      ["B/c.md", ["archive"], {}, 1],
    ]);
    const getFileCache = vi.spyOn(app.metadataCache, "getFileCache");
    const catalog = track(
      new ObsidianPageCatalog(app.asApp(), {
        progressive: true,
        excludedTags: () => ["archive"],
        chunkBudgetMs: 0,
        debounceMs: 5,
      }),
    );

    expect(catalog.all()).toEqual([]);
    expect(getFileCache).not.toHaveBeenCalled();

    const listener = vi.fn();
    catalog.subscribe(listener);
    await waitUntil(() => expect(listener).toHaveBeenCalledTimes(1));

    expect(getFileCache).toHaveBeenCalledTimes(3);
    expect(catalog.all().map((page) => page.path)).toEqual([
      "A/a.md",
      "A/b.md",
    ]);
  });

  it("no publica páginas parciales ni notifica por chunk", async () => {
    const seeds: Seed[] = Array.from({ length: 20 }, (_, index) => [
      `A/f${String(index).padStart(2, "0")}.md`,
      [],
    ]);
    const app = appWith(seeds);
    const getFileCache = vi.spyOn(app.metadataCache, "getFileCache");
    const catalog = track(
      new ObsidianPageCatalog(app.asApp(), {
        progressive: true,
        chunkBudgetMs: 0,
        debounceMs: 5,
      }),
    );
    const listener = vi.fn();
    catalog.subscribe(listener);

    await waitUntil(() => expect(getFileCache).toHaveBeenCalled());
    expect(catalog.all()).toEqual([]);
    expect(listener).not.toHaveBeenCalled();

    await waitUntil(() => expect(listener).toHaveBeenCalledTimes(1));
    expect(catalog.all()).toHaveLength(20);
  });

  it("invalidate cancela el rebuild en curso, notifica y reconstruye con las exclusiones nuevas", async () => {
    let excluded = ["archive"];
    const app = appWith([
      ["A/visible.md", ["daily"], {}, 2],
      ["A/archivada.md", ["archive"], {}, 1],
    ]);
    const catalog = track(
      new ObsidianPageCatalog(app.asApp(), {
        progressive: true,
        excludedTags: () => excluded,
        chunkBudgetMs: 0,
        debounceMs: 5,
      }),
    );

    await waitUntil(() =>
      expect(catalog.all().map((page) => page.path)).toEqual(["A/visible.md"]),
    );
    const listener = vi.fn();
    catalog.subscribe(listener);

    excluded = [];
    catalog.invalidate();
    // Avisa ya (como antes) y mantiene lo último publicado hasta terminar.
    expect(listener).toHaveBeenCalledTimes(1);
    expect(catalog.all().map((page) => page.path)).toEqual(["A/visible.md"]);

    await waitUntil(() => expect(listener).toHaveBeenCalledTimes(2));
    expect(catalog.all().map((page) => page.path).sort()).toEqual([
      "A/archivada.md",
      "A/visible.md",
    ]);
  });

  it("un evento del vault con debounce programa el rebuild progresivo y notifica al terminar", async () => {
    const app = appWith([["A/one.md", []]]);
    const catalog = track(
      new ObsidianPageCatalog(app.asApp(), {
        progressive: true,
        chunkBudgetMs: 0,
        debounceMs: 5,
      }),
    );
    await waitUntil(() => expect(catalog.all()).toHaveLength(1));
    const listener = vi.fn();
    catalog.subscribe(listener);

    app.vault.setFile("A/two.md", "", cacheOf([]));
    app.vault.trigger("create", app.vault.getFileByPath("A/two.md") as TFile);
    await waitUntil(() => expect(listener).toHaveBeenCalledTimes(2));

    expect(catalog.all()).toHaveLength(2);
  });

  it("dispose cancela un build en curso y no notifica después", async () => {
    const seeds: Seed[] = Array.from({ length: 100 }, (_, index) => [
      `A/f${String(index).padStart(3, "0")}.md`,
      [],
    ]);
    const app = appWith(seeds);
    const getFileCache = vi.spyOn(app.metadataCache, "getFileCache");
    const catalog = new ObsidianPageCatalog(app.asApp(), {
      progressive: true,
      chunkBudgetMs: 0,
      debounceMs: 5,
    });
    const listener = vi.fn();
    catalog.subscribe(listener);

    await waitUntil(() => expect(getFileCache).toHaveBeenCalled());
    catalog.dispose();
    const scanned = getFileCache.mock.calls.length;
    expect(scanned).toBeLessThan(seeds.length);

    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(getFileCache.mock.calls.length).toBe(scanned);
    expect(listener).not.toHaveBeenCalled();
    expect(catalog.all()).toEqual([]);
  });
});
