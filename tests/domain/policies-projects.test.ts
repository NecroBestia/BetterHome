import { describe, expect, it } from "vitest";
import type { ProjectRecord } from "../../src/domain/model";
import {
  projectFolderName,
  suggestProjectPaths,
} from "../../src/domain/policies/projects";

function project(overrides: Partial<ProjectRecord> = {}): ProjectRecord {
  const root = "01. Proyectos";
  return {
    project_id: "sandbox",
    title: "Sandbox",
    root,
    tasks_path: `${root}/Tasks.md`,
    kanban_path: `${root}/Kanban.md`,
    ...overrides,
  };
}

describe("projectFolderName", () => {
  it("conserva espacios y acentos y sanea barras", () => {
    expect(projectFolderName("  Ola  ")).toBe("Ola");
    expect(projectFolderName("Cálculo I")).toBe("Cálculo I");
    expect(projectFolderName("A/B\\C")).toBe("A-B-C");
  });

  it("cae a 'proyecto' con títulos vacíos o inválidos", () => {
    expect(projectFolderName("   ")).toBe("proyecto");
    expect(projectFolderName("..")).toBe("proyecto");
    expect(projectFolderName(".")).toBe("proyecto");
  });
});

describe("suggestProjectPaths", () => {
  it("usa las rutas directas si la carpeta está libre", () => {
    expect(
      suggestProjectPaths({ title: "Ola", root: "Proyectos/Ola", projects: [] }),
    ).toEqual({
      tasks_path: "Proyectos/Ola/Tasks.md",
      kanban_path: "Proyectos/Ola/Kanban.md",
    });
  });

  it("propone una subcarpeta con el nombre del proyecto si la carpeta está ocupada", () => {
    expect(
      suggestProjectPaths({ title: "Ola", root: "01. Proyectos", projects: [project()] }),
    ).toEqual({
      tasks_path: "01. Proyectos/Ola/Tasks.md",
      kanban_path: "01. Proyectos/Ola/Kanban.md",
    });
  });

  it("agrega sufijo si la subcarpeta con el nombre también está ocupada", () => {
    const projects = [
      project(),
      project({
        project_id: "ola",
        title: "Ola",
        root: "01. Proyectos",
        tasks_path: "01. Proyectos/Ola/Tasks.md",
        kanban_path: "01. Proyectos/Ola/Kanban.md",
      }),
    ];
    expect(suggestProjectPaths({ title: "Ola", root: "01. Proyectos", projects })).toEqual({
      tasks_path: "01. Proyectos/Ola 2/Tasks.md",
      kanban_path: "01. Proyectos/Ola 2/Kanban.md",
    });
  });

  it("considera ocupado si solo coincide uno de los dos archivos", () => {
    const projects = [
      project({
        tasks_path: "01. Proyectos/Tareas.md",
        kanban_path: "01. Proyectos/Kanban.md",
      }),
    ];
    expect(suggestProjectPaths({ title: "Ola", root: "01. Proyectos", projects })).toEqual({
      tasks_path: "01. Proyectos/Ola/Tasks.md",
      kanban_path: "01. Proyectos/Ola/Kanban.md",
    });
  });

  it("sanea el título para la subcarpeta y tolera barras finales en root", () => {
    expect(
      suggestProjectPaths({ title: "A/B", root: "01. Proyectos/", projects: [project()] }),
    ).toEqual({
      tasks_path: "01. Proyectos/A-B/Tasks.md",
      kanban_path: "01. Proyectos/A-B/Kanban.md",
    });
  });

  it("con root vacío devuelve rutas vacías", () => {
    expect(suggestProjectPaths({ title: "Ola", root: "   ", projects: [] })).toEqual({
      tasks_path: "",
      kanban_path: "",
    });
  });
});
