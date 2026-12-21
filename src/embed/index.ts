import type { Plugin } from "obsidian";
import type { TaskBoard } from "../application/ports";
import { mountTasksBlock } from "./tasks-block";

export { mountTasksBlock, parseTasksBlock, TasksBlockRenderChild } from "./tasks-block";
export type { ParsedTasksBlock } from "./tasks-block";

/** Registra el processor del tablero embebido, en modo solo lectura. */
export function registerTasksBlock(plugin: Plugin, board: TaskBoard): void {
  plugin.registerMarkdownCodeBlockProcessor("necros-tasks", (source, element, ctx) => {
    mountTasksBlock(board, source, element, ctx);
  });
}
