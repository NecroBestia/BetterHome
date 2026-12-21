import { describe, expect, it, vi } from "vitest";
import type { ProjectRecord } from "../../src/domain/model";
import type { VaultEntry } from "../../src/domain/ports";
import { openProjectCreateDialog } from "../../src/presentation/widgets/project-create-dialog";

const ENTRIES: VaultEntry[] = [
  { path: "Proyectos", kind: "folder" },
  { path: "Proyectos/Existentes", kind: "folder" },
  { path: "Proyectos/Existentes/Tasks.md", kind: "file", extension: "md" },
  { path: "Proyectos/Existentes/Kanban.md", kind: "file", extension: "md" },
];

const CREATED: ProjectRecord = {
  project_id: "demo",
  title: "Demo",
  root: "Proyectos/Nuevo",
  tasks_path: "Proyectos/Existentes/Tasks.md",
  kanban_path: "Proyectos/Nuevo/Kanban.md",
  color: "#4a90d9",
};

function setup(
  createProject = vi.fn(async (_input: Record<string, unknown>) => CREATED),
  options: { projects?: readonly ProjectRecord[] } = {},
) {
  const container = document.createElement("div");
  document.body.append(container);
  const onCreated = vi.fn();
  const handle = openProjectCreateDialog({
    container,
    entries: ENTRIES,
    ...(options.projects ? { projects: options.projects } : {}),
    createProject: createProject as never,
    onCreated,
  });
  const dialog = container.querySelector<HTMLDialogElement>("dialog.nv-project-dialog")!;
  const input = (name: string) =>
    dialog.querySelector<HTMLInputElement>(`[data-nv-field="${name}"]`)!;
  return { container, dialog, input, createProject, onCreated, handle };
}

