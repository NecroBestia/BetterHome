import { describe, expect, it } from "vitest";
import {
  DEFAULT_RAMO_SEPARATIONS,
  defaultRamoSeparations,
  detectRamos,
  normalizeRamoSeparations,
  normalizeRamoTags,
} from "../../src/domain/policies/ramos";
import { EMPTY_LAYOUT, type HomeLayout } from "../../src/domain/layout";
import type { PageRef, RamoCard, RamoSeparation, VaultPage } from "../../src/domain/model";

const BASE = EMPTY_LAYOUT.paths.academic;

function page(folder: string, name: string, extra: Partial<VaultPage> = {}): VaultPage {
  const path = `${folder}/${name}.md`;
  return {
    path,
    basename: name,
    name: `${name}.md`,
    folder,
    mtime: 1,
    tags: [],
    frontmatter: {},
    day: null,
    ...extra,
  };
}

function ramoFolder(ramo: string, semestre = "Semestre 1", sub = ""): string {
  const base = `${BASE}/${semestre}/${ramo}`;
  return sub ? `${base}/${sub}` : base;
}

function layout(ramos: Partial<HomeLayout["ramos"]> = {}): HomeLayout {
  return { ...EMPTY_LAYOUT, ramos: { pinned: [], status: {}, manual: [], ...ramos } };
}

function names(cards: RamoCard[]): string[] {
  return cards.map((card) => card.ramo);
}

function groupPages(card: RamoCard | undefined, label: string): PageRef[] {
  return card?.groups.find((group) => group.label === label)?.pages ?? [];
}

function groupNames(card: RamoCard | undefined, label: string): string[] {
  return groupPages(card, label).map((ref) => ref.name);
}

function groupsSummary(card: RamoCard | undefined): Array<[string, string[], string[]]> {
  return (card?.groups ?? []).map((group) => [
    group.label,
    group.tags,
    group.pages.map((ref) => ref.name),
  ]);
}

function mezcla(ramo: string, n: number) {
  const clases = Array.from({ length: n }, (_, i) =>
    page(ramoFolder(ramo), `Clase ${i + 1}`, { mtime: 100 - i }),
  );
  const contenidos = Array.from({ length: n }, (_, i) =>
    page(ramoFolder(ramo), `Apunte ${i + 1}`, { mtime: 50 - i }),
  );
  return { clases, contenidos, pages: [...clases, ...contenidos] };
}

describe("normalizeRamoSeparations", () => {
  it("cae a las default con basura, lista vacía o entradas sin nombre", () => {
    expect(normalizeRamoSeparations(undefined)).toEqual(DEFAULT_RAMO_SEPARATIONS);
    expect(normalizeRamoSeparations("nada")).toEqual(DEFAULT_RAMO_SEPARATIONS);
    expect(normalizeRamoSeparations([])).toEqual(DEFAULT_RAMO_SEPARATIONS);
    expect(normalizeRamoSeparations([{ label: "   ", tags: ["x"] }, null])).toEqual(
      DEFAULT_RAMO_SEPARATIONS,
    );
  });

  it("recorta etiquetas, normaliza tags y descarta entradas inválidas", () => {
    expect(
      normalizeRamoSeparations([
        { label: "  Clases ", tags: [" #Clase", "Clase", "ramo/clase", 7] },
        { label: "Sin tags", tags: [] },
        { label: " ", tags: ["x"] },
        null,
        "texto",
      ]),
    ).toEqual([
      { label: "Clases", tags: ["clase", "ramo/clase"] },
      { label: "Sin tags", tags: [] },
    ]);
  });

  it("normaliza tags desde texto con comas o espacios", () => {
    expect(normalizeRamoTags(" #Clase, ejercicios  clase ")).toEqual([
      "clase",
      "ejercicios",
    ]);
  });

  it("los defaults devuelven copias mutables independientes", () => {
    const first = defaultRamoSeparations();
    first[0]!.tags.push("mutado");
    expect(defaultRamoSeparations()).toEqual([
      { label: "Clases", tags: ["clase"] },
      { label: "Contenido", tags: [] },
    ]);
    expect(DEFAULT_RAMO_SEPARATIONS[0]!.tags).toEqual(["clase"]);
  });
});

