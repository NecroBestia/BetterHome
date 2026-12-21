// Migración de bloques Kanban legacy a `necros-tasks`. Dominio puro: sin Obsidian ni DOM.

export interface KanbanMigration {
  content: string;
  changed: boolean;
}

const LEGACY_VIEW = "99. Meta/dashboard/tasks";

function replacementBlock(projectId: string, eol: string): string {
  const body =
    projectId.trim().length > 0 ? `project_id: ${projectId.trim()}` : "view: today";
  return ["```necros-tasks", body, "```"].join(eol);
}

/**
 * Reemplaza los bloques `dataviewjs` que invocan `dv.view(".../dashboard/tasks")`
 * por un bloque `necros-tasks`. Los bloques ya migrados, los que no son el view
 * legacy y los documentos sin bloques se devuelven sin cambios.
 */
export function migrateKanbanContent(content: string, projectId: string): KanbanMigration {
  const eol = content.includes("\r\n") ? "\r\n" : "\n";
  const replacement = replacementBlock(projectId, eol);
  let changed = false;

  const migrated = content.replace(
    /```dataviewjs[ \t]*\r?\n([\s\S]*?)```/g,
    (full: string, body: string) => {
      if (!/dv\.view\s*\(/.test(body) || !body.includes(LEGACY_VIEW)) return full;
      changed = true;
      return replacement;
    },
  );

  return { content: migrated, changed };
}
