import { describe, expect, it } from "vitest";
import { WIDGETS, widgetCatalog } from "../../src/presentation/widgets/registry";

describe("widget catalog", () => {
  it("tiene 10 definiciones con tipos únicos", () => {
    expect(WIDGETS).toHaveLength(10);
    const types = WIDGETS.map((widget) => widget.type);
    expect(new Set(types).size).toBe(types.length);
    expect(new Set(types)).toEqual(
      new Set(["tasks", "recent", "today", "ramos", "stats", "blocks", "week", "progress", "pinned", "photo"]),
    );
  });

  it("get devuelve la definición correspondiente", () => {
    const tasks = WIDGETS.find((widget) => widget.type === "tasks");
    expect(widgetCatalog.get("tasks")).toBe(tasks);
    expect(widgetCatalog.get("no-existe")).toBeUndefined();
  });

  it("tasks no expone un campo writes muerto (la escritura va por dispositivo)", () => {
    const tasks = widgetCatalog.get("tasks")!;
    expect(tasks.configSchema.some((field) => field.key === "writes")).toBe(false);
    expect(tasks.configSchema.map((field) => field.key)).toEqual([
      "source",
      "projectId",
      "tasksFile",
      "view",
      "initialFilter",
      "hideCompleted",
      "refreshSeconds",
    ]);
    expect(tasks.configSchema.find((field) => field.key === "tasksFile")).toMatchObject({
      type: "file",
      default: "",
      extensions: ["md"],
    });
  });

  it("fotos y notas fijadas declaran carpeta/archivos en su schema", () => {
    const photo = widgetCatalog.get("photo")!;
    expect(photo.configSchema.find((field) => field.key === "folder")).toMatchObject({
      type: "folder",
    });
    expect(photo.configSchema.find((field) => field.key === "paths")).toMatchObject({
      type: "files",
      default: [],
    });
    const pinned = widgetCatalog.get("pinned")!;
    expect(pinned.configSchema.find((field) => field.key === "paths")).toMatchObject({
      type: "files",
      default: [],
      extensions: ["md"],
    });
  });

  it("ramos, stats y week declaran overrides de carpeta con default vacío", () => {
    const ramos = widgetCatalog.get("ramos")!;
    expect(ramos.configSchema.find((field) => field.key === "base")).toMatchObject({
      type: "folder",
      default: "",
    });
    const stats = widgetCatalog.get("stats")!;
    for (const key of ["academicBase", "dailyBase"]) {
      expect(stats.configSchema.find((field) => field.key === key)).toMatchObject({
        type: "folder",
        default: "",
      });
    }
    const week = widgetCatalog.get("week")!;
    expect(week.configSchema.find((field) => field.key === "dailyBase")).toMatchObject({
      type: "folder",
      default: "",
    });
  });

  it("ramos declara separaciones por tag configurables en vez de columnas fijas", () => {
    const ramos = widgetCatalog.get("ramos")!;
    expect(ramos.configSchema.map((field) => field.key)).toEqual([
      "base",
      "scope",
      "limit",
      "semester",
      "statusFilter",
      "showColors",
      "separations",
    ]);
    expect(ramos.configSchema.find((field) => field.key === "separations")).toMatchObject({
      type: "separations",
      default: [
        { label: "Clases", tags: ["clase"] },
        { label: "Contenido", tags: [] },
      ],
    });
  });

  it("los widgets nuevos no nacen apuntando a carpetas personales", () => {
    const recent = widgetCatalog.get("recent")!;
    expect(recent.configSchema.find((field) => field.key === "base")?.default).toBe("");
    const blocks = widgetCatalog.get("blocks")!;
    expect(blocks.configSchema.find((field) => field.key === "sections")?.default).toEqual([]);
    for (const widget of WIDGETS) {
      expect(JSON.stringify(widget.configSchema)).not.toContain("07. Notas Permanentes");
      expect(JSON.stringify(widget.configSchema)).not.toContain("01.Proyectos");
    }
  });

  it("todos los tamaños default son válidos", () => {
    for (const widget of widgetCatalog.list()) {
      expect(Number.isInteger(widget.defaultSize.w)).toBe(true);
      expect(Number.isInteger(widget.defaultSize.h)).toBe(true);
      expect(widget.defaultSize.w).toBeGreaterThanOrEqual(1);
      expect(widget.defaultSize.w).toBeLessThanOrEqual(12);
      expect(widget.defaultSize.h).toBeGreaterThanOrEqual(1);
      expect(widget.name.length).toBeGreaterThan(0);
      expect(widget.icon.length).toBeGreaterThan(0);
    }
  });
});
