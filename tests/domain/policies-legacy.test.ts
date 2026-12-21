import { describe, expect, it } from "vitest";
import { parseLegacyConfig } from "../../src/domain/policies/legacy";

const SCHEMA_MD = `---
schema_version: 1
paths:
  academic: 02. Areas/Academico/ingeniería
  meta: 99. Meta
props:
  ramo: ramo
  semestre: semestre
types:
  clase: clase
heuristics:
  clase_folder_names:
    - Clases
    - clases
  clase_filename_prefix: "Clase "
exclusions:
  tags:
    - archive
---

# Schema
`;

const RAMOS_MD = `---
pinnedRamos:
  - Paradigmas Programacion
  - Teoria Computacion
ramoStatus:
  Calculo I: completado
  Algebra I: pausado
---

# Estado de ramos
`;

const DASHBOARD_MD = `---
pinnedRamos: []
ramoStatus: {}
---

# Config del dashboard
`;

const UI_MD = `---
closedSections:
  archivado: true
---

# Preferencias de UI
`;

const PROJECTS_MD = `---
projects:
  - project_id: paiep
    title: PAIEP
    root: 99. Meta/tasks/projects/paiep
    tasks_path: 99. Meta/tasks/projects/paiep/Tasks.md
    kanban_path: 99. Meta/tasks/projects/paiep/Kanban.md
  - project_id: up
    title: UP
    root: 99. Meta/tasks/projects/up
    tasks_path: 99. Meta/tasks/projects/up/Tasks.md
    kanban_path: 99. Meta/tasks/projects/up/Kanban.md
---

# Proyectos
`;

function allFiles() {
  return {
    "99. Meta/schema.md": SCHEMA_MD,
    "99. Meta/config/ramos.md": RAMOS_MD,
    "99. Meta/config/dashboard.md": DASHBOARD_MD,
    "99. Meta/config/ui.md": UI_MD,
    "99. Meta/config/projects.md": PROJECTS_MD,
  };
}

describe("parseLegacyConfig", () => {
  it("mapea schema, ramos, ui, dashboard y projects", () => {
    const cfg = parseLegacyConfig(allFiles());
    expect(cfg.schema).toMatchObject({ schema_version: 1 });
    const paths = cfg.schema!.paths as Record<string, unknown>;
    expect(paths.academic).toBe("02. Areas/Academico/ingeniería");
    expect((cfg.ramos!.pinnedRamos as string[])).toEqual([
      "Paradigmas Programacion",
      "Teoria Computacion",
    ]);
    expect((cfg.ramos!.ramoStatus as Record<string, unknown>)["Calculo I"]).toBe(
      "completado",
    );
    expect((cfg.ui!.closedSections as Record<string, unknown>).archivado).toBe(true);
    const projects = cfg.projects!.projects as Record<string, unknown>[];
    expect(projects).toHaveLength(2);
    expect(projects[0]).toMatchObject({
      project_id: "paiep",
      title: "PAIEP",
      kanban_path: "99. Meta/tasks/projects/paiep/Kanban.md",
    });
    expect(cfg.dashboard).toEqual({ pinnedRamos: [], ramoStatus: {} });
    expect(cfg.warnings).toEqual([]);
  });

  it("prefiere ramos.md sobre dashboard.md", () => {
    const cfg = parseLegacyConfig({
      "config/dashboard.md": DASHBOARD_MD,
      "config/ramos.md": RAMOS_MD,
    });
    expect(cfg.ramos!.pinnedRamos).toEqual([
      "Paradigmas Programacion",
      "Teoria Computacion",
    ]);
    expect(cfg.dashboard).toEqual({ pinnedRamos: [], ramoStatus: {} });
  });

  it("usa dashboard.md como fallback y avisa", () => {
    const cfg = parseLegacyConfig({
      "schema.md": SCHEMA_MD,
      "config/dashboard.md": DASHBOARD_MD,
      "config/ui.md": UI_MD,
      "config/projects.md": PROJECTS_MD,
    });
    expect(cfg.ramos).toEqual({ pinnedRamos: [], ramoStatus: {} });
    expect(cfg.warnings.join("\n")).toMatch(/falta config\/ramos\.md/);
    expect(cfg.warnings.join("\n")).toMatch(/fallback/);
  });

  it("avisa por cada archivo faltante sin lanzar", () => {
    const cfg = parseLegacyConfig({});
    expect(cfg.schema).toBeNull();
    expect(cfg.ramos).toBeNull();
    expect(cfg.dashboard).toBeNull();
    expect(cfg.ui).toBeNull();
    expect(cfg.projects).toBeNull();
    expect(cfg.warnings).toHaveLength(5);
    const warnings = cfg.warnings.join("\n");
    for (const name of [
      "schema.md",
      "ramos.md",
      "dashboard.md",
      "ui.md",
      "projects.md",
    ]) {
      expect(warnings).toContain(name);
    }
  });

  it("es idempotente", () => {
    const files = allFiles();
    expect(parseLegacyConfig(files)).toEqual(parseLegacyConfig(files));
  });

  it("acepta frontmatter ya parseado", () => {
    const cfg = parseLegacyConfig({
      "schema.md": { paths: { academic: "A" } },
      "config/ramos.md": { pinnedRamos: ["X"] },
    });
    expect((cfg.schema!.paths as Record<string, unknown>).academic).toBe("A");
    expect(cfg.ramos!.pinnedRamos).toEqual(["X"]);
  });
});
