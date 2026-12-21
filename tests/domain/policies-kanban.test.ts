import { describe, expect, it } from "vitest";
import { migrateKanbanContent } from "../../src/domain/policies/kanban";

function legacyBlock(projectId: string): string {
  return [
    "```dataviewjs",
    `await dv.view("99. Meta/dashboard/tasks", { project_id: "${projectId}", writesEnabled: false });`,
    "```",
  ].join("\n");
}

const LEGACY = `# Kanban PAIEP

${legacyBlock("paiep")}
`;

const EXPECTED = `# Kanban PAIEP

\`\`\`necros-tasks
project_id: paiep
\`\`\`
`;

describe("migrateKanbanContent", () => {
  it("reemplaza el bloque dataviewjs por necros-tasks", () => {
    const result = migrateKanbanContent(LEGACY, "paiep");
    expect(result.changed).toBe(true);
    expect(result.content).toBe(EXPECTED);
    expect(result.content).not.toContain("dataviewjs");
    expect(result.content).toContain("# Kanban PAIEP");
  });

  it("ya migrado no cambia", () => {
    const result = migrateKanbanContent(EXPECTED, "paiep");
    expect(result.changed).toBe(false);
    expect(result.content).toBe(EXPECTED);
  });

  it("sin bloque no cambia", () => {
    const content = "# Sin bloque\n\nTexto libre.\n";
    const result = migrateKanbanContent(content, "paiep");
    expect(result.changed).toBe(false);
    expect(result.content).toBe(content);
  });

  it("project_id vacío migra a la vista today", () => {
    const content = legacyBlock("");
    const result = migrateKanbanContent(content, "");
    expect(result.changed).toBe(true);
    expect(result.content).toBe("```necros-tasks\nview: today\n```");
  });

  it("no toca otros bloques dataviewjs", () => {
    const content = "```dataviewjs\ndv.list(\"notes\")\n```\n";
    const result = migrateKanbanContent(content, "paiep");
    expect(result.changed).toBe(false);
    expect(result.content).toBe(content);
  });

  it("migra todos los bloques legacy y conserva el resto", () => {
    const content = `front\n${legacyBlock("paiep")}\nmiddle\n${legacyBlock("paiep")}\nend\n`;
    const result = migrateKanbanContent(content, "paiep");
    expect(result.changed).toBe(true);
    expect(result.content.match(/```necros-tasks/g)).toHaveLength(2);
    expect(result.content).toContain("front");
    expect(result.content).toContain("middle");
    expect(result.content).toContain("end");
  });

  it("migra el bloque legacy aunque ya exista un bloque necros-tasks", () => {
    const content = `# Kanban\n\n\`\`\`necros-tasks\nproject_id: viejo\n\`\`\`\n\n${legacyBlock("paiep")}\n`;
    const result = migrateKanbanContent(content, "paiep");
    expect(result.changed).toBe(true);
    expect(result.content).not.toContain("dataviewjs");
    expect(result.content).toContain("project_id: viejo");
    expect(result.content.match(/```necros-tasks/g)).toHaveLength(2);
    expect(migrateKanbanContent(result.content, "paiep").changed).toBe(false);
  });

  it("conserva los saltos CRLF", () => {
    const content = LEGACY.replace(/\n/g, "\r\n");
    const result = migrateKanbanContent(content, "paiep");
    expect(result.changed).toBe(true);
    expect(result.content).toContain("\r\n");
    expect(result.content.replace(/\r\n/g, "")).not.toContain("\n");
  });

  it("es puro e idempotente", () => {
    expect(migrateKanbanContent(LEGACY, "paiep")).toEqual(
      migrateKanbanContent(LEGACY, "paiep"),
    );
    const once = migrateKanbanContent(LEGACY, "paiep").content;
    expect(migrateKanbanContent(once, "paiep").content).toBe(once);
  });
});