describe("detectRamos", () => {
  it("detecta ramos por carpeta y por frontmatter", () => {
    const pages = [
      page(ramoFolder("Paradigmas Programacion"), "Clase 1", { mtime: 10 }),
      page("07. Notas Permanentes", "Apunte", {
        frontmatter: { ramo: "Calculo I", semestre: "Semestre 2" },
        mtime: 5,
      }),
    ];
    const cards = detectRamos(pages, layout(), [], "todos");
    expect(cards.map((card) => [card.ramo, card.semestre])).toEqual([
      ["Paradigmas Programacion", "Semestre 1"],
      ["Calculo I", "Semestre 2"],
    ]);
  });

  it("con el default clasifica clases por heurística legacy y el resto en Contenido", () => {
    const pages = [
      page(ramoFolder("Ramo"), "Clase 1", { mtime: 5 }),
      page(ramoFolder("Ramo", "Semestre 1", "Clases"), "Intro", { mtime: 4 }),
      page(ramoFolder("Ramo"), "Tarea", {
        frontmatter: { type: "clase" },
        mtime: 3,
      }),
      page(ramoFolder("Ramo"), "Apunte", { mtime: 2 }),
    ];
    const [card] = detectRamos(pages, layout(), [], "todos");
    expect(card).toBeDefined();
    expect(groupNames(card, "Clases")).toEqual(["Clase 1", "Intro", "Tarea"]);
    expect(groupNames(card, "Contenido")).toEqual(["Apunte"]);
  });

  it("con el default también agrupa por el tag clase (con # o mayúsculas)", () => {
    const pages = [
      page(ramoFolder("Ramo"), "Con tag", { tags: ["#Clase"], mtime: 3 }),
      page(ramoFolder("Ramo"), "Tag minúscula", { tags: ["clase"], mtime: 2 }),
      page(ramoFolder("Ramo"), "Suelta", { mtime: 1 }),
    ];
    const [card] = detectRamos(pages, layout(), [], "todos");
    expect(groupsSummary(card)).toEqual([
      ["Clases", ["clase"], ["Con tag", "Tag minúscula"]],
      ["Contenido", [], ["Suelta"]],
    ]);
  });

  it("acepta más de dos separaciones por tag, con orden y primera coincidencia", () => {
    const pages = [
      page(ramoFolder("Ramo"), "Apunte con tag clase", { tags: ["#Clase"], mtime: 9 }),
      page(ramoFolder("Ramo"), "Ejercicio", { tags: ["Ejercicios"], mtime: 8 }),
      page(ramoFolder("Ramo"), "Sub-ejercicio", { tags: ["Ejercicios/Extra"], mtime: 7 }),
      page(ramoFolder("Ramo"), "Doble", { tags: ["ejercicios", "clase"], mtime: 6 }),
      page(ramoFolder("Ramo"), "Suelto", { mtime: 5 }),
    ];
    const separations: RamoSeparation[] = [
      { label: "Ejercicios", tags: ["ejercicios"] },
      { label: "Clases", tags: ["clase"] },
      { label: "Otros", tags: [] },
    ];
    const [card] = detectRamos(pages, layout(), [], "todos", 5, undefined, separations);

    expect(groupsSummary(card)).toEqual([
      ["Ejercicios", ["ejercicios"], ["Ejercicio", "Sub-ejercicio", "Doble"]],
      ["Clases", ["clase"], ["Apunte con tag clase"]],
      ["Otros", [], ["Suelto"]],
    ]);
  });

  it("un tag padre cubre sub-tags y agrega Otros si no se configuró resto", () => {
    const pages = [
      page(ramoFolder("Ramo"), "Sub", { tags: ["#Ramo/Teorico"], mtime: 2 }),
      page(ramoFolder("Ramo"), "Exacto", { tags: ["Ramo"], mtime: 1 }),
    ];
    const [card] = detectRamos(pages, layout(), [], "todos", 5, undefined, [
      { label: "Del ramo", tags: ["ramo"] },
    ]);
    expect(groupsSummary(card)).toEqual([
      ["Del ramo", ["ramo"], ["Sub", "Exacto"]],
      ["Otros", [], []],
    ]);
  });

  it("las notas sin tag caen en Otros cuando no hay separación de resto", () => {
    const pages = [
      page(ramoFolder("Ramo"), "Con tag", { tags: ["clase"], mtime: 2 }),
      page(ramoFolder("Ramo"), "Sin tag", { mtime: 1 }),
    ];
    const [card] = detectRamos(pages, layout(), [], "todos", 5, undefined, [
      { label: "Clases", tags: ["clase"] },
    ]);
    expect(groupsSummary(card)).toEqual([
      ["Clases", ["clase"], ["Con tag"]],
      ["Otros", [], ["Sin tag"]],
    ]);
  });

  it("la primera separación sin tags atrapa el resto aunque haya otras después", () => {
    const pages = [page(ramoFolder("Ramo"), "Apunte", { mtime: 1 })];
    const [card] = detectRamos(pages, layout(), [], "todos", 5, undefined, [
      { label: "Resto", tags: [] },
      { label: "Clases", tags: ["clase"] },
    ]);
    expect(groupsSummary(card)).toEqual([
      ["Resto", [], ["Apunte"]],
      ["Clases", ["clase"], []],
    ]);
  });

  it("excluye páginas con tag archive", () => {
    const pages = [
      page(ramoFolder("Archivado"), "Clase 1", { tags: ["archive"], mtime: 9 }),
      page(ramoFolder("ConHash"), "Clase 1", { tags: ["#archive"], mtime: 8 }),
      page(ramoFolder("Activo"), "Clase 1", { mtime: 7 }),
    ];
    const cards = detectRamos(pages, layout(), [], "todos");
    expect(names(cards)).toEqual(["Activo"]);
    expect(cards[0]!.pages).toHaveLength(1);
  });

  it("scope reciente incluye recientes, fijados y con estado", () => {
    const reciente = page(ramoFolder("Reciente"), "Clase 1");
    const fijado = page(ramoFolder("Fijado"), "Clase 1");
    const conEstado = page(ramoFolder("ConEstado"), "Clase 1");
    const otro = page(ramoFolder("Otros"), "Clase 1");
    const pages = [reciente, fijado, conEstado, otro];
    const l = layout({ pinned: ["Fijado"], status: { ConEstado: "pausado" } });

    expect(names(detectRamos(pages, l, [reciente.path], "reciente"))).toEqual([
      "Fijado",
      "ConEstado",
      "Reciente",
    ]);
    expect(names(detectRamos(pages, l, [reciente.path], "reciente"))).not.toContain("Otros");
  });

  it("acepta override de carpeta académica y vuelve al layout si está vacío", () => {
    const pages = [
      page("Ramos/Otro/Semestre 1/Calculo", "Clase 1", { mtime: 5 }),
    ];
    expect(
      names(detectRamos(pages, layout(), [], "todos", 5, "Ramos/Otro")),
    ).toEqual(["Calculo"]);
    expect(names(detectRamos(pages, layout(), [], "todos", 5, "   "))).toEqual([]);
    expect(names(detectRamos(pages, layout(), [], "todos"))).toEqual([]);
  });

  it("scope todos incluye todos los ramos detectados", () => {
    const reciente = page(ramoFolder("Reciente"), "Clase 1");
    const otro = page(ramoFolder("Otros"), "Clase 1");
    const pages = [reciente, otro];
    const cards = detectRamos(pages, layout(), [reciente.path], "todos");
    expect(names(cards)).toHaveLength(2);
    expect(names(cards)).toContain("Otros");
  });

  it("ordena fijados, recents y mtime", () => {
    const fijado = page(ramoFolder("Fijado"), "Clase 1");
    const recienteA = page(ramoFolder("RecienteA"), "Clase 1");
    const recienteB = page(ramoFolder("RecienteB"), "Clase 1");
    const cards = detectRamos(
      [fijado, recienteA, recienteB],
      layout({ pinned: ["Fijado"] }),
      [recienteB.path, recienteA.path, fijado.path],
      "reciente",
    );
    expect(names(cards)).toEqual(["Fijado", "RecienteB", "RecienteA"]);
  });

  it("usa mtime como desempate cuando no hay recents", () => {
    const viejo = page(ramoFolder("Viejo"), "Clase 1", { mtime: 2 });
    const nuevo = page(ramoFolder("Nuevo"), "Clase 1", { mtime: 9 });
    expect(names(detectRamos([viejo, nuevo], layout(), [], "todos"))).toEqual([
      "Nuevo",
      "Viejo",
    ]);
  });

  it("estado default activo y respeta el estado del layout", () => {
    const pages = [
      page(ramoFolder("Normal"), "Clase 1"),
      page(ramoFolder("Pausado"), "Clase 1"),
    ];
    const cards = detectRamos(pages, layout({ status: { Pausado: "pausado" } }), [], "todos");
    expect(cards.find((card) => card.ramo === "Normal")!.status).toBe("activo");
    expect(cards.find((card) => card.ramo === "Pausado")!.status).toBe("pausado");
    expect(cards.find((card) => card.ramo === "Pausado")!.pinned).toBe(false);
  });

  it("una página pertenece a su ramo de carpeta y al de su frontmatter", () => {
    // `belongsTo` del port original: carpeta O frontmatter. La detección por
    // info prioritaria sola (frontmatter) perdería el ramo de la carpeta.
    const pageDual = page(ramoFolder("Carpeta"), "Clase 1", {
      frontmatter: { ramo: "Frontmatter", semestre: "Semestre 2" },
      mtime: 9,
    });
    const pageCarpeta = page(ramoFolder("Carpeta"), "Clase pura", { mtime: 8 });
    const cards = detectRamos(
      [pageDual, pageCarpeta],
      layout({ pinned: ["Carpeta"] }),
      [],
      "todos",
    );
    expect(cards.map((card) => [card.ramo, card.semestre, card.pages.length])).toEqual([
      ["Carpeta", "Semestre 1", 2],
      ["Frontmatter", "Semestre 2", 1],
    ]);
    // La dual aparece en ambos; la pura, solo en su ramo de carpeta.
    const carpeta = cards.find((card) => card.ramo === "Carpeta")!;
    const frontmatter = cards.find((card) => card.ramo === "Frontmatter")!;
    expect(carpeta.pages.map((ref) => ref.path)).toEqual([
      pageDual.path,
      pageCarpeta.path,
    ]);
    expect(frontmatter.pages.map((ref) => ref.path)).toEqual([pageDual.path]);
  });

  it("expone todas las páginas del ramo y el mtime máximo", () => {
    const pages = [
      page(ramoFolder("Ramo"), "Clase 1", { mtime: 3 }),
      page(ramoFolder("Ramo", "Semestre 1", "Clases"), "Otra", { mtime: 7 }),
    ];
    const [card] = detectRamos(pages, layout(), [], "todos");
    expect(card!.pages).toHaveLength(2);
    expect(card!.pages.map((ref) => ref.path)).toEqual(
      pages.map((p) => p.path),
    );
    expect(card!.mtime).toBe(7);
  });

  it("limita las páginas de cada separación a 5 por defecto", () => {
    const pages = Array.from({ length: 7 }, (_, i) =>
      page(ramoFolder("Ramo"), `Clase ${i + 1}`, { mtime: i + 1 }),
    );
    const [card] = detectRamos(pages, layout(), [], "todos");
    expect(groupPages(card, "Clases")).toHaveLength(5);
    expect(groupPages(card, "Contenido")).toHaveLength(0);
  });

  it("limita cada separación con limit y usa el fallback por grupo", () => {
    const { pages } = mezcla("LimitFallback", 4);
    const [card] = detectRamos(pages, layout(), [], "todos", 2);
    expect(groupNames(card, "Clases")).toEqual(["Clase 1", "Clase 2"]);
    expect(groupNames(card, "Contenido")).toEqual(["Apunte 1", "Apunte 2"]);
  });

  it("usa limit para las entradas que vienen de recientes", () => {
    const { clases, contenidos, pages } = mezcla("LimitRecientes", 4);
    const recents = [...clases, ...contenidos].map((p) => p.path);
    const [card] = detectRamos(pages, layout(), recents, "reciente", 2);
    expect(groupNames(card, "Clases")).toEqual(["Clase 1", "Clase 2"]);
    expect(groupNames(card, "Contenido")).toEqual(["Apunte 1", "Apunte 2"]);
  });

  it("usa limit por separación cuando el config pide N grupos", () => {
    const pages = [1, 2, 3].map((n) =>
      page(ramoFolder("Ramo"), `Ejercicio ${n}`, { tags: ["ejercicio"], mtime: 10 - n }),
    );
    const separations: RamoSeparation[] = [
      { label: "Ejercicios", tags: ["ejercicio"] },
      { label: "Otras", tags: [] },
    ];
    const [card] = detectRamos(pages, layout(), [], "todos", 2, undefined, separations);
    expect(groupsSummary(card)).toEqual([["Ejercicios", ["ejercicio"], ["Ejercicio 1", "Ejercicio 2"]], ["Otras", [], []]]);
  });

  it("usa 5 cuando se omite limit", () => {
    const { pages } = mezcla("LimitDefault", 7);
    const [card] = detectRamos(pages, layout(), [], "todos");
    expect(groupPages(card, "Clases")).toHaveLength(5);
    expect(groupPages(card, "Contenido")).toHaveLength(5);
  });

  it("usa 5 cuando limit no es un entero >= 1", () => {
    const { pages } = mezcla("LimitInvalido", 7);
    for (const invalid of [0, -1, 1.5, Number.NaN]) {
      const [card] = detectRamos(pages, layout(), [], "todos", invalid);
      expect(groupPages(card, "Clases")).toHaveLength(5);
      expect(groupPages(card, "Contenido")).toHaveLength(5);
    }
  });

  it("incluye ramos manuales por carpeta aunque no estén en recientes ni sean detectables", () => {
    const pages = [
      page("Notas/Fisica II", "Clase 1", { mtime: 9 }),
      page("Notas/Fisica II", "Resumen", { mtime: 7 }),
      page("Notas/Otro", "Clase 1", { mtime: 8 }),
    ];
    const l = layout({
      manual: [{ ramo: "Física II", semestre: "Semestre 2", folders: ["Notas/Fisica II"] }],
    });

    const cards = detectRamos(pages, l, [], "reciente");

    expect(cards.map((card) => [card.ramo, card.semestre, card.pages.length])).toEqual([
      ["Física II", "Semestre 2", 2],
    ]);
  });

  it("un ramo manual sin páginas no genera tarjeta", () => {
    const l = layout({
      manual: [{ ramo: "Vacío", semestre: "Semestre 1", folders: ["Notas/Vacio"] }],
    });
    expect(detectRamos([], l, [], "todos")).toEqual([]);
  });

  it("un ramo manual con carpeta académica no duplica páginas de otros ramos", () => {
    const pages = [
      page(ramoFolder("Calculo I"), "Clase 1", { mtime: 3 }),
      page("Notas/Calculo", "Extra", { mtime: 5 }),
    ];
    const l = layout({
      manual: [{ ramo: "Calculo I", semestre: "Semestre 1", folders: ["Notas/Calculo"] }],
    });

    const [card] = detectRamos(pages, l, [], "todos");

    expect(card!.ramo).toBe("Calculo I");
    expect(card!.pages.map((ref) => ref.path)).toEqual(pages.map((p) => p.path));
  });

  it("no muta páginas, layout ni recents", () => {
    const pages = [page(ramoFolder("Ramo"), "Clase 1")];
    const l = layout({ pinned: ["Ramo"] });
    const recents = [pages[0]!.path];
    const separations = defaultRamoSeparations();
    const before = [
      JSON.stringify(pages),
      JSON.stringify(l),
      JSON.stringify(recents),
      JSON.stringify(separations),
    ];
    detectRamos(pages, l, recents, "reciente", 5, undefined, separations);
    expect([
      JSON.stringify(pages),
      JSON.stringify(l),
      JSON.stringify(recents),
      JSON.stringify(separations),
    ]).toEqual(before);
  });
});
