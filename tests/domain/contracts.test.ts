// Contratos de datos: las firmas se verifican en tiempo de compilación con
// `npm run typecheck`; los assertions runtime comprueban las implementaciones fake.

import { describe, expect, it } from "vitest";
import type { TaskBoardOptions } from "../../src/application/ports";
import type {
  BlockSection,
  ConfigField,
  PageRef,
  ProjectRecord,
  RamoCard,
  TaskColumn,
  TaskDiagnostic,
  TaskRow,
  VaultPage,
} from "../../src/domain/model";
import type {
  Clock,
  DailyNotes,
  DailyNotesGateway,
  DeepPartial,
  PageCatalog,
  WorkspaceGateway,
} from "../../src/domain/ports";

const page: VaultPage = {
  path: "a/B.md",
  basename: "B",
  name: "B.md",
  folder: "a",
  mtime: 1,
  tags: [],
  frontmatter: {},
  day: "2026-12-13",
};

const ref: PageRef = { path: "a/B.md", name: "B" };

const card: RamoCard = {
  ramo: "X",
  semestre: "Semestre 1",
  status: "activo",
  pinned: false,
  groups: [{ label: "Clases", tags: ["clase"], pages: [ref] }],
  pages: [ref],
  mtime: 2,
};

const project: ProjectRecord = {
  project_id: "x",
  title: "X",
  root: "99. Meta/tasks/projects/X",
  tasks_path: "99. Meta/tasks/projects/X/Tasks.md",
  kanban_path: "99. Meta/tasks/projects/X/Kanban.md",
};

const diagnostic: TaskDiagnostic = {
  code: "INVALID_TASK_STATUS",
  source_path: "a.md",
  line: 3,
  message: "mal",
};

const minimalDiagnostic: TaskDiagnostic = { code: "MISSING" };

const row: TaskRow = {
  task_id: "t1",
  project_id: "x",
  title: "Tarea",
  task_status: "To do",
  priority: "medium",
  scheduled: null,
  deadline: "2026-12-20",
  completed: null,
};

const locatedRow: TaskRow = { ...row, path: "a.md", line: 7 };
const column: TaskColumn = { status: "To do", label: "Por hacer", rows: [row] };

const section: BlockSection = {
  title: "Clases",
  bases: ["02. Areas/Academico/ingeniería"],
  limit: 8,
};

const jsonField: ConfigField = {
  key: "raw",
  label: "Crudo",
  type: "json",
  default: { a: 1 },
};

const separationsField: ConfigField = {
  key: "separations",
  label: "Separaciones por tag",
  type: "separations",
  default: [{ label: "Clases", tags: ["clase"] }],
};

const clock: Clock = {
  today: () => "2026-12-13",
  now: () => new Date("2026-12-13T00:00:00Z"),
};

const daily: DailyNotes = {
  todayDay: () => "2026-12-13",
  todayPath: () => "00. Diarias/2026-12-13.md",
  ensure: async (day) => `00. Diarias/${day}.md`,
  openToday: async () => {},
};

const gateway: DailyNotesGateway = {
  todayPath: () => "00. Diarias/2026-12-13.md",
  ensure: async (day) => `00. Diarias/${day}.md`,
  open: async () => {},
};

const catalog: PageCatalog = {
  all: () => [],
  byPath: () => undefined,
  inFolder: () => [],
  groupByFirstSegment: () => new Map<string, VaultPage[]>(),
  subscribe: () => () => {},
  dispose: () => {},
};

const workspace: WorkspaceGateway = {
  openFile: async () => {},
  openPaths: () => ["a.md"],
  onFileOpen: () => () => {},
};

const boardOptions: TaskBoardOptions = {
  container: document.createElement("div"),
  view: "today",
  writes: false,
  projectId: null,
};

describe("contratos congelados de model", () => {
  it("VaultPage usa basename y PageRef usa name", () => {
    expect(page.basename).toBe("B");
    expect(ref).toEqual({ path: "a/B.md", name: "B" });
  });

  it("RamoCard usa ramo/semestre/groups con separaciones por tag", () => {
    expect(card.ramo).toBe("X");
    expect(card.semestre).toBe("Semestre 1");
    expect(card.groups).toEqual([{ label: "Clases", tags: ["clase"], pages: [ref] }]);
  });

  it("ProjectRecord usa snake_case del runtime", () => {
    expect(project.project_id).toBe("x");
    expect(project.tasks_path).toBe("99. Meta/tasks/projects/X/Tasks.md");
    expect(project.kanban_path).toBe("99. Meta/tasks/projects/X/Kanban.md");
  });

  it("TaskDiagnostic usa source_path/line opcionales", () => {
    expect(diagnostic.source_path).toBe("a.md");
    expect(diagnostic.line).toBe(3);
    expect(minimalDiagnostic).toEqual({ code: "MISSING" });
  });

  it("TaskRow usa los campos del runtime y TaskColumn usa rows", () => {
    expect(row.task_id).toBe("t1");
    expect(row.task_status).toBe("To do");
    expect(row.completed).toBe(null);
    expect(locatedRow.line).toBe(7);
    expect(column.rows).toEqual([row]);
  });

  it("BlockSection declara título, bases y límite", () => {
    expect(section.title).toBe("Clases");
    expect(section.bases).toEqual(["02. Areas/Academico/ingeniería"]);
    expect(section.limit).toBe(8);
  });

  it("ConfigField admite la variante json", () => {
    expect(jsonField.key).toBe("raw");
    expect(jsonField.type).toBe("json");
    expect(jsonField.default).toEqual({ a: 1 });
  });

  it("ConfigField admite la variante separations", () => {
    expect(separationsField.type).toBe("separations");
    expect(separationsField.default).toEqual([{ label: "Clases", tags: ["clase"] }]);
  });
});

// Contratos de puertos: las asignaciones tipadas de arriba se verifican en
// tiempo de compilación (`tsc --noEmit`). Las assertions de tipos siguientes
// fijan las firmas sin probar literales locales en runtime (eso no probaría nada).
type AssertAssignable<To, From extends To> = From;

type _ClockContract = AssertAssignable<Clock, typeof clock>;
type _DailyNotesContract = AssertAssignable<DailyNotes, typeof daily>;
type _DailyNotesGatewayContract = AssertAssignable<DailyNotesGateway, typeof gateway>;
type _PageCatalogContract = AssertAssignable<PageCatalog, typeof catalog>;
type _WorkspaceGatewayContract = AssertAssignable<WorkspaceGateway, typeof workspace>;
type _TaskBoardOptionsContract = AssertAssignable<TaskBoardOptions, typeof boardOptions>;

// DeepPartial permite `null` en campos objeto para restablecer defaults, y
// mantiene la semántica de reemplazo de arrays.
type SettingsPatch = DeepPartial<{ daily: { folder: string }; recents: string[] }>;
type _DeepPartialNullReset = AssertAssignable<SettingsPatch, { daily: null }>;
type _DeepPartialArrayReplace = AssertAssignable<SettingsPatch, { recents: string[] }>;
