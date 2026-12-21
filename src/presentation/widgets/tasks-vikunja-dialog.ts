// Diálogo de crear/editar/eliminar tarea del tablero Vikunja.
// Extraído de tasks-vikunja.ts (issue 015): la lógica de presentación
// del formulario vive acá; el widget conserva el estado y el render.

import type { VikunjaGateway, VikunjaTaskPatch } from "../../domain/ports";
import type { VikunjaBucket, VikunjaTask } from "../../domain/policies/vikunja";
import { el } from "../ui/modal";

const PRIORITY_OPTIONS: readonly [string, string][] = [
  ["0", "Sin prioridad"],
  ["1", "Baja"],
  ["2", "Media"],
  ["3", "Alta"],
  ["4", "Urgente"],
  ["5", "Inmediata"],
];

const ORPHAN_COLUMN_TITLE = "Sin columna";

export function showDialog(dialog: HTMLDialogElement): void {
  if (typeof dialog.showModal === "function") {
    try {
      dialog.showModal();
      return;
    } catch {
      // jsdom u otros entornos sin modal nativo: se muestra igual.
    }
  }
  dialog.setAttribute("open", "");
}

export function closeDialog(dialog: HTMLDialogElement): void {
  if (typeof dialog.close === "function") {
    try {
      dialog.close();
    } catch {
      // sin close nativo
    }
  }
  dialog.removeAttribute("open");
  dialog.remove();
}

export interface TaskDialogDeps {
  vikunja: VikunjaGateway;
  projectId: string;
  buckets: readonly VikunjaBucket[];
  viewId: number | null;
  /** Recarga el tablero tras guardar/eliminar. */
  onSaved: () => void;
  /** Cierra el diálogo activo, si lo hay. */
  closeActive: () => void;
  /** Registra el diálogo abierto (null al cerrarlo). */
  trackDialog: (dialog: HTMLDialogElement | null) => void;
  /** Limpia el diálogo activo solo si es . */
  clearActive: (dialog: HTMLDialogElement) => void;
}