function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("openProjectCreateDialog", () => {
  it("deriva las rutas al cambiar la carpeta, permite elegir archivos existentes y crea", async () => {
    const { container, dialog, input, createProject, onCreated } = setup();
    type(input("title"), "Demo");
    type(input("root"), "Proyectos/Nuevo");
    expect(input("tasks_path").value).toBe("Proyectos/Nuevo/Tasks.md");
    expect(input("kanban_path").value).toBe("Proyectos/Nuevo/Kanban.md");

    dialog.querySelector<HTMLButtonElement>('[data-nv-pick="tasks_path"]')!.click();
    const picker = dialog.querySelector("[data-nv-folder-picker]")!;
    picker
      .querySelector<HTMLElement>('[data-nv-folder-toggle="Proyectos/Existentes"]')!
      .click();
    picker.querySelector<HTMLElement>('[data-nv-file="Proyectos/Existentes/Tasks.md"]')!.click();
    expect(input("tasks_path").value).toBe("Proyectos/Existentes/Tasks.md");
    expect(input("kanban_path").value).toBe("Proyectos/Nuevo/Kanban.md");

    dialog
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await vi.waitFor(() => expect(createProject).toHaveBeenCalledTimes(1));
    expect(createProject).toHaveBeenCalledWith({
      title: "Demo",
      root: "Proyectos/Nuevo",
      tasks_path: "Proyectos/Existentes/Tasks.md",
      kanban_path: "Proyectos/Nuevo/Kanban.md",
      color: "#4a90d9",
    });
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledWith(CREATED));
    await vi.waitFor(() => expect(container.querySelector("dialog")).toBeNull());
    document.body.replaceChildren();
  });

  it("usa el selector de color con muestras y guarda el color elegido", async () => {
    const { dialog, input, createProject, onCreated } = setup();
    type(input("title"), "Demo");
    type(input("root"), "Proyectos/Nuevo");

    const colorInput = dialog.querySelector<HTMLInputElement>(
      "[data-nv-project-color-input]",
    )!;
    expect(colorInput.type).toBe("color");
    expect(colorInput.className).toContain("nv-color-picker__input");
    expect(colorInput.value).toBe("#4a90d9");
    const red = dialog.querySelector<HTMLButtonElement>(
      '[data-nv-project-color="#d94a4a"]',
    )!;
    expect(red.getAttribute("aria-pressed")).toBe("false");
    red.click();
    expect(colorInput.value).toBe("#d94a4a");
    expect(red.getAttribute("aria-pressed")).toBe("true");
    expect(dialog.querySelector(".nv-color-picker__value")?.textContent).toBe("#D94A4A");

    colorInput.value = "#123abc";
    colorInput.dispatchEvent(new Event("input", { bubbles: true }));
    expect(dialog.querySelector(".nv-color-picker__value")?.textContent).toBe("#123ABC");

    dialog
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(createProject).toHaveBeenCalledTimes(1));
    expect(createProject).toHaveBeenCalledWith(
      expect.objectContaining({ color: "#123abc" }),
    );
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalled());
    document.body.replaceChildren();
  });

  it("si la carpeta ya está ocupada deriva una subcarpeta con el nombre del proyecto", () => {
    const sandbox: ProjectRecord = {
      project_id: "sandbox",
      title: "Sandbox",
      root: "Proyectos",
      tasks_path: "Proyectos/Tasks.md",
      kanban_path: "Proyectos/Kanban.md",
    };
    const { dialog, input } = setup(undefined, { projects: [sandbox] });
    type(input("title"), "Ola");
    type(input("root"), "Proyectos");
    expect(input("tasks_path").value).toBe("Proyectos/Ola/Tasks.md");
    expect(input("kanban_path").value).toBe("Proyectos/Ola/Kanban.md");

    type(input("title"), "Otra");
    expect(input("tasks_path").value).toBe("Proyectos/Otra/Tasks.md");

    type(input("tasks_path"), "Proyectos/MiTareas.md");
    type(input("title"), "Final");
    expect(input("tasks_path").value).toBe("Proyectos/MiTareas.md");
    expect(input("kanban_path").value).toBe("Proyectos/Final/Kanban.md");
    dialog.querySelector<HTMLButtonElement>("[data-nv-project-cancel]")!.click();
    document.body.replaceChildren();
  });

  it("no pisa archivos editados a mano al cambiar la carpeta", () => {
    const { dialog, input, handle } = setup();
    type(input("root"), "Proyectos/Uno");
    type(input("tasks_path"), "Otra/Tareas.md");
    type(input("root"), "Proyectos/Dos");
    expect(input("tasks_path").value).toBe("Otra/Tareas.md");
    expect(input("kanban_path").value).toBe("Proyectos/Dos/Kanban.md");
    dialog.querySelector<HTMLButtonElement>("[data-nv-project-cancel]")!.click();
    handle.close();
    document.body.replaceChildren();
  });

  it("muestra error inline si createProject falla y mantiene el diálogo abierto", async () => {
    const createProject = vi.fn(async () => {
      throw new Error("root inválido");
    });
    const { container, dialog, input, onCreated } = setup(createProject);
    type(input("title"), "Demo");
    type(input("root"), "Proyectos/Nuevo");
    dialog
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));

    await vi.waitFor(() => {
      expect(dialog.querySelector(".nv-error")?.textContent).toContain("root inválido");
    });
    expect(onCreated).not.toHaveBeenCalled();
    expect(container.querySelector("dialog")).not.toBeNull();
    dialog.querySelector<HTMLButtonElement>("[data-nv-project-cancel]")!.click();
    document.body.replaceChildren();
  });

  it("cancelar cierra sin llamar a createProject", () => {
    const { container, dialog, createProject, onCreated } = setup();
    dialog.querySelector<HTMLButtonElement>("[data-nv-project-cancel]")!.click();
    expect(container.querySelector("dialog")).toBeNull();
    expect(createProject).not.toHaveBeenCalled();
    expect(onCreated).not.toHaveBeenCalled();
    document.body.replaceChildren();
  });
});
