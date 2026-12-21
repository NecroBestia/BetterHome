// Bloque embebido `necros-tasks`: parseo del source y montaje del tablero.
// Única capa que conoce Obsidian; el board se inyecta como `TaskBoard`.

import { MarkdownRenderChild } from "obsidian";
import type { MarkdownPostProcessorContext } from "obsidian";
import type {
  TaskBoard,
  TaskBoardHandle,
  TaskBoardOptions,
} from "../application/ports";
import type { TaskView } from "../domain/model";

export interface ParsedTasksBlock {
  projectId: string | null;
  view: TaskView;
}

const VIEWS: readonly TaskView[] = ["today", "project", "global"];

function isView(value: string): value is TaskView {
  return (VIEWS as readonly string[]).includes(value);
}

/**
 * Parsea las líneas `clave: valor` del bloque. `project_id` no vacío implica
 * vista `project`; sin proyecto el default es `today`; un `view` válido
 * explícito gana. Las líneas inválidas se ignoran y la última válida gana.
 */
export function parseTasksBlock(source: string): ParsedTasksBlock {
  let projectId: string | null = null;
  let explicitView: TaskView | null = null;

  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim().replace(/^["']|["']$/g, "").trim();

    if (key === "project_id") {
      if (value.length > 0) projectId = value;
      continue;
    }
    if (key === "view" && isView(value)) {
      explicitView = value;
    }
  }

  return {
    projectId,
    view: explicitView ?? (projectId ? "project" : "today"),
  };
}

/** Hijo del renderer: es dueño del handle y lo dispone al descargarse. */
export class TasksBlockRenderChild extends MarkdownRenderChild {
  constructor(
    containerEl: HTMLElement,
    private handle: TaskBoardHandle,
  ) {
    super(containerEl);
  }

  onunload(): void {
    this.handle.dispose();
  }
}

/** Monta el board en solo lectura dentro de `.necros-home` y lo cicla con el ctx. */
export function mountTasksBlock(
  board: TaskBoard,
  source: string,
  element: HTMLElement,
  ctx: MarkdownPostProcessorContext,
): TasksBlockRenderChild {
  const { projectId, view } = parseTasksBlock(source);
  const container = document.createElement("div");
  container.className = "necros-home";
  element.appendChild(container);

  const options: TaskBoardOptions = {
    container,
    projectId,
    view,
    initialView: view,
    writes: false,
    persistPreferences: false,
  };
  const handle = board.mount(options);
  const child = new TasksBlockRenderChild(container, handle);
  ctx.addChild(child);
  return child;
}
