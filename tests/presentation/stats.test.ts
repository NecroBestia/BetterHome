import { describe, expect, it, vi } from "vitest";
import type { CanvasController, WidgetServices } from "../../src/application/ports";
import type { Clock, PageCatalog } from "../../src/domain/ports";
import { EMPTY_LAYOUT, type HomeLayout } from "../../src/domain/layout";
import type { VaultPage } from "../../src/domain/model";
import type { WidgetContext } from "../../src/presentation/types";
import { createStatsWidget } from "../../src/presentation/widgets/stats";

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

const fixturePages: VaultPage[] = [
  page("Notas/A.md", "Notas"),
  page("Notas/B.md", "Notas", { type: "nota" }),
  page("02. Areas/Academico/ingeniería/Mates.md", "02. Areas/Academico/ingeniería", {
    type: "contenido",
  }),
  page("00. Diarias/2026-12-01.md", "00. Diarias", { type: "daily" }, "2026-12-01"),
  page("00. Diarias/2026-11-15.md", "00. Diarias", {}, "2026-11-15"),
  page("07. Notas Permanentes/P.md", "07. Notas Permanentes", { type: "permanente" }),
];

const fixtureLayout: HomeLayout = {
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

function makeContext(pages: readonly VaultPage[] = fixturePages) {
  const all = vi.fn(() => pages);
  const layout = vi.fn(() => fixtureLayout);
  const today = vi.fn(() => "2026-12-13");
  const services = {
    pages: { all } as unknown as PageCatalog,
    canvas: { layout } as unknown as CanvasController,
    clock: { today } as unknown as Clock,
  } as unknown as WidgetServices;
  const context: WidgetContext = {
    services,
    instance: { id: "w1", type: "stats", x: 0, y: 0, w: 4, h: 3, config: {} },
    saveConfig: vi.fn(async () => {}),
  };
  return { context, all, layout, today };
}

function valueFor(element: HTMLElement, label: string): string | null {
  const cards = Array.from(element.querySelectorAll(".nv-stats__metric"));
  const card = cards.find(
    (node) => node.querySelector(".nv-stats__label")?.textContent === label,
  );
  return card?.querySelector(".nv-stats__value")?.textContent ?? null;
}

describe("createStatsWidget", () => {
  it("muestra las seis métricas con la fixture exacta y % con type redondeado", () => {
    const { context } = makeContext();
    const handle = createStatsWidget(context);

    expect(handle.element.querySelectorAll(".nv-stats__metric")).toHaveLength(6);
    expect(valueFor(handle.element, "Total")).toBe("6");
    expect(valueFor(handle.element, "Fijados")).toBe("2");
    expect(valueFor(handle.element, "Cerrados")).toBe("2");
    expect(valueFor(handle.element, "Académicos")).toBe("1");
    expect(valueFor(handle.element, "Diarias del mes")).toBe("1");
    expect(valueFor(handle.element, "% con type")).toBe("67%");
    handle.dispose();
  });

  it("respeta metrics del config y muestra vacío si no hay ninguna seleccionada", () => {
    const { context } = makeContext();
    context.instance.config = { metrics: ["total", "pinned", "invalida"] };
    let handle = createStatsWidget(context);
    expect(
      Array.from(handle.element.querySelectorAll(".nv-stats__label")).map((n) => n.textContent),
    ).toEqual(["Total", "Fijados"]);
    handle.dispose();

    context.instance.config = { metrics: [] };
    handle = createStatsWidget(context);
    expect(handle.element.querySelectorAll(".nv-stats__metric")).toHaveLength(0);
    expect(handle.element.querySelector(".nv-stats__empty")?.textContent).toBe(
      "Sin métricas seleccionadas.",
    );
    handle.dispose();
  });

  it("permite overrides de carpeta académica y de diarias desde la config", () => {
    const { context } = makeContext();
    context.instance.config = {
      metrics: ["academic", "dailyThisMonth"],
      academicBase: "Notas",
      dailyBase: "Notas",
    };
    const handle = createStatsWidget(context);

    expect(valueFor(handle.element, "Académicos")).toBe("2");
    expect(valueFor(handle.element, "Diarias del mes")).toBe("0");
    handle.dispose();
  });

  it("el primer render es síncrono: las métricas ya están al montar", () => {
    const { context, all, layout, today } = makeContext();
    const handle = createStatsWidget(context);

    expect(all).toHaveBeenCalledTimes(1);
    expect(layout).toHaveBeenCalledTimes(1);
    expect(today).toHaveBeenCalledTimes(1);
    expect(handle.element.querySelectorAll(".nv-stats__metric")).toHaveLength(6);
    handle.dispose();
  });


  it("muestra 0% con type cuando el catálogo está vacío", () => {
    const { context } = makeContext([]);
    const handle = createStatsWidget(context);

    expect(valueFor(handle.element, "Total")).toBe("0");
    expect(valueFor(handle.element, "% con type")).toBe("0%");
    handle.dispose();
  });
});
