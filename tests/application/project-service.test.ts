// Task 8: ProjectService — CRUD validado sobre layout.projects + VaultFiles.

import { describe, expect, it } from "vitest";
import { ProjectService } from "../../src/application/project-service";
import type { HomeLayout } from "../../src/domain/layout";
import type { ProjectRecord } from "../../src/domain/model";
import {
  FakeLayoutRepository,
  FakeNotifier,
  FakeVaultFiles,
  makeRecord,
  makeTestLayout,
} from "./fakes-app-core";

function makeService(projects: ProjectRecord[] = []) {
  const layout = makeTestLayout({ projects });
  const repository = new FakeLayoutRepository(layout);
  const vault = new FakeVaultFiles();
  const notifier = new FakeNotifier();
  const service = new ProjectService(repository, vault, notifier);
  return { service, repository, vault, notifier };
}

function contentOf(vault: FakeVaultFiles, suffix: string): string {
  return vault.created.find((entry) => entry.path.endsWith(suffix))!.content;
}

describe("ProjectService", () => {
  describe("list", () => {
    it("devuelve una copia del registro del layout", () => {
      const record = makeRecord();
      const { service, repository } = makeService([record]);

      const list = service.list();
      expect(list).toEqual([record]);
      (list as ProjectRecord[])[0]!.title = "Hackeado";

      expect(repository.get().projects[0]!.title).toBe("Demo");
    });
  });

  describe("validate", () => {
    it("acepta un registro válido", () => {
      const { service } = makeService();
      expect(service.validate(makeRecord())).toEqual({ ok: true });
    });

    it("rechaza ID, título, root o paths vacíos", () => {
      const { service } = makeService();
      const cases: Array<[Partial<ProjectRecord>, RegExp]> = [
        [{ project_id: "   " }, /id/i],
        [{ title: "   " }, /t[ií]tulo/i],
        [{ root: "   " }, /root/i],
        [{ tasks_path: "   " }, /task/i],
        [{ kanban_path: "   " }, /kanban/i],
      ];
      for (const [patch, message] of cases) {
        const result = service.validate(makeRecord(patch));
        expect(result.ok).toBe(false);
        expect(result.ok === false && result.error).toMatch(message);
      }
    });

    it("rechaza paths que no terminan en .md", () => {
      const { service } = makeService();

      expect(service.validate(makeRecord({ tasks_path: "Proyectos/demo/Tasks" })).ok).toBe(false);
      expect(service.validate(makeRecord({ kanban_path: "Proyectos/demo/Kanban.md.bak" })).ok).toBe(
        false,
      );
    });

    it("rechaza paths fuera de root, el propio root y paths con '..'", () => {
      const { service } = makeService();
      const cases = [
        "Otro/Tasks.md",
        "Proyectos/demo",
        "Proyectos/demo/../Tasks.md",
        "/Proyectos/demo/Tasks.md",
      ];
      for (const tasks_path of cases) {
        expect(service.validate(makeRecord({ tasks_path })).ok).toBe(false);
      }
    });

    it("rechaza segmentos vacíos en root y paths con nombre '.md'", () => {
      const { service } = makeService();
      expect(
        service.validate(
          makeRecord({
            root: "Proyectos//demo",
            tasks_path: "Proyectos//demo/Tasks.md",
            kanban_path: "Proyectos//demo/Kanban.md",
          }),
        ).ok,
      ).toBe(false);
      expect(
        service.validate(
          makeRecord({
            root: "Proyectos//demo",
            tasks_path: "Proyectos/demo/Tasks.md",
            kanban_path: "Proyectos/demo/Kanban.md",
          }),
        ).ok,
      ).toBe(false);
      expect(service.validate(makeRecord({ tasks_path: "Proyectos/demo/.md" })).ok).toBe(false);
      expect(service.validate(makeRecord({ kanban_path: "Proyectos/demo/.md" })).ok).toBe(false);
      expect(service.validate(makeRecord({ tasks_path: "Proyectos/demo//Tasks.md" })).ok).toBe(
        false,
      );
    });

    it("acepta roots normales con espacios y acentos", () => {
      const { service } = makeService();
      expect(
        service.validate(
          makeRecord({
            root: "Proyectos/Cálculo I",
            tasks_path: "Proyectos/Cálculo I/Tasks.md",
            kanban_path: "Proyectos/Cálculo I/Kanban.md",
          }),
        ),
      ).toEqual({ ok: true });
    });

    it("acepta roots compartidos o anidados si los archivos no chocan", () => {
      const { service } = makeService([makeRecord()]);
      const parent = makeRecord({
        project_id: "raiz",
        root: "Proyectos",
        tasks_path: "Proyectos/Tasks.md",
        kanban_path: "Proyectos/Kanban.md",
      });
      const child = makeRecord({
        project_id: "hijo",
        root: "Proyectos/demo/sub",
        tasks_path: "Proyectos/demo/sub/Tasks.md",
        kanban_path: "Proyectos/demo/sub/Kanban.md",
      });
      const sameRoot = makeRecord({
        project_id: "otro",
        title: "Otro",
        root: "Proyectos/demo",
        tasks_path: "Proyectos/demo/Otro/Tasks.md",
        kanban_path: "Proyectos/demo/Otro/Kanban.md",
      });

      expect(service.validate(parent)).toEqual({ ok: true });
      expect(service.validate(child)).toEqual({ ok: true });
      expect(service.validate(sameRoot)).toEqual({ ok: true });
    });

    it("rechaza archivos de tareas o Kanban compartidos con otro proyecto", () => {
      const { service } = makeService([makeRecord()]);
      const sharedTasks = makeRecord({
        project_id: "otro",
        root: "Proyectos/demo",
        tasks_path: "Proyectos/demo/Tasks.md",
        kanban_path: "Proyectos/demo/Otro/Kanban.md",
      });
      const sharedKanban = makeRecord({
        project_id: "otro",
        root: "Proyectos/demo",
        tasks_path: "Proyectos/demo/Otro/Tasks.md",
        kanban_path: "Proyectos/demo/Kanban.md",
      });
      const cross = makeRecord({
        project_id: "otro",
        root: "Proyectos/demo",
        tasks_path: "Proyectos/demo/Kanban.md",
        kanban_path: "Proyectos/demo/Otro/Kanban.md",
      });

      const tasksResult = service.validate(sharedTasks);
      expect(tasksResult.ok).toBe(false);
      expect(tasksResult.ok === false && tasksResult.error).toMatch(/tareas.*demo/i);
      const kanbanResult = service.validate(sharedKanban);
      expect(kanbanResult.ok).toBe(false);
      expect(kanbanResult.ok === false && kanbanResult.error).toMatch(/kanban.*demo/i);
      expect(service.validate(cross).ok).toBe(false);
    });

    it("rechaza ID duplicado en otro root y acepta el registro propio", () => {
      const { service } = makeService([makeRecord({ root: "Proyectos/otro" })]);

      const duplicate = service.validate(makeRecord());
      expect(duplicate.ok).toBe(false);
      expect(duplicate.ok === false && duplicate.error).toMatch(/duplicad/i);

      const { service: own } = makeService([makeRecord()]);
      expect(own.validate(makeRecord({ title: "Otro título" }))).toEqual({ ok: true });
    });
  });

  describe("create", () => {
    it("deriva un project_id estable, crea carpeta y notas sin Dataview y guarda el layout", async () => {
      const { service, repository, vault } = makeService();

      const record = await service.create({ title: "Inglés IV", root: "Proyectos/ingles" });

      expect(record).toEqual({
        project_id: "ingles-iv",
        title: "Inglés IV",
        root: "Proyectos/ingles",
        tasks_path: "Proyectos/ingles/Tasks.md",
        kanban_path: "Proyectos/ingles/Kanban.md",
      });
      expect(vault.createdFolders).toEqual(["Proyectos/ingles"]);
      expect(vault.created.map((entry) => entry.path)).toEqual([
        "Proyectos/ingles/Tasks.md",
        "Proyectos/ingles/Kanban.md",
      ]);
      expect(contentOf(vault, "Tasks.md")).toContain("# Tareas");
      expect(contentOf(vault, "Tasks.md")).not.toMatch(/dataview/i);

      const kanban = contentOf(vault, "Kanban.md");
      expect(kanban).toContain("```necros-tasks");
      expect(kanban).toContain("project_id: ingles-iv");
      expect(kanban).not.toMatch(/dataview/i);

      expect(repository.get().projects).toEqual([record]);
    });

    it("desambiga IDs repetidos con un sufijo", async () => {
      const { service, repository } = makeService([
        makeRecord({ project_id: "ingles-iv", root: "Proyectos/viejo" }),
      ]);

      const record = await service.create({ title: "Inglés IV", root: "Proyectos/nuevo" });

      expect(record.project_id).toBe("ingles-iv-2");
      expect(repository.get().projects.map((p) => p.project_id)).toEqual(["ingles-iv", "ingles-iv-2"]);
    });

    it("el ID vuelve a ser el mismo si se eliminó el proyecto", async () => {
      const { service } = makeService();

      const first = await service.create({ title: "Demo", root: "Proyectos/demo" });
      await service.remove(first.project_id);
      const again = await service.create({ title: "Demo", root: "Proyectos/demo-nuevo" });

      expect(again.project_id).toBe(first.project_id);
    });

    it("rechaza título o root vacíos y roots inválidos", async () => {
      const { service, repository, vault } = makeService();

      await expect(service.create({ title: "   ", root: "Proyectos/x" })).rejects.toThrow(/t[ií]tulo/i);
      await expect(service.create({ title: "X", root: "   " })).rejects.toThrow(/root/i);
      await expect(service.create({ title: "X", root: "/absoluta" })).rejects.toThrow(/root/i);
      await expect(service.create({ title: "X", root: "Proyectos/../x" })).rejects.toThrow(/root/i);
      await expect(service.create({ title: "X", root: "Proyectos//x" })).rejects.toThrow(/root/i);

      expect(repository.get().projects).toEqual([]);
      expect(vault.created).toEqual([]);
    });

    it("en una carpeta compartida crea los archivos en una subcarpeta con el título", async () => {
      const { service, repository, vault } = makeService([
        makeRecord({
          project_id: "sandbox",
          title: "Sandbox",
          root: "01. Proyectos",
          tasks_path: "01. Proyectos/Tasks.md",
          kanban_path: "01. Proyectos/Kanban.md",
        }),
      ]);

      const record = await service.create({ title: "Ola", root: "01. Proyectos" });

      expect(record).toEqual({
        project_id: "ola",
        title: "Ola",
        root: "01. Proyectos",
        tasks_path: "01. Proyectos/Ola/Tasks.md",
        kanban_path: "01. Proyectos/Ola/Kanban.md",
      });
      expect(vault.created.map((entry) => entry.path)).toEqual([
        "01. Proyectos/Ola/Tasks.md",
        "01. Proyectos/Ola/Kanban.md",
      ]);
      expect(repository.get().projects.map((project) => project.project_id)).toEqual([
        "sandbox",
        "ola",
      ]);
    });

    it("dos proyectos nuevos en una carpeta libre usan directo y luego subcarpeta", async () => {
      const { service } = makeService();

      const first = await service.create({ title: "Uno", root: "Proyectos/equipo" });
      expect(first.tasks_path).toBe("Proyectos/equipo/Tasks.md");
      expect(first.kanban_path).toBe("Proyectos/equipo/Kanban.md");

      const second = await service.create({ title: "Dos", root: "Proyectos/equipo" });
      expect(second.root).toBe("Proyectos/equipo");
      expect(second.tasks_path).toBe("Proyectos/equipo/Dos/Tasks.md");
      expect(second.kanban_path).toBe("Proyectos/equipo/Dos/Kanban.md");
    });

    it("rechaza rutas explícitas que chocan con otro proyecto", async () => {
      const { service, repository, vault } = makeService([
        makeRecord({
          project_id: "sandbox",
          title: "Sandbox",
          root: "01. Proyectos",
          tasks_path: "01. Proyectos/Tasks.md",
          kanban_path: "01. Proyectos/Kanban.md",
        }),
      ]);

      await expect(
        service.create({
          title: "Ola",
          root: "01. Proyectos",
          tasks_path: "01. Proyectos/Tasks.md",
          kanban_path: "01. Proyectos/Ola/Kanban.md",
        }),
      ).rejects.toThrow(/tareas.*sandbox/i);
      expect(repository.get().projects).toHaveLength(1);
      expect(vault.created).toEqual([]);
    });

    it("reutiliza archivos existentes sin sobrescribirlos", async () => {
      const { service, repository, vault } = makeService();
      vault.files.set("Proyectos/demo/Tasks.md", "# Tareas previas\n- [ ] existente\n");
      vault.files.set("Proyectos/demo/Kanban.md", "---\ntype: kanban_view\n---\n");

      const record = await service.create({ title: "Demo", root: "Proyectos/demo" });

      expect(record.project_id).toBe("demo");
      expect(record.tasks_path).toBe("Proyectos/demo/Tasks.md");
      expect(record.kanban_path).toBe("Proyectos/demo/Kanban.md");
      expect(vault.created).toEqual([]);
      expect(vault.files.get("Proyectos/demo/Tasks.md")).toBe(
        "# Tareas previas\n- [ ] existente\n",
      );
      expect(vault.files.get("Proyectos/demo/Kanban.md")).toBe(
        "---\ntype: kanban_view\n---\n",
      );
      expect(repository.get().projects).toEqual([record]);
    });

    it("rechaza la misma ruta para tareas y kanban", async () => {
      const { service, repository, vault } = makeService();
      await expect(
        service.create({
          title: "Demo",
          root: "Proyectos/demo",
          tasks_path: "Proyectos/demo/Tablero.md",
          kanban_path: "Proyectos/demo/Tablero.md",
        }),
      ).rejects.toThrow(/distintos/i);
      expect(repository.get().projects).toEqual([]);
      expect(vault.created).toEqual([]);
    });

    it("acepta rutas explícitas de tareas y kanban y crea solo las faltantes", async () => {
      const { service, repository, vault } = makeService();
      vault.files.set("Proyectos/demo/Tareas.md", "# Mi tablero existente\n");

      const record = await service.create({
        title: "Demo",
        root: "Proyectos/demo",
        tasks_path: "Proyectos/demo/Tareas.md",
        kanban_path: "Proyectos/demo/Tablero.md",
      });

      expect(record.tasks_path).toBe("Proyectos/demo/Tareas.md");
      expect(record.kanban_path).toBe("Proyectos/demo/Tablero.md");
      expect(vault.created.map((entry) => entry.path)).toEqual([
        "Proyectos/demo/Tablero.md",
      ]);
      expect(vault.files.get("Proyectos/demo/Tareas.md")).toBe(
        "# Mi tablero existente\n",
      );
      expect(vault.files.has("Proyectos/demo/Tasks.md")).toBe(false);
      expect(vault.files.has("Proyectos/demo/Kanban.md")).toBe(false);
      expect(repository.get().projects).toEqual([record]);
    });

    it("permite una carpeta existente y conserva sus archivos", async () => {
      const { service, vault } = makeService();
      vault.existing.add("Proyectos/demo");
      vault.files.set("Proyectos/demo/Notas.md", "nota previa");

      const record = await service.create({ title: "Demo", root: "Proyectos/demo" });

      expect(record.root).toBe("Proyectos/demo");
      expect(vault.files.get("Proyectos/demo/Notas.md")).toBe("nota previa");
      expect(vault.created.map((entry) => entry.path)).toEqual([
        "Proyectos/demo/Tasks.md",
        "Proyectos/demo/Kanban.md",
      ]);
    });

    it("acepta roots con espacios y acentos y crea normalmente", async () => {
      const { service, repository, vault } = makeService();

      const record = await service.create({
        title: "Cálculo I",
        root: "Proyectos/Cálculo I",
      });

      expect(record.root).toBe("Proyectos/Cálculo I");
      expect(record.tasks_path).toBe("Proyectos/Cálculo I/Tasks.md");
      expect(vault.createdFolders).toEqual(["Proyectos/Cálculo I"]);
      expect(repository.get().projects).toEqual([record]);
    });

    it("guarda el color normalizado si se indica y rechaza colores inválidos", async () => {
      const { service } = makeService();

      const created = await service.create({
        title: "Color",
        root: "Proyectos/color",
        color: "#AbCdEf",
      });
      expect(created.color).toBe("#abcdef");
      await expect(
        service.create({ title: "Malo", root: "Proyectos/malo", color: "violeta" }),
      ).rejects.toThrow(/color/i);
    });

    it("no registra el proyecto si falla la creación de archivos", async () => {
      const { service, repository, vault } = makeService();
      vault.failCreate = "Proyectos/demo/Tasks.md";

      await expect(service.create({ title: "Demo", root: "Proyectos/demo" })).rejects.toThrow(
        /No se pudo crear/,
      );
      expect(repository.get().projects).toEqual([]);
      expect(repository.updates).toBe(0);
    });
  });

  describe("update", () => {
    it("edita título y paths sin tocar project_id ni root ni archivos", async () => {
      const { service, repository, vault } = makeService([makeRecord({ title: "Viejo" })]);

      const updated = await service.update("demo", {
        title: "Nuevo",
        tasks_path: "Proyectos/demo/Tareas.md",
        kanban_path: "Proyectos/demo/Tablero.md",
      });

      expect(updated).toEqual({
        project_id: "demo",
        title: "Nuevo",
        root: "Proyectos/demo",
        tasks_path: "Proyectos/demo/Tareas.md",
        kanban_path: "Proyectos/demo/Tablero.md",
      });
      expect(repository.get().projects).toEqual([updated]);
      expect(vault.created).toEqual([]);
      expect(vault.createdFolders).toEqual([]);
      expect(vault.processed).toEqual([]);
    });

    it("acepta parches parciales", async () => {
      const { service } = makeService([makeRecord()]);

      const updated = await service.update("demo", { title: "Solo título" });

      expect(updated.title).toBe("Solo título");
      expect(updated.tasks_path).toBe("Proyectos/demo/Tasks.md");
    });

    it("rechaza paths fuera de root, títulos vacíos e IDs inexistentes", async () => {
      const { service, repository } = makeService([makeRecord()]);

      await expect(service.update("demo", { tasks_path: "../Tasks.md" })).rejects.toThrow(/root|dentro/i);
      await expect(service.update("demo", { title: "   " })).rejects.toThrow(/t[ií]tulo/i);
      await expect(service.update("ghost", { title: "X" })).rejects.toThrow(/encontrado/i);
      expect(repository.get().projects[0]).toEqual(makeRecord());
    });

    it("rechaza mover un archivo al de otro proyecto con root compartido", async () => {
      const { service, repository } = makeService([
        makeRecord({
          project_id: "sandbox",
          title: "Sandbox",
          root: "01. Proyectos",
          tasks_path: "01. Proyectos/Tasks.md",
          kanban_path: "01. Proyectos/Kanban.md",
        }),
        makeRecord({
          project_id: "ola",
          title: "Ola",
          root: "01. Proyectos",
          tasks_path: "01. Proyectos/Ola/Tasks.md",
          kanban_path: "01. Proyectos/Ola/Kanban.md",
        }),
      ]);

      await expect(
        service.update("ola", { tasks_path: "01. Proyectos/Tasks.md" }),
      ).rejects.toThrow(/tareas.*sandbox/i);
      expect(repository.get().projects.find((project) => project.project_id === "ola")?.tasks_path).toBe(
        "01. Proyectos/Ola/Tasks.md",
      );
    });
  });

  describe("remove", () => {
    it("quita solo del registro y avisa de que los archivos permanecen", async () => {
      const { service, repository, vault, notifier } = makeService([
        makeRecord(),
        makeRecord({ project_id: "otro", root: "Proyectos/otro" }),
      ]);

      await service.remove("demo");

      expect(repository.get().projects.map((p) => p.project_id)).toEqual(["otro"]);
      expect(vault.created).toEqual([]);
      expect(vault.createdFolders).toEqual([]);
      expect(notifier.infos.join(" ")).toMatch(/archivos/i);
    });

    it("un ID inexistente no cambia el layout", async () => {
      const { service, repository } = makeService([makeRecord()]);

      await service.remove("ghost");

      expect(repository.get().projects).toHaveLength(1);
      expect(repository.updates).toBe(0);
    });
  });

  describe("subscribe / dispose", () => {
    it("notifica cambios del registro y deja de hacerlo tras dispose", async () => {
      const { service, repository } = makeService();
      const seen: Array<HomeLayout | undefined> = [];
      const off = service.subscribe((layout) => seen.push(layout));

      await service.create({ title: "Demo", root: "Proyectos/demo" });
      await service.update("demo", { title: "Renombrado" });
      await repository.update((layout) => ({ ...layout, widgets: [...layout.widgets] }));
      expect(seen).toHaveLength(2);

      off();
      await service.remove("demo");
      expect(seen).toHaveLength(2);

      service.subscribe(() => seen.push(repository.get()));
      service.dispose();
      await service.create({ title: "Otro", root: "Proyectos/otro" });
      expect(seen).toHaveLength(2);
      expect(repository.disposes).toBe(0);
    });
  });
});
