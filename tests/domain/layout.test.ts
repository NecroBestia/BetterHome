import { describe, expect, it } from "vitest";
import {
  DEFAULT_GRID,
  EMPTY_LAYOUT,
  validateLayout,
} from "../../src/domain/layout";
import type { ProjectRecord, RamoStatus } from "../../src/domain/model";

const EXPECTED_PATHS = {
  daily: "00. Diarias",
  projects: "01.Proyectos",
  areas: "02. Areas",
  personal: "02. Areas/Personal",
  academic: "02. Areas/Academico/ingeniería",
  resources: "03. Recursos",
  workshops: "04. Archivos",
  fugaces: "05. Notas Fugaces",
  literature: "06. Notas de Literatura",
  permanents: "07. Notas Permanentes",
  meta: "99. Meta",
  templates: "99. Meta/templates",
  tasks: "99. Meta/tasks",
};

const EXPECTED_HEURISTICS = {
  clase_folder_names: ["Clases", "clases"],
  clase_filename_prefix: "Clase ",
  semestre_pattern: "^Semestre \\d+$",
  folder_number_prefix_pattern: "^\\d+[\\.\\s]+\\s*",
};

const EXPECTED_PROJECTS: ProjectRecord[] = [];

const EXPECTED_RAMOS: {
  pinned: string[];
  status: Record<string, RamoStatus>;
  manual: never[];
} = {
  pinned: [],
  status: {},
  manual: [],
};

describe("EMPTY_LAYOUT", () => {
  it("usa defaults neutros: sin proyectos, ramos ni widgets precargados", () => {
    expect(EMPTY_LAYOUT.version).toBe(1);
    expect(EMPTY_LAYOUT.grid).toEqual(DEFAULT_GRID);
    expect(DEFAULT_GRID).toEqual({ columns: 12, rowHeight: 80, gap: 16 });
    expect(EMPTY_LAYOUT.widgets).toEqual([]);
    expect(EMPTY_LAYOUT.paths).toEqual(EXPECTED_PATHS);
    expect(EMPTY_LAYOUT.heuristics).toEqual(EXPECTED_HEURISTICS);
    expect(EMPTY_LAYOUT.exclusions).toEqual({ tags: ["archive"] });
    expect(EMPTY_LAYOUT.projects).toEqual([]);
    expect(EMPTY_LAYOUT.ramos).toEqual(EXPECTED_RAMOS);
    expect(EMPTY_LAYOUT.props.type).toBe("type");
  });
});