export function openTaskDialog(root: HTMLElement, task: VikunjaTask | null, deps: TaskDialogDeps, initialBucketId?: number): void {

  if (task === null && deps.buckets.length === 0) return;
  const { vikunja, projectId, buckets, viewId } = deps;
  deps.closeActive();

  const dialog = document.createElement("dialog");
  dialog.className = "nv-dialog";
  dialog.dataset.nvVikunjaDialog = task ? "edit" : "create";
  dialog.setAttribute("aria-modal", "true");

  const titleHeading = document.createElement("h2");
  titleHeading.textContent = task ? "Editar tarea" : "Nueva tarea";
  dialog.appendChild(titleHeading);

  const form = el("form", "nv-form");
  const field = (labelText: string, control: HTMLElement): HTMLElement => {
    const label = document.createElement("label");
    label.append(document.createTextNode(labelText), control);
    return label;
  };
  const input = (name: string, type = "text"): HTMLInputElement => {
    const control = document.createElement("input");
    control.type = type;
    control.name = name;
    control.dataset.nvVikunjaField = name;
    return control;
  };
  const select = (name: string, choices: readonly [string, string][]): HTMLSelectElement => {
    const control = document.createElement("select");
    control.name = name;
    control.dataset.nvVikunjaField = name;
    for (const [value, text] of choices) {
      const option = el("option", undefined, text);
      option.value = value;
      control.appendChild(option);
    }
    return control;
  };

  const titleInput = input("title");
  titleInput.required = true;
  titleInput.autofocus = true;
  titleInput.value = task?.title ?? "";
  form.appendChild(field("Título", titleInput));

  const description = document.createElement("textarea");
  description.name = "description";
  description.rows = 4;
  description.dataset.nvVikunjaField = "description";
  description.value = task?.description ?? "";
  form.appendChild(field("Descripción", description));

  const taskBucketId =
    task && task.bucket_id !== null && buckets.some((b) => b.id === task.bucket_id)
      ? task.bucket_id
      : null;
  const bucketChoices: [string, string][] = buckets.map((bucket) => [
    String(bucket.id),
    bucket.title,
  ]);
  // Una tarea huérfana ("Sin columna") conserva su estado si solo se edita
  // el título: el select incluye la opción vacía y no se mueve sola.
  const editingOrphan = task !== null && taskBucketId === null;
  if (editingOrphan) bucketChoices.push(["", ORPHAN_COLUMN_TITLE]);
  const bucketSelect = select("bucket", bucketChoices);
  const initialBucket = initialBucketId ?? taskBucketId ?? buckets[0]?.id;
  bucketSelect.value =
    editingOrphan && initialBucketId === undefined
      ? ""
      : initialBucket === undefined
        ? ""
        : String(initialBucket);
  form.appendChild(field("Columna", bucketSelect));

  const prioritySelect = select("priority", PRIORITY_OPTIONS);
  prioritySelect.value = String(task?.priority ?? 0);
  form.appendChild(field("Prioridad", prioritySelect));

  const dueInput = input("dueDate", "date");
  dueInput.value = task?.due_date ? task.due_date.slice(0, 10) : "";
  form.appendChild(field("Vencimiento", dueInput));

  let doneInput: HTMLInputElement | null = null;
  if (task) {
    const switchLabel = document.createElement("label");
    switchLabel.className = "nv-switch";
    switchLabel.appendChild(el("span", "nv-switch__label", "Completada"));
    doneInput = input("done", "checkbox");
    doneInput.className = "nv-switch__input";
    doneInput.setAttribute("role", "switch");
    doneInput.checked = task.done;
    const track = el("span", "nv-switch__track");
    track.setAttribute("aria-hidden", "true");
    switchLabel.append(doneInput, track);
    form.appendChild(switchLabel);
  }

  const errorEl = el("p", "nv-error");
  errorEl.setAttribute("role", "alert");
  errorEl.hidden = true;
  form.appendChild(errorEl);

  const actionsEl = el("div", "nv-actions");
  const saveButton = el("button", "nv-primary", "Guardar");
  saveButton.type = "submit";
  const cancelButton = el("button", "nv-vikunja__cancel", "Cancelar");
  cancelButton.type = "button";
  actionsEl.append(saveButton, cancelButton);

  let deleteButton: HTMLButtonElement | null = null;
  if (task) {
    deleteButton = el("button", "nv-vikunja__danger", "Eliminar");
    deleteButton.type = "button";
    actionsEl.appendChild(deleteButton);
  }
  form.appendChild(actionsEl);
  dialog.appendChild(form);
  root.appendChild(dialog);
  deps.trackDialog(dialog);

  const close = (): void => {
    deps.clearActive(dialog);
    closeDialog(dialog);
  };
  cancelButton.addEventListener("click", close);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const title = titleInput.value.trim();
    if (title === "") {
      errorEl.textContent = "El título es obligatorio.";
      errorEl.hidden = false;
      return;
    }
    const patch: VikunjaTaskPatch = {
      title,
      description: description.value.trim(),
      priority: Number(prioritySelect.value),
      dueDate: dueInput.value === "" ? null : dueInput.value,
    };
    const rawBucket = bucketSelect.value;
    const bucketId = rawBucket === "" ? null : Number(rawBucket);
    let request: Promise<void>;
    if (task) {
      const targetBucket = bucketId;
      request = (async () => {
        await vikunja.updateTask(String(task.id), {
          ...patch,
          done: doneInput?.checked ?? task.done,
        });
        if (
          viewId !== null &&
          targetBucket !== null &&
          targetBucket !== task.bucket_id
        ) {
          await vikunja.moveTask({
            projectId,
            viewId,
            taskId: String(task.id),
            bucketId: targetBucket,
          });
        }
      })();
    } else {
      if (bucketId === null) {
        errorEl.textContent = "Elegí una columna.";
        errorEl.hidden = false;
        return;
      }
      request = vikunja
        .createTask(projectId, { ...patch, title, bucketId })
        .then(() => undefined);
    }
    saveButton.disabled = true;
    void request
      .then(() => {
        close();
        deps.onSaved();
      })
      .catch((error: unknown) => {
        saveButton.disabled = false;
        errorEl.textContent = `No se pudo guardar: ${
          error instanceof Error ? error.message : String(error)
        }`;
        errorEl.hidden = false;
      });
  });

  deleteButton?.addEventListener("click", () => {
    if (!task) return;
    if (!window.confirm(`¿Eliminar la tarea “${task.title}”?`)) return;
    deleteButton!.disabled = true;
    void vikunja
      .deleteTask(String(task.id))
      .then(() => {
        close();
        deps.onSaved();
      })
      .catch((error: unknown) => {
        deleteButton!.disabled = false;
        errorEl.textContent = `No se pudo eliminar: ${
          error instanceof Error ? error.message : String(error)
        }`;
        errorEl.hidden = false;
      });
  });

  showDialog(dialog);
  titleInput.focus?.();
};
