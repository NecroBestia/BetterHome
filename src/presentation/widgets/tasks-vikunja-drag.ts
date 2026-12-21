// Drag & drop de tarjetas del tablero Vikunja (HTML5 DnD).
// Extraído de `tasks-vikunja.ts` (issue 015): el estado del arrastre y los
// handlers de tarjeta/columna viven acá; el widget conserva el render.

import type { VikunjaGateway } from "../../domain/ports";

/** Id de la tarea arrastrada, compartido entre tarjetas y columnas. */
export class DragTracker {
  private taskId: string | null = null;

  start(taskId: string): void {
    this.taskId = taskId;
  }

  end(): void {
    this.taskId = null;
  }

  /** Toma el id arrastrado y lo consume (queda en null). */
  take(): string | null {
    const taskId = this.taskId;
    this.taskId = null;
    return taskId;
  }

  clear(): void {
    this.taskId = null;
  }
}

/** Hace la tarjeta arrastrable y marca su estado visual mientras se arrastra. */
export function enableCardDrag(
  card: HTMLElement,
  taskId: string,
  tracker: DragTracker,
): void {
  card.addEventListener("dragstart", () => {
    tracker.start(taskId);
    card.dataset.dragging = "true";
  });
  card.addEventListener("dragend", () => {
    delete card.dataset.dragging;
    tracker.end();
  });
}

export interface ColumnDropDeps {
  vikunja: VikunjaGateway;
  /** Columna destino; `undefined` si no se puede mover (p. ej. huérfana). */
  bucketId: number | undefined;
  viewId: number | null;
  projectId: string | null;
  writes: boolean;
  /** Recarga el tablero tras mover. */
  onSaved: () => void;
  /** Notifica el fallo al usuario. */
  fail: (error: unknown, prefix: string) => void;
}

/** Acepta el drop en la columna y envía el movimiento a Vikunja. */
export function enableColumnDrop(
  section: HTMLElement,
  tracker: DragTracker,
  deps: ColumnDropDeps,
): void {
  section.addEventListener("dragover", (event) => {
    if (deps.bucketId === undefined) return;
    event.preventDefault();
    section.dataset.dropTarget = "true";
  });
  section.addEventListener("dragleave", () => {
    delete section.dataset.dropTarget;
  });
  section.addEventListener("drop", (event) => {
    event.preventDefault();
    delete section.dataset.dropTarget;
    const taskId = tracker.take();
    if (
      taskId === null ||
      deps.bucketId === undefined ||
      deps.viewId === null ||
      deps.projectId === null ||
      !deps.writes
    ) {
      return;
    }
    void deps.vikunja
      .moveTask({
        projectId: deps.projectId,
        viewId: deps.viewId,
        taskId,
        bucketId: deps.bucketId,
      })
      .then(() => deps.onSaved())
      .catch((error: unknown) => deps.fail(error, "No se pudo mover la tarea"));
  });
}
