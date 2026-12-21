// Servicio de tareas: fachada pura sobre `TaskRuntime`. No conoce el bundle
// vendorizado, Obsidian ni el DOM; solo decide la key de preferencias.

import type {
  TaskBoard,
  TaskBoardHandle,
  TaskBoardOptions,
  TaskRuntime,
} from "./ports";
import type { TaskDiagnostic } from "../domain/model";

const PREFERENCES_PREFIX = "necros-tasks:";

export class TaskService implements TaskBoard {
  constructor(private readonly runtime: TaskRuntime) {}

  mount(options: TaskBoardOptions): TaskBoardHandle {
    const preferencesKey =
      options.preferencesKey ?? `${PREFERENCES_PREFIX}${options.projectId || "global"}`;
    return this.runtime.createBoard({ ...options, preferencesKey });
  }

  diagnostics(): TaskDiagnostic[] {
    return this.runtime.diagnostics();
  }

  refresh(): void {
    this.runtime.refresh();
  }

  dispose(): void {
    this.runtime.dispose();
  }
}
