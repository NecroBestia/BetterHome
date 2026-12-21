import { describe, expect, it } from "vitest";
import { computeStats } from "../../src/domain/policies/stats";
import { EMPTY_LAYOUT, type HomeLayout } from "../../src/domain/layout";
import type { VaultPage } from "../../src/domain/model";

function page(
  path: string,
  folder: string,
  frontmatter: Record<string, unknown> = {},
  day: string | null = null,
): VaultPage {
  const name = path.split("/").pop()!;
  return {
    path,
    basename: name.replace(/\.md$/, ""),
    name,
    folder,
    mtime: 1,
    tags: [],
    frontmatter,
    day,
  };
}

const layout: HomeLayout = {
  ...EMPTY_LAYOUT,
  paths: {
    ...EMPTY_LAYOUT.paths,
    daily: "00. Diarias",
    academic: "02. Areas/Academico/ingeniería",
  },
  props: { ...EMPTY_LAYOUT.props, type: "type" },
  ramos: {
    pinned: ["RamoA", "RamoB"],
    status: {
      RamoA: "activo",
      RamoB: "completado",
      RamoC: "archivado",
      RamoD: "pausado",
    },
    manual: [],
  },
};

const pages: VaultPage[] = [
  page("Notas/A.md", "Notas"),
  page("Notas/B.md", "Notas", { type: "nota" }),
  page("02. Areas/Academico/ingeniería/Mates.md", "02. Areas/Academico/ingeniería", {
    type: "contenido",
  }),
  page("00. Diarias/2026-12-01.md", "00. Diarias", { type: "daily" }, "2026-12-01"),
  page("00. Diarias/2026-11-15.md", "00. Diarias", {}, "2026-11-15"),
  page("07. Notas Permanentes/P.md", "07. Notas Permanentes", { type: "permanente" }),
];

describe("computeStats", () => {
  it("calcula las seis métricas con la fixture de seis páginas", () => {
    expect(computeStats(pages, layout, "2026-12-13")).toEqual({
      total: 6,
      pinned: 2,
      closed: 2,
      academic: 1,
      dailyThisMonth: 1,
      withType: 4,
    });
  });

  it("cuenta diarias del mes por el día de la página aunque falte frontmatter", () => {
    const withoutFrontmatterDay = [
      page("00. Diarias/2026-12-25.md", "00. Diarias", {}, null),
    ];
    const stats = computeStats(withoutFrontmatterDay, layout, "2026-12-13");
    expect(stats.dailyThisMonth).toBe(1);
  });

  it("acepta overrides de carpeta académica y de diarias", () => {
    const customPages = [
      page("Otra/Academico/Semestre 1/Ramo/Clase.md", "Otra/Academico/Semestre 1/Ramo"),
      page("Diarias/2026-12-05.md", "Diarias", {}, "2026-12-05"),
    ];
    expect(
      computeStats(customPages, layout, "2026-12-13", {
        academicBase: "Otra/Academico",
        dailyBase: "Diarias",
      }),
    ).toMatchObject({ academic: 1, dailyThisMonth: 1 });
    expect(
      computeStats(customPages, layout, "2026-12-13", {
        academicBase: "",
        dailyBase: "  ",
      }),
    ).toMatchObject({ academic: 0, dailyThisMonth: 0 });
  });

  it("respeta la propiedad type configurada en el layout", () => {
    const custom = {
      ...layout,
      props: { ...layout.props, type: "category" },
    };
    const stats = computeStats(pages, custom, "2026-12-13");
    expect(stats.withType).toBe(0);
  });

  it("devuelve ceros con el catálogo vacío", () => {
    expect(computeStats([], layout, "2026-12-13")).toEqual({
      total: 0,
      pinned: 2,
      closed: 2,
      academic: 0,
      dailyThisMonth: 0,
      withType: 0,
    });
  });
});