describe("validateLayout", () => {
  it("acepta un layout mínimo y completa los defaults del vault", () => {
    const result = validateLayout({ version: 1 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.grid).toEqual(DEFAULT_GRID);
    expect(result.layout.widgets).toEqual([]);
    expect(result.layout.paths).toEqual(EXPECTED_PATHS);
    expect(result.layout.heuristics).toEqual(EXPECTED_HEURISTICS);
    expect(result.layout.exclusions).toEqual({ tags: ["archive"] });
    expect(result.layout.projects).toEqual(EXPECTED_PROJECTS);
    expect(result.layout.ramos).toEqual(EXPECTED_RAMOS);
  });

  it("no comparte referencias mutables entre validaciones", () => {
    const first = validateLayout({ version: 1 });
    const second = validateLayout({ version: 1 });
    if (!first.ok || !second.ok) throw new Error("layout inválido");
    first.layout.projects.push({
      project_id: "demo",
      title: "Demo",
      root: "99. Meta/tasks/projects/demo",
      tasks_path: "99. Meta/tasks/projects/demo/Tasks.md",
      kanban_path: "99. Meta/tasks/projects/demo/Kanban.md",
    });
    first.layout.ramos.pinned.push("OTRO");
    first.layout.exclusions.tags.push("otro");
    expect(second.layout.projects).toEqual(EXPECTED_PROJECTS);
    expect(second.layout.ramos).toEqual(EXPECTED_RAMOS);
    expect(second.layout.exclusions).toEqual({ tags: ["archive"] });
    expect(EMPTY_LAYOUT.projects).toEqual(EXPECTED_PROJECTS);
  });

  it("acepta un layout con un widget válido", () => {
    const result = validateLayout({
      version: 1,
      widgets: [
        { id: "w-1", type: "stats", x: 0, y: 0, w: 6, h: 3, config: {} },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.widgets).toHaveLength(1);
    expect(result.layout.widgets[0]?.type).toBe("stats");
  });

  it("preserva appearance válida y descarta campos inválidos o vacíos", () => {
    const valid = validateLayout({
      version: 1,
      widgets: [
        {
          id: "w-1",
          type: "stats",
          x: 0,
          y: 0,
          w: 6,
          h: 3,
          config: {},
          appearance: { showHeader: false, density: "compact", accent: "#ff8800", icon: "gauge" },
        },
      ],
    });
    expect(valid.ok).toBe(true);
    if (!valid.ok) return;
    expect(valid.layout.widgets[0]?.appearance).toEqual({
      showHeader: false,
      density: "compact",
      accent: "#ff8800",
      icon: "gauge",
    });

    const invalid = validateLayout({
      version: 1,
      widgets: [
        {
          id: "w-1",
          type: "stats",
          x: 0,
          y: 0,
          w: 6,
          h: 3,
          config: {},
          appearance: { density: "tiny", accent: "rojo", showHeader: "sí", icon: "" },
        },
      ],
    });
    expect(invalid.ok).toBe(true);
    if (!invalid.ok) return;
    expect(invalid.layout.widgets[0]).not.toHaveProperty("appearance");
  });

  it("rechaza widgets que no son array", () => {
    const result = validateLayout({ widgets: {} });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/widgets/i);
  });

  it("rechaza coordenadas x/y/w/h fuera de rango", () => {
    const base = { id: "w-1", type: "stats", x: 0, y: 0, w: 6, h: 3, config: {} };
    const outOfRange = [
      { ...base, x: 12 },
      { ...base, x: -1 },
      { ...base, y: -1 },
      { ...base, w: 0 },
      { ...base, w: 13 },
      { ...base, h: 0 },
    ];
    for (const widget of outOfRange) {
      expect(validateLayout({ widgets: [widget] }).ok, JSON.stringify(widget)).toBe(false);
    }
  });

  it("rechaza widgets sin id o sin type", () => {
    const base = { x: 0, y: 0, w: 6, h: 3, config: {} };
    expect(validateLayout({ widgets: [{ ...base, type: "stats" }] }).ok).toBe(false);
    expect(validateLayout({ widgets: [{ ...base, id: "w-1" }] }).ok).toBe(false);
  });

  it("rechaza una versión distinta de 1", () => {
    const result = validateLayout({ version: 2 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/version/i);
  });

  it("preserva widgets de tipos desconocidos", () => {
    const result = validateLayout({
      widgets: [
        {
          id: "w-x",
          type: "otro-tipo-futuro",
          x: 6,
          y: 0,
          w: 6,
          h: 3,
          title: "Legacy",
          config: { foo: "bar" },
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.widgets[0]?.type).toBe("otro-tipo-futuro");
    expect(result.layout.widgets[0]?.title).toBe("Legacy");
    expect(result.layout.widgets[0]?.config).toEqual({ foo: "bar" });
  });

  it("rechaza un widget que excede las columnas por x + w", () => {
    expect(
      validateLayout({
        widgets: [{ id: "w-1", type: "stats", x: 8, y: 0, w: 6, h: 3, config: {} }],
      }).ok,
    ).toBe(false);
  });

  it("rechaza ids de widget duplicados", () => {
    const widget = { id: "w-1", type: "stats", x: 0, y: 0, w: 6, h: 3, config: {} };
    expect(validateLayout({ widgets: [widget, { ...widget, x: 6 }] }).ok).toBe(false);
  });

  it("rechaza projects incompletos o con paths fuera de root", () => {
    const base: ProjectRecord = {
      project_id: "demo",
      title: "Demo",
      root: "99. Meta/tasks/projects/Demo",
      tasks_path: "99. Meta/tasks/projects/Demo/Tasks.md",
      kanban_path: "99. Meta/tasks/projects/Demo/Kanban.md",
    };
    expect(validateLayout({ projects: [{ project_id: "demo" }] }).ok).toBe(false);
    expect(
      validateLayout({ projects: [{ ...base, tasks_path: "Otro/Tasks.md" }] }).ok,
    ).toBe(false);
    expect(
      validateLayout({ projects: [{ ...base, kanban_path: "SinExtension" }] }).ok,
    ).toBe(false);
  });

  it("preserva projects con snake_case del runtime", () => {
    const project: ProjectRecord = {
      project_id: "demo",
      title: "Demo",
      root: "99. Meta/tasks/projects/Demo",
      tasks_path: "99. Meta/tasks/projects/Demo/Tasks.md",
      kanban_path: "99. Meta/tasks/projects/Demo/Kanban.md",
    };
    const result = validateLayout({ projects: [project] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.projects).toEqual([project]);
  });

  it("normaliza y descarta colores inválidos de ramos", () => {
    const result = validateLayout({
      ...EMPTY_LAYOUT,
      ramos: {
        ...EMPTY_LAYOUT.ramos,
        colors: {
          "Cálculo I": "#AbCdEf",
          "Ramo Malo": "red",
          Otra: 123,
        },
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.ramos.colors).toEqual({ "Cálculo I": "#abcdef" });
  });

  it("mergea ramos sin inyectar statuses personales y descarta los inválidos", () => {
    const result = validateLayout({
      ramos: { pinned: ["X"], status: { X: "pausado", Malo: "invalido" } },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.ramos.pinned).toEqual(["X"]);
    expect(result.layout.ramos.status).toEqual({ X: "pausado" });
    expect(result.layout.ramos.status.Malo).toBeUndefined();
  });

  it("parsea ramos manuales y descarta entradas inválidas o duplicadas", () => {
    const result = validateLayout({
      ramos: {
        manual: [
          { ramo: " Física II ", semestre: "Semestre 2", folders: ["/Notas/Fisica/", "Notas/Fisica", 42] },
          { ramo: "Física II", semestre: "Semestre 2", folders: ["Otra"] },
          { ramo: "", semestre: "Semestre 1" },
          { ramo: "Sin semestre" },
          "no-objeto",
        ],
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.ramos.manual).toEqual([
      { ramo: "Física II", semestre: "Semestre 2", folders: ["Notas/Fisica"] },
    ]);
  });

  it("preserva campos desconocidos del layout, widgets y proyectos sin compartir referencias", () => {
    const raw = {
      version: 1,
      futureFlag: true,
      futureConfig: { nested: [1, 2, 3] },
      widgets: [
        {
          id: "w-1",
          type: "blocks",
          x: 0,
          y: 0,
          w: 6,
          h: 3,
          title: "Bloques",
          extraWidget: "conservar",
          config: {
            sections: [{ title: "Clases", bases: ["02. Areas"], limit: 8 }],
          },
        },
      ],
      paths: { daily: "Diarias", pathExtra: "conservar" },
      projects: [
        {
          project_id: "demo",
          title: "Demo",
          root: "99. Meta/tasks/projects/Demo",
          tasks_path: "99. Meta/tasks/projects/Demo/Tasks.md",
          kanban_path: "99. Meta/tasks/projects/Demo/Kanban.md",
          projectExtra: { color: "rojo" },
        },
      ],
    };
    const result = validateLayout(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const layout = result.layout as unknown as Record<string, unknown>;
    expect(layout.futureFlag).toBe(true);
    expect(layout.futureConfig).toEqual({ nested: [1, 2, 3] });
    expect(layout.futureConfig).not.toBe(raw.futureConfig);

    const widget = result.layout.widgets[0] as unknown as Record<string, unknown>;
    expect(widget.extraWidget).toBe("conservar");
    const widgetConfig = widget.config as typeof raw.widgets[0]["config"];
    expect(widgetConfig).toEqual(raw.widgets[0]!.config);
    expect(widgetConfig.sections).not.toBe(raw.widgets[0]!.config.sections);
    expect(widgetConfig.sections[0]).not.toBe(raw.widgets[0]!.config.sections[0]);
    widgetConfig.sections[0]!.title = "MUTADO";
    widgetConfig.sections.push({ title: "Otra", bases: [], limit: 1 });
    expect(raw.widgets[0]!.config.sections).toHaveLength(1);
    expect(raw.widgets[0]!.config.sections[0]!.title).toBe("Clases");

    expect(result.layout.paths).toEqual({
      ...EXPECTED_PATHS,
      daily: "Diarias",
      pathExtra: "conservar",
    } as never);

    const project = result.layout.projects[0] as unknown as Record<string, unknown>;
    expect(project.projectExtra).toEqual({ color: "rojo" });
    expect(project.projectExtra).not.toBe(raw.projects[0]!.projectExtra);
  });

  it("descarta title no textual en widgets y conserva el resto de campos", () => {
    const result = validateLayout({
      widgets: [
        {
          id: "w-1",
          type: "stats",
          x: 0,
          y: 0,
          w: 6,
          h: 3,
          title: 123,
          extraWidget: "ok",
          config: {},
        },
      ],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const widget = result.layout.widgets[0] as unknown as Record<string, unknown>;
    expect("title" in widget).toBe(false);
    expect(widget.extraWidget).toBe("ok");
  });

  it("rechaza roots absolutos, backslashes y segmentos inválidos", () => {
    const base: ProjectRecord = {
      project_id: "demo",
      title: "Demo",
      root: "99. Meta/tasks/projects/Demo",
      tasks_path: "99. Meta/tasks/projects/Demo/Tasks.md",
      kanban_path: "99. Meta/tasks/projects/Demo/Kanban.md",
    };
    const badRoots = [
      "/",
      "/99. Meta/tasks/projects/Demo",
      "///",
      "..",
      ".",
      "a/../b",
      "a/./b",
      "a//b",
      "a\\b",
    ];
    for (const root of badRoots) {
      const project = { ...base, root };
      expect(validateLayout({ projects: [project] }).ok, `root=${root}`).toBe(false);
    }
    const badPaths = [
      `${base.root}/.md`,
      `${base.root}/sub/../Tasks.md`,
      `${base.root}/./Tasks.md`,
      `${base.root}//Tasks.md`,
      `${base.root}/sub\\Tasks.md`,
      `/${base.root}/Tasks.md`,
      "99. Meta/tasks/projects/Demo2/Tasks.md",
      "Otro/Tasks.md",
    ];
    for (const path of badPaths) {
      expect(
        validateLayout({ projects: [{ ...base, tasks_path: path }] }).ok,
        `tasks_path=${path}`,
      ).toBe(false);
      expect(
        validateLayout({ projects: [{ ...base, kanban_path: path }] }).ok,
        `kanban_path=${path}`,
      ).toBe(false);
    }
    expect(
      validateLayout({ projects: [{ ...base, kanban_path: `${base.root}/.md` }] }).ok,
    ).toBe(false);
  });

  it("rechaza project_id duplicados en el layout", () => {
    const first: ProjectRecord = {
      project_id: "demo",
      title: "Demo",
      root: "99. Meta/tasks/projects/Demo",
      tasks_path: "99. Meta/tasks/projects/Demo/Tasks.md",
      kanban_path: "99. Meta/tasks/projects/Demo/Kanban.md",
    };
    const second: ProjectRecord = {
      project_id: "demo",
      title: "Demo 2",
      root: "99. Meta/tasks/projects/Demo2",
      tasks_path: "99. Meta/tasks/projects/Demo2/Tasks.md",
      kanban_path: "99. Meta/tasks/projects/Demo2/Kanban.md",
    };
    const result = validateLayout({ projects: [first, second] });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/duplicado/i);
  });

  it("normaliza slashes finales del root y acepta rutas con espacios y acentos", () => {
    const root = "99. Meta/tasks/projects/Teoría de la Computación";
    const project: ProjectRecord = {
      project_id: "teoria",
      title: "Teoría de la Computación",
      root: `${root}///`,
      tasks_path: `${root}/Tareas del Ramo.md`,
      kanban_path: `${root}/Kanban ñ.md`,
    };
    const result = validateLayout({ projects: [project] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.layout.projects[0]).toEqual({ ...project, root });
  });
});
