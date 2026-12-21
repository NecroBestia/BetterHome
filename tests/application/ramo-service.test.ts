// Task 8: RamoService — aplicación pura sobre detectRamos + layout compartido.

import { describe, expect, it } from "vitest";
import { RamoService } from "../../src/application/ramo-service";
import type { HomeLayout } from "../../src/domain/layout";
import type { RamoStatus, VaultPage } from "../../src/domain/model";
import {
  FakeLayoutRepository,
  FakeNotifier,
  FakePageCatalog,
  FakeRamoWriter,
  FakeRecentHistory,
  makePage,
  makeTestLayout,
} from "./fakes-app-core";

function ramoPages(name: string, count: number, clase = true): VaultPage[] {
  return Array.from({ length: count }, (_, index) =>
    makePage(`Notas/${name}-${index}.md`, {
      frontmatter: {
        ramo: name,
        semestre: "Semestre 1",
        ...(clase ? { type: "clase" } : {}),
      },
      mtime: 1000 - index,
    }),
  );
}

function makeService(
  pages: VaultPage[] = [],
  recents: string[] = [],
  layout: HomeLayout = makeTestLayout(),
) {
  const catalog = new FakePageCatalog(pages);
  const repository = new FakeLayoutRepository(layout);
  const history = new FakeRecentHistory(recents);
  const writer = new FakeRamoWriter();
  const notifier = new FakeNotifier();
  const service = new RamoService(catalog, repository, history, writer, notifier);
  return { service, catalog, repository, history, writer, notifier };
}

