// Diálogo de alta de proyecto declarable: carpeta, archivo de tareas y
// archivo Kanban con pickers del vault. Se usa desde el tablero de tareas.

import type { ProjectRecord } from "../../domain/model";
import { suggestProjectPaths } from "../../domain/policies/projects";
import type { VaultEntry } from "../../domain/ports";
import { el } from "../ui/modal";
import { createProjectColorField } from "../ui/project-color-field";
import { createVaultPicker } from "./pickers/folder-picker";

export interface ProjectCreateDialogOptions {
  container: HTMLElement;
  entries: readonly VaultEntry[];
  /** Registro actual: si la carpeta ya está ocupada, sugiere una subcarpeta. */
  projects?: readonly ProjectRecord[];
  createProject: (input: {
    title: string;
    root: string;
    tasks_path?: string;
    kanban_path?: string;
    color?: string | null;
  }) => Promise<ProjectRecord>;
  onCreated: (project: ProjectRecord) => void;
  /** Se llama al cerrar (creado, cancelado o Escape) para limpiar el handle. */
  onClose?: () => void;
}

export function openProjectCreateDialog(
  options: ProjectCreateDialogOptions,
): { close(): void } {
  let closed = false;
  let busy = false;

  const dialog = document.createElement("dialog");
  dialog.className = "nv-dialog nv-project-dialog";
  const heading = document.createElement("h2");
  heading.textContent = "Agregar proyecto";
  const form = el("form", "nv-form");

  const textField = (
    name: string,
    labelText: string,
    placeholder: string,
  ): HTMLInputElement => {
    const label = el("label", undefined, labelText);
    const input = el("input");
    input.type = "text";
    input.name = name;
    input.placeholder = placeholder;
    input.dataset.nvField = name;
    label.append(input);
    form.append(label);
    return input;
  };

  const pathField = (
    name: string,
    labelText: string,
    kind: "folder" | "file",
    placeholder: string,
  ): { input: HTMLInputElement; wrapper: HTMLElement } => {
    const wrapper = el("div", "nv-project-field");
    const label = el("label", undefined, labelText);
    const controls = el("div", "nv-project-field__controls");
    const input = el("input");
    input.type = "text";
    input.name = name;
    input.placeholder = placeholder;
    input.dataset.nvField = name;
    const pick = el("button", "nv-project-field__pick", "Elegir");
    pick.type = "button";
    pick.dataset.nvPick = name;
    let picker: ReturnType<typeof createVaultPicker> | null = null;
    pick.addEventListener("click", () => {
      if (closed) return;
      if (picker) {
        picker.destroy();
        picker = null;
        return;
      }
      picker = createVaultPicker({
        entries: options.entries,
        mode: kind,
        extensions: kind === "file" ? ["md"] : undefined,
        onPick: (path) => {
          input.value = path;
          input.dispatchEvent(new Event("input", { bubbles: true }));
          picker?.destroy();
          picker = null;
        },
      });
      wrapper.appendChild(picker.el);
      picker.open();
    });
    controls.append(input, pick);
    wrapper.append(label, controls);
    form.appendChild(wrapper);
    return { input, wrapper };
  };

  const title = textField("title", "Nombre", "Nombre del proyecto");
  const root = pathField("root", "Carpeta", "folder", "Ej: Proyectos/MiProyecto");
  const tasks = pathField(
    "tasks_path",
    "Archivo de tareas",
    "file",
    "Por defecto: <carpeta>/Tasks.md",
  );
  const kanban = pathField(
    "kanban_path",
    "Archivo Kanban",
    "file",
    "Por defecto: <carpeta>/Kanban.md",
  );

  let tasksTouched = false;
  let kanbanTouched = false;
  const existingProjects = options.projects ?? [];
  const updatePaths = (): void => {
    const suggested = suggestProjectPaths({
      title: title.value,
      root: root.input.value,
      projects: existingProjects,
    });
    if (!tasksTouched) tasks.input.value = suggested.tasks_path;
    if (!kanbanTouched) kanban.input.value = suggested.kanban_path;
  };
  tasks.input.addEventListener("input", () => {
    tasksTouched = true;
  });
  kanban.input.addEventListener("input", () => {
    kanbanTouched = true;
  });
  title.addEventListener("input", updatePaths);
  root.input.addEventListener("input", updatePaths);

  const colorField = createProjectColorField();
  colorField.input.dataset.nvProjectColorInput = "";
  form.append(colorField.element);

  const error = el("p", "nv-error");
  error.setAttribute("role", "alert");
  error.hidden = true;
  form.append(error);

  const actions = el("div", "nv-actions");
  const save = el("button", "nv-primary", "Crear proyecto");
  save.type = "submit";
  save.dataset.nvProjectSubmit = "";
  const cancel = el("button", undefined, "Cancelar");
  cancel.type = "button";
  cancel.dataset.nvProjectCancel = "";
  actions.append(save, cancel);
  form.append(actions);
  dialog.append(heading, form);

  const close = (): void => {
    if (closed) return;
    closed = true;
    if (dialog.isConnected) {
      try {
        if (typeof dialog.close === "function") dialog.close();
      } catch {
        // jsdom/entornos sin close nativo: se remueve igual.
      }
      dialog.remove();
    }
    options.onClose?.();
  };

  cancel.addEventListener("click", () => {
    if (!busy) close();
  });
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    if (!busy) close();
  });

  const showError = (reason: unknown): void => {
    error.textContent = reason instanceof Error ? reason.message : String(reason);
    error.hidden = false;
  };

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy || closed) return;
    const titleValue = title.value.trim();
    const rootValue = root.input.value.trim();
    if (titleValue === "") {
      showError("El título es obligatorio.");
      return;
    }
    if (rootValue === "") {
      showError("La carpeta es obligatoria.");
      return;
    }
    busy = true;
    save.disabled = true;
    cancel.disabled = true;
    error.hidden = true;
    const tasksPath = tasks.input.value.trim();
    const kanbanPath = kanban.input.value.trim();
    void options
      .createProject({
        title: titleValue,
        root: rootValue,
        ...(tasksPath !== "" ? { tasks_path: tasksPath } : {}),
        ...(kanbanPath !== "" ? { kanban_path: kanbanPath } : {}),
        color: colorField.value(),
      })
      .then(
        (project) => {
          busy = false;
          close();
          options.onCreated(project);
        },
        (reason: unknown) => {
          busy = false;
          save.disabled = false;
          cancel.disabled = false;
          showError(reason);
        },
      );
  });

  options.container.appendChild(dialog);
  if (typeof dialog.showModal === "function") {
    try {
      dialog.showModal();
    } catch {
      dialog.setAttribute("open", "");
    }
  } else {
    dialog.setAttribute("open", "");
  }
  title.focus();

  return { close };
}
