import type { HomeContext } from "../../../application/ports";
import type { ProjectRecord } from "../../../domain/model";
import { suggestProjectPaths } from "../../../domain/policies/projects";
import { associateLabel, el } from "../../ui/modal";
import { createVaultPicker } from "../../widgets/pickers/folder-picker";
import { resolveVaultEntries } from "../../widgets/pickers/vault-entries";

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Sección Proyectos: CRUD del registro compartido, sin acceso directo al vault. */
export function renderProjects(container: HTMLElement, context: HomeContext): void {
  const entries = resolveVaultEntries(context);
  const section = el("div", "nv-settings__section");
  section.appendChild(el("h3", "nv-settings__title", "Proyectos"));
  section.appendChild(
    el(
      "p",
      "nv-settings__hint",
      "Quitar un proyecto lo elimina solo del registro; no borra archivos del vault. Al crear, los archivos existentes se reutilizan sin sobrescribir.",
    ),
  );

  const field = (
    labelText: string,
    name: string,
    value: string,
  ): { wrapper: HTMLElement; input: HTMLInputElement } => {
    const wrapper = el("div", "nv-settings__field");
    const label = el("label", "nv-settings__label", labelText);
    wrapper.appendChild(label);
    const input = el("input", "nv-settings__input");
    input.type = "text";
    input.value = value;
    input.dataset.nvField = name;
    associateLabel(label, input);
    wrapper.appendChild(input);
    return { wrapper, input };
  };

  const pickerField = (
    labelText: string,
    name: string,
    value: string,
    kind: "folder" | "file",
  ): { wrapper: HTMLElement; input: HTMLInputElement } => {
    const wrapper = el("div", "nv-settings__field");
    const label = el("label", "nv-settings__label", labelText);
    wrapper.appendChild(label);
    const controls = el("div", "nv-settings__path-controls");
    const input = el("input", "nv-settings__input");
    input.type = "text";
    input.value = value;
    input.dataset.nvField = name;
    associateLabel(label, input);
    const pick = el("button", "nv-settings__button", "Elegir");
    pick.type = "button";
    pick.dataset.nvPick = name;
    let picker: ReturnType<typeof createVaultPicker> | null = null;
    pick.addEventListener("click", () => {
      if (picker) {
        picker.destroy();
        picker = null;
        return;
      }
      picker = createVaultPicker({
        entries,
        mode: kind,
        extensions: kind === "file" ? ["md"] : undefined,
        onPick: (path) => {
          input.value = path;
          picker?.destroy();
          picker = null;
        },
      });
      wrapper.appendChild(picker.el);
      picker.open();
    });
    controls.append(input, pick);
    wrapper.appendChild(controls);
    return { wrapper, input };
  };

  const createRow = el("div", "nv-settings__row nv-settings__row--create");
  const title = field("Título", "title", "");
  title.input.placeholder = "Nombre del proyecto";
  const root = pickerField("Root", "root", "", "folder");
  root.input.placeholder = "Academico/Fisica";
  const tasks = pickerField("Archivo de tareas", "tasks_path", "", "file");
  const kanban = pickerField("Archivo Kanban", "kanban_path", "", "file");
  const updatePlaceholders = (): void => {
    const suggested = suggestProjectPaths({
      title: title.input.value,
      root: root.input.value,
      projects: context.projects.list(),
    });
    tasks.input.placeholder = `Opcional: ${suggested.tasks_path || "<root>/Tasks.md"}`;
    kanban.input.placeholder = `Opcional: ${suggested.kanban_path || "<root>/Kanban.md"}`;
  };
  title.input.addEventListener("input", updatePlaceholders);
  root.input.addEventListener("input", updatePlaceholders);
  updatePlaceholders();
  const create = el("button", "nv-settings__button", "Crear proyecto");
  create.type = "button";
  create.dataset.nvAction = "create";
  createRow.append(title.wrapper, root.wrapper, tasks.wrapper, kanban.wrapper, create);
  section.appendChild(createRow);

  const createError = el("div", "nv-settings__error");
  createError.setAttribute("role", "alert");
  createError.hidden = true;
  section.appendChild(createError);

  const listHost = el("div", "nv-settings__list");

  function renderItem(record: ProjectRecord): HTMLElement {
    const item = el("div", "nv-settings__item nv-settings__project");
    item.dataset.projectId = record.project_id;

    const heading = el("div", "nv-settings__item-header");
    heading.append(
      el("span", "nv-settings__item-title", record.title),
      el("span", "nv-settings__item-id", record.project_id),
    );
    item.appendChild(heading);
    item.appendChild(el("div", "nv-settings__meta", `root: ${record.root}`));

    const titleField = field("Título", "title", record.title);
    const tasksField = pickerField("Tasks path", "tasks_path", record.tasks_path, "file");
    const kanbanField = pickerField(
      "Kanban path",
      "kanban_path",
      record.kanban_path,
      "file",
    );
    const fields = el("div", "nv-settings__fields");
    fields.append(titleField.wrapper, tasksField.wrapper, kanbanField.wrapper);
    item.appendChild(fields);

    const error = el("div", "nv-settings__error");
    error.setAttribute("role", "alert");
    error.hidden = true;

    const actions = el("div", "nv-settings__actions");
    const save = el("button", "nv-settings__button", "Guardar");
    save.type = "button";
    save.dataset.nvAction = "save";
    save.addEventListener("click", () => {
      void context.projects
        .update(record.project_id, {
          title: titleField.input.value,
          tasks_path: tasksField.input.value,
          kanban_path: kanbanField.input.value,
        })
        .then(() => renderList())
        .catch((cause: unknown) => {
          error.hidden = false;
          error.textContent = message(cause);
        });
    });

    const remove = el("button", "nv-settings__button nv-settings__button--danger", "Quitar");
    remove.type = "button";
    remove.dataset.nvAction = "remove";
    remove.addEventListener("click", () => {
      if (
        !window.confirm(
          `¿Quitar "${record.title}" del registro? Los archivos del vault no se borran.`,
        )
      ) {
        return;
      }
      void context.projects
        .remove(record.project_id)
        .then(() => renderList())
        .catch((cause: unknown) => {
          error.hidden = false;
          error.textContent = message(cause);
        });
    });
    actions.append(save, remove);
    item.append(error, actions);
    return item;
  }

  function renderList(): void {
    listHost.replaceChildren();
    const projects = context.projects.list();
    if (projects.length === 0) {
      listHost.appendChild(el("div", "nv-settings__empty", "Sin proyectos registrados."));
      return;
    }
    for (const record of projects) listHost.appendChild(renderItem(record));
  }

  create.addEventListener("click", () => {
    const tasksPath = tasks.input.value.trim();
    const kanbanPath = kanban.input.value.trim();
    void context.projects
      .create({
        title: title.input.value,
        root: root.input.value,
        ...(tasksPath !== "" ? { tasks_path: tasksPath } : {}),
        ...(kanbanPath !== "" ? { kanban_path: kanbanPath } : {}),
      })
      .then(() => {
        title.input.value = "";
        root.input.value = "";
        tasks.input.value = "";
        kanban.input.value = "";
        updatePlaceholders();
        createError.hidden = true;
        createError.textContent = "";
        renderList();
      })
      .catch((cause: unknown) => {
        createError.hidden = false;
        createError.textContent = message(cause);
      });
  });

  renderList();
  section.appendChild(listHost);
  container.appendChild(section);
}