describe("RamoService", () => {
  describe("setColor", () => {
    it("normaliza, expone en detectRamos y permite quitar el color", async () => {
      const pages = ramoPages("Calculo I", 1);
      const { service, repository } = makeService(
        pages,
        pages.map((page) => page.path),
      );

      await service.setColor("Calculo I", "#AbCdEf");

      expect(repository.get().ramos.colors).toEqual({ "Calculo I": "#abcdef" });
      expect(service.list("todos")[0]!.color).toBe("#abcdef");

      await service.setColor("Calculo I", null);

      expect(repository.get().ramos.colors).toEqual({});
      expect(service.list("todos")[0]!.color).toBeUndefined();
      await expect(service.setColor("Calculo I", "red")).rejects.toThrow(/Color inválido/);
    });
  });

  describe("list", () => {
    it("usa detectRamos con el scope pedido y limit por defecto 5", () => {
      const pages = ramoPages("Calculo I", 7);
      const { service } = makeService(pages, pages.map((page) => page.path));

      const cards = service.list("todos");

      expect(cards).toHaveLength(1);
      expect(cards[0]).toMatchObject({ ramo: "Calculo I", semestre: "Semestre 1" });
      expect(cards[0]!.groups[0]).toMatchObject({ label: "Clases", tags: ["clase"] });
      expect(cards[0]!.groups[0]!.pages).toHaveLength(5);
      expect(cards[0]!.groups[1]).toMatchObject({ label: "Contenido", tags: [] });
      // `pages` no se acota: incluye todas las páginas del ramo.
      expect(cards[0]!.pages).toHaveLength(7);
    });

    it("respeta el limit explícito", () => {
      const pages = ramoPages("Calculo I", 7);
      const { service } = makeService(pages, pages.map((page) => page.path));

      expect(service.list("todos", 2)[0]!.groups[0]!.pages).toHaveLength(2);
    });

    it("acepta separaciones personalizadas por tag", () => {
      const pages = [
        makePage("Notas/A/Clase 1.md", {
          frontmatter: { ramo: "Ramo A", semestre: "Semestre 1" },
          tags: ["clase"],
          mtime: 3,
        }),
        makePage("Notas/A/Ejercicio 1.md", {
          frontmatter: { ramo: "Ramo A", semestre: "Semestre 1" },
          tags: ["ejercicio"],
          mtime: 2,
        }),
        makePage("Notas/A/Apunte 1.md", {
          frontmatter: { ramo: "Ramo A", semestre: "Semestre 1" },
          mtime: 1,
        }),
      ];
      const { service } = makeService(pages, pages.map((page) => page.path));

      const [card] = service.list("todos", 5, undefined, [
        { label: "Ejercicios", tags: ["ejercicio"] },
        { label: "Clases", tags: ["clase"] },
        { label: "Apuntes", tags: [] },
      ]);

      expect(card!.groups.map((group) => [group.label, group.pages.map((ref) => ref.name)])).toEqual([
        ["Ejercicios", ["Ejercicio 1"]],
        ["Clases", ["Clase 1"]],
        ["Apuntes", ["Apunte 1"]],
      ]);
    });

    it("en scope reciente solo incluye ramos de recientes, fijados o con estado", () => {
      const a = ramoPages("Ramo A", 1);
      const b = ramoPages("Ramo B", 1);
      const { service } = makeService([...a, ...b], [a[0]!.path]);

      expect(service.list("reciente").map((card) => card.ramo)).toEqual(["Ramo A"]);
      expect(service.list("todos").map((card) => card.ramo)).toEqual(["Ramo A", "Ramo B"]);
    });

    it("respeta ramos fijados y con estado aunque no estén en recientes", () => {
      const a = ramoPages("Fijado", 1);
      const b = ramoPages("ConEstado", 1);
      const layout = makeTestLayout({
        ramos: { pinned: ["Fijado"], status: { ConEstado: "pausado" } },
      });
      const { service } = makeService([...a, ...b], [], layout);

      const cards = service.list("reciente");
      expect(cards.map((card) => card.ramo)).toEqual(["Fijado", "ConEstado"]);
      expect(cards[1]!.status).toBe("pausado");
    });
  });

  describe("ramos manuales", () => {
    it("agrega recortando, normalizando carpetas y deduplicando", async () => {
      const { service, repository } = makeService();

      await service.addManualRamo({
        ramo: "  Física II ",
        semestre: " Semestre 2 ",
        folders: ["/Notas/Fisica/", "Notas/Fisica", " ", "Notas/Fisica/Extra"],
      });

      expect(service.manual()).toEqual([
        { ramo: "Física II", semestre: "Semestre 2", folders: ["Notas/Fisica", "Notas/Fisica/Extra"] },
      ]);
      expect(repository.get().ramos.manual).toHaveLength(1);
    });

    it("reemplaza las carpetas si el ramo+semestre ya existe", async () => {
      const { service } = makeService();
      await service.addManualRamo({ ramo: "Física II", semestre: "Semestre 2", folders: ["A"] });
      await service.addManualRamo({ ramo: "Física II", semestre: "Semestre 2", folders: ["B"] });

      expect(service.manual()).toEqual([
        { ramo: "Física II", semestre: "Semestre 2", folders: ["B"] },
      ]);
    });

    it("rechaza ramo o semestre vacíos", async () => {
      const { service } = makeService();
      await expect(service.addManualRamo({ ramo: " ", semestre: "Semestre 1" })).rejects.toThrow(
        /obligatorios/,
      );
      await expect(service.addManualRamo({ ramo: "X", semestre: "" })).rejects.toThrow(
        /obligatorios/,
      );
      expect(service.manual()).toEqual([]);
    });

    it("removeManualRamo quita solo ese ramo+semestre", async () => {
      const { service } = makeService();
      await service.addManualRamo({ ramo: "A", semestre: "Semestre 1" });
      await service.addManualRamo({ ramo: "A", semestre: "Semestre 2" });
      await service.addManualRamo({ ramo: "B", semestre: "Semestre 1" });

      await service.removeManualRamo("A", "Semestre 1");

      expect(service.manual()).toEqual([
        { ramo: "A", semestre: "Semestre 2", folders: [] },
        { ramo: "B", semestre: "Semestre 1", folders: [] },
      ]);
    });

    it("list incluye los manuales en scope reciente sin recientes ni pins", async () => {
      const pages = [makePage("Notas/Fisica/Clase 1.md", { mtime: 3 })];
      const { service } = makeService(pages);
      await service.addManualRamo({
        ramo: "Física II",
        semestre: "Semestre 2",
        folders: ["Notas/Fisica"],
      });

      expect(service.list("reciente").map((card) => card.ramo)).toEqual(["Física II"]);
    });
  });

  describe("togglePin", () => {
    it("fija un ramo, persiste y lo desfija en el segundo toggle", async () => {
      const { service, repository } = makeService();

      await service.togglePin("Calculo I");
      expect(repository.get().ramos.pinned).toEqual(["Calculo I"]);

      await service.togglePin("Calculo I");
      expect(repository.get().ramos.pinned).toEqual([]);
      expect(repository.updates).toBe(2);
    });

    it("dedupe: quita todas las repeticiones del ramo toggleado", async () => {
      const layout = makeTestLayout({
        ramos: { pinned: ["Calculo I", "Calculo I", "Otro"], status: {} },
      });
      const { service, repository } = makeService([], [], layout);

      await service.togglePin("Calculo I");

      expect(repository.get().ramos.pinned).toEqual(["Otro"]);
    });

    it("segundo toggle lo desfija", async () => {
      const layout = makeTestLayout({ ramos: { pinned: ["Calculo I"], status: {} } });
      const { service, repository } = makeService([], [], layout);

      await service.togglePin("Calculo I");

      expect(repository.get().ramos.pinned).toEqual([]);
    });
  });

  describe("cycleStatus", () => {
    const statuses: RamoStatus[] = ["pausado", "completado", "archivado", "activo"];

    it("avanza activo → pausado → completado → archivado → activo", async () => {
      const pages = ramoPages("Calculo I", 2);
      const { service, repository } = makeService(
        pages,
        pages.map((page) => page.path),
      );

      for (const expected of statuses) {
        await service.cycleStatus("Calculo I");
        expect(repository.get().ramos.status["Calculo I"]).toBe(expected);
      }
    });

    it("parte del estado guardado, no siempre de activo", async () => {
      const pages = ramoPages("Calculo I", 1);
      const layout = makeTestLayout({ ramos: { pinned: [], status: { "Calculo I": "archivado" } } });
      const { service, repository } = makeService(
        pages,
        pages.map((page) => page.path),
        layout,
      );

      await service.cycleStatus("Calculo I");

      expect(repository.get().ramos.status["Calculo I"]).toBe("activo");
    });

    it("acepta carpeta académica override en list y cycleStatus", async () => {
      const pages = [
        makePage("Otra/Academico/Semestre 1/Calculo/Clase 1.md", { mtime: 10 }),
      ];
      const { service, writer } = makeService(
        pages,
        pages.map((page) => page.path),
      );

      const cards = service.list("todos", 5, "Otra/Academico");
      expect(cards.map((card) => card.ramo)).toEqual(["Calculo"]);
      expect(service.list("todos")).toEqual([]);

      await service.cycleStatus("Calculo", "Otra/Academico");
      expect(writer.calls[0]!.paths).toEqual(pages.map((page) => page.path));
    });

    it("escribe el estado nuevo en todas las páginas del ramo", async () => {
      const pages = ramoPages("Calculo I", 6);
      const { service, writer } = makeService(
        pages,
        pages.map((page) => page.path),
      );

      await service.cycleStatus("Calculo I");

      expect(writer.calls).toHaveLength(1);
      expect(writer.calls[0]!.status).toBe("pausado");
      expect(writer.calls[0]!.paths).toHaveLength(6);
      expect(new Set(writer.calls[0]!.paths)).toEqual(new Set(pages.map((page) => page.path)));
    });

    it("notifica fallos parciales pero sigue y actualiza el layout", async () => {
      const pages = ramoPages("Calculo I", 3);
      const { service, repository, writer, notifier } = makeService(
        pages,
        pages.map((page) => page.path),
      );
      writer.failures.add(pages[1]!.path);

      await expect(service.cycleStatus("Calculo I")).resolves.toBeUndefined();

      expect(notifier.errors).toHaveLength(1);
      expect(notifier.errors[0]).toMatch(/Calculo I/);
      expect(notifier.errors[0]).toMatch(/1/);
      expect(repository.get().ramos.status["Calculo I"]).toBe("pausado");
      expect(writer.calls).toHaveLength(1);
    });

    it("con un ramo sin páginas igual cicla el estado y no lanza", async () => {
      const { service, repository, writer } = makeService();

      await expect(service.cycleStatus("Fantasma")).resolves.toBeUndefined();

      expect(writer.calls).toHaveLength(1);
      expect(writer.calls[0]!.paths).toEqual([]);
      expect(repository.get().ramos.status.Fantasma).toBe("pausado");
    });

    it("dos clicks concurrentes avanzan dos pasos serialmente", async () => {
      const pages = ramoPages("Calculo I", 2);
      const { service, repository, writer } = makeService(
        pages,
        pages.map((page) => page.path),
      );

      await Promise.all([
        service.cycleStatus("Calculo I"),
        service.cycleStatus("Calculo I"),
      ]);

      expect(repository.get().ramos.status["Calculo I"]).toBe("completado");
      expect(writer.calls.map((call) => call.status)).toEqual([
        "pausado",
        "completado",
      ]);
    });

    it("un cambio de canvas durante la escritura no aplica el estado a otro layout", async () => {
      const pages = ramoPages("Calculo I", 2);
      const { service, repository, writer } = makeService(
        pages,
        pages.map((page) => page.path),
      );
      const other = makeTestLayout({
        ramos: { pinned: [], status: {} },
        projects: [],
      });
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let entered = false;
      const original = writer.writeStatus.bind(writer);
      writer.writeStatus = async (paths, status) => {
        entered = true;
        await gate;
        return original(paths, status);
      };

      const pending = service.cycleStatus("Calculo I");
      for (let i = 0; i < 10 && !entered; i += 1) await Promise.resolve();
      expect(entered).toBe(true);

      // El repositorio ahora expone el layout de otro canvas.
      repository.setCurrent(other);
      release();
      await pending;

      expect(repository.get().ramos.status["Calculo I"]).toBeUndefined();
      expect(writer.calls).toHaveLength(1);
      expect(writer.calls[0]!.status).toBe("pausado");
      expect(writer.calls[0]!.paths).toEqual(pages.map((page) => page.path));
    });

    it("un error lanzado por el writer notifica y conserva el layout actualizado", async () => {
      const pages = ramoPages("Calculo I", 2);
      const { service, repository, writer, notifier } = makeService(
        pages,
        pages.map((page) => page.path),
      );
      writer.throwError = "frontmatter roto";

      await expect(service.cycleStatus("Calculo I")).resolves.toBeUndefined();

      expect(notifier.errors).toHaveLength(1);
      expect(notifier.errors[0]).toMatch(/Calculo I/);
      expect(repository.get().ramos.status["Calculo I"]).toBe("pausado");
    });
  });

  describe("subscribe / dispose", () => {
    it("reenvía cambios del layout de ramos y no los ajenos", async () => {
      const { service, repository } = makeService();
      const seen: Array<HomeLayout | undefined> = [];
      const off = service.subscribe((layout) => seen.push(layout));

      await service.togglePin("Calculo I");
      await repository.update((layout) => ({
        ...layout,
        projects: [...layout.projects],
      }));
      await service.cycleStatus("Calculo I");

      expect(seen).toHaveLength(2);
      expect(seen[0]?.ramos.pinned).toEqual(["Calculo I"]);
      expect(seen[1]?.ramos.status["Calculo I"]).toBe("pausado");

      off();
      await service.togglePin("Otro");
      expect(seen).toHaveLength(2);
    });

    it("dispose deja de notificar sin cerrar el repositorio compartido", async () => {
      const { service, repository } = makeService();
      let notifications = 0;
      service.subscribe(() => {
        notifications += 1;
      });

      service.dispose();
      await service.togglePin("Calculo I");

      expect(notifications).toBe(0);
      expect(repository.disposes).toBe(0);
      expect(repository.get().ramos.pinned).toEqual(["Calculo I"]);
    });
  });
});
