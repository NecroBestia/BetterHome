import { describe, expect, it } from "vitest";
import {
  parseDailyTasks,
  selectWeekGroups,
  weekDaysFor,
  type DailyPage,
} from "../../src/domain/policies/week";

function dailyPage(day: string, content: string, extra: Record<string, unknown> = {}): DailyPage {
  return {
    path: `00. Diarias/${day}.md`,
    basename: day,
    name: `${day}.md`,
    folder: "00. Diarias",
    mtime: 1,
    tags: [],
    frontmatter: { date: day, type: "daily" },
    day,
    content,
    ...extra,
  };
}

describe("parseDailyTasks", () => {
  it("parsea tareas pendientes y hechas", () => {
    const content = [
      "# Diaria",
      "- [ ] Primera [[Nota]]",
      "- [x] Segunda",
      "- [X] Tercera",
      "  - [ ] Cuarta con `code`",
      "texto plano",
      "- [ ]   Quinta",
    ].join("\n");

    expect(parseDailyTasks(content)).toEqual([
      { text: "Primera [[Nota]]", done: false },
      { text: "Segunda", done: true },
      { text: "Tercera", done: true },
      { text: "Cuarta con `code`", done: false },
      { text: "Quinta", done: false },
    ]);
  });

  it("devuelve una lista vacía cuando no hay checkboxes", () => {
    expect(parseDailyTasks("# Sin tareas\n\ntexto\n")).toEqual([]);
    expect(parseDailyTasks("")).toEqual([]);
  });
});

describe("selectWeekGroups", () => {
  const pages = [
    dailyPage(
      "2026-12-07",
      ["- [ ] Lunes A", "- [x] Lunes hecha", "- [ ] Lunes B"].join("\n"),
    ),
    dailyPage("2026-12-09", "- [ ] Miércoles"),
    dailyPage("2026-12-13", "- [x] Domingo hecha"),
    dailyPage("2026-12-06", "- [ ] Domingo anterior"),
    dailyPage("2026-12-14", "- [ ] Lunes siguiente"),
    dailyPage("no-es-fecha", "- [ ] Inválida"),
  ];

  it("va de lunes a domingo de la semana de today y solo incluye pendientes", () => {
    const groups = selectWeekGroups(pages, "2026-12-13");
    expect(groups).toEqual([
      {
        day: "2026-12-07",
        tasks: [
          { text: "Lunes A", done: false },
          { text: "Lunes B", done: false },
        ],
      },
      {
        day: "2026-12-09",
        tasks: [{ text: "Miércoles", done: false }],
      },
    ]);
  });

  it("omite días vencidos fuera de la semana cuando includeOverdue es false", () => {
    const groups = selectWeekGroups(pages, "2026-12-13", false);
    expect(groups.map((group) => group.day)).toEqual(["2026-12-07", "2026-12-09"]);
  });

  it("incluye pendientes vencidos anteriores a hoy cuando includeOverdue es true", () => {
    const groups = selectWeekGroups(pages, "2026-12-13", true);
    expect(groups.map((group) => group.day)).toEqual([
      "2026-12-06",
      "2026-12-07",
      "2026-12-09",
    ]);
  });

  it("includeOverdue no agrega días futuros fuera de la semana", () => {
    const groups = selectWeekGroups(pages, "2026-12-13", true);
    expect(groups.some((group) => group.day === "2026-12-14")).toBe(false);
  });

  it("acepta any día de la semana como today", () => {
    expect(selectWeekGroups(pages, "2026-12-07").map((group) => group.day)).toEqual([
      "2026-12-07",
      "2026-12-09",
    ]);
  });

  it("omite días sin pendientes y devuelve [] si no hay tareas", () => {
    expect(selectWeekGroups([dailyPage("2026-12-08", "- [x] Hecha")], "2026-12-08")).toEqual(
      [],
    );
  });

  it("ignora fechas inválidas y un today inválido", () => {
    const onlyInvalid = [dailyPage("2026-13-99", "- [ ] Rota")];
    expect(selectWeekGroups(onlyInvalid, "2026-12-13")).toEqual([]);
    expect(selectWeekGroups(pages, "fecha-invalida")).toEqual([]);
  });

  it("lee el contenido desde frontmatter.content como alternativa", () => {
    const viaFrontmatter: DailyPage = dailyPage("2026-12-10", "");
    viaFrontmatter.content = undefined;
    viaFrontmatter.frontmatter = { content: "- [ ] Desde frontmatter" };

    expect(selectWeekGroups([viaFrontmatter], "2026-12-10")).toEqual([
      {
        day: "2026-12-10",
        tasks: [{ text: "Desde frontmatter", done: false }],
      },
    ]);
  });

  it("weekDaysFor respeta inicio de semana y exclusión de fin de semana", () => {
    expect(weekDaysFor("2026-12-13")).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
      "2026-12-12",
      "2026-12-13",
    ]);
    expect(weekDaysFor("2026-12-13", { weekStart: "sunday" })).toEqual([
      "2026-12-13",
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
    ]);
    expect(weekDaysFor("2026-12-13", { includeWeekend: false })).toEqual([
      "2026-12-07",
      "2026-12-08",
      "2026-12-09",
      "2026-12-10",
      "2026-12-11",
    ]);
    expect(selectWeekGroups(pages, "2026-12-13", false, { weekStart: "sunday" })).toEqual([
      {
        day: "2026-12-14",
        tasks: [{ text: "Lunes siguiente", done: false }],
      },
    ]);
  });
});
